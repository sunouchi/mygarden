// 画面の全体をまとめる。保管庫を読み、ノートを開き、書いたものを保存する。

import { call, on, fileURL, isNative } from './bridge.js'
import { Garden } from './core/garden.js'
import { splitNote, joinNote, readProps, setProps, asList } from './core/frontmatter.js'
import { titleKey, safeTitle, formatDateTime, dirName } from './core/text.js'
import { scanBody } from './core/links.js'
import { h, add, clear, icon, toast, openPop, closePop, confirmPop } from './ui/dom.js'
import { NoteView } from './ui/note.js'
import { renderHome } from './ui/home.js'
import { openPalette } from './ui/palette.js'
import { renderSidebar } from './ui/sidebar.js'
import { openGraph } from './ui/graph.js'
import { openPublish } from './ui/publish.js'
import { openSettings, openHelp } from './ui/settings.js'

export const DEFAULT_CONFIG = {
  version: 1,
  pinned: [],
  exclude: [],
  attachments: 'images',
  site: { title: 'ノート', basePath: '/notes/', url: '', language: 'ja' },
}

const isMac = /Mac|iPhone|iPad/.test(navigator.platform)

class App {
  constructor() {
    this.garden = new Garden()
    this.config = structuredClone(DEFAULT_CONFIG)
    this.vault = null
    /** いま開いているノート */
    this.current = null
    this.noteView = null
    this.where = null
    this.backStack = []
    this.fwdStack = []
    this.recent = []
    this.saveTimer = 0
    this.sidebarOpen = localStorage.getItem('mygarden.sidebar') === '1'
    this.homeSort = localStorage.getItem('mygarden.sort') || 'updated'
    this.loading = null
  }

  // ---- はじめに ----

  async init() {
    document.documentElement.classList.toggle('is-native', isNative)
    this.buildChrome()
    document.addEventListener('keydown', (e) => this.onKey(e), true)
    on('vault.changed', (ev) => this.onVaultChanged(ev))
    on('menu', (ev) => this.run(ev.command))
    on('openNote', (ev) => this.openTitle(ev.title))
    on('vault.opened', () => this.loadVault())
    window.addEventListener('pagehide', () => this.save())
    window.addEventListener('blur', () => this.save())
    await this.loadVault()
  }

  buildChrome() {
    this.el = {
      sidebarBtn: h('button.iconbtn', { 'aria-label': '一覧を出す・しまう', title: '一覧（⌘⇧L）', onclick: () => this.run('sidebar') }, icon('sidebar')),
      backBtn: h('button.iconbtn', { 'aria-label': '戻る', title: '戻る（⌘[）', onclick: () => this.run('back') }, icon('back')),
      fwdBtn: h('button.iconbtn', { 'aria-label': '進む', title: '進む（⌘]）', onclick: () => this.run('forward') }, icon('forward')),
      homeBtn: h('button.iconbtn', { 'aria-label': 'ホーム', title: 'ホーム（⌘⇧H）', onclick: () => this.run('home') }, icon('home')),
      saveState: h('span.savestate', { role: 'status' }),
      graphBtn: h('button.iconbtn', { 'aria-label': 'つながりの図', title: 'つながりの図（⌘⇧G）', onclick: () => this.run('graph') }, icon('graph')),
      paneBtn: h('button.iconbtn', { 'aria-label': '右ペインを出す・しまう', title: 'Claude（⌘J）', onclick: () => this.run('pane') }, icon('pane')),
      sidebar: h('aside.sidebar', { 'aria-label': 'ノートの一覧', hidden: !this.sidebarOpen }),
      view: h('div.scroll'),
      devpane: h('aside.devpane', { hidden: true }),
    }
    const top = h(
      'header.topbar',
      null,
      this.el.sidebarBtn,
      h('div.nav', null, this.el.backBtn, this.el.fwdBtn),
      this.el.homeBtn,
      h('div.mid'),
      this.el.saveState,
      h('button.iconbtn', { 'aria-label': '新しいノート', title: '新しいノート（⌘N）', onclick: () => this.run('new') }, icon('plus')),
      h('button.searchpill', { title: 'ノートを開く・作る（⌘K）', onclick: () => this.run('switcher') }, icon('search'), h('span', null, 'ノートを開く・作る'), h('kbd', null, '⌘K')),
      this.el.graphBtn,
      h('button.btn', { title: '公開する（⌘⇧U）', onclick: () => this.run('publish') }, '公開する'),
      this.el.paneBtn,
    )
    if (isNative) {
      // Mac のアプリでは、上の帯の空いた所をつかんで窓を動かす。2 回押すと、窓を広げる・戻す
      const free = (e) => e.button === 0 && !e.target.closest('button, input, textarea, select, a, [contenteditable]')
      top.addEventListener('mousedown', (e) => {
        if (free(e) && e.detail === 1) call('window.drag').catch(() => {})
      })
      top.addEventListener('dblclick', (e) => {
        if (free(e)) call('window.zoom').catch(() => {})
      })
    }
    const root = document.getElementById('app')
    add(clear(root), top, h('div.body', null, this.el.sidebar, h('main.stage', null, this.el.view), this.el.devpane))
  }

