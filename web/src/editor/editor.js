// 書いたその場で整って見えるエディタ（CodeMirror 6）。
// 決まり: 記号（# や ** や [[ ]]）を隠すのは、カーソルの無い行だけ。カーソルのある行は、打った文字のまま見せる。
// 日本語の変換の途中では、飾りを作り直さない（変換が途切れるため）。

import {
  EditorState,
  EditorView,
  StateField,
  StateEffect,
  Decoration,
  WidgetType,
  keymap,
  Prec,
  syntaxTree,
  ensureSyntaxTree,
  history,
  historyKeymap,
  defaultKeymap,
  markdown,
  markdownLanguage,
  autocompletion,
  startCompletion,
  acceptCompletion,
  completionStatus,
  search,
  searchKeymap,
} from '../../vendor/editor.js'
import { scanBody, scanLine } from '../core/links.js'
import { titleKey, subsequenceScore } from '../core/text.js'

const refreshEffect = StateEffect.define()
const focusEffect = StateEffect.define()

const hideDeco = Decoration.replace({})
const markClass = (cls, attributes) => Decoration.mark({ class: cls, attributes })
const dim = markClass('cm-mark')

const BARE_URL = /https?:\/\/[^\s<>"'`）」』】]+/g
const LIST_RE = /^([ \t]*)(?:([-*+])|(\d+)([.)]))([ \t]+)(\[[ xX]\][ \t]+)?/
const QUOTE_RE = /^([ \t]*(?:>[ \t]?)+)/
const WIDE_OPEN = new Set(['「「', '［［', '【【', '『『'])
const WIDE_CLOSE = new Set(['」」', '］］', '】】', '』』'])

class CheckboxWidget extends WidgetType {
  constructor(checked) {
    super()
    this.checked = checked
  }
  eq(other) {
    return other.checked === this.checked
  }
  toDOM(view) {
    const el = document.createElement('span')
    el.className = 'cm-check' + (this.checked ? ' is-checked' : '')
    el.setAttribute('role', 'checkbox')
    el.setAttribute('aria-checked', String(this.checked))
    el.addEventListener('mousedown', (e) => {
      e.preventDefault()
      const pos = view.posAtDOM(el)
      const cur = view.state.doc.sliceString(pos, pos + 3)
      if (!/^\[[ xX]\]$/.test(cur)) return
      view.dispatch({ changes: { from: pos + 1, to: pos + 2, insert: cur[1] === ' ' ? 'x' : ' ' }, userEvent: 'input.check' })
    })
    return el
  }
  ignoreEvent() {
    return true
  }
}

class ImageWidget extends WidgetType {
  /** @param {{src: string, alt: string, url: string|null, isPublic: boolean, canPublish: boolean}} info */
  constructor(info, ctx) {
    super()
    this.info = info
    this.ctx = ctx
  }
  eq(other) {
    const a = this.info
    const b = other.info
    return a.src === b.src && a.url === b.url && a.isPublic === b.isPublic && a.alt === b.alt && a.canPublish === b.canPublish
  }
  toDOM() {
    const { src, alt, url, isPublic, canPublish } = this.info
    const box = document.createElement('span')
    box.className = 'cm-image' + (isPublic ? ' is-public' : '')
    if (!url) {
      box.classList.add('is-missing')
      box.textContent = '画像が見つからない: ' + src
      return box
    }
    const img = document.createElement('img')
    img.src = url
    img.alt = alt
    img.draggable = false
    img.loading = 'lazy'
    box.append(img)
    if (canPublish) {
      const badge = document.createElement('button')
      badge.type = 'button'
      badge.className = 'cm-image-badge'
      badge.textContent = isPublic ? '公開する写真' : '非公開'
      badge.title = isPublic ? 'この写真は、ノートを公開すると外に出ます。押すと非公開に戻します' : 'この写真は外に出ません。押すと、公開する写真にします'
      badge.addEventListener('mousedown', (e) => e.preventDefault())
      badge.addEventListener('click', (e) => {
        e.preventDefault()
        this.ctx.onTogglePublic?.(src)
      })
      box.append(badge)
    }
    return box
  }
  ignoreEvent(e) {
    return !!(e.target && e.target.closest && e.target.closest('.cm-image-badge'))
  }
}

