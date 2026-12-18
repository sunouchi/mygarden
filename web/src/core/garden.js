// 庭（保管庫のノート全体）の索引。リンク・逆リンク・関連ノート・つながりの図・検索を、ここで計算する。
// 画面にもファイルにも触れない。ノートの文字を受け取って、覚えておくだけ。

import { splitNote, joinNote, readProps, asList, asBool } from './frontmatter.js'
import { scanBody, rewriteLinks } from './links.js'
import { titleKey, titleFromPath, dirName, baseName, normalizePath, excerpt, parseDateTime, subsequenceScore } from './text.js'

/**
 * @typedef {object} Note
 * @property {string} path 保管庫の中のパス（`フォルダ/題名.md`）
 * @property {string} title 題名（ファイル名から）
 * @property {string} key 突き合わせ用の題名
 * @property {string} text ファイルの全文
 * @property {string|null} yamlText メタ情報の YAML（無ければ null）
 * @property {string} gap メタ情報と本文のあいだの空行
 * @property {string} body 本文
 * @property {Record<string, unknown>} props メタ情報
 * @property {string|null} propsError メタ情報を読めなかったときの理由
 * @property {boolean} publish 公開するか
 * @property {string[]} tags タグ（メタ情報と本文の両方）
 * @property {{key: string, title: string, kind: 'link'|'tag'}[]} targets リンク先（タグを含む。重なりなし）
 * @property {{src: string, alt: string, form: string, from: number, to: number}[]} images 本文の画像
 * @property {string} excerpt 冒頭の文
 * @property {number} created 作成の日時（ミリ秒）
 * @property {number} updated 更新の日時（ミリ秒）
 */

export class Garden {
  constructor() {
    /** @type {Map<string, Note>} */
    this.notes = new Map()
    /** ノート以外のファイル（画像など）のパス @type {Set<string>} */
    this.files = new Set()
    this._derived = null
    this.version = 0
  }

  // ---- 入れる・消す ----

  setFiles(paths) {
    this.files = new Set(paths)
    this._touch()
  }

  addFile(path) {
    this.files.add(path)
    this._touch()
  }

  removeFile(path) {
    this.files.delete(path)
    this._touch()
  }

  /**
   * ノートを入れる（あれば置き換える）。
   * @param {string} path
   * @param {string} text
   * @param {{mtime?: number, ctime?: number, size?: number}} stat
   * @returns {Note}
   */
  setNote(path, text, stat = {}) {
    const note = parseNote(path, text, stat)
    this.notes.set(path, note)
    this._touch()
    return note
  }

  removeNote(path) {
    if (this.notes.delete(path)) this._touch()
  }

  _touch() {
    this._derived = null
    this.version++
  }

  // ---- 引く ----

  get(path) {
    return this.notes.get(path) ?? null
  }

  all() {
    return [...this.notes.values()]
  }

  /** 題名（や別名）からノートを引く */
  byTitle(title) {
    const path = this._d().byKey.get(titleKey(title))
    return path ? this.notes.get(path) : null
  }

  _d() {
    if (this._derived) return this._derived
    const byKey = new Map()
    const paths = [...this.notes.keys()].sort((a, b) => depth(a) - depth(b) || a.length - b.length || (a < b ? -1 : 1))
    for (const p of paths) {
      const n = this.notes.get(p)
      if (!byKey.has(n.key)) byKey.set(n.key, p)
    }
    for (const p of paths) {
      for (const alias of asList(this.notes.get(p).props.aliases)) {
        const k = titleKey(alias)
        if (!byKey.has(k)) byKey.set(k, p)
      }
    }
    /** @type {Map<string, Set<string>>} リンク先の題名 → そこへリンクしているノートのパス */
    const back = new Map()
    /** リンク先の題名 → 見せるときの書き方と種類 */
    const targetInfo = new Map()
    for (const n of this.notes.values()) {
      for (const t of n.targets) {
        const dest = byKey.get(t.key)
        if (dest === n.path) continue
        if (!back.has(t.key)) back.set(t.key, new Set())
        back.get(t.key).add(n.path)
        const info = targetInfo.get(t.key)
        if (!info || (info.kind === 'tag' && t.kind === 'link')) targetInfo.set(t.key, { title: t.title, kind: t.kind })
      }
    }
    this._derived = { byKey, back, targetInfo }
    return this._derived
  }

