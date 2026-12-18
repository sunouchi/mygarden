// 右ペインの Claude。持ち主の手元の Claude Code（自分の契約の Claude）に相談する。
// Claude は、保管庫を読む・探す・Web を調べる、だけができる。ノートは書き換えない。

import { call, on } from './bridge.js'
import { MarkdownIt } from '../vendor/core.js'
import { h, add, clear, isComposingKey, icon } from './ui/dom.js'
import './ui/hints.js'

const md = new MarkdownIt({ html: false, linkify: true, breaks: true })

// [[題名]] は、押すとそのノートを開くリンクにする
md.inline.ruler.before('link', 'wikilink', (state, silent) => {
  const src = state.src
  if (!src.startsWith('[[', state.pos)) return false
  const end = src.indexOf(']]', state.pos + 2)
  if (end < 0) return false
  const inner = src.slice(state.pos + 2, end)
  if (!inner.trim() || /[\[\]\n]/.test(inner)) return false
  if (!silent) {
    const bar = inner.indexOf('|')
    const token = state.push('wikilink', '', 0)
    token.meta = { title: (bar < 0 ? inner : inner.slice(0, bar)).split('#')[0].trim(), label: (bar < 0 ? inner : inner.slice(bar + 1)).trim() }
  }
  state.pos = end + 2
  return true
})
md.renderer.rules.wikilink = (tokens, i) => {
  const { title, label } = tokens[i].meta
  return `<a class="notelink" data-note="${md.utils.escapeHtml(title)}">${md.utils.escapeHtml(label)}</a>`
}

const TOOL_LABEL = {
  Read: 'ノートを読んでいる',
  Grep: '保管庫の中を探している',
  Glob: 'ファイルを探している',
  WebSearch: 'Web を調べている',
  WebFetch: 'ページを読んでいる',
}

function toolDetail(name, input) {
  if (!input) return ''
  if (name === 'Read') return String(input.file_path ?? '').split('/').pop()
  if (name === 'Grep') return String(input.pattern ?? '')
  if (name === 'Glob') return String(input.pattern ?? '')
  if (name === 'WebSearch') return String(input.query ?? '')
  if (name === 'WebFetch') return String(input.url ?? '')
  return ''
}

const state = {
  sessionId: null,
  running: false,
  context: { title: null, path: null },
  useNote: true,
  /** いま書いている答えのかたまり */
  textBlock: null,
  tools: new Map(),
  streamed: false,
  /** まだ画面に描いていない、答えのかたまり */
  unpainted: new Set(),
}

const el = {
  log: h('div.log2', { role: 'log', 'aria-live': 'polite' }),
  ctx: h('button.ctx', { title: 'いま開いているノートを、相談に添える・添えない', onclick: () => toggleNote() }),
  input: h('textarea', { rows: 2, placeholder: 'Claude に相談する', 'aria-label': 'Claude への相談', spellcheck: 'false' }),
  send: h('button.send', { 'aria-label': '送る', title: '送る（Enter）', onclick: () => submit() }, icon('send')),
  stop: h('button.btn.small', { hidden: true, onclick: () => stop() }, '止める'),
  status: h('span.status'),
}

/** ノートで選んだ文を、引用として入力欄に入れる */
async function takeQuote() {
  const r = await call('claude.takeQuote').catch(() => null)
  const text = r && r.text ? String(r.text).trim() : ''
  if (text) {
    const quoted = text
      .split('\n')
      .map((line) => '> ' + line)
      .join('\n')
    const before = el.input.value.replace(/\s+$/, '')
    el.input.value = (before ? before + '\n\n' : '') + quoted + '\n\n'
    fit()
  }
  el.input.focus()
  el.input.setSelectionRange(el.input.value.length, el.input.value.length)
  el.input.scrollTop = el.input.scrollHeight
}