function activeLines(state, focused) {
  const set = new Set()
  if (!focused) return set
  for (const r of state.selection.ranges) {
    const a = state.doc.lineAt(r.from).number
    const b = state.doc.lineAt(r.to).number
    for (let n = a; n <= b; n++) set.add(n)
  }
  return set
}

function leadCols(lead) {
  let cols = 0
  for (const c of lead) cols += c === '\t' ? 4 - (cols % 4) : 1
  return cols
}

/** 飾りを、文書の全体について作る */
function build(state, ctx, focused) {
  const doc = state.doc
  const active = activeLines(state, focused)
  const isActive = (pos) => active.has(doc.lineAt(pos).number)
  const out = []
  const lineClass = new Map()
  const addLine = (n, cls) => lineClass.set(n, (lineClass.get(n) ? lineClass.get(n) + ' ' : '') + cls)
  const hide = (from, to) => {
    if (to > from) out.push(hideDeco.range(from, to))
  }
  const text = doc.toString()

  // 1. リンク・画像・タグ（コードの中は scanBody が除く）
  const items = scanBody(text)
  const taken = items.map((it) => [it.from, it.to])
  const inTaken = (pos) => {
    let lo = 0
    let hi = taken.length - 1
    while (lo <= hi) {
      const mid = (lo + hi) >> 1
      if (pos < taken[mid][0]) hi = mid - 1
      else if (pos >= taken[mid][1]) lo = mid + 1
      else return true
    }
    return false
  }
  for (const it of items) {
    const on = isActive(it.from)
    if (it.type === 'link') {
      const exists = ctx.linkExists ? ctx.linkExists(it.title) : true
      const attrs = { 'data-link': it.title }
      const cls = 'cm-wikilink' + (exists ? '' : ' cm-missing')
      if (on) {
        out.push(markClass(cls + ' cm-raw', attrs).range(it.from, it.to))
        continue
      }
      const raw = text.slice(it.from, it.to)
      let a
      let b
      if (it.form === 'wiki') {
        const open = raw.startsWith('!') ? 3 : 2
        const bar = raw.indexOf('|')
        a = it.from + (bar >= 0 && it.alias ? bar + 1 : open)
        b = it.to - 2
      } else {
        const label = it.alias ?? ''
        if (!label) {
          out.push(markClass(cls + ' cm-raw', attrs).range(it.from, it.to))
          continue
        }
        a = it.from + 1
        b = a + label.length
      }
      if (b <= a) continue
      hide(it.from, a)
      out.push(markClass(cls, attrs).range(a, b))
      hide(b, it.to)
    } else if (it.type === 'url') {
      const attrs = { 'data-href': it.href }
      if (on || !it.text) {
        out.push(markClass('cm-link cm-raw', attrs).range(it.from, it.to))
        continue
      }
      const a = it.from + 1
      const b = a + it.text.length
      hide(it.from, a)
      out.push(markClass('cm-link', attrs).range(a, b))
      hide(b, it.to)
    } else if (it.type === 'tag') {
      out.push(markClass('cm-tag', { 'data-tag': it.tag }).range(it.from, it.to))
    } else if (it.type === 'image') {
      const info = ctx.imageInfo ? ctx.imageInfo(it.src) : { url: null, isPublic: false, canPublish: false }
      const widget = new ImageWidget({ src: it.src, alt: it.alt, url: info.url, isPublic: !!info.isPublic, canPublish: info.canPublish !== false }, ctx)
      if (on) {
        out.push(dim.range(it.from, it.to))
        out.push(Decoration.widget({ widget, side: 1 }).range(it.to))
      } else {
        out.push(Decoration.replace({ widget }).range(it.from, it.to))
      }
    }
  }

  // 2. 見出し・箇条書き・強調など（構文の木から）
  const tree = ensureSyntaxTree(state, doc.length, 40) ?? syntaxTree(state)
  const codeLines = new Set()
  const codeRanges = []
  const listMarks = new Map()
  tree.iterate({
    enter(node) {
      const name = node.name
      const from = node.from
      const to = node.to
      if (name === 'FencedCode' || name === 'CodeBlock') {
        const a = doc.lineAt(from).number
        const b = doc.lineAt(Math.min(to, doc.length)).number
        for (let n = a; n <= b; n++) {
          codeLines.add(n)
          addLine(n, 'cm-codeblock' + (n === a ? ' cm-codeblock-first' : '') + (n === b ? ' cm-codeblock-last' : ''))
        }
        codeRanges.push([from, to])
        return
      }
      if (name === 'CodeInfo' || (name === 'CodeMark' && node.node.parent && node.node.parent.name === 'FencedCode')) {
        out.push(dim.range(from, to))
        return
      }
      if (/^ATXHeading[1-6]$/.test(name)) {
        addLine(doc.lineAt(from).number, 'cm-h cm-h' + name.slice(-1))
        return
      }
      if (/^SetextHeading[12]$/.test(name)) {
        const a = doc.lineAt(from).number
        const b = doc.lineAt(to).number
        for (let n = a; n <= b; n++) addLine(n, 'cm-h cm-h' + name.slice(-1))
        return
      }
      if (name === 'HeaderMark') {
        const parent = node.node.parent
        if (!parent || !parent.name.startsWith('ATXHeading')) {
          out.push(dim.range(from, to))
          return
        }
        if (isActive(from)) out.push(dim.range(from, to))
        else if (from === parent.from) {
          let end = to
          while (end < doc.length && text[end] === ' ') end++
          hide(from, end)
        } else hide(from, to)
        return
      }
      if (name === 'Blockquote') {
        const a = doc.lineAt(from).number
        const b = doc.lineAt(to).number
        for (let n = a; n <= b; n++) addLine(n, 'cm-quote')
        return
      }
      if (name === 'QuoteMark') {
        if (isActive(from)) out.push(dim.range(from, to))
        else hide(from, text[to] === ' ' ? to + 1 : to)
        return
      }
      if (name === 'HorizontalRule') {
        addLine(doc.lineAt(from).number, isActive(from) ? 'cm-hr cm-hr-raw' : 'cm-hr')
        return
      }
      if (name === 'Table') {
        const a = doc.lineAt(from).number
        const b = doc.lineAt(to).number
        for (let n = a; n <= b; n++) addLine(n, 'cm-table')
        return
      }
      if (name === 'ListMark') {
        const item = node.node.parent
        const list = item && item.parent
        const line = doc.lineAt(from)
        if (text.slice(line.from, from).trim() === '') {
          listMarks.set(line.number, { from, to, ordered: !!list && list.name === 'OrderedList', task: false })
        }
        return
      }
      if (name === 'TaskMarker') {
        const line = doc.lineAt(from)
        const mark = listMarks.get(line.number)
        const checked = /[xX]/.test(text.slice(from, to))
        if (mark) mark.task = true
        if (isActive(from)) out.push(dim.range(from, to))
        else out.push(Decoration.replace({ widget: new CheckboxWidget(checked) }).range(from, to))
        if (checked && to < line.to) out.push(markClass('cm-task-done').range(to, line.to))
        return
      }
      if (inTaken(from)) return
      if (name === 'StrongEmphasis') out.push(markClass('cm-strong').range(from, to))
      else if (name === 'Emphasis') out.push(markClass('cm-em').range(from, to))
      else if (name === 'Strikethrough') out.push(markClass('cm-strike').range(from, to))
      else if (name === 'InlineCode') {
        out.push(markClass('cm-code').range(from, to))
        codeRanges.push([from, to])
      } else if (name === 'EmphasisMark' || name === 'StrikethroughMark' || name === 'CodeMark') {
        if (isActive(from)) out.push(dim.range(from, to))
        else hide(from, to)
      } else if (name === 'Escape') {
        if (isActive(from)) out.push(dim.range(from, from + 1))
        else hide(from, from + 1)
      } else if (name === 'Comment' || name === 'CommentBlock') {
        out.push(markClass('cm-comment').range(from, to))
      }
    },
  })

  // 3. そのまま書いた URL
  const inCode = (pos) => codeRanges.some(([a, b]) => pos >= a && pos < b)
  for (const m of text.matchAll(BARE_URL)) {
    let href = m[0].replace(/[.,;:!?)、。]+$/, '')
    const from = m.index
    if (inTaken(from) || inCode(from)) continue
    out.push(markClass('cm-link cm-bare', { 'data-href': href }).range(from, from + href.length))
  }

  // 4. 行ごとの字下げと、折り返したときのぶら下げ
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n)
    let cls = lineClass.get(n) ?? ''
    let style = ''
    if (!codeLines.has(n)) {
      const lead = /^[ \t]*/.exec(line.text)[0]
      const mark = listMarks.get(n)
      let hang = 0
      if (lead && lead.length < line.length) {
        const w = leadCols(lead) * 0.45
        hang += w
        out.push(Decoration.mark({ class: 'cm-indent', attributes: { style: `width:${w.toFixed(2)}em` } }).range(line.from, line.from + lead.length))
      }
      if (mark) {
        const end = text[mark.to] === ' ' || text[mark.to] === '\t' ? mark.to + 1 : mark.to
        const w = mark.ordered ? (mark.to - mark.from) * 0.62 + 0.55 : 1.35
        hang += w
        const hidden = mark.task && !active.has(n)
        out.push(
          Decoration.mark({
            class: mark.ordered ? 'cm-olmark' : 'cm-bullet' + (hidden ? ' cm-bullet-off' : ''),
            attributes: { style: `width:${(hidden ? 0 : w).toFixed(2)}em` },
          }).range(mark.from, end),
        )
        // 印を押す箱（1em）と、その後ろの空白のぶん
        if (hidden) hang += 1.5 - w
        cls += ' cm-li'
      }
      if (hang > 0) style = `padding-left:calc(var(--cm-pad) + ${hang.toFixed(2)}em);text-indent:-${hang.toFixed(2)}em`
    }
    if (active.has(n)) cls += ' cm-active'
    cls = cls.trim()
    if (cls || style) {
      const attributes = {}
      if (cls) attributes.class = cls
      if (style) attributes.style = style
      out.push(Decoration.line({ attributes }).range(line.from))
    }
  }

  return Decoration.set(out, true)
}

