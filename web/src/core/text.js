// 文字の扱いの小さな道具。画面には触れない。

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg|avif|heic|heif|bmp|tiff?)$/i

/** 画像のファイルの名前か */
export function isImagePath(path) {
  return IMAGE_EXT.test(path)
}

/**
 * 題名を、突き合わせ用の形にそろえる。
 * 大文字と小文字、前後の空白、続いた空白の違いを無視する（Obsidian と Cosense に合わせる）。
 */
export function titleKey(title) {
  return String(title).normalize('NFC').trim().replace(/[\s\u3000_]+/g, ' ').toLowerCase()
}

/** パスの最後の部分（フォルダを除いた名前） */
export function baseName(path) {
  const i = path.lastIndexOf('/')
  return i < 0 ? path : path.slice(i + 1)
}

/** パスのフォルダの部分（末尾の / なし。直下なら空文字） */
export function dirName(path) {
  const i = path.lastIndexOf('/')
  return i < 0 ? '' : path.slice(0, i)
}

/** ノートのファイルのパスから題名を作る（フォルダと .md を除く） */
export function titleFromPath(path) {
  return baseName(path).replace(/\.md$/i, '')
}

/** `a/b/../c` や `./c` をほどいて、保管庫の中のパスにする。保管庫の外に出るなら null */
export function normalizePath(path) {
  const out = []
  for (const part of path.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') {
      if (!out.length) return null
      out.pop()
    } else out.push(part)
  }
  return out.join('/')
}

/** ファイル名に使えない字を、題名から取り除く */
export function safeTitle(title) {
  return String(title)
    .normalize('NFC')
    .replace(/[\\/:*?"<>|#^\[\]\u0000-\u001f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim()
}

/** 題名から、URL 用の名前を作る（`name` が無いノート用） */
export function slugFromTitle(title) {
  return String(title)
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '-')
    .replace(/[\\/:*?"<>|#%&+=;,.'`^\[\](){}!@$~]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

/** HTML に埋める文字を逃がす */
export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
}

/** Markdown の記号を落として、ふつうの文にする（カードの冒頭の文に使う） */
export function plainText(body) {
  const lines = []
  let fence = null
  for (const raw of body.split(/\r?\n/)) {
    const f = /^\s{0,3}(`{3,}|~{3,})/.exec(raw)
    if (f) {
      if (!fence) fence = f[1][0]
      else if (f[1][0] === fence) fence = null
      continue
    }
    if (fence) continue
    let s = raw
      .replace(/!\[\[[^\]]*\]\]/g, '')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[\[([^\]|#]*)(?:#[^\]|]*)?\|([^\]]*)\]\]/g, '$2')
      .replace(/\[\[([^\]|#]*)(?:#[^\]|]*)?\]\]/g, '$1')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/^\s{0,3}#{1,6}\s+/, '')
      .replace(/^\s*>+\s?/, '')
      .replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/, '')
      .replace(/(\*\*|__|~~|`)/g, '')
      .replace(/(^|[\s(])[*_]([^*_\s][^*_]*)[*_](?=$|[\s).,、。])/g, '$1$2')
      .trim()
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(s)) continue
    if (s) lines.push(s)
  }
  return lines.join(' ')
}

/** 冒頭の文（長さを切る） */
export function excerpt(body, max = 140) {
  const t = plainText(body)
  return t.length > max ? t.slice(0, max).trimEnd() + '…' : t
}

/** いまの日時を `YYYY-MM-DD HH:mm` の形にする */
export function formatDateTime(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}`
}

/** ノートに書かれた日時（`2026-12-19 04:20` や `2026-12-19T04:20:00`）を、ミリ秒にする。読めなければ null */
export function parseDateTime(value) {
  if (value == null || value === '') return null
  if (value instanceof Date) return value.getTime()
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(String(value).trim())
  if (!m) return null
  const t = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)).getTime()
  return Number.isNaN(t) ? null : t
}

/** 文字の並びが、順番どおりに含まれるか（切り替えの窓のあいまい検索） */
export function subsequenceScore(needle, hay) {
  let i = 0
  let score = 0
  let last = -2
  for (let j = 0; j < hay.length && i < needle.length; j++) {
    if (hay[j] === needle[i]) {
      score += j === last + 1 ? 3 : 1
      last = j
      i++
    }
  }
  return i === needle.length ? score : 0
}
