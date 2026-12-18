// 公開の確認の画面。出るもの・出ないものを並べて見せ、押したときだけ書き出す。

import { h, add, clear, openPop, toast, icon, isComposingKey } from './dom.js'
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
  // 写真を切り替えると、出るものが変わる。そのたびに、数え直す
  let plan, fresh, changed, same
  const replan = () => {
    plan = planSite({ garden: app.garden, previous })
    const by = (state) => plan.notes.filter((e) => e.state === state)
    fresh = by('new')
    changed = by('changed')
    same = by('same')
  }
  replan()
  let stage = 'plan'

  const content = h('div.content')
  const footer = h('footer')
  // ⌘Enter: 確認の画面から、そのまま公開する（書き出す）
  const onKey = (e) => {
    if (isComposingKey(e) || stage !== 'plan') return
    // 矢印: まだ写真に居なければ、はじめの写真へ入る
    if (/^Arrow/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
      const a = document.activeElement
      const first = content.querySelector('[data-nav]')
      if (first && !(a && a.matches && a.matches('[data-nav]')) && !(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName))) {
        e.preventDefault()
        e.stopPropagation()
        first.focus()
      }
      return
    }
    if (e.key !== 'Enter' || !(e.metaKey || e.ctrlKey)) return
    e.preventDefault()
    e.stopPropagation()
    if (plan.notes.length || plan.removed.length) go(!!canDeploy)
  }
  document.addEventListener('keydown', onKey, true)
  const pop = openPop(
    [h('header', null, h('h1', null, '公開する前の確認'), h('button.iconbtn', { 'aria-label': '閉じる', onclick: () => pop.close() }, icon('close'))), content, footer],
    { cls: 'wide', onClose: () => document.removeEventListener('keydown', onKey, true) },
  )

  // ノートは札で並べる。札に指を置くと、出る場所（URL）が見える
  const chip = (e) => h('span.chip', { title: (app.config.site.basePath || '/notes/') + e.slug + '/' }, e.note ? e.note.title : e.title)
  const planRow = (cls, label, list, { chips = true } = {}) =>
    h(
      'div.planrow' + cls,
      null,
      h('span.what', null, h('span', null, label), h('b', null, String(list.length))),
      h('span.chips', null, !chips ? null : list.length ? list.map(chip) : h('span.none', null, 'なし')),
    )
  // 写真は、押す（Space・Enter）と、出す・出さないが切り替わる。矢印で、写真の間を動ける
  let busy = false
  const flip = async (im, off) => {
    if (busy) return
    busy = true
    try {
      await app.setImagePublic(im.note, im.src, off)
    } catch (e) {
      busy = false
      return toast('写真を切り替えられなかった: ' + (e.message ?? e), { error: true })
    }
    busy = false
    replan()
    showPlan()
    const id = im.note.path + '\n' + im.path
    const next = [...content.querySelectorAll('[data-nav]')].find((el) => el.dataset.nav === id)
    if (next) next.focus()
  }
  const photo = (im, off) =>
    h(
      'figure.photo' + (off ? '.off' : ''),
      {
        title: `${im.path}（押すと、${off ? '出す' : '出さない'}に切り替わる）`,
        tabindex: '0',
        role: 'switch',
        'aria-checked': String(!off),
        'aria-label': `${im.note.title} の写真 ${im.path.split('/').pop()}。いまは、${off ? '出ない' : '出る'}`,
        dataset: { nav: im.note.path + '\n' + im.path },
        onclick: () => flip(im, off),
        onkeydown: (e) => {
          if ((e.key !== ' ' && e.key !== 'Enter') || e.metaKey || e.ctrlKey || e.altKey || isComposingKey(e)) return
          e.preventDefault()
          flip(im, off)
        },
      },
      h('div.pic', { style: { backgroundImage: `url("${fileURL(im.path)}")` } }),
      h('figcaption', null, im.note.title),
    )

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
    stage = 'plan'
    add(clear(content),
      h('p.dest', null, h('span', null, '公開先'), h('span.mono', null, target)),
      h(
        'div.box',
        null,
        planRow('.is-new', '新しく出るノート', fresh),
        planRow('.is-changed', '変わるノート', changed),
        planRow('.is-removed', '取り下げるノート', plan.removed),
        planRow('.is-same', 'そのままのノート', same, { chips: false }),
      ),
      fresh.length + changed.length + plan.removed.length
        ? null
        : h('p.note-small', null, plan.notes.length ? '前に公開したときから、変わったノートはありません。' : '公開の印を付けたノートが、まだありません。ノートの頭の「公開」を入にすると、ここに出ます。'),
      h(
        'div.box.pubnav',
        null,
        h(
          'div.photorow.is-out',
          null,
          h('div.what', null, h('b', null, `出る ${plan.images.out.length} 枚`), h('span', null, 'サイトに載る（付帯情報を消して出す）')),
          h('div.photos', null, plan.images.out.length ? plan.images.out.map((im) => photo(im, false)) : h('span.none', null, '出る写真はありません。')),
        ),
        h(
          'div.photorow.is-withheld',
          null,
          h('div.what', null, h('b', null, `出ない ${plan.images.withheld.length} 枚`), h('span', null, '非公開のまま')),
          h('div.photos', null, plan.images.withheld.length ? plan.images.withheld.map((im) => photo(im, true)) : h('span.none', null, '公開するノートの中に、出ない写真はありません。')),
        ),
      ),
      plan.images.out.length + plan.images.withheld.length ? h('p.note-small', null, '写真を押すと、出す・出さないが切り替わります（ノートの頭の「公開する写真」を書き換えます）。キーでは、矢印で選んで Space。') : null,
      h('p.note-small', null, '公開の印が無いノートは、題名も中身も出ません。公開するノートから、非公開のノートへのリンクは、文字だけになります。'),
    )
    add(clear(footer),
      h('span.grow'),
      h('button.btn', { onclick: () => pop.close() }, 'やめる'),
      canDeploy ? h('button.btn', { onclick: () => go(false) }, '書き出すだけ') : null,
      h('button.btn.accent', { title: '⌘↩', onclick: () => go(!!canDeploy), disabled: !plan.notes.length && !plan.removed.length }, canDeploy ? '公開する' : '書き出す'),
    )
  }

  const go = async (doDeploy) => {
    stage = 'run'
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