  // ---- 保管庫 ----

  async loadVault() {
    if (this.loading) return this.loading
    this.loading = this._loadVault().finally(() => (this.loading = null))
    return this.loading
  }

  async _loadVault() {
    await this.save()
    let info
    try {
      info = await call('vault.info')
    } catch (e) {
      info = { path: null, error: e.message }
    }
    if (!info || !info.path) {
      this.vault = null
      this.showWelcome(info && info.error)
      return
    }
    this.vault = info
    this.recent = this.loadRecent()
    const cfg = await call('garden.readFile', { name: 'config.json' }).catch(() => ({ text: null }))
    this.config = mergeConfig(cfg.text)
    const { files } = await call('vault.list')
    const kept = files.filter((f) => !this.isExcluded(f.path))
    const notes = kept.filter((f) => /\.md$/i.test(f.path))
    const garden = new Garden()
    garden.setFiles(kept.filter((f) => !/\.md$/i.test(f.path)).map((f) => f.path))
    const { files: texts } = await call('vault.readMany', { paths: notes.map((f) => f.path) })
    for (const f of texts) garden.setNote(f.path, f.text, { mtime: f.mtime, ctime: f.ctime, size: f.size })
    this.garden = garden
    document.title = info.name
    const keep = this.where && this.where.kind === 'note' && garden.get(this.where.path) ? this.where.path : null
    this.current = null
    if (keep) await this.openNote(keep, { push: false })
    else await this.openHome({ push: false })
    this.backStack = this.backStack.filter((w) => w.kind === 'home' || garden.get(w.path))
    this.fwdStack = []
    this.refreshChrome()
  }

  isExcluded(path) {
    return (this.config.exclude ?? []).some((dir) => {
      const d = String(dir).replace(/^\/+|\/+$/g, '')
      return d && (path === d || path.startsWith(d + '/'))
    })
  }

  showWelcome(error) {
    this.where = null
    this.destroyNoteView()
    add(clear(this.el.view), 
      h(
        'div.welcome',
        null,
        h('div.appmark', null, icon('garden')),
        h('h1', null, 'mygarden'),
        h('p', null, 'ノートを入れたフォルダ（保管庫）を選ぶと、そこにある Markdown のノートを開いて書けます。Obsidian の保管庫も、そのまま開けます。'),
        error ? h('p.propserror', null, error) : null,
        h(
          'div.row',
          null,
          h('button.btn.accent', { onclick: () => this.run('openVault') }, '保管庫を選ぶ'),
          h('button.btn', { onclick: () => this.run('openSample') }, '試しの保管庫で触ってみる'),
        ),
      ),
    )
    this.refreshChrome()
  }

  async saveConfig() {
    await call('garden.writeFile', { name: 'config.json', text: JSON.stringify(this.config, null, 2) + '\n' })
  }

  loadRecent() {
    try {
      return JSON.parse(localStorage.getItem('mygarden.recent.' + this.vault.path) || '[]')
    } catch {
      return []
    }
  }

  pushRecent(path) {
    this.recent = [path, ...this.recent.filter((p) => p !== path)].slice(0, 30)
    localStorage.setItem('mygarden.recent.' + this.vault.path, JSON.stringify(this.recent))
  }

  // ---- 行き来 ----

  navigate(where, push) {
    if (push && this.where) {
      this.backStack.push(this.where)
      if (this.backStack.length > 100) this.backStack.shift()
      this.fwdStack = []
    }
    this.where = where
  }

  async openHome({ push = true } = {}) {
    if (!this.vault) return
    await this.save()
    this.destroyNoteView()
    this.current = null
    this.navigate({ kind: 'home' }, push)
    renderHome(this, this.el.view)
    this.el.view.scrollTop = 0
    this.afterNavigate()
  }

