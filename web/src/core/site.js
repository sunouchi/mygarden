// 公開するサイトを書き出す。画面にもファイルにも触れない（読む・変える働きは、外から受け取る）。
// 決まり:
//  - 出すのは、公開の印（publish: true）のあるノートだけ
//  - 写真は、ノートの public_images に書いたものだけ。ほかの写真は、ページにもファイルの置き場にも出さない
//  - 出す写真からは、付帯情報を取り除く。取り除けない写真は、出さない
//  - 非公開のノート・まだ無いノートへのリンクは、文字だけにする

import { MarkdownIt } from '../../vendor/core.js'
import { asList } from './frontmatter.js'
import { titleFromPath, slugFromTitle, escapeHtml, formatDateTime, isImagePath, excerpt } from './text.js'
import { stripMetadata, canStrip, hashBytes, hashText } from './imagemeta.js'

const CONVERTIBLE = /\.(heic|heif|tiff?|bmp|avif)$/i
const TAG_RE = /(^|[\s\u3000(（「『、。])#([^\s\u3000#\[\]()（）「」『』、。,.!?:;"'`<>|]+)/g

function extOf(path) {
  const m = /\.([a-z0-9]+)$/i.exec(path)
  return m ? m[1].toLowerCase() : ''
}

function normalizeBase(basePath) {
  let b = String(basePath || '/').trim()
  if (!b.startsWith('/')) b = '/' + b
  if (!b.endsWith('/')) b += '/'
  return b.replace(/\/{2,}/g, '/')
}

function noteHash(n) {
  const p = n.props
  return hashText(JSON.stringify([n.title, n.body, p.status ?? null, p.type ?? null, n.tags, p.name ?? null, asList(p.public_images), p.updated_at ?? null]))
}

function assignSlugs(notes) {
  const used = new Set(['_assets', '_img', 'index.html'])
  const slugs = new Map()
  for (const n of [...notes].sort((a, b) => a.created - b.created || (a.path < b.path ? -1 : 1))) {
    const base = slugFromTitle(n.props.name ? String(n.props.name) : n.title) || 'note'
    let slug = base
    for (let i = 2; used.has(slug); i++) slug = `${base}-${i}`
    used.add(slug)
    slugs.set(n.path, slug)
  }
  return slugs
}

/**
 * 何が出て、何が出ないかを調べる（書き出しはしない）。
 * @param {{garden: import('./garden.js').Garden, previous?: object|null}} opt previous は、前に公開したときの控え
 */
export function planSite({ garden, previous = null }) {
  const pub = garden
    .all()
    .filter((n) => n.publish)
    .sort((a, b) => b.updated - a.updated)
  const slugs = assignSlugs(pub)
  const prev = (previous && previous.notes) || {}
  const notes = pub.map((n) => {
    const slug = slugs.get(n.path)
    const hash = noteHash(n)
    const p = prev[n.path]
    return { note: n, slug, hash, state: !p ? 'new' : p.hash !== hash || p.slug !== slug ? 'changed' : 'same' }
  })
  const removed = Object.entries(prev)
    .filter(([path]) => !slugs.has(path))
    .map(([path, v]) => ({ path, title: v.title ?? titleFromPath(path), slug: v.slug }))
  const out = []
  const withheld = []
  for (const n of pub) {
    const seen = new Set()
    for (const im of n.images) {
      const path = garden.resolveImage(n, im.src)
      if (!path || seen.has(path)) continue
      seen.add(path)
      const ext = extOf(path)
      if (!garden.isPublicImage(n, im.src)) withheld.push({ note: n, path, src: im.src, reason: 'private' })
      else out.push({ note: n, path, src: im.src, convert: !canStrip(ext) })
    }
  }
  return { notes, removed, images: { out, withheld }, slugs }
}

function makeMarkdown(env) {
  const md = new MarkdownIt({ html: false, linkify: true, breaks: true })
  const { garden, slugs, base, imageOut } = env

  const noteHref = (title) => {
    const n = garden.byTitle(title)
    return n && slugs.has(n.path) ? base + encodeURIComponent(slugs.get(n.path)) + '/' : null
  }
  const imageHref = (src) => {
    const path = garden.resolveImage(env.note, src)
    return path && garden.isPublicImage(env.note, src) ? (imageOut.get(path) ?? null) : null
  }
  env.noteHref = noteHref

  // [[題名]] と ![[画像]]
  md.inline.ruler.before('link', 'wikilink', (state, silent) => {
    const src = state.src
    let start = state.pos
    let embed = false
    if (src.charCodeAt(start) === 0x21 && src.startsWith('[[', start + 1)) {
      embed = true
      start++
    } else if (!src.startsWith('[[', start)) return false
    const end = src.indexOf(']]', start + 2)
    if (end < 0) return false
    const inner = src.slice(start + 2, end)
    if (!inner.trim() || /[\[\]\n]/.test(inner)) return false
    if (!silent) {
      const token = state.push('wikilink', '', 0)
      token.meta = { inner, embed }
    }
    state.pos = end + 2
    return true
  })
  md.renderer.rules.wikilink = (tokens, i) => {
    const { inner, embed } = tokens[i].meta
    const bar = inner.indexOf('|')
    const target = (bar < 0 ? inner : inner.slice(0, bar)).trim()
    const alias = bar < 0 ? '' : inner.slice(bar + 1).trim()
    const name = target.split('#')[0].trim()
    if (isImagePath(name)) {
      if (!embed) return escapeHtml(alias || name)
      const href = imageHref(name)
      return href ? `<img src="${escapeHtml(href)}" alt="${escapeHtml(/^\d+(x\d+)?$/.test(alias) ? '' : alias)}" loading="lazy">` : ''
    }
    const title = titleFromPath(name)
    const label = escapeHtml(alias || title)
    const href = noteHref(title)
    return href ? `<a class="wikilink" href="${href}">${label}</a>` : `<span class="nolink">${label}</span>`
  }

  // ![](画像): 公開する写真だけを出す。ほかは、跡を残さない
  md.renderer.rules.image = (tokens, i) => {
    const token = tokens[i]
    let src = token.attrGet('src') ?? ''
    const alt = token.children ? token.children.map((c) => c.content).join('') : ''
    if (/^[a-z][a-z0-9+.-]*:/i.test(src)) {
      return /^https?:/i.test(src) ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(alt)}" loading="lazy" referrerpolicy="no-referrer">` : ''
    }
    try {
      src = decodeURIComponent(src)
    } catch {}
    const href = imageHref(src.split('#')[0])
    return href ? `<img src="${escapeHtml(href)}" alt="${escapeHtml(alt)}" loading="lazy">` : ''
  }

  // [文字](先): ノートへのリンクは、公開のノートならつなぐ。保管庫の中のほかのファイルへは、つながない
  const plainLink = new WeakSet()
  md.renderer.rules.link_open = (tokens, i, options, _env, self) => {
    const token = tokens[i]
    let href = token.attrGet('href') ?? ''
    if (/^(https?:|mailto:)/i.test(href)) {
      token.attrSet('rel', 'noopener noreferrer')
      return self.renderToken(tokens, i, options)
    }
    if (href.startsWith('#')) return self.renderToken(tokens, i, options)
    try {
      href = decodeURIComponent(href)
    } catch {}
    const path = href.split('#')[0]
    const to = /\.md$/i.test(path) ? noteHref(titleFromPath(path)) : null
    if (!to) {
      plainLink.add(token)
      for (let j = i + 1; j < tokens.length; j++) {
        if (tokens[j].type === 'link_close' && tokens[j].level === token.level) {
          plainLink.add(tokens[j])
          break
        }
      }
      return '<span class="nolink">'
    }
    token.attrSet('href', to)
    token.attrJoin('class', 'wikilink')
    return self.renderToken(tokens, i, options)
  }
  md.renderer.rules.link_close = (tokens, i, options, _env, self) => (plainLink.has(tokens[i]) ? '</span>' : self.renderToken(tokens, i, options))

  // #タグ と、やること（- [ ]）
  md.core.ruler.push('garden_text', (state) => {
    for (const block of state.tokens) {
      if (block.type !== 'inline' || !block.children) continue
      const out = []
      let depth = 0
      let first = true
      for (const t of block.children) {
        if (t.type === 'link_open') depth++
        if (t.type === 'link_close') depth--
        if (t.type !== 'text' || depth > 0) {
          out.push(t)
          first = false
          continue
        }
        let text = t.content
        if (first) {
          const m = /^\[([ xX])\]\s+/.exec(text)
          if (m && block.level > 0) {
            const box = new state.Token('html_inline', '', 0)
            box.content = `<input type="checkbox" disabled${m[1] === ' ' ? '' : ' checked'}> `
            out.push(box)
            text = text.slice(m[0].length)
          }
        }
        first = false
        let last = 0
        for (const m of text.matchAll(TAG_RE)) {
          if (/^\d+$/.test(m[2])) continue
          const from = m.index + m[1].length
          if (from > last) {
            const tt = new state.Token('text', '', 0)
            tt.content = text.slice(last, from)
            out.push(tt)
          }
          const tag = new state.Token('html_inline', '', 0)
          const href = noteHref(m[2])
          tag.content = href ? `<a class="tag" href="${href}">#${escapeHtml(m[2])}</a>` : `<span class="tag">#${escapeHtml(m[2])}</span>`
          out.push(tag)
          last = from + 1 + m[2].length
        }
        if (last < text.length) {
          const tt = new state.Token('text', '', 0)
          tt.content = text.slice(last)
          out.push(tt)
        }
      }
      block.children = out
    }
  })
  return md
}