function build() {
  const root = document.getElementById('claude')
  add(clear(root), 
    h('header', null, icon('lock'), h('span.readonly', null, '保管庫を読むだけ。ノートは書き換えません'), h('span.grow'), h('button.linkbtn', { onclick: () => reset() }, '新しい相談')),
    el.log,
    h('div.composer', null, el.ctx, el.input, h('div.row', null, el.status, h('span.grow'), el.stop, el.send)),
  )
  el.input.addEventListener('input', fit)
  // Esc: ノートの本文へ戻る（日本語の変換の途中と、札を出しているときは、そちらの Esc）
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || isComposingKey(e) || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return
    e.preventDefault()
    call('app.focusMain').catch(() => {})
  })
  el.input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !isComposingKey(e)) {
      e.preventDefault()
      submit()
    }
  })
  el.log.addEventListener('click', (e) => {
    const a = e.target.closest('a')
    if (!a) return
    e.preventDefault()
    if (a.dataset.note) call('app.openNote', { title: a.dataset.note }).catch(() => {})
    else if (/^https?:/i.test(a.getAttribute('href') ?? '')) call(e.altKey ? 'app.openExternal' : 'app.openURL', { url: a.href }).catch(() => {})
  })
  empty()
  renderContext()
}

function empty() {
  add(clear(el.log), 
    h(
      'div.hello',
      null,
      h('p', null, '保管庫のノートを読んだうえで、調べものや考えごとを手伝います。'),
      h(
        'ul',
        null,
        ['このノートと関係の深いノートは？', 'この考えに、反対の立場はある？', 'ここに書いたことの出典を調べて'].map((t) =>
          h('li', null, h('button', { onclick: () => ((el.input.value = t), fit(), el.input.focus()) }, t)),
        ),
      ),
    ),
  )
}

function fit() {
  el.input.style.height = 'auto'
  el.input.style.height = Math.min(el.input.scrollHeight, 180) + 'px'
}

function renderContext() {
  const t = state.context.title
  el.ctx.hidden = !t
  el.ctx.textContent = t ? (state.useNote ? `「${t}」を見ながら` : `「${t}」は添えない`) : ''
  el.ctx.classList.toggle('is-off', !state.useNote)
}

function toggleNote() {
  state.useNote = !state.useNote
  renderContext()
}

function scrollDown() {
  el.log.scrollTop = el.log.scrollHeight
}

function nearBottom() {
  return el.log.scrollHeight - el.log.scrollTop - el.log.clientHeight < 80
}

/** 答えのかたまりを、いまの文で描く */
function paint(b) {
  if (b.frame) cancelAnimationFrame(b.frame)
  if (b.timer) clearTimeout(b.timer)
  b.frame = 0
  b.timer = 0
  state.unpainted.delete(b)
  b.box.innerHTML = md.render(b.text)
}

function setRunning(on, text = '') {
  // 終わったら、描き残しを必ず描く（窓が隠れていると、描画のタイミングが来ないことがある）
  if (!on) for (const b of [...state.unpainted]) paint(b)
  state.running = on
  el.send.hidden = on
  el.stop.hidden = !on
  el.status.textContent = text
}

async function submit() {
  const text = el.input.value.trim()
  if (!text || state.running) return
  if (el.log.querySelector('.hello')) clear(el.log)
  const c = state.context
  const withNote = state.useNote && c.title
  add(el.log, h('div.msg.me', null, withNote ? h('span.with', null, `「${c.title}」を見ながら`) : null, h('p', null, text)))
  el.input.value = ''
  fit()
  state.textBlock = null
  state.tools.clear()
  state.streamed = false
  setRunning(true, '考えている…')
  scrollDown()
  try {
    await call('claude.send', { text, sessionId: state.sessionId, noteTitle: withNote ? c.title : null, notePath: withNote ? c.path : null })
  } catch (e) {
    fail(e.message)
  }
}

function stop() {
  call('claude.stop').catch(() => {})
  setRunning(false, '止めた')
}

function reset() {
  if (state.running) stop()
  state.sessionId = null
  setRunning(false)
  empty()
  el.input.focus()
}