const unitCache = new WeakMap()
/** この文書で使われている字下げの 1 段（タブか、空白いくつか） */
function indentUnitOf(state, fallback) {
  const doc = state.doc
  if (unitCache.has(doc)) return unitCache.get(doc)
  let unit = null
  let spaces = 0
  const last = Math.min(doc.lines, 3000)
  for (let n = 1; n <= last && !unit; n++) {
    const t = doc.line(n).text
    if (t[0] === '\t') unit = '\t'
    else if (t[0] === ' ') {
      const k = /^ +/.exec(t)[0].length
      if (k >= 2 && LIST_RE.test(t) && (!spaces || k < spaces)) spaces = k
    }
  }
  if (!unit) unit = spaces ? ' '.repeat(Math.min(spaces, 4)) : fallback
  unitCache.set(doc, unit)
  return unit
}

function inCodeBlock(state, pos) {
  for (let n = syntaxTree(state).resolveInner(pos, -1); n; n = n.parent) {
    if (n.name === 'FencedCode' || n.name === 'CodeBlock') return true
  }
  return false
}

function insertAt(view, text) {
  const r = view.state.selection.main
  view.dispatch({ changes: { from: r.from, to: r.to, insert: text }, selection: { anchor: r.from + text.length }, scrollIntoView: true, userEvent: 'input' })
  return true
}

