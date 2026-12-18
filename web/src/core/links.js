// 本文から、リンク・タグ・画像を拾う。画面には触れない。
// コードの中（``` で囲んだ所と、` で囲んだ所）は拾わない。

import { isImagePath, titleFromPath } from './text.js'

const WIKI = /(!?)\[\[([^\[\]\n]+?)\]\]/g
const MD = /(!?)\[((?:[^\[\]\n]|\[[^\[\]\n]*\])*)\]\((<[^>\n]+>|[^()\s]+(?:\([^()\s]*\)[^()\s]*)*)(?:\s+"[^"\n]*")?\)/g
const TAG = /(^|[\s\u3000(（「『、。])#([^\s\u3000#\[\]()（）「」『』、。,.!?:;"'`<>|]+)/g
const SCHEME = /^[a-z][a-z0-9+.-]*:/i

/**
 * @typedef {{type: 'link', from: number, to: number, title: string, alias: string|null, heading: string|null, form: 'wiki'|'md', embed: boolean}} LinkItem
 * @typedef {{type: 'image', from: number, to: number, src: string, alt: string, form: 'wiki'|'md'}} ImageItem
 * @typedef {{type: 'tag', from: number, to: number, tag: string}} TagItem
 * @typedef {{type: 'url', from: number, to: number, href: string, text: string}} UrlItem
 */

/**
 * 本文を読んで、リンク・画像・タグ・外へのリンクを、出てきた順に返す。
 * from と to は、本文の中の位置（文字数）。
 * @param {string} body
 * @returns {Array<LinkItem|ImageItem|TagItem|UrlItem>}
 */
export function scanBody(body) {
  const items = []
  let offset = 0
  let fence = null
  for (const line of body.split('\n')) {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (f) {
      if (!fence) fence = { ch: f[1][0], len: f[1].length }
      else if (f[1][0] === fence.ch && f[1].length >= fence.len) fence = null
    } else if (!fence) {
      scanLine(line, offset, items)
    }
    offset += line.length + 1
  }
  items.sort((a, b) => a.from - b.from)
  return items
}

/** 1 行を読む（エディタの飾りにも使う） */
export function scanLine(line, offset = 0, items = []) {
  const masked = maskInlineCode(line)
  const taken = []
  const free = (from, to) => taken.every(([a, b]) => to <= a || from >= b)

  for (const m of masked.matchAll(WIKI)) {
    const from = m.index
    const to = from + m[0].length
    const inner = line.slice(from + m[1].length + 2, to - 2)
    const bar = inner.indexOf('|')
    const target = (bar < 0 ? inner : inner.slice(0, bar)).trim()
    const alias = bar < 0 ? null : inner.slice(bar + 1).trim() || null
    const hash = target.indexOf('#')
    const name = (hash < 0 ? target : target.slice(0, hash)).trim()
    const heading = hash < 0 ? null : target.slice(hash + 1).trim() || null
    taken.push([from, to])
    if (!name) continue
    if (m[1] && isImagePath(name)) {
      items.push({ type: 'image', from: offset + from, to: offset + to, src: name, alt: alias && !/^\d+(x\d+)?$/.test(alias) ? alias : '', form: 'wiki' })
    } else if (!isImagePath(name)) {
      items.push({ type: 'link', from: offset + from, to: offset + to, title: titleFromPath(name), alias, heading, form: 'wiki', embed: !!m[1] })
    }
  }

  for (const m of masked.matchAll(MD)) {
    const from = m.index
    const to = from + m[0].length
    if (!free(from, to)) continue
    taken.push([from, to])
    const text = line.slice(from + m[1].length + 1, from + m[1].length + 1 + m[2].length)
    let href = m[3]
    if (href.startsWith('<')) href = href.slice(1, -1)
    if (SCHEME.test(href)) {
      if (!m[1]) items.push({ type: 'url', from: offset + from, to: offset + to, href, text })
      continue
    }
    const hash = href.indexOf('#')
    let path = hash < 0 ? href : href.slice(0, hash)
    const heading = hash < 0 ? null : safeDecode(href.slice(hash + 1)) || null
    path = safeDecode(path)
    if (!path) continue
    if (isImagePath(path)) {
      if (m[1]) items.push({ type: 'image', from: offset + from, to: offset + to, src: path, alt: text, form: 'md' })
    } else if (/\.md$/i.test(path)) {
      items.push({ type: 'link', from: offset + from, to: offset + to, title: titleFromPath(path), alias: text || null, heading, form: 'md', embed: false })
    }
  }

  for (const m of masked.matchAll(TAG)) {
    const from = m.index + m[1].length
    const to = from + 1 + m[2].length
    if (!free(from, to)) continue
    if (/^\d+$/.test(m[2])) continue
    items.push({ type: 'tag', from: offset + from, to: offset + to, tag: m[2] })
  }
  return items
}

/** ` で囲んだ所を、同じ長さの空白に置き換える */
function maskInlineCode(line) {
  if (!line.includes('`')) return line
  return line.replace(/(`+)([^`]|[^`][\s\S]*?[^`])\1(?!`)/g, (m) => ' '.repeat(m.length))
}

function safeDecode(s) {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** Markdown のリンクに書くパスを作る（空白などを % の形にする） */
export function encodeLinkPath(path) {
  return path
    .split('/')
    .map((p) => encodeURIComponent(p).replace(/%2F/gi, '/'))
    .join('/')
}

/**
 * 題名を変えたときに、本文の中のリンクを書き換える。
 * @param {string} body
 * @param {(key: string) => boolean} isOld 古い題名に当たるかを見分ける
 * @param {string} newTitle
 * @param {(title: string) => string} keyOf
 * @returns {string} 書き換えた本文（変わらなければ、もとのまま）
 */
export function rewriteLinks(body, isOld, newTitle, keyOf) {
  const items = scanBody(body).filter((it) => it.type === 'link' && isOld(keyOf(it.title)))
  if (!items.length) return body
  let out = body
  for (const it of items.reverse()) {
    const raw = out.slice(it.from, it.to)
    let next = raw
    if (it.form === 'wiki') {
      const bang = raw.startsWith('!') ? '!' : ''
      const inner = raw.slice(bang.length + 2, -2)
      const bar = inner.indexOf('|')
      const target = bar < 0 ? inner : inner.slice(0, bar)
      const rest = bar < 0 ? '' : inner.slice(bar)
      const hash = target.indexOf('#')
      const namePart = hash < 0 ? target : target.slice(0, hash)
      const headingPart = hash < 0 ? '' : target.slice(hash)
      const slash = namePart.lastIndexOf('/')
      const dir = slash < 0 ? '' : namePart.slice(0, slash + 1)
      next = `${bang}[[${dir}${newTitle}${headingPart}${rest}]]`
    } else {
      const m = /^\[((?:[^\[\]]|\[[^\[\]]*\])*)\]\((<[^>]+>|[^()\s]+(?:\([^()\s]*\)[^()\s]*)*)(\s+"[^"]*")?\)$/.exec(raw)
      if (!m) continue
      const angled = m[2].startsWith('<')
      const href = angled ? m[2].slice(1, -1) : m[2]
      const hash = href.indexOf('#')
      const pathPart = hash < 0 ? href : href.slice(0, hash)
      const frag = hash < 0 ? '' : href.slice(hash)
      const decoded = safeDecode(pathPart)
      const slash = decoded.lastIndexOf('/')
      const dir = slash < 0 ? '' : decoded.slice(0, slash + 1)
      const newPath = `${dir}${newTitle}.md`
      const newHref = angled ? `<${newPath}${frag}>` : `${encodeLinkPath(newPath)}${frag}`
      next = `[${m[1]}](${newHref}${m[3] ?? ''})`
    }
    out = out.slice(0, it.from) + next + out.slice(it.to)
  }
  return out
}
