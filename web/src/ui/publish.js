// 公開の確認の画面。出るもの・出ないものを並べて見せ、押したときだけ書き出す。

import { h, add, clear, openPop, toast, icon } from './dom.js'
import { call, fileURL } from '../bridge.js'
import { planSite, buildSite } from '../core/site.js'

function fromBase64(b64) {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

function toBase64(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

const KIND_LABEL = { folder: 'フォルダに書き出す', 'cloudflare-pages': 'Cloudflare Pages に上げる', command: 'コマンドを走らせる' }

export async function openPublish(app) {
  const prefs = await call('prefs.get').catch(() => ({}))
  const deploy = { kind: 'folder', project: '', command: '', folder: '', ...(prefs.deploy ?? {}) }
  let previous = null
  try {
    const r = await call('garden.readFile', { name: 'published.json' })
    previous = r.text ? JSON.parse(r.text) : null
  } catch {}
  const plan = planSite({ garden: app.garden, previous })
  const by = (state) => plan.notes.filter((e) => e.state === state)
  const fresh = by('new')
  const changed = by('changed')
  const same = by('same')

  const content = h('div.content')
  const footer = h('footer')
  const pop = openPop(
    [h('header', null, h('h1', null, '公開の確認'), h('button.iconbtn', { 'aria-label': '閉じる', onclick: () => pop.close() }, icon('close'))), content, footer],
    { cls: 'wide' },
  )

  const noteRow = (e, label, cls = '') =>
    h('li', null, h('span.grow', null, e.note ? e.note.title : e.title), h('span.mono', { style: { fontSize: '11px', color: 'var(--sub)' } }, (app.config.site.basePath || '/notes/') + e.slug + '/'), h('span.badge' + cls, null, label))
  const photo = (im, off) =>
    h('div.photo' + (off ? '.off' : ''), { style: { backgroundImage: `url("${fileURL(im.path)}")` }, title: im.path }, h('span', null, im.note.title))

  const target =
    deploy.kind === 'cloudflare-pages'
      ? deploy.project
        ? `Cloudflare Pages のプロジェクト「${deploy.project}」に上げる`
        : 'Cloudflare Pages（プロジェクト名が、まだ設定に無い）'
      : deploy.kind === 'command'
        ? deploy.command
          ? `コマンド: ${deploy.command}`
          : 'コマンド（まだ設定に無い）'
        : deploy.folder
          ? `フォルダ「${deploy.folder}」に書き出す`
          : 'アプリの中の置き場に書き出す（外には出ない）'
  const canDeploy = (deploy.kind === 'cloudflare-pages' && deploy.project) || (deploy.kind === 'command' && deploy.command)

  const showPlan = () => {
    add(clear(content), 
      h(
        'div.nums',
        null,
        h('div', null, h('b', null, String(fresh.length)), h('span', null, '新しく出るノート')),
        h('div', null, h('b', null, String(changed.length)), h('span', null, '中身が変わるノート')),
        h('div', null, h('b', null, String(plan.removed.length)), h('span', null, '取り下げるノート')),
        h('div.off', null, h('b', null, String(same.length)), h('span', null, 'そのままのノート')),
      ),
      fresh.length + changed.length + plan.removed.length
        ? h('ul.plist', null, fresh.map((e) => noteRow(e, '新しく出る')), changed.map((e) => noteRow(e, '変わる')), plan.removed.map((e) => noteRow(e, '取り下げる', '.warn')))
        : h('p.note-small', null, plan.notes.length ? '前に公開したときから、変わったノートはありません。' : '公開の印を付けたノートが、まだありません。ノートの頭の「公開」を入にすると、ここに出ます。'),
      h('p.label', null, `出る写真 — ${plan.images.out.length} 枚（付帯情報を消して出す）`),
      plan.images.out.length ? h('div.photos', null, plan.images.out.map((im) => photo(im, false))) : h('p.note-small', null, '出る写真はありません。'),
      h('p.label', null, `出ない写真 — ${plan.images.withheld.length} 枚（公開するノートの中にあるが、外には出ない）`),
      plan.images.withheld.length ? h('div.photos', null, plan.images.withheld.map((im) => photo(im, true))) : h('p.note-small', null, '公開するノートの中に、出ない写真はありません。'),
      h('p.note-small', null, '公開の印が無いノートは、題名も中身も出ません。公開するノートから、非公開のノートへのリンクは、文字だけになります。'),
    )
    add(clear(footer), 
      h('span.grow', null, target),
      h('button.btn', { onclick: () => pop.close() }, 'やめる'),
      canDeploy ? h('button.btn', { onclick: () => go(false) }, '書き出すだけ') : null,
      h('button.btn.accent', { onclick: () => go(!!canDeploy), disabled: !plan.notes.length && !plan.removed.length }, canDeploy ? '公開する' : '書き出す'),
    )
  }

  const go = async (doDeploy) => {
    add(clear(footer), h('span.grow', null, '書き出している…'))
    const log = h('pre.log', null, '')
    const say = (line) => {
      log.textContent += line + '\n'
      log.scrollTop = log.scrollHeight
    }
    add(clear(content), log)
    try {
      const built = await buildSite({
        garden: app.garden,
        config: app.config,
        plan,
        readBinary: async (path) => fromBase64((await call('vault.readBinary', { path })).base64),
        convertImage: async (path) => {
          const r = await call('image.convert', { path })
          return { bytes: fromBase64(r.base64), ext: r.ext }
        },
      })
      say(`ノート ${plan.notes.length} 件、写真 ${built.manifest.images} 枚を書き出す`)
      for (const w of built.warnings) say(`出さなかった写真: ${w.path}（${w.note}）— ${w.message}`)
      await call('publish.begin')
      for (const file of built.files) {
        if (file.text != null) await call('publish.write', { path: file.path, text: file.text })
        else await call('publish.write', { path: file.path, base64: toBase64(file.bytes) })
      }
      const res = await call('publish.finish', { deploy: doDeploy })
      if (res.log) say(res.log.trimEnd())
      if (res.ok === false) throw new Error(res.message || '公開のコマンドが失敗した')
      if (doDeploy || !canDeploy) await call('garden.writeFile', { name: 'published.json', text: JSON.stringify(built.manifest, null, 2) + '\n' })
      say(doDeploy ? '公開した。' : `書き出した: ${res.outDir}`)
      add(clear(footer), 
        h('span.grow', null, doDeploy ? '公開が終わりました。' : '書き出しが終わりました。'),
        res.outDir ? h('button.btn', { onclick: () => call('app.reveal', { absolute: res.outDir }).catch(() => {}) }, '書き出した場所を見る') : null,
        h('button.btn.accent', { onclick: () => pop.close() }, '閉じる'),
      )
      toast(doDeploy ? '公開した' : '書き出した')
    } catch (e) {
      say('失敗: ' + (e.message ?? e))
      add(clear(footer), h('span.grow.propserror', null, 'うまくいきませんでした。外には、何も新しく出ていないことがあります。上の記録を見てください。'), h('button.btn', { onclick: showPlan }, '戻る'), h('button.btn.accent', { onclick: () => pop.close() }, '閉じる'))
    }
  }

  showPlan()
}

export { KIND_LABEL }