  /** このノートへリンクしているノート（別名あての分も含む） */
  backlinks(note) {
    const d = this._d()
    const out = new Set()
    for (const [key, path] of d.byKey) {
      if (path !== note.path) continue
      for (const p of d.back.get(key) ?? []) if (p !== note.path) out.add(p)
    }
    return [...out].map((p) => this.notes.get(p)).filter(Boolean)
  }

  /** リンクされている数（並べ替え用） */
  backlinkCount(note) {
    return this.backlinks(note).length
  }

  /** このノートのリンク先（ノートがあれば note に入る） */
  outgoing(note) {
    const d = this._d()
    return note.targets
      .map((t) => ({ ...t, note: d.byKey.has(t.key) ? this.notes.get(d.byKey.get(t.key)) : null }))
      .filter((t) => !t.note || t.note.path !== note.path)
  }

  /**
   * 関連ノート（Cosense の並び）。
   *  1. links: リンクしているノートと、リンクされているノート
   *  2. groups: 同じ先にリンクしているノートの束（リンク先ごと）
   *  3. missing: まだ無いノート（ほかのどのノートからもリンクされていないもの）
   * @param {string} path
   * @param {(n: Note) => boolean} [accept] 数に入れるノートを絞る（公開サイトでは、公開のノートだけ）
   */
  related(path, accept = () => true) {
    const note = this.notes.get(path)
    if (!note) return { links: [], groups: [], missing: [] }
    const d = this._d()
    const byUpdated = (a, b) => b.updated - a.updated

    const out = this.outgoing(note)
    const direct = new Map()
    for (const t of out) if (t.note && accept(t.note)) direct.set(t.note.path, { note: t.note, out: true, back: false })
    for (const b of this.backlinks(note)) {
      if (!accept(b)) continue
      const e = direct.get(b.path)
      if (e) e.back = true
      else direct.set(b.path, { note: b, out: false, back: true })
    }
    const links = [...direct.values()].sort((a, b) => byUpdated(a.note, b.note))

    const groups = []
    const missing = []
    for (const t of out) {
      if (t.note && !accept(t.note)) continue
      const others = [...(d.back.get(t.key) ?? [])]
        .filter((p) => p !== path)
        .map((p) => this.notes.get(p))
        .filter((n) => n && accept(n) && (!t.note || n.path !== t.note.path))
        .sort(byUpdated)
      if (others.length) groups.push({ key: t.key, title: t.title, kind: t.kind, note: t.note, items: others })
      else if (!t.note && t.kind === 'link') missing.push({ key: t.key, title: t.title })
    }
    return { links, groups, missing }
  }

