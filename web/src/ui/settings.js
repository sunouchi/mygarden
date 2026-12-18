// 設定と、キーの一覧。

import { h, add, clear, openPop, toast, icon } from './dom.js'
import { call, isNative } from '../bridge.js'
import { MENUS, COMMANDS, FIXED, Keymap, keyFromEvent, keyProblem, formatKey, formatKeys, commandById } from '../core/keys.js'

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)
const plain = (title) => title.replace(/…$/, '')
const menuTitle = (m) => (m.id === 'app' ? 'アプリ' : m.title)

/**
 * 設定の「キー」の欄。操作ごとに、いまのキーを並べる。
 * キーの所を押すと「キーを押す…」に変わり、次に押したキーを、その操作に割り当てる。
 * @param {Keymap} draft 下書き（「保存する」を押すまで、アプリには反映しない）
 */
function keySection(draft) {
  const box = h('div.keylist')
  /** いま、キーを待っている操作 */
  let rec = null
  /** 操作の下に出す知らせ: {id, text, ask?: {key}} */
  let note = null

  const stopRec = () => {
    if (!rec) return
    window.removeEventListener('keydown', rec.onKey, true)
    document.removeEventListener('mousedown', rec.onMouse, true)
    rec = null
  }
  const done = (id) => {
    stopRec()
    note = null
    render(id)
  }
  const record = (id) => {
    stopRec()
    note = null
    const onKey = (e) => {
      if (e.isComposing || e.keyCode === 229) return
      const key = keyFromEvent(e, isMac)
      if (!key) return
      // アプリを終えるキーは、止めない
      if (key === 'cmd+q') return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (key === 'escape') return done(id)
      if (key === 'backspace' || key === 'delete') {
        draft.set(id, [])
        return done(id)
      }
      const problem = keyProblem(key)
      if (problem) {
        note = { id, text: problem }
        return render(id)
      }
      const others = draft.conflicts(id, key)
      if (others.length) {
        stopRec()
        note = { id, text: `${formatKey(key)} は、「${others.map((o) => plain(commandById(o).title)).join('」「')}」で使っています。`, ask: { key } }
        return render(id, '.keymsg button')
      }
      draft.set(id, [key])
      done(id)
    }
    // ほかの所を押したら、待つのをやめる
    const onMouse = (e) => {
      if (!e.target.closest || !e.target.closest('.keycap.is-rec')) done(null)
    }
    rec = { id, onKey, onMouse }
    // 画面のほかの受け手（アプリのキー、重ねた窓の Esc）より先に受ける
    window.addEventListener('keydown', onKey, true)
    document.addEventListener('mousedown', onMouse, true)
    render(id)
  }

  const row = (c) => {
    const keys = draft.keysOf(c.id)
    const waiting = !!rec && rec.id === c.id
    const title = plain(c.title)
    const cap = h(
      'button.keycap' + (waiting ? '.is-rec' : '') + (keys.length ? '' : '.is-none'),
      {
        dataset: { key: c.id },
        'aria-label': `${title} のキーを変える。いまは、${keys.length ? formatKeys(keys) : 'なし'}`,
        onclick: () => (waiting ? done(c.id) : record(c.id)),
      },
      waiting ? 'キーを押す…' : keys.length ? formatKeys(keys) : 'なし',
    )
    const back = draft.isChanged(c.id)
      ? h(
          'button.linkbtn',
          {
            'aria-label': `${title} のキーを、初めに戻す`,
            onclick: () => {
              draft.reset(c.id)
              done(c.id)
            },
          },
          '戻す',
        )
      : h('span')
    const out = [h('div.keyrow' + (draft.isChanged(c.id) ? '.is-changed' : ''), null, h('span.name', null, title), cap, back)]
    if (note && note.id === c.id) {
      out.push(
        h(
          'div.keymsg',
          { role: 'alert' },
          h('span', null, note.text),
          note.ask
            ? [
                h(
                  'button.btn.small',
                  {
                    onclick: () => {
                      draft.take(c.id, note.ask.key)
                      done(c.id)
                    },
                  },
                  'こちらに付け替える',
                ),
                h('button.btn.small', { onclick: () => done(c.id) }, 'やめる'),
              ]
            : null,
        ),
      )
    } else if (waiting) {
      out.push(h('div.keymsg', null, h('span', null, '割り当てるキーを押します。esc でやめる、⌫ でキーを外す。')))
    }
    return out
  }

  /** @param {string|null} [focusId] 描き直したあとで居る操作 @param {string} [inner] その操作の行の中で、居る所 */
  function render(focusId, inner) {
    add(
      clear(box),
      MENUS.map((m) => {
        const list = COMMANDS.filter((c) => c.menu === m.id)
        return list.length ? [h('div.keygroup', null, menuTitle(m)), list.map(row)] : null
      }),
      h(
        'div.keyfoot',
        null,
        h(
          'button.btn.small',
          {
            onclick: () => {
              stopRec()
              note = null
              draft.resetAll()
              render(null)
              toast('キーを、初めの割り当てに戻した（「保存する」で反映）')
            },
          },
          'すべてを初めに戻す',
        ),
      ),
    )
    if (!focusId) return
    const cap = [...box.querySelectorAll('.keycap')].find((el) => el.dataset.key === focusId)
    const target = (inner && cap?.closest('.keyrow')?.nextElementSibling?.querySelector('button')) || cap
    if (target) target.focus({ preventScroll: true })
  }
  render(null)
  return { el: box, stop: stopRec }
}