function removeOneIndent(lead, unit) {
  if (!lead) return 0
  if (lead[0] === '\t') return 1
  return Math.min(/^ +/.exec(lead)[0].length, unit === '\t' ? 4 : unit.length)
}

/** Enter: 箇条書きと引用を続ける。中身の無い項目なら、1 段戻す */
function onEnter(fallbackUnit) {
  return (view) => {
    const { state } = view
    const r = state.selection.main
    if (!r.empty || state.selection.ranges.length > 1) return false
    const line = state.doc.lineAt(r.head)
    const col = r.head - line.from
    const lead = /^[ \t]*/.exec(line.text)[0]
    if (inCodeBlock(state, r.head)) return col >= lead.length && lead ? insertAt(view, '\n' + lead) : false
    const m = LIST_RE.exec(line.text)
    if (m && col >= m[0].length) {
      if (!line.text.slice(m[0].length).trim()) {
        const n = removeOneIndent(m[1], indentUnitOf(state, fallbackUnit))
        const cut = n || m[0].length
        view.dispatch({ changes: { from: line.from, to: line.from + cut }, userEvent: 'delete.dedent' })
        return true
      }
      const marker = m[2] ?? String(+m[3] + 1) + m[4]
      return insertAt(view, '\n' + m[1] + marker + m[5] + (m[6] ? '[ ] ' : ''))
    }
    const q = QUOTE_RE.exec(line.text)
    if (q && col >= q[0].length) {
      if (!line.text.slice(q[0].length).trim()) {
        view.dispatch({ changes: { from: line.from, to: line.to }, userEvent: 'delete' })
        return true
      }
      return insertAt(view, '\n' + q[1])
    }
    if (lead && col >= lead.length) return insertAt(view, '\n' + lead)
    return false
  }
}