  /**
   * つながりの図の材料。
   * @param {{center?: string|null, depth?: number, accept?: (n: Note) => boolean}} opt center はノートのパス。無ければ庭の全体
   * @returns {{nodes: {id: string, title: string, path: string|null, exists: boolean, kind: string, center: boolean, degree: number}[], edges: {source: string, target: string}[]}}
   */
  graph({ center = null, depth: maxDepth = 1, accept = () => true } = {}) {
    const d = this._d()
    const nodes = new Map()
    const edges = new Map()
    const idOf = (key) => {
      const p = d.byKey.get(key)
      return p ? this.notes.get(p).key : key
    }
    const addNode = (key, title, kind) => {
      const p = d.byKey.get(key)
      const n = p ? this.notes.get(p) : null
      if (n && !accept(n)) return null
      const id = n ? n.key : key
      if (!nodes.has(id)) nodes.set(id, { id, title: n ? n.title : title, path: n ? n.path : null, exists: !!n, kind: n ? 'note' : kind, center: false, degree: 0 })
      return id
    }
    const addEdge = (a, b) => {
      if (!a || !b || a === b) return
      const k = a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`
      if (!edges.has(k)) edges.set(k, { source: a, target: b })
    }
    const expand = (note) => {
      const self = addNode(note.key, note.title, 'note')
      if (!self) return []
      const next = []
      for (const t of note.targets) {
        const id = addNode(t.key, t.title, t.kind)
        addEdge(self, id)
        const p = d.byKey.get(t.key)
        if (p && id) next.push(this.notes.get(p))
      }
      for (const b of this.backlinks(note)) {
        const id = addNode(b.key, b.title, 'note')
        addEdge(self, id)
        if (id) next.push(b)
      }
      return next
    }

    if (center && this.notes.has(center)) {
      let frontier = [this.notes.get(center)]
      const seen = new Set()
      for (let i = 0; i < maxDepth; i++) {
        const next = []
        for (const n of frontier) {
          if (seen.has(n.path)) continue
          seen.add(n.path)
          next.push(...expand(n))
        }
        frontier = next
      }
      // いちばん外側の点どうしの線も引く
      for (const n of frontier) {
        if (seen.has(n.path) || !nodes.has(n.key)) continue
        for (const t of n.targets) {
          const id = idOf(t.key)
          if (nodes.has(id)) addEdge(n.key, id)
        }
      }
      const c = nodes.get(this.notes.get(center).key)
      if (c) c.center = true
    } else {
      for (const n of this.notes.values()) if (accept(n)) expand(n)
    }
    for (const e of edges.values()) {
      nodes.get(e.source).degree++
      nodes.get(e.target).degree++
    }
    return { nodes: [...nodes.values()], edges: [...edges.values()] }
  }

  /**
   * ホームのカードの並び。
   * @param {{sort?: 'updated'|'created'|'title'|'links', pinned?: string[]}} opt pinned は題名の一覧（先頭に置く）
   */
  cards({ sort = 'updated', pinned = [] } = {}) {
    const pinKeys = pinned.map(titleKey)
    const rank = (n) => {
      const i = pinKeys.indexOf(n.key)
      return i < 0 ? Infinity : i
    }
    const cmp = {
      updated: (a, b) => b.updated - a.updated,
      created: (a, b) => b.created - a.created,
      title: (a, b) => a.title.localeCompare(b.title, 'ja'),
      links: (a, b) => this.backlinkCount(b) - this.backlinkCount(a) || b.updated - a.updated,
    }[sort]
    return this.all().sort((a, b) => rank(a) - rank(b) || cmp(a, b))
  }

  /**
   * 題名と本文から探す。
   * @returns {{note: Note, score: number, where: 'title'|'body', snippet: string}[]}
   */
  search(query, limit = 50) {
    const q = titleKey(query)
    if (!q) return []
    const hits = []
    for (const n of this.notes.values()) {
      let score = 0
      let where = 'title'
      let snippet = ''
      if (n.key === q) score = 1000
      else if (n.key.startsWith(q)) score = 800 - Math.min(n.key.length, 200)
      else if (n.key.includes(q)) score = 600 - Math.min(n.key.length, 200)
      else {
        const s = subsequenceScore(q, n.key)
        if (s) score = 200 + s
      }
      if (score < 600) {
        const lower = n.body.toLowerCase()
        const i = lower.indexOf(q)
        if (i >= 0) {
          const from = Math.max(0, i - 24)
          snippet = (from > 0 ? '…' : '') + n.body.slice(from, i + q.length + 48).replace(/\s+/g, ' ')
          if (score < 300) {
            score = 300
            where = 'body'
          }
        }
      }
      if (score) hits.push({ note: n, score, where, snippet })
    }
    hits.sort((a, b) => b.score - a.score || b.note.updated - a.note.updated)
    return hits.slice(0, limit)
  }

  /** リンクの候補（あるノートと、まだ無いリンク先） */
  linkCandidates() {
    const d = this._d()
    const out = this.all()
      .sort((a, b) => b.updated - a.updated)
      .map((n) => ({ title: n.title, exists: true }))
    for (const [key, info] of d.targetInfo) {
      if (!d.byKey.has(key) && info.kind === 'link') out.push({ title: info.title, exists: false })
    }
    return out
  }

  /** リンク先があるか（エディタの色分けに使う） */
  exists(title) {
    return this._d().byKey.has(titleKey(title))
  }

  /** メタ情報のある項目に、これまで使われた値（多い順） */
  usedValues(prop) {
    const count = new Map()
    for (const n of this.notes.values()) {
      const v = n.props[prop]
      const list = prop === 'tags' ? n.tags : Array.isArray(v) ? v : v == null || v === '' ? [] : [v]
      for (const x of list) {
        const s = String(x)
        count.set(s, (count.get(s) ?? 0) + 1)
      }
    }
    return [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'ja')).map(([v]) => v)
  }

  // ---- 画像 ----

  /** 本文に書かれた画像の場所を、保管庫の中のパスにする。見つからなければ null */
  resolveImage(note, src) {
    const rel = normalizePath((dirName(note.path) ? dirName(note.path) + '/' : '') + src)
    if (rel && this.files.has(rel)) return rel
    const root = normalizePath(src)
    if (root && this.files.has(root)) return root
    const name = baseName(src)
    const found = [...this.files].filter((f) => baseName(f) === name).sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : 1))
    return found[0] ?? null
  }

  /** その写真を公開するか（ノートのメタ情報 `public_images` に書いてあるものだけ） */
  isPublicImage(note, src) {
    const list = asList(note.props.public_images)
    if (!list.length) return false
    if (list.includes(src)) return true
    const resolved = this.resolveImage(note, src)
    return resolved != null && list.includes(resolved)
  }

  // ---- 題名を変える ----

  /**
   * 題名を変えるときに書き換えるファイルを調べる（書き換えはしない）。
   * @returns {{from: string, to: string, changes: {path: string, text: string}[]}}
   */
  renamePlan(path, newTitle) {
    const note = this.notes.get(path)
    if (!note) throw new Error('ノートが無い: ' + path)
    const dir = dirName(path)
    const to = (dir ? dir + '/' : '') + newTitle + '.md'
    const oldKey = note.key
    const changes = []
    for (const n of this.notes.values()) {
      if (!n.targets.some((t) => t.key === oldKey && t.kind === 'link')) continue
      const body = rewriteLinks(n.body, (k) => k === oldKey, newTitle, titleKey)
      if (body !== n.body) changes.push({ path: n.path === path ? to : n.path, text: joinNote({ yamlText: n.yamlText, gap: n.gap, body }) })
    }
    return { from: path, to, changes }
  }
}

function depth(path) {
  let n = 0
  for (const c of path) if (c === '/') n++
  return n
}

/** ノートの文字を読んで、索引に入れる形にする */
export function parseNote(path, text, stat = {}) {
  const { yamlText, gap, body } = splitNote(text)
  const { props, error } = readProps(yamlText)
  const title = titleFromPath(path)
  const items = scanBody(body)

  const targets = []
  const seen = new Map()
  const push = (t, kind) => {
    const key = titleKey(t)
    if (!key) return
    const i = seen.get(key)
    if (i == null) {
      seen.set(key, targets.length)
      targets.push({ key, title: t, kind })
    } else if (kind === 'link' && targets[i].kind === 'tag') targets[i] = { key, title: t, kind }
  }
  const tags = []
  const addTag = (t) => {
    if (!tags.includes(t)) tags.push(t)
  }
  for (const t of asList(props.tags)) addTag(t)
  for (const it of items) {
    if (it.type === 'link') push(it.title, 'link')
    else if (it.type === 'tag') addTag(it.tag)
  }
  for (const t of tags) push(t, 'tag')

  const images = items.filter((it) => it.type === 'image').map(({ src, alt, form, from, to }) => ({ src, alt, form, from, to }))
  const mtime = stat.mtime ?? 0
  const ctime = stat.ctime ?? mtime
  return {
    path,
    title,
    key: titleKey(title),
    text,
    yamlText,
    gap,
    body,
    props,
    propsError: error,
    publish: asBool(props.publish),
    tags,
    targets,
    images,
    excerpt: excerpt(body),
    mtime,
    ctime,
    size: stat.size ?? text.length,
    created: parseDateTime(props.created_at) ?? ctime,
    updated: parseDateTime(props.updated_at) ?? mtime,
  }
}