  async openNote(path, { push = true, focus = false } = {}) {
    const note = this.garden.get(path)
    if (!note) return toast('ノートが見つからない: ' + path, { error: true })
    if (this.current && this.current.path === path && !this.current.draft) return
    await this.save()
    this.current = {
      path,
      title: note.title,
      draft: false,
      yamlText: note.yamlText,
      gap: note.gap,
      body: note.body,
      mtime: note.mtime,
      ctime: note.ctime,
      dirty: false,
      saving: false,
      conflict: false,
    }
    this.navigate({ kind: 'note', path }, push)
    this.pushRecent(path)
    this.showNote(focus)
  }

  /** 題名で開く。無ければ、その題名の下書きを開く（書きはじめたら、ファイルができる） */
  async openTitle(title) {
    const note = this.garden.byTitle(title)
    if (note) return this.openNote(note.path)
    return this.openDraft(title)
  }

  async openDraft(title, { focusTitle = false } = {}) {
    const t = safeTitle(title)
    if (!t) return
    const path = t + '.md'
    if (this.garden.get(path)) return this.openNote(path)
    await this.save()
    const now = formatDateTime()
    this.current = {
      path,
      title: t,
      draft: true,
      yamlText: `publish: false\nstatus:\ntype:\ntags: []\nname:\ncreated_at: ${now}\nupdated_at: ${now}`,
      gap: '',
      body: '',
      mtime: 0,
      ctime: Date.now(),
      dirty: false,
      saving: false,
      conflict: false,
    }
    this.navigate({ kind: 'note', path, draft: true }, true)
    this.showNote(!focusTitle)
    if (focusTitle) this.noteView.focusTitle()
  }

  async newNote() {
    if (!this.vault) return
    let title = '無題'
    for (let i = 2; this.garden.exists(title); i++) title = '無題 ' + i
    await this.openDraft(title, { focusTitle: true })
  }

  showNote(focus) {
    this.destroyNoteView()
    this.noteView = new NoteView(this, this.el.view)
    this.el.view.scrollTop = 0
    if (focus) this.noteView.focusBody()
    this.afterNavigate()
  }

  destroyNoteView() {
    if (this.noteView) this.noteView.destroy()
    this.noteView = null
  }

  afterNavigate() {
    this.refreshChrome()
    const c = this.current
    call('pane.context', c ? { title: c.title, path: c.draft ? null : c.path } : { title: null, path: null }).catch(() => {})
  }

  refreshChrome() {
    const has = !!this.vault
    this.el.backBtn.disabled = !this.backStack.length
    this.el.fwdBtn.disabled = !this.fwdStack.length
    this.el.homeBtn.disabled = !has || (this.where && this.where.kind === 'home')
    this.el.graphBtn.disabled = !has
    this.el.sidebarBtn.classList.toggle('is-on', this.sidebarOpen)
    this.el.sidebar.hidden = !this.sidebarOpen || !has
    if (has && this.sidebarOpen) renderSidebar(this, this.el.sidebar)
    this.setSaveState('')
  }

  async go(dir) {
    const from = dir < 0 ? this.backStack : this.fwdStack
    const to = dir < 0 ? this.fwdStack : this.backStack
    let target = from.pop()
    while (target && target.kind === 'note' && !this.garden.get(target.path)) target = from.pop()
    if (!target) return this.refreshChrome()
    if (this.where) to.push(this.where)
    if (target.kind === 'home') await this.openHome({ push: false })
    else await this.openNote(target.path, { push: false })
    this.refreshChrome()
  }

  // ---- 保存 ----

  setSaveState(text) {
    this.el.saveState.textContent = text
  }