/** Tab・Shift+Tab: 行の字下げを 1 段うごかす */
function indentLines(dir, fallbackUnit) {
  return (view) => {
    const { state } = view
    const main = state.selection.main
    if (dir > 0 && main.empty && inCodeBlock(state, main.head)) return insertAt(view, '\t')
    const unit = indentUnitOf(state, fallbackUnit)
    const changes = []
    const seen = new Set()
    for (const r of state.selection.ranges) {
      for (let pos = r.from; ; ) {
        const line = state.doc.lineAt(pos)
        if (!seen.has(line.number)) {
          seen.add(line.number)
          if (dir > 0) {
            if (line.length || r.empty) changes.push({ from: line.from, insert: unit })
          } else {
            const n = removeOneIndent(/^[ \t]*/.exec(line.text)[0], unit)
            if (n) changes.push({ from: line.from, to: line.from + n })
          }
        }
        if (line.to >= r.to) break
        pos = line.to + 1
      }
    }
    if (!changes.length) return true
    const cs = state.changes(changes)
    view.dispatch({ changes: cs, selection: state.selection.map(cs, 1), userEvent: dir > 0 ? 'input.indent' : 'delete.dedent' })
    return true
  }
}

/** Option+↑↓: 項目を、子の項目ごと上下に動かす */
function moveBlock(dir) {
  return (view) => {
    const { state } = view
    const doc = state.doc
    const r = state.selection.main
    const first = doc.lineAt(r.from).number
    const depth = (n) => {
      const t = doc.line(n).text
      return t.trim() ? leadCols(/^[ \t]*/.exec(t)[0]) : Infinity
    }
    const d = depth(first)
    if (d === Infinity) return false
    const endOf = (start) => {
      let e = start
      const dd = depth(start)
      while (e < doc.lines && depth(e + 1) > dd && depth(e + 1) !== Infinity) e++
      return e
    }
    const last = Math.max(endOf(first), doc.lineAt(r.to).number)
    let a
    let b
    if (dir < 0) {
      if (first === 1) return true
      let p = first - 1
      while (p > 1 && depth(p) > d && depth(p) !== Infinity) p--
      a = [p, first - 1]
      b = [first, last]
    } else {
      if (last === doc.lines) return true
      a = [first, last]
      b = [last + 1, endOf(last + 1)]
    }
    const A = doc.sliceString(doc.line(a[0]).from, doc.line(a[1]).to)
    const B = doc.sliceString(doc.line(b[0]).from, doc.line(b[1]).to)
    const from = doc.line(a[0]).from
    const to = doc.line(b[1]).to
    const shift = dir < 0 ? -(A.length + 1) : B.length + 1
    view.dispatch({
      changes: { from, to, insert: B + '\n' + A },
      selection: { anchor: r.anchor + shift, head: r.head + shift },
      scrollIntoView: true,
      userEvent: 'move.line',
    })
    return true
  }
}

function toggleWrap(mark) {
  return (view) => {
    const { state } = view
    const changes = []
    const ranges = []
    for (const r of state.selection.ranges) {
      const before = state.doc.sliceString(Math.max(0, r.from - mark.length), r.from)
      const after = state.doc.sliceString(r.to, r.to + mark.length)
      if (before === mark && after === mark) {
        changes.push({ from: r.from - mark.length, to: r.from }, { from: r.to, to: r.to + mark.length })
      } else {
        changes.push({ from: r.from, insert: mark }, { from: r.to, insert: mark })
      }
      ranges.push(r)
    }
    const cs = state.changes(changes)
    view.dispatch({ changes: cs, selection: state.selection.map(cs, 1), userEvent: 'input' })
    return true
  }
}

