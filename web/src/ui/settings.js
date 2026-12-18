// 設定と、キーの一覧。

import { h, openPop, toast, icon } from './dom.js'
import { call, isNative } from '../bridge.js'

const lines = (text) =>
  String(text)
    .split(/\n|,/)
    .map((x) => x.trim())
    .filter(Boolean)

export async function openSettings(app) {
  const prefs = await call('prefs.get').catch(() => ({}))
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
        ),
        isNative ? null : h('p.note-small', null, 'いまは開発用の画面です。この Mac だけの設定は、サーバーを止めると消えます。'),
      ),
      h('footer', null, h('span.grow', null, '保管庫の設定は、保管庫の中の .mygarden/config.json に入ります。'), h('button.btn', { onclick: () => pop.close() }, 'やめる'), h('button.btn.accent', { onclick: save }, '保存する')),
    ],
    { cls: 'wide' },
  )
}

const KEYS = [
  ['行き来', null],
  ['ノートを開く・探す・作る', '⌘K ／ ⌘O'],
  ['新しいノート', '⌘N'],
  ['ホーム', '⌘⇧H'],
  ['戻る・進む', '⌘[ ／ ⌘]'],
  ['一覧を出す・しまう', '⌘⇧L'],
  ['操作の一覧', '⌘P'],
  ['見る', null],
  ['つながりの図', '⌘⇧G'],
  ['右ペイン: Claude', '⌘J'],
  ['右ペイン: ブラウザ', '⌘⇧B'],
  ['公開する（確認の画面）', '⌘⇧U'],
  ['設定', '⌘,'],
  ['このキーの一覧', '⌘/'],
  ['書く', null],
  ['見出し', '# と空白'],
  ['箇条書き', '- と空白'],
  ['やること', '- [ ] と空白'],
  ['字下げ・字下げを戻す', 'Tab ／ ⇧Tab'],
  ['項目を、子の項目ごと動かす', '⌥↑ ／ ⌥↓'],
  ['ノートへのリンク（候補が出る）', '[[ ／ 「「'],
  ['カーソルの所のリンクを開く', '⌘Enter'],
  ['カーソルのある行でも、リンクを開く', '⌘クリック'],
  ['太字・斜体', '⌘B ／ ⌘I'],
  ['本文の中を探す', '⌘F'],
  ['リンクを、いつものブラウザで開く', '⌥クリック'],
]

export function openHelp() {
  const pop = openPop([
    h('header', null, h('h1', null, 'キーの一覧'), h('button.iconbtn', { 'aria-label': '閉じる', onclick: () => pop.close() }, icon('close'))),
    h(
      'div.content',
      null,
      h(
        'table.keys',
        null,
        KEYS.map(([name, key]) => (key == null ? h('tr', null, h('th', { colspan: '2' }, name)) : h('tr', null, h('td', null, name), h('td', null, key)))),
      ),
    ),
  ])
}
