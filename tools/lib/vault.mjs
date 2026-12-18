// 保管庫のフォルダを読む道具（開発用のサーバーと、書き出しのコマンドが使う）。

import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { Garden } from '../../web/src/core/garden.js'

export class BridgeError extends Error {
  constructor(code, message) {
    super(message)
    this.code = code
  }
}

/** 保管庫の中の場所を、実際の場所にする。保管庫の外や、点で始まる名前は断る */
export function resolveIn(root, rel, { allowUnderscore = true } = {}) {
  if (typeof rel !== 'string' || !rel || rel.includes('\0') || rel.includes('\\')) throw new BridgeError('bad_path', '場所の書き方が正しくない')
  const parts = rel.split('/')
  if (parts.some((p) => p === '' || p === '.' || p === '..' || p.startsWith('.') || (!allowUnderscore && p.startsWith('_')))) {
    throw new BridgeError('bad_path', 'その場所は使えない: ' + rel)
  }
  return path.join(root, ...parts)
}

/** 保管庫の中のファイルを、すべて挙げる（点で始まるフォルダとファイルは除く） */
export async function listVault(root) {
  const out = []
  async function walk(dir, rel) {
    let entries
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue
      const full = path.join(dir, e.name)
      const r = rel ? rel + '/' + e.name : e.name
      if (e.isDirectory()) await walk(full, r)
      else if (e.isFile()) {
        const st = await fsp.stat(full).catch(() => null)
        if (st) out.push({ path: r, size: st.size, mtime: st.mtimeMs, ctime: st.birthtimeMs || st.mtimeMs })
      }
    }
  }
  await walk(root, '')
  return out
}

export function readConfig(root) {
  try {
    return JSON.parse(fs.readFileSync(path.join(root, '.mygarden', 'config.json'), 'utf8'))
  } catch {
    return {}
  }
}

/** 保管庫を読んで、ノートの索引を作る */
export async function loadGarden(root, config = readConfig(root)) {
  const exclude = (config.exclude ?? []).map((d) => String(d).replace(/^\/+|\/+$/g, '')).filter(Boolean)
  const files = (await listVault(root)).filter((f) => !exclude.some((d) => f.path === d || f.path.startsWith(d + '/')))
  const garden = new Garden()
  garden.setFiles(files.filter((f) => !/\.md$/i.test(f.path)).map((f) => f.path))
  for (const f of files) {
    if (!/\.md$/i.test(f.path)) continue
    garden.setNote(f.path, await fsp.readFile(path.join(root, f.path), 'utf8'), { mtime: f.mtime, ctime: f.ctime, size: f.size })
  }
  return garden
}