function itemAt(state, pos) {
  const line = state.doc.lineAt(pos)
  return scanLine(line.text, line.from).find((it) => pos >= it.from && pos <= it.to) ?? null
}

const JA_PHRASES = {
  Find: '探す',
  Replace: '置き換え',
  next: '次',
  previous: '前',
  all: 'すべて',
  'match case': '大文字と小文字を分ける',
  regexp: '正規表現',
  'by word': '単語で',
  replace: '置き換える',
  'replace all': 'すべて置き換える',
  close: '閉じる',
  'current match': 'いまの一致',
  'on line': '行',
  'replaced $ matches': '$ か所を置き換えた',
  'replaced match on line $': '$ 行目を置き換えた',
  'Go to line': '行へ移る',
  go: '移る',
}

/**
 * エディタを作る。
 * @param {object} opt
 * @param {HTMLElement} opt.parent
 * @param {string} opt.doc 本文
 * @param {object} opt.ctx 外とのやりとり
 *   - onChange(text)
 *   - onOpenLink(title, event)・onOpenURL(href, event)・onOpenTag(tag)
 *   - linkExists(title)・linkCandidates()
 *   - imageInfo(src) → {url, isPublic, canPublish}・onTogglePublic(src)
 *   - onImageFiles(files) → Promise<string[]>（本文に書くパス）
 * @param {string} [opt.indentUnit] 新しい文書での字下げの 1 段
 */
