// ノートの頭のメタ情報（YAML のフロントマター）の読み書き。
// 決まり: 変えていない項目の書き方は、そのまま残す。変えなければ、ファイルは 1 文字も変わらない。

import { parseDocument, isMap } from '../../vendor/core.js'

const FM_RE = /^---[ \t]*\r?\n(?:([\s\S]*?)\r?\n)?---[ \t]*(?:\r?\n|$)/

/**
 * ノートのファイルを、メタ情報・あいだの空行・本文の 3 つに分ける。
 * @returns {{yamlText: string|null, gap: string, body: string}} yamlText が null なら、メタ情報は無い
 */
export function splitNote(text) {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  const m = FM_RE.exec(src)
  if (!m) return { yamlText: null, gap: '', body: src }
  const rest = src.slice(m[0].length)
  const gap = /^(?:[ \t]*\r?\n)*/.exec(rest)[0]
  return { yamlText: m[1] ?? '', gap, body: rest.slice(gap.length) }
}

/** 3 つに分けたものを、ファイルの文字に戻す */
export function joinNote({ yamlText, gap = '', body = '' }) {
  if (yamlText == null) return body
  const y = yamlText === '' ? '' : yamlText.endsWith('\n') ? yamlText : yamlText + '\n'
  return `---\n${y}---\n${gap}${body}`
}

/**
 * メタ情報を、ふつうのオブジェクトとして読む。
 * @returns {{props: Record<string, unknown>, error: string|null}}
 */
export function readProps(yamlText) {
  if (!yamlText || !yamlText.trim()) return { props: {}, error: null }
  try {
    const doc = parseDocument(yamlText)
    if (doc.errors.length) return { props: {}, error: doc.errors[0].message }
    const js = doc.toJS()
    if (js == null || typeof js !== 'object' || Array.isArray(js)) return { props: {}, error: null }
    return { props: js, error: null }
  } catch (e) {
    return { props: {}, error: String(e.message ?? e) }
  }
}

/**
 * メタ情報の項目を書き換える。値が undefined の項目は消す。
 * 何も変わらなければ、もとの文字をそのまま返す。
 * @param {string|null} yamlText
 * @param {Record<string, unknown>} changes
 * @returns {string|null} 新しい YAML（項目が 1 つも無くなり、もともと無かったなら null）
 */
export function setProps(yamlText, changes) {
  const before = readProps(yamlText)
  if (before.error) throw new Error('メタ情報を読めないので、書き換えられない: ' + before.error)
  let dirty = false
  for (const [k, v] of Object.entries(changes)) {
    if (v === undefined ? k in before.props : !sameValue(before.props[k], v)) dirty = true
  }
  if (!dirty) return yamlText

  const doc = parseDocument(yamlText ?? '')
  if (!isMap(doc.contents)) doc.contents = doc.createNode({})
  for (const [k, v] of Object.entries(changes)) {
    if (v === undefined) doc.delete(k)
    else doc.set(k, v)
  }
  if (doc.contents.items.length === 0) return yamlText == null ? null : ''
  return doc.toString({ lineWidth: 0 }).replace(/\n$/, '')
}

function sameValue(a, b) {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => sameValue(x, b[i]))
  if (a instanceof Date && b instanceof Date) return a.getTime() === b.getTime()
  return false
}

/** `tags` の値（文字 1 つ、配列、`a, b` の形）を、文字の配列にそろえる */
export function asList(value) {
  if (value == null || value === '') return []
  const arr = Array.isArray(value) ? value : String(value).split(/[,、]/)
  return arr.map((x) => String(x).trim().replace(/^#/, '')).filter(Boolean)
}

/** `publish` の値を、真偽にそろえる（`true`・`yes`・`公開` などを真とみなす） */
export function asBool(value) {
  if (value === true) return true
  if (typeof value === 'string') return /^(true|yes|on|1)$/i.test(value.trim())
  return value === 1
}