  markDirty() {
    const c = this.current
    if (!c) return
    c.dirty = true
    this.setSaveState('書いている…')
    clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.save(), 700)
  }

  async save() {
    const c = this.current
    clearTimeout(this.saveTimer)
    if (!c || !c.dirty || c.saving || c.conflict) return
    if (this.noteView && this.noteView.isComposing()) {
      this.saveTimer = setTimeout(() => this.save(), 500)
      return
    }
    c.saving = true
    c.dirty = false
    let yamlText = c.yamlText
    try {
      if (yamlText != null && 'updated_at' in readProps(yamlText).props) yamlText = setProps(yamlText, { updated_at: formatDateTime() })
    } catch {}
    const text = joinNote({ yamlText, gap: c.gap, body: c.body })
    try {
      let res
      if (c.draft) {
        res = await call('vault.create', { path: c.path, text })
        c.draft = false
        if (this.where && this.where.path === c.path) delete this.where.draft
        this.pushRecent(c.path)
      } else {
        res = await call('vault.write', { path: c.path, text, baseMtime: c.mtime })
      }
      const created = !this.garden.get(c.path)
      c.mtime = res.mtime
      c.yamlText = yamlText
      this.garden.setNote(c.path, text, { mtime: res.mtime, ctime: c.ctime || res.mtime, size: text.length })
      if (this.current === c) {
        this.setSaveState(c.dirty ? '書いている…' : '保存した')
        this.noteView?.afterSave(created)
        if (this.sidebarOpen) renderSidebar(this, this.el.sidebar)
      }
    } catch (e) {
      c.dirty = true
      if (e.code === 'conflict') {
        c.conflict = true
        this.noteView?.showConflict()
      } else {
        this.setSaveState('保存できない')
        toast('保存できなかった: ' + e.message, { error: true })
      }
    } finally {
      c.saving = false
    }
    if (this.current === c && c.dirty && !c.conflict) this.markDirty()
  }

  /** ほかの場所で書き換えられたとき: ディスクの内容を読み込む */
  async reloadCurrentFromDisk() {
    const c = this.current
    if (!c) return
    const f = await call('vault.read', { path: c.path })
    const s = splitNote(f.text)
    Object.assign(c, { yamlText: s.yamlText, gap: s.gap, body: s.body, mtime: f.mtime, dirty: false, conflict: false })
    this.garden.setNote(c.path, f.text, { mtime: f.mtime, ctime: f.ctime, size: f.size })
    this.noteView?.reload()
    this.setSaveState('')
  }

  /** ほかの場所で書き換えられたとき: いまの内容で上書きする */
  async overwriteDisk() {
    const c = this.current
    if (!c) return
    const f = await call('vault.read', { path: c.path }).catch(() => null)
    c.mtime = f ? f.mtime : 0
    c.conflict = false
    c.dirty = true
    this.noteView?.hideConflict()
    await this.save()
  }

  async onVaultChanged(ev) {
    if (!this.vault) return
    if (ev.full || !ev.changes || ev.changes.length > 200) return this.loadVault()
    let touched = false
    for (const ch of ev.changes) {
      const path = ch.path
      if (!path || this.isExcluded(path)) continue
      if (!/\.md$/i.test(path)) {
        if (ch.exists) this.garden.addFile(path)
        else this.garden.removeFile(path)
        touched = true
        continue
      }
      const c = this.current
      const isCurrent = c && c.path === path
      if (!ch.exists) {
        if (isCurrent && !c.draft) {
          // 開いているノートが消えた: 書いたものは残し、次の保存で作り直す
          c.draft = true
          c.dirty = true
          c.mtime = 0
        }
        this.garden.removeNote(path)
        touched = true
        continue
      }
      if (isCurrent && (c.saving || Math.abs((ch.mtime ?? 0) - c.mtime) < 2)) continue
      const known = this.garden.get(path)
      if (!isCurrent && known && ch.mtime != null && Math.abs(ch.mtime - known.mtime) < 2) continue
      let f
      try {
        f = await call('vault.read', { path })
      } catch {
        continue
      }
      if (isCurrent) {
        if (Math.abs(f.mtime - c.mtime) < 2) continue
        if (joinNote(c) === f.text) {
          c.mtime = f.mtime
          continue
        }
        if (c.dirty) {
          c.conflict = true
          this.noteView?.showConflict()
          continue
        }
        const s = splitNote(f.text)
        Object.assign(c, { yamlText: s.yamlText, gap: s.gap, body: s.body, mtime: f.mtime })
        this.garden.setNote(path, f.text, { mtime: f.mtime, ctime: f.ctime, size: f.size })
        this.noteView?.reload()
      } else {
        this.garden.setNote(path, f.text, { mtime: f.mtime, ctime: f.ctime, size: f.size })
      }
      touched = true
    }
    if (!touched) return
    if (this.where && this.where.kind === 'home') renderHome(this, this.el.view)
    else this.noteView?.afterSave(true)
    if (this.sidebarOpen) renderSidebar(this, this.el.sidebar)
  }

  // ---- メタ情報 ----

  currentProps() {
    const c = this.current
    if (!c) return { props: {}, error: null }
    return readProps(c.yamlText)
  }

  /** メタ情報の項目を書き換える（undefined は、その項目を消す） */
  setProps(changes) {
    const c = this.current
    if (!c) return false
    try {
      const next = setProps(c.yamlText, changes)
      if (next === c.yamlText) return true
      c.yamlText = next
    } catch (e) {
      toast(e.message, { error: true })
      return false
    }
    this.markDirty()
    return true
  }

  publicImages() {
    return new Set(asList(this.currentProps().props.public_images))
  }

  imageInfo(src) {
    const c = this.current
    if (!c) return { url: null, isPublic: false, canPublish: false }
    const resolved = this.garden.resolveImage({ path: c.path }, src)
    if (!resolved) return { url: null, isPublic: false, canPublish: false }
    const set = this.publicImages()
    return { url: fileURL(resolved), isPublic: set.has(src) || set.has(resolved), canPublish: true, path: resolved }
  }

  /** 本文にある写真（保管庫にあるものだけ。重なりなし） */
  currentImages() {
    const c = this.current
    if (!c) return []
    const seen = new Set()
    const out = []
    for (const it of scanBody(c.body)) {
      if (it.type !== 'image' || seen.has(it.src)) continue
      seen.add(it.src)
      const info = this.imageInfo(it.src)
      if (info.url) out.push({ src: it.src, ...info })
    }
    return out
  }

  togglePublicImage(src) {
    const c = this.current
    if (!c) return
    const resolved = this.garden.resolveImage({ path: c.path }, src)
    const list = asList(this.currentProps().props.public_images)
    const on = list.includes(src) || (resolved && list.includes(resolved))
    const next = on ? list.filter((x) => x !== src && x !== resolved) : [...list, src]
    if (this.setProps({ public_images: next.length ? next : undefined })) this.noteView?.metaChanged()
  }

  setAllImagesPublic(on) {
    const srcs = this.currentImages().map((i) => i.src)
    if (this.setProps({ public_images: on && srcs.length ? srcs : undefined })) this.noteView?.metaChanged()
  }

  /** 貼った・落とした写真を、保管庫にしまう。本文に書くパスを返す */
  async saveImages(files) {
    const c = this.current
    if (!c) return []
    const dir = String(this.config.attachments || 'images').replace(/^\/+|\/+$/g, '')
    const stamp = formatDateTime().replace(/[-: ]/g, '').replace(/^(\d{8})(\d{4})$/, '$1-$2') + String(new Date().getSeconds()).padStart(2, '0')
    const out = []
    let i = 0
    for (const file of files) {
      const ext = (/\.([a-z0-9]{2,5})$/i.exec(file.name || '')?.[1] || (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg')).toLowerCase()
      let path
      do {
        path = `${dir ? dir + '/' : ''}${stamp}${i ? '-' + i : ''}.${ext}`
        i++
      } while (this.garden.files.has(path))
      try {
        const base64 = await toBase64(file)
        await call('vault.writeBinary', { path, base64 })
        this.garden.addFile(path)
        out.push(path)
      } catch (e) {
        toast('写真をしまえなかった: ' + e.message, { error: true })
      }
    }
    if (out.length) toast(`写真 ${out.length} 枚を入れた（非公開）`)
    return out
  }

  // ---- 題名・ピン留め・ごみ箱 ----

  async renameCurrent(raw) {
    const c = this.current
    if (!c) return false
    const title = safeTitle(raw)
    if (!title || title === c.title) return false
    const dir = dirName(c.path)
    const to = (dir ? dir + '/' : '') + title + '.md'
    const clash = this.garden.byTitle(title)
    if (this.garden.get(to) || (clash && clash.path !== c.path && titleKey(title) !== titleKey(c.title))) {
      toast(`「${title}」という題名のノートは、もうある`, { error: true })
      return false
    }
    const oldTitle = c.title
    const from = c.path
    if (c.draft) {
      Object.assign(c, { path: to, title })
      this.where = { kind: 'note', path: to, draft: true }
      return true
    }
    await this.save()
    try {
      const plan = this.garden.renamePlan(from, title)
      await call('vault.rename', { from, to })
      const moved = this.garden.get(from)
      this.garden.removeNote(from)
      this.garden.setNote(to, moved.text, { mtime: moved.mtime, ctime: moved.ctime, size: moved.size })
      for (const ch of plan.changes) {
        const res = await call('vault.write', { path: ch.path, text: ch.text })
        const prev = this.garden.get(ch.path)
        this.garden.setNote(ch.path, ch.text, { mtime: res.mtime, ctime: prev ? prev.ctime : res.mtime, size: ch.text.length })
      }
      const now = this.garden.get(to)
      Object.assign(c, { path: to, title, yamlText: now.yamlText, gap: now.gap, body: now.body, mtime: now.mtime })
      const fix = (w) => (w.kind === 'note' && w.path === from ? { ...w, path: to } : w)
      this.where = fix(this.where)
      this.backStack = this.backStack.map(fix)
      this.fwdStack = this.fwdStack.map(fix)
      this.recent = this.recent.map((p) => (p === from ? to : p))
      localStorage.setItem('mygarden.recent.' + this.vault.path, JSON.stringify(this.recent))
      const pins = this.config.pinned ?? []
      const pi = pins.findIndex((p) => titleKey(p) === titleKey(oldTitle))
      if (pi >= 0) {
        pins[pi] = title
        await this.saveConfig()
      }
      this.noteView?.reload()
      this.afterNavigate()
      if (plan.changes.length) toast(`題名を変え、${plan.changes.length} 件のノートのリンクを直した`)
      return true
    } catch (e) {
      toast('題名を変えられなかった: ' + e.message, { error: true })
      return false
    }
  }

  isPinned(title) {
    return (this.config.pinned ?? []).some((p) => titleKey(p) === titleKey(title))
  }

  async togglePin() {
    const c = this.current
    if (!c) return
    const pins = this.config.pinned ?? (this.config.pinned = [])
    const i = pins.findIndex((p) => titleKey(p) === titleKey(c.title))
    if (i >= 0) pins.splice(i, 1)
    else pins.push(c.title)
    await this.saveConfig()
    this.noteView?.metaChanged()
    if (this.sidebarOpen) renderSidebar(this, this.el.sidebar)
  }

  async trashCurrent() {
    const c = this.current
    if (!c) return
    if (c.draft) return this.openHome({ push: false })
    const ok = await confirmPop({ title: 'ごみ箱へ入れる', text: `「${c.title}」をごみ箱へ入れます。ほかのノートからのリンクは、まだ無いノートへのリンクになります。`, ok: 'ごみ箱へ入れる', danger: true })
    if (!ok) return
    c.dirty = false
    try {
      await call('vault.trash', { path: c.path })
    } catch (e) {
      return toast('ごみ箱へ入れられなかった: ' + e.message, { error: true })
    }
    this.garden.removeNote(c.path)
    this.recent = this.recent.filter((p) => p !== c.path)
    this.current = null
    this.where = null
    await this.openHome({ push: false })
    toast('ごみ箱へ入れた')
  }

  // ---- 外へ ----

  openURL(url, event) {
    const external = event && (event.altKey || event.shiftKey)
    // 開発用の画面には右ペインのブラウザが無いので、別のタブで開く
    if (!isNative) return void window.open(url, '_blank', 'noopener')
    call(external ? 'app.openExternal' : 'app.openURL', { url }).catch((e) => toast(e.message, { error: true }))
  }

  async openTag(tag) {
    const note = this.garden.byTitle(tag)
    if (note) return this.openNote(note.path)
    openPalette(this, '#' + tag)
  }

  togglePane(tab) {
    if (isNative) return call('pane.show', { tab, toggle: true }).catch(() => {})
    const pane = this.el.devpane
    if (!pane.firstChild) add(pane, h('iframe', { src: './claude.html', title: 'Claude' }))
    pane.hidden = tab === 'browser' ? false : !pane.hidden
    if (tab === 'browser') toast('ブラウザの右ペインは、Mac のアプリで動く')
    this.afterNavigate()
  }

  // ---- 操作 ----

  async run(name) {
    const need = (fn) => (this.vault ? fn() : undefined)
    switch (name) {
      case 'switcher':
      case 'search':
        return need(() => openPalette(this, ''))
      case 'palette':
        return openPalette(this, '>')
      case 'new':
        return need(() => this.newNote())
      case 'home':
        return need(() => this.openHome())
      case 'sidebar':
        this.sidebarOpen = !this.sidebarOpen
        localStorage.setItem('mygarden.sidebar', this.sidebarOpen ? '1' : '0')
        return this.refreshChrome()
      case 'pane':
        return this.togglePane('claude')
      case 'browser':
        return this.togglePane('browser')
      case 'graph':
        return need(() => openGraph(this))
      case 'back':
        return this.go(-1)
      case 'forward':
        return this.go(1)
      case 'publish':
        return need(async () => {
          await this.save()
          openPublish(this)
        })
      case 'help':
        return openHelp(this)
      case 'settings':
        return openSettings(this)
      case 'pin':
        return this.togglePin()
      case 'trash':
        return this.trashCurrent()
      case 'togglePublish': {
        if (!this.current) return
        const on = !!this.currentProps().props.publish
        if (this.setProps({ publish: !on })) this.noteView?.metaChanged()
        return
      }
      case 'reload':
        return this.loadVault()
      case 'reveal':
        return call('app.reveal', { path: this.current && !this.current.draft ? this.current.path : '' }).catch(() => {})
      case 'openVault':
        await this.save()
        return call('app.pickVault')
          .then((r) => r && r.path && this.resetAndLoad())
          .catch((e) => toast(e.message, { error: true }))
      case 'openSample':
        return call('app.openSample')
          .then(() => this.resetAndLoad())
          .catch((e) => toast(e.message, { error: true }))
      case 'focusBody':
        return this.noteView?.focusBody()
    }
  }

  async resetAndLoad() {
    this.where = null
    this.current = null
    this.backStack = []
    this.fwdStack = []
    closePop()
    await this.loadVault()
  }

  commands() {
    const c = this.current
    const list = [
      { name: 'ホームへ', key: '⌘⇧H', run: 'home' },
      { name: '新しいノート', key: '⌘N', run: 'new' },
      { name: 'ノートを開く・探す', key: '⌘K', run: 'switcher' },
      { name: '一覧を出す・しまう', key: '⌘⇧L', run: 'sidebar' },
      { name: '右ペイン: Claude', key: '⌘J', run: 'pane' },
      { name: '右ペイン: ブラウザ', key: '⌘⇧B', run: 'browser' },
      { name: 'つながりの図', key: '⌘⇧G', run: 'graph' },
      { name: '公開する（確認の画面へ）', key: '⌘⇧U', run: 'publish' },
      { name: '設定', key: '⌘,', run: 'settings' },
      { name: 'キーの一覧', key: '⌘/', run: 'help' },
      { name: '保管庫を選ぶ', key: '⌘⇧O', run: 'openVault' },
      { name: '保管庫を読み直す', key: '', run: 'reload' },
    ]
    if (c) {
      const on = !!this.currentProps().props.publish
      list.unshift(
        { name: on ? 'このノートを非公開にする' : 'このノートを公開にする', key: '', run: 'togglePublish' },
        { name: this.isPinned(c.title) ? 'ピン留めを外す' : 'ピン留めする', key: '', run: 'pin' },
        { name: 'このノートを Finder で見せる', key: '', run: 'reveal' },
        { name: 'このノートをごみ箱へ入れる', key: '', run: 'trash' },
      )
    }
    return list
  }

  onKey(e) {
    const mod = isMac ? e.metaKey && !e.ctrlKey : e.ctrlKey
    if (!mod || e.altKey) return
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key
    const s = e.shiftKey
    let cmd = null
    if (!s) cmd = { k: 'switcher', o: 'switcher', n: 'new', j: 'pane', '[': 'back', ']': 'forward', p: 'palette', '/': 'help', ',': 'settings' }[k]
    else cmd = { h: 'home', l: 'sidebar', b: 'browser', g: 'graph', f: 'search', u: 'publish', o: 'openVault' }[k]
    if (!cmd) return
    e.preventDefault()
    e.stopPropagation()
    if (openPop.current && cmd !== 'switcher' && cmd !== 'palette' && cmd !== 'search') closePop()
    this.run(cmd)
  }
}

function mergeConfig(text) {
  const base = structuredClone(DEFAULT_CONFIG)
  if (!text) return base
  try {
    const got = JSON.parse(text)
    return { ...base, ...got, site: { ...base.site, ...(got.site ?? {}) } }
  } catch {
    toast('.mygarden/config.json を読めないので、はじめの設定で動かす', { error: true })
    return base
  }
}

function toBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] ?? '')
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}

export const app = new App()
globalThis.__app = app
app.init().catch((e) => {
  console.error(e)
  toast('はじめられなかった: ' + e.message, { error: true })
})