export function createEditor({ parent, doc, ctx, indentUnit = '\t' }) {
  const focusField = StateField.define({
    create: () => false,
    update(value, tr) {
      for (const e of tr.effects) if (e.is(focusEffect)) value = e.value
      return value
    },
  })

  const activeKey = (state) => (state.field(focusField) ? state.selection.ranges.map((r) => state.doc.lineAt(r.from).number + '-' + state.doc.lineAt(r.to).number).join(',') : '')

  const decoField = StateField.define({
    create(state) {
      return { deco: build(state, ctx, false), key: '' }
    },
    update(value, tr) {
      const forced = tr.effects.some((e) => e.is(refreshEffect) || e.is(focusEffect))
      // 変換の途中は、位置だけ合わせる
      if (tr.isUserEvent('input.type.compose') && !forced) return { deco: value.deco.map(tr.changes), key: value.key }
      const key = activeKey(tr.state)
      if (tr.docChanged || forced || key !== value.key || syntaxTree(tr.startState) !== syntaxTree(tr.state)) {
        return { deco: build(tr.state, ctx, tr.state.field(focusField)), key }
      }
      return value
    },
    provide: (f) => EditorView.decorations.from(f, (v) => v.deco),
  })

  const isActivePos = (state, pos) => {
    if (!state.field(focusField)) return false
    const n = state.doc.lineAt(pos).number
    return state.selection.ranges.some((r) => n >= state.doc.lineAt(r.from).number && n <= state.doc.lineAt(r.to).number)
  }

  const follow = (el, event) => {
    if (el.dataset.link != null) ctx.onOpenLink?.(el.dataset.link, event)
    else if (el.dataset.href != null) ctx.onOpenURL?.(el.dataset.href, event)
    else if (el.dataset.tag != null) ctx.onOpenTag?.(el.dataset.tag, event)
  }

  let pending = null
  let composeTimer = 0

  const fixWideBrackets = (view) => {
    if (view.composing) return
    const { state } = view
    const r = state.selection.main
    if (!r.empty || r.head < 2) return
    const two = state.doc.sliceString(r.head - 2, r.head)
    const open = WIDE_OPEN.has(two)
    if (!open && !WIDE_CLOSE.has(two)) return
    view.dispatch({ changes: { from: r.head - 2, to: r.head, insert: open ? '[[' : ']]' }, userEvent: 'input.type' })
    if (open) startCompletion(view)
  }

  const linkCompletion = (context) => {
    const line = context.state.doc.lineAt(context.pos)
    const before = line.text.slice(0, context.pos - line.from)
    const m = /\[\[([^\[\]|#\n]*)$/.exec(before)
    if (!m) return null
    const q = m[1]
    const key = titleKey(q)
    const closing = line.text.slice(context.pos - line.from).startsWith(']]') ? 2 : 0
    const apply = (title) => (view, _c, from, to) => {
      view.dispatch({ changes: { from, to: to + closing, insert: title + ']]' }, selection: { anchor: from + title.length + 2 }, userEvent: 'input.complete' })
    }
    const all = ctx.linkCandidates ? ctx.linkCandidates() : []
    let ranked = all.map((c, i) => {
      const k = titleKey(c.title)
      let score = 1
      if (key) score = k === key ? 1000 : k.startsWith(key) ? 500 : k.includes(key) ? 300 : subsequenceScore(key, k)
      return { c, score, i }
    })
    ranked = ranked.filter((x) => x.score > 0).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, 40)
    const options = ranked.map(({ c }) => ({ label: c.title, detail: c.exists ? '' : 'まだ無い', apply: apply(c.title) }))
    if (key && !all.some((c) => titleKey(c.title) === key)) options.push({ label: q.trim(), detail: '新しいノート', apply: apply(q.trim()) })
    return { from: context.pos - q.length, options, filter: false }
  }

  const insertImages = async (view, files, pos) => {
    if (!ctx.onImageFiles) return
    const paths = await ctx.onImageFiles(files)
    if (!paths || !paths.length) return
    const at = pos ?? view.state.selection.main.from
    const line = view.state.doc.lineAt(at)
    const pre = at > line.from && view.state.doc.sliceString(line.from, at).trim() ? '\n' : ''
    const textToInsert = pre + paths.map((p) => `![](${p})`).join('\n') + '\n'
    const to = pos == null ? view.state.selection.main.to : at
    view.dispatch({ changes: { from: at, to, insert: textToInsert }, selection: { anchor: at + textToInsert.length }, scrollIntoView: true, userEvent: 'input.paste' })
  }

  const imageFiles = (dt) => {
    if (!dt) return []
    const files = [...(dt.files ?? [])]
    if (!files.length && dt.items) for (const it of dt.items) if (it.kind === 'file') files.push(it.getAsFile())
    return files.filter((f) => f && /^image\//.test(f.type))
  }

  const keys = [
    { key: 'Tab', run: acceptCompletion },
    { key: 'Enter', run: onEnter(indentUnit) },
    { key: 'Tab', run: indentLines(1, indentUnit) },
    { key: 'Shift-Tab', run: indentLines(-1, indentUnit) },
    { key: 'Alt-ArrowUp', run: moveBlock(-1) },
    { key: 'Alt-ArrowDown', run: moveBlock(1) },
    { key: 'Mod-b', run: toggleWrap('**') },
    { key: 'Mod-i', run: toggleWrap('*') },
    {
      key: 'Mod-Enter',
      run(view) {
        const it = itemAt(view.state, view.state.selection.main.head)
        if (!it) return false
        if (it.type === 'link') ctx.onOpenLink?.(it.title, null)
        else if (it.type === 'url') ctx.onOpenURL?.(it.href, null)
        else if (it.type === 'tag') ctx.onOpenTag?.(it.tag, null)
        else return false
        return true
      },
    },
  ]
  const skip = new Set(['Mod-/', 'Alt-ArrowUp', 'Alt-ArrowDown', 'Mod-Enter', 'Mod-i'])

  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [
        focusField,
        history(),
        EditorState.tabSize.of(4),
        EditorState.phrases.of(JA_PHRASES),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ spellcheck: 'false', autocorrect: 'off', autocapitalize: 'off', 'aria-label': '本文' }),
        markdown({ base: markdownLanguage, addKeymap: false, completeHTMLTags: false }),
        decoField,
        autocompletion({ override: [linkCompletion], icons: false, activateOnTyping: true, maxRenderedOptions: 40 }),
        search({ top: true }),
        Prec.high(keymap.of(keys)),
        keymap.of([...historyKeymap, ...searchKeymap, ...defaultKeymap.filter((k) => !skip.has(k.key))]),
        EditorView.focusChangeEffect.of((_state, focusing) => focusEffect.of(focusing)),
        EditorView.updateListener.of((u) => {
          if (!u.docChanged) return
          ctx.onChange?.(u.state.doc.toString())
          if (!u.view.composing && u.transactions.some((tr) => tr.isUserEvent('input.type'))) Promise.resolve().then(() => fixWideBrackets(u.view))
        }),
        EditorView.domEventHandlers({
          compositionend(_e, v) {
            clearTimeout(composeTimer)
            composeTimer = setTimeout(() => {
              if (v.composing) return
              v.dispatch({ effects: refreshEffect.of(null) })
              fixWideBrackets(v)
            }, 80)
            return false
          },
          mousedown(e, v) {
            pending = null
            const el = e.target.closest ? e.target.closest('[data-link],[data-href],[data-tag]') : null
            if (!el || e.button !== 0) return false
            const pos = v.posAtDOM(el)
            if (isActivePos(v.state, pos) && !(e.metaKey || e.ctrlKey)) return false
            e.preventDefault()
            pending = el
            return true
          },
          click(e) {
            const el = pending
            pending = null
            if (!el || !el.contains(e.target)) return false
            e.preventDefault()
            follow(el, e)
            return true
          },
          paste(e, v) {
            const files = imageFiles(e.clipboardData)
            if (files.length) {
              e.preventDefault()
              insertImages(v, files, null)
              return true
            }
            const textData = e.clipboardData ? e.clipboardData.getData('text/plain').trim() : ''
            const r = v.state.selection.main
            if (!r.empty && /^https?:\/\/\S+$/.test(textData) && !v.state.doc.sliceString(r.from, r.to).includes('\n')) {
              e.preventDefault()
              const label = v.state.doc.sliceString(r.from, r.to)
              const ins = `[${label}](${textData})`
              v.dispatch({ changes: { from: r.from, to: r.to, insert: ins }, selection: { anchor: r.from + ins.length }, userEvent: 'input.paste' })
              return true
            }
            return false
          },
          drop(e, v) {
            const files = imageFiles(e.dataTransfer)
            if (!files.length) return false
            e.preventDefault()
            insertImages(v, files, v.posAtCoords({ x: e.clientX, y: e.clientY }) ?? v.state.selection.main.from)
            return true
          },
        }),
      ],
    }),
  })

  return {
    view,
    getDoc: () => view.state.doc.toString(),
    /** 本文を入れ替える（ほかの場所で書き換えられたとき）。カーソルは、できるだけ同じ所に残す */
    setDoc(text) {
      const cur = view.state.doc.toString()
      if (cur === text) return
      const head = Math.min(view.state.selection.main.head, text.length)
      view.dispatch({ changes: { from: 0, to: cur.length, insert: text }, selection: { anchor: head }, userEvent: 'reload' })
    },
    /** 飾りを作り直す（リンク先ができた、写真の公開の印が変わった、など） */
    refresh: () => view.dispatch({ effects: refreshEffect.of(null) }),
    focus: () => view.focus(),
    focusStart() {
      view.dispatch({ selection: { anchor: 0 } })
      view.focus()
    },
    focusEnd() {
      view.dispatch({ selection: { anchor: view.state.doc.length }, scrollIntoView: true })
      view.focus()
    },
    isComposing: () => view.composing,
    /** 選んでいる文 */
    selectionText() {
      const r = view.state.selection.main
      return view.state.sliceDoc(r.from, r.to)
    },
    /** カーソルのある行（選んだ範囲の行）にある写真。カーソルの所にあれば、それを先に選ぶ */
    imageAt() {
      const { from, to, head } = view.state.selection.main
      const first = view.state.doc.lineAt(from).number
      const last = view.state.doc.lineAt(to).number
      const found = []
      for (let n = first; n <= last; n++) {
        const line = view.state.doc.line(n)
        for (const it of scanLine(line.text, line.from)) if (it.type === 'image') found.push(it)
      }
      const at = found.find((it) => head >= it.from && head <= it.to) ?? found[0]
      return at ? at.src : null
    },
    destroy: () => view.destroy(),
  }
}