const lines = (text) =>
  String(text)
    .split(/\n|,/)
    .map((x) => x.trim())
    .filter(Boolean)

export async function openSettings(app) {
  const prefs = await call('prefs.get').catch(() => ({}))
  const draft = app.keymap.clone()
  const keys = keySection(draft)
  const deploy = { kind: 'folder', project: '', command: '', folder: '', ...(prefs.deploy ?? {}) }
  const cfg = app.config
  const field = (value, attrs = {}) => h('input.field', { type: 'text', value: value ?? '', spellcheck: 'false', ...attrs })
  const f = {
    attachments: field(cfg.attachments, { 'aria-label': '写真をしまうフォルダ' }),
    exclude: h('textarea.field', { 'aria-label': '読まないフォルダ', spellcheck: 'false' }),
    title: field(cfg.site.title, { 'aria-label': 'サイトの題名' }),
    basePath: field(cfg.site.basePath, { 'aria-label': '置く場所', class: 'mono' }),
    url: field(cfg.site.url, { 'aria-label': 'サイトの URL', class: 'mono', placeholder: 'https://example.com' }),
    kind: h(
      'select.field',
      { 'aria-label': '公開のしかた' },
      h('option', { value: 'folder' }, 'フォルダに書き出すだけ'),
      h('option', { value: 'cloudflare-pages' }, 'Cloudflare Pages に上げる'),
      h('option', { value: 'command' }, '自分のコマンドを走らせる'),
    ),
    project: field(deploy.project, { 'aria-label': 'Pages のプロジェクト名', class: 'mono' }),
    folder: field(deploy.folder, { 'aria-label': '書き出す先のフォルダ', class: 'mono', placeholder: '（空なら、アプリの中の置き場）' }),
    command: field(deploy.command, { 'aria-label': 'コマンド', class: 'mono', placeholder: 'rsync -a {out}/ server:/var/www/' }),
    claudeDirs: h('textarea.field', { 'aria-label': 'Claude に読ませる、ほかのフォルダ', spellcheck: 'false', placeholder: '/Users/you/notes-archive' }),
    claudeModel: field(prefs.claudeModel, { 'aria-label': 'Claude のモデル', class: 'mono', placeholder: '（空なら、いつものモデル）' }),
  }
  f.exclude.value = (cfg.exclude ?? []).join('\n')
  f.claudeDirs.value = (prefs.claudeDirs ?? []).join('\n')
  f.kind.value = deploy.kind
  const rows = {
    project: [h('label', null, 'プロジェクト名'), f.project],
    folder: [h('label', null, '書き出す先'), f.folder],
    command: [h('label', null, 'コマンド'), f.command, h('p', null, '{out} が、書き出したフォルダの場所に置き換わります。')],
  }
  const showKind = () => {
    const k = f.kind.value
    for (const el of rows.project) el.hidden = k !== 'cloudflare-pages'
    for (const el of rows.folder) el.hidden = k !== 'folder'
    for (const el of rows.command) el.hidden = k !== 'command'
  }
  f.kind.addEventListener('change', showKind)
  showKind()

  const save = async () => {
    const before = JSON.stringify(cfg.exclude ?? [])
    cfg.attachments = f.attachments.value.trim() || 'images'
    cfg.exclude = lines(f.exclude.value)
    cfg.site = { ...cfg.site, title: f.title.value.trim() || 'ノート', basePath: f.basePath.value.trim() || '/notes/', url: f.url.value.trim() }
    try {
      await app.saveConfig()
      await call('prefs.set', {
        value: {
          ...prefs,
          deploy: { kind: f.kind.value, project: f.project.value.trim(), folder: f.folder.value.trim(), command: f.command.value.trim() },
          claudeDirs: lines(f.claudeDirs.value),
          claudeModel: f.claudeModel.value.trim(),
        },
      })
      await app.setKeymap(draft)
    } catch (e) {
      return toast('設定を保存できなかった: ' + e.message, { error: true })
    }
    pop.close()
    toast('設定を保存した')
    if (before !== JSON.stringify(cfg.exclude)) app.loadVault()
  }

  const pop = openPop(
    [
      h('header', null, h('h1', null, '設定'), h('button.iconbtn', { 'aria-label': '閉じる', onclick: () => pop.close() }, icon('close'))),
      h(
        'div.content',
        null,
        h(
          'div.form',
          null,
          h('h2', null, '保管庫'),
          h('label', null, '場所'),
          h('div.row', null, h('span.mono', { style: { fontSize: '12px', flex: '1', wordBreak: 'break-all' } }, app.vault ? app.vault.path : '（まだ選んでいない）'), h('button.btn.small', { onclick: () => app.run('openVault') }, '選び直す')),
          h('label', null, '写真をしまうフォルダ'),
          f.attachments,
          h('label', null, '読まないフォルダ'),
          f.exclude,
          h('p', null, '1 行に 1 つ。ここに書いたフォルダのノートは、一覧にも公開にも出ません。'),
          h('h2', null, '公開するサイト'),
          h('label', null, '題名'),
          f.title,
          h('label', null, '置く場所'),
          f.basePath,
          h('p', null, 'サイトの中の、ノートを置く場所です。例: /notes/'),
          h('label', null, 'サイトの URL'),
          f.url,
          h('h2', null, '公開のしかた（この Mac だけの設定）'),
          h('label', null, 'しかた'),
          f.kind,
          ...rows.project,
          ...rows.folder,
          ...rows.command,
          h('h2', null, 'Claude（この Mac だけの設定）'),
          h('label', null, 'ほかに読ませるフォルダ'),
          f.claudeDirs,
          h('p', null, '1 行に 1 つ。Claude は、保管庫と、ここに書いたフォルダを読めます。書き換えはしません。'),
          h('label', null, 'モデル'),
          f.claudeModel,
          h('h2', null, 'キー（この Mac だけの設定）'),
          h('p.wide', null, 'キーの所を押してから、新しいキーを押すと、割り当て直せます。⌘ か ⌃ と一緒に押すキーにします。変えたキーは、メニューと、キーの一覧（⌘/）にも反映されます。'),
          keys.el,
        ),
        isNative ? null : h('p.note-small', null, 'いまは開発用の画面です。この Mac だけの設定は、サーバーを止めると消えます。'),
      ),
      h('footer', null, h('span.grow', null, '保管庫の設定は、保管庫の中の .mygarden/config.json に入ります。'), h('button.btn', { onclick: () => pop.close() }, 'やめる'), h('button.btn.accent', { onclick: save }, '保存する')),
    ],
    { cls: 'wide', onClose: () => keys.stop() },
  )
}

/** キーの一覧。操作のキーは、いまの割り当てから作る */
export function openHelp(app) {
  const keymap = app && app.keymap ? app.keymap : new Keymap()
  const head = (name) => h('tr', null, h('th', { colspan: '2' }, name))
  const line = (name, key) => h('tr', null, h('td', null, name), h('td', null, key))
  const rows = []
  for (const m of MENUS) {
    const list = COMMANDS.filter((c) => c.menu === m.id && keymap.keysOf(c.id).length)
    if (!list.length) continue
    rows.push(head(menuTitle(m)), ...list.map((c) => line(plain(c.title), keymap.label(c.id))))
  }
  for (const g of FIXED) rows.push(head(g.title), ...g.rows.map(([name, key]) => line(name, key)))
  const pop = openPop([
    h('header', null, h('h1', null, 'キーの一覧'), h('button.iconbtn', { 'aria-label': '閉じる', onclick: () => pop.close() }, icon('close'))),
    h('div.content', null, h('table.keys', null, rows), h('p.note-small', null, `キーは、設定（${keymap.short('settings') || '設定の画面'}）の「キー」で変えられます。`)),
  ])
}