function renderBody(note, env) {
  env.note = note
  let html = env.md.render(note.body)
  // 出さない写真だけだった段落は、段落ごと消す
  html = html.replace(/<p>(?:\s|<br\s*\/?>)*<\/p>\n?/g, '').replace(/^(?:\s*<br\s*\/?>\s*)+|(?:\s*<br\s*\/?>\s*)+(?=<\/p>)/gm, '')
  html = html.replace(/<p>(?:\s*<br\s*\/?>\s*)+/g, '<p>')
  return html
}

function dateOnly(ms) {
  return ms ? formatDateTime(new Date(ms)).slice(0, 10) : ''
}

function page({ site, base, title, description, canonical, body }) {
  const full = title ? `${title} — ${site.title}` : site.title
  return `<!doctype html>
<html lang="${escapeHtml(site.language || 'ja')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(full)}</title>
${description ? `<meta name="description" content="${escapeHtml(description)}">\n` : ''}<meta property="og:title" content="${escapeHtml(full)}">
<meta property="og:type" content="article">
${canonical ? `<link rel="canonical" href="${escapeHtml(canonical)}">\n` : ''}<link rel="stylesheet" href="${base}_assets/site.css">
</head>
<body>
<header class="top"><a href="${base}">${escapeHtml(site.title)}</a></header>
<main>
${body}
</main>
</body>
</html>
`
}