function fail(message) {
  add(el.log, h('div.msg.err', { role: 'alert' }, message))
  setRunning(false)
  scrollDown()
}

function appendText(text) {
  const stick = nearBottom()
  if (!state.textBlock) {
    const box = h('div.msg.ai')
    add(el.log, box)
    state.textBlock = { box, text: '', frame: 0, timer: 0 }
  }
  const b = state.textBlock
  b.text += text
  if (!b.frame && !b.timer) {
    // 次の描画のタイミングか、少しあとか、早いほうで描く
    const draw = () => {
      paint(b)
      if (stick) scrollDown()
    }
    state.unpainted.add(b)
    b.frame = requestAnimationFrame(draw)
    b.timer = setTimeout(draw, 150)
  }
}

function toolLine(id, name, input) {
  const stick = nearBottom()
  let row = state.tools.get(id)
  if (!row) {
    row = h('div.tool', null, h('span.what'), h('span.detail'))
    add(el.log, row)
    state.tools.set(id, row)
    state.textBlock = null
  }
  row.firstChild.textContent = TOOL_LABEL[name] ?? name
  const detail = toolDetail(name, input)
  if (detail) row.lastChild.textContent = detail
  if (stick) scrollDown()
}

/** Claude Code が 1 行ずつ出す知らせ（stream-json）を読む */
function onLine(ev) {
  if (!ev || typeof ev !== 'object') return
  if (ev.session_id) state.sessionId = ev.session_id
  if (ev.type === 'stream_event') {
    const e = ev.event ?? {}
    if (e.type === 'content_block_start') {
      const b = e.content_block ?? {}
      if (b.type === 'tool_use') {
        toolLine(b.id, b.name, null)
        el.status.textContent = (TOOL_LABEL[b.name] ?? b.name) + '…'
      } else if (b.type === 'thinking') el.status.textContent = '考えている…'
      else if (b.type === 'text') {
        state.textBlock = null
        el.status.textContent = '書いている…'
      }
    } else if (e.type === 'content_block_delta' && e.delta && e.delta.type === 'text_delta') {
      state.streamed = true
      appendText(e.delta.text ?? '')
    }
    return
  }
  if (ev.type === 'assistant') {
    for (const part of ev.message?.content ?? []) {
      if (part.type === 'tool_use') toolLine(part.id, part.name, part.input)
      else if (part.type === 'text' && !state.streamed) appendText(part.text ?? '')
    }
    return
  }
  if (ev.type === 'result') {
    if (ev.is_error) fail(typeof ev.result === 'string' && ev.result ? ev.result : 'Claude が、答えを出せずに終わった')
    else {
      if (!state.streamed && typeof ev.result === 'string' && ev.result && !state.textBlock) appendText(ev.result)
      setRunning(false)
    }
  }
}

on('claude.event', (ev) => onLine(ev.line))
on('claude.done', (ev) => {
  if (!state.running) return
  if (ev && ev.code && ev.code !== 0) fail(ev.message || `Claude Code が、途中で終わった（終了の番号 ${ev.code}）`)
  else setRunning(false)
})
on('claude.error', (ev) => fail(ev.message || 'Claude を動かせなかった'))
on('context', (ev) => {
  state.context = { title: ev.title ?? null, path: ev.path ?? null }
  renderContext()
})
// キーで右ペインへ移ってきた: 入力欄へ入る
on('focus', () => el.input.focus())
// ノートで選んだ文が、引用として届いた
on('quote', () => takeQuote())
// 押せる所に、札を出す・しまう
on('hints', () => globalThis.__gardenHints.toggle())

build()
// 開いたばかりのときは、入力欄へ入る。届いている引用があれば、入れる
takeQuote()
call('pane.getContext')
  .then((c) => {
    if (c) state.context = { title: c.title ?? null, path: c.path ?? null }
    renderContext()
  })
  .catch(() => {})
