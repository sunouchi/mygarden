#!/usr/bin/env node
// 保管庫から、公開するサイトをフォルダに書き出す（アプリを開かずに、コマンドで）。
//   node tools/export-site.mjs --vault <保管庫> --out <書き出す先>
//   node tools/export-site.mjs --vault <保管庫> --check          書き出さずに、何が出るかだけを見る
//
// - 出るのは、公開の印（publish: true）があるノートと、そのノートで「公開する写真」にした写真だけ
// - 書き出す先が空でないときは断る。前にこの道具が書いた先だけ、--replace で置き換えられる
// - 公開そのもの（サーバーに上げること）は、ここではしない

import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { planSite, buildSite } from '../web/src/core/site.js'
import { loadGarden, readConfig, resolveIn } from './lib/vault.mjs'

const MARK = '.mygarden-export.json'

function parse(argv) {
  const opt = { vault: null, out: null, replace: false, check: false, record: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--vault') opt.vault = argv[++i]
    else if (a === '--out') opt.out = argv[++i]
    else if (a === '--replace') opt.replace = true
    else if (a === '--check') opt.check = true
    else if (a === '--record') opt.record = true
    else if (a === '-h' || a === '--help') opt.help = true
    else throw new Error(`知らない指定: ${a}`)
  }
  return opt
}

const USAGE = `使い方:
  node tools/export-site.mjs --vault <保管庫> --out <書き出す先> [--replace] [--record]
  node tools/export-site.mjs --vault <保管庫> --check

  --replace  前にこの道具が書いた先を、置き換える
  --record   書き出した中身を、保管庫の .mygarden/published.json に記録する
             （次の公開の確認で、「前と変わった所」の比べ先になる）
  --check    書き出さずに、何が出るかだけを見る`

/** JS で付帯情報を消せない形式（HEIC など）を、macOS の sips で JPEG に直す */
function convertWithSips(root) {
  if (process.platform !== 'darwin') return null
  return (rel) =>
    new Promise((resolve, reject) => {
      const out = path.join(os.tmpdir(), `mygarden-conv-${process.pid}-${Date.now()}.jpg`)
      execFile('/usr/bin/sips', ['-s', 'format', 'jpeg', resolveIn(root, rel), '--out', out], (e) => {
        if (e) return reject(new Error('この形式は、変換できなかった'))
        try {
          resolve({ bytes: new Uint8Array(fs.readFileSync(out)), ext: 'jpg' })
        } catch (err) {
          reject(err)
        } finally {
          fs.rmSync(out, { force: true })
        }
      })
    })
}

async function prepareOut(out, replace) {
  const entries = await fsp.readdir(out).catch((e) => (e.code === 'ENOENT' ? null : Promise.reject(e)))
  if (entries === null) return void (await fsp.mkdir(out, { recursive: true }))
  if (entries.filter((n) => n !== '.DS_Store').length === 0) return
  let mark = null
  try {
    mark = JSON.parse(await fsp.readFile(path.join(out, MARK), 'utf8'))
  } catch {}
  if (!mark || !Array.isArray(mark.files)) throw new Error(`書き出す先が空でない: ${out}\n空のフォルダか、まだ無い場所を指定してください。`)
  if (!replace) throw new Error(`書き出す先に、前の書き出しがある: ${out}\n置き換えるなら --replace を付けてください。`)
  // 消すのは、前にこの道具が書いたファイルだけ
  for (const rel of mark.files) {
    await fsp.rm(resolveIn(out, rel), { force: true })
  }
  await fsp.rm(path.join(out, MARK), { force: true })
}

async function main() {
  const opt = parse(process.argv.slice(2))
  if (opt.help || !opt.vault || (!opt.out && !opt.check)) {
    console.log(USAGE)
    process.exit(opt.help ? 0 : 2)
  }
  const root = path.resolve(opt.vault)
  if (!fs.statSync(root, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`保管庫が見つからない: ${root}`)
  const config = readConfig(root)
  const garden = await loadGarden(root, config)
  let previous = null
  try {
    previous = JSON.parse(await fsp.readFile(path.join(root, '.mygarden', 'published.json'), 'utf8'))
  } catch {}
  const plan = planSite({ garden, previous })
  const count = (state) => plan.notes.filter((e) => e.state === state).length
  console.log(`公開するノート ${plan.notes.length}（新しく出る ${count('new')}・中身が変わる ${count('changed')}・そのまま ${count('same')}）、取り下げる ${plan.removed.length}`)
  console.log(`出る写真 ${plan.images.out.length}、出ない写真 ${plan.images.withheld.length}`)
  if (opt.check) {
    for (const e of plan.notes) console.log(`  ${e.slug}/  ${e.note.title}`)
    return
  }

  const out = path.resolve(opt.out)
  const inside = (a, b) => a === b || a.startsWith(b + path.sep)
  if (inside(out, root) || inside(root, out)) throw new Error('書き出す先は、保管庫の外にしてください。')
  const built = await buildSite({
    garden,
    config,
    plan,
    readBinary: async (rel) => new Uint8Array(await fsp.readFile(resolveIn(root, rel))),
    convertImage: convertWithSips(root),
  })
  await prepareOut(out, opt.replace)
  for (const file of built.files) {
    const full = resolveIn(out, file.path)
    await fsp.mkdir(path.dirname(full), { recursive: true })
    await fsp.writeFile(full, file.text != null ? file.text : file.bytes)
  }
  await fsp.writeFile(path.join(out, MARK), JSON.stringify({ files: built.files.map((f) => f.path) }, null, 2) + '\n')
  for (const w of built.warnings) console.warn(`出さなかった写真: ${w.path}（${w.note}）— ${w.message}`)
  if (opt.record) {
    await fsp.mkdir(path.join(root, '.mygarden'), { recursive: true })
    await fsp.writeFile(path.join(root, '.mygarden', 'published.json'), JSON.stringify(built.manifest, null, 2) + '\n')
  }
  console.log(`書き出した: ${out}（ファイル ${built.files.length}）`)
}

main().catch((e) => {
  console.error(String(e.message ?? e))
  process.exit(1)
})