function card(n, env, how = '') {
  const href = env.base + encodeURIComponent(env.slugs.get(n.path)) + '/'
  return `<a class="card" href="${href}">${how ? `<span class="how">${escapeHtml(how)}</span>` : ''}<span class="name">${escapeHtml(n.title)}</span><span class="text">${escapeHtml(excerpt(n.body, 80))}</span></a>`
}

function renderNotePage(entry, env, site) {
  const n = entry.note
  const html = renderBody(n, env)
  const p = n.props
  const meta = []
  if (p.status != null && p.status !== '') meta.push(['状態', escapeHtml(String(p.status))])
  if (p.type != null && p.type !== '') meta.push(['種類', escapeHtml(String(p.type))])
  const tags = asList(p.tags)
  if (tags.length) {
    meta.push([
      'タグ',
      tags
        .map((t) => {
          const href = env.noteHref(t)
          return href ? `<a class="tag" href="${href}">#${escapeHtml(t)}</a>` : `<span class="tag">#${escapeHtml(t)}</span>`
        })
        .join(' '),
    ])
  }
  if (n.updated) meta.push(['更新', `<time datetime="${dateOnly(n.updated)}">${dateOnly(n.updated)}</time>`])

  const isPublic = (x) => env.slugs.has(x.path)
  const rel = env.garden.related(n.path, isPublic)
  let related = ''
  if (rel.links.length) {
    related += `<section><h2>関連ノート — リンク</h2><div class="cards">${rel.links.map((l) => card(l.note, env, l.out && l.back ? '↔ 互いにリンク' : l.back ? '← ここへのリンク' : '')).join('')}</div></section>`
  }
  for (const g of rel.groups) {
    const label = (g.kind === 'tag' && !g.note ? '#' : '') + escapeHtml(g.title)
    const head = g.note ? `<a href="${env.base + encodeURIComponent(env.slugs.get(g.note.path))}/">${label}</a>` : `<b>${label}</b>`
    related += `<section><h2>関連ノート — ${head} につながる</h2><div class="cards">${g.items.map((x) => card(x, env)).join('')}</div></section>`
  }
  const body = `<article>
<h1>${escapeHtml(n.title)}</h1>
${meta.length ? `<dl class="meta">${meta.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>` : ''}
<div class="body">
${html}</div>
</article>
${related ? `<nav class="related" aria-label="関連ノート">${related}</nav>` : ''}`
  const canonical = site.url ? site.url.replace(/\/+$/, '') + env.base + encodeURIComponent(entry.slug) + '/' : ''
  return page({ site, base: env.base, title: n.title, description: excerpt(n.body, 120), canonical, body })
}

function renderIndexPage(entries, env, site) {
  const cards = entries
    .map((e) => {
      const n = e.note
      const status = n.props.status != null && n.props.status !== '' ? escapeHtml(String(n.props.status)) : ''
      return `<a class="card big" href="${env.base + encodeURIComponent(e.slug)}/"><span class="name">${escapeHtml(n.title)}</span><span class="text">${escapeHtml(excerpt(n.body, 110))}</span><span class="foot"><span>${status}</span><time>${dateOnly(n.updated)}</time></span></a>`
    })
    .join('\n')
  const body = `<div class="index">
<h1>${escapeHtml(site.title)}</h1>
<p class="count">ノート ${entries.length}</p>
<div class="cards wide">
${cards}
</div>
</div>`
  const canonical = site.url ? site.url.replace(/\/+$/, '') + env.base : ''
  return page({ site, base: env.base, title: '', description: '', canonical, body })
}

/**
 * サイトを書き出す。
 * @param {object} opt
 * @param {import('./garden.js').Garden} opt.garden
 * @param {object} opt.config 保管庫の設定（site.title・site.basePath・site.url）
 * @param {ReturnType<typeof planSite>} opt.plan
 * @param {(path: string) => Promise<Uint8Array>} opt.readBinary 保管庫のファイルを読む
 * @param {(path: string) => Promise<{bytes: Uint8Array, ext: string}>} [opt.convertImage] 付帯情報を消せない形式を、JPEG に直す
 * @returns {Promise<{files: {path: string, text?: string, bytes?: Uint8Array}[], manifest: object, warnings: {path: string, note: string, message: string}[]}>}
 */
export async function buildSite({ garden, config, plan, readBinary, convertImage = null, now = new Date() }) {
  const site = { title: 'ノート', language: 'ja', url: '', ...(config.site ?? {}) }
  const base = normalizeBase(site.basePath)
  const dir = base.replace(/^\/|\/$/g, '')
  const P = (p) => (dir ? dir + '/' : '') + p
  const files = []
  const warnings = []
  const imageOut = new Map()
  for (const im of plan.images.out) {
    if (imageOut.has(im.path)) continue
    try {
      let bytes = await readBinary(im.path)
      let ext = extOf(im.path)
      if (!canStrip(ext)) {
        if (!convertImage || !CONVERTIBLE.test(im.path)) throw new Error('この形式は、付帯情報を消せないので出さない')
        const conv = await convertImage(im.path)
        bytes = conv.bytes
        ext = conv.ext
      }
      const r = stripMetadata(bytes, ext)
      if (!r.ok) throw new Error('付帯情報を消せなかったので出さない')
      const name = hashBytes(r.bytes) + '.' + (ext === 'jpeg' ? 'jpg' : ext)
      files.push({ path: P('_img/' + name), bytes: r.bytes })
      imageOut.set(im.path, base + '_img/' + name)
    } catch (e) {
      warnings.push({ path: im.path, note: im.note.title, message: String(e.message ?? e) })
    }
  }
  const env = { garden, slugs: plan.slugs, base, imageOut, note: null }
  env.md = makeMarkdown(env)
  for (const entry of plan.notes) files.push({ path: P(entry.slug + '/index.html'), text: renderNotePage(entry, env, site) })
  files.push({ path: P('index.html'), text: renderIndexPage(plan.notes, env, site) })
  files.push({ path: P('_assets/site.css'), text: SITE_CSS })
  // 置いた画像を、その場で開いても動くものが走らないようにする（Cloudflare Pages が読む）
  files.push({ path: '_headers', text: `${base}_img/*\n  Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox\n  X-Content-Type-Options: nosniff\n` })
  const manifest = {
    version: 1,
    at: now.toISOString(),
    basePath: base,
    notes: Object.fromEntries(plan.notes.map((e) => [e.note.path, { slug: e.slug, title: e.note.title, hash: e.hash }])),
    images: imageOut.size,
  }
  return { files, manifest, warnings }
}

export const SITE_CSS = `:root{--bg:#ececea;--paper:#fff;--ink:#16161a;--sub:#5a5a63;--line:#e3e3e0;--accent:#2438e0;--font:'Avenir Next','Hiragino Sans','Hiragino Kaku Gothic ProN','Yu Gothic','Noto Sans JP',system-ui,sans-serif;--mono:'SF Mono',ui-monospace,Menlo,Consolas,monospace}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--font);font-size:16px;line-height:1.95;-webkit-font-smoothing:antialiased}
a{color:var(--accent);text-decoration:none}
a:hover{text-decoration:underline;text-underline-offset:3px}
.top{height:52px;display:flex;align-items:center;padding:0 24px;font-size:13px;font-weight:700}
.top a{color:var(--ink)}
main{max-width:848px;margin:0 auto;padding:12px 24px 96px}
article{padding:48px 72px 56px;background:var(--paper);border-radius:14px;box-shadow:0 1px 2px rgba(22,22,26,.06),0 14px 32px -10px rgba(22,22,26,.18),0 48px 90px -36px rgba(22,22,26,.28)}
h1{margin:0;font-size:44px;line-height:1.2;font-weight:900;letter-spacing:.01em;overflow-wrap:anywhere}
.meta{margin:18px 0 0;padding:12px 0;display:flex;flex-wrap:wrap;gap:6px 28px;border-top:1px solid var(--ink);border-bottom:1px solid var(--line);font-size:13px}
.meta div{display:flex;align-items:baseline;gap:10px}
.meta dt{font-family:var(--mono);font-size:11px;color:var(--sub)}
.meta dd{margin:0}
.body{margin-top:18px;overflow-wrap:anywhere}
.body h1{font-size:30px;font-weight:800;line-height:1.5;margin:28px 0 6px}
.body h2{font-size:24px;font-weight:700;line-height:1.5;margin:26px 0 4px}
.body h3{font-size:19px;font-weight:700;line-height:1.5;margin:20px 0 2px}
.body h4,.body h5,.body h6{font-size:16px;font-weight:700;margin:16px 0 0}
.body p{margin:0 0 6px}
.body ul,.body ol{margin:0 0 6px;padding-left:1.5em}
.body li>ul,.body li>ol{margin:0}
.body li:has(>input[type=checkbox]){list-style:none;margin-left:-1.4em}
.body input[type=checkbox]{width:1em;height:1em;margin:0 .3em 0 0;vertical-align:-.12em;accent-color:var(--accent)}
.body img{display:block;max-width:100%;height:auto;margin:10px 0;border-radius:8px;box-shadow:0 0 0 1px var(--line)}
.body blockquote{margin:6px 0;padding:0 0 0 16px;border-left:3px solid var(--ink);color:var(--sub)}
.body code{font-family:var(--mono);font-size:.86em;background:#f7f7f5;border-radius:5px;padding:2px 5px;box-shadow:0 0 0 1px var(--line) inset}
.body pre{margin:8px 0;padding:10px 14px;border-radius:8px;background:#f7f7f5;overflow-x:auto;line-height:1.75}
.body pre code{padding:0;box-shadow:none;background:none;font-size:13px}
.body hr{border:0;border-top:1px solid var(--line);margin:18px 0}
.body table{border-collapse:collapse;font-size:14px;margin:8px 0}
.body th,.body td{border:1px solid var(--line);padding:4px 10px}
.nolink{color:inherit}
.tag{color:var(--accent)}
.related{margin-top:28px}
.related section{padding-top:14px;margin-top:22px;border-top:1px solid var(--ink)}
.related h2,.count{margin:0 0 10px;font-family:var(--mono);font-size:11px;font-weight:500;color:var(--sub)}
.related h2 a,.related h2 b{font-family:var(--font);font-size:12px;font-weight:700}
.cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:12px}
.card{min-height:104px;padding:11px 12px;border-radius:10px;background:var(--paper);border:1px solid var(--line);box-shadow:0 6px 14px -8px rgba(22,22,26,.3);color:var(--ink);display:flex;flex-direction:column;gap:4px;line-height:1.5;transition:transform .12s}
.card:hover{text-decoration:none;transform:translateY(-2px)}
.card .how{font-family:var(--mono);font-size:10px;color:var(--sub)}
.card .name{font-size:14px;font-weight:700;line-height:1.35}
.card .text{font-size:11px;color:var(--sub);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.index{padding-top:12px}
.index h1{padding-bottom:14px;border-bottom:1px solid var(--ink);margin-bottom:12px}
.cards.wide{grid-template-columns:repeat(auto-fill,minmax(232px,1fr));gap:16px}
.card.big{min-height:160px;padding:14px 16px 12px;border:0;border-radius:12px;box-shadow:0 1px 2px rgba(22,22,26,.06),0 10px 22px -12px rgba(22,22,26,.3)}
.card.big .name{font-size:17px;font-weight:800}
.card.big .text{font-size:12px;line-height:1.6;-webkit-line-clamp:4}
.card.big .foot{margin-top:auto;padding-top:6px;display:flex;justify-content:space-between;font-family:var(--mono);font-size:10px;color:var(--sub)}
@media (max-width:720px){main{padding:4px 0 64px}article{padding:32px 22px 40px;border-radius:0}h1{font-size:32px}.related,.index{padding-left:22px;padding-right:22px}}
`
