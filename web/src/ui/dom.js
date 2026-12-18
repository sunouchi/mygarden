// 画面の部品を作る小さな道具。

/**
 * 要素を作る。
 * @param {string} tag `div.cls1.cls2` の形で、クラスも書ける
 * @param {object|null} [attrs] `onclick` などの on で始まるものは、出来事の受け手になる
 * @param {...(Node|string|null|false|Array)} children
 */
export function h(tag, attrs, ...children) {
  const [name, ...classes] = tag.split('.')
  const el = document.createElement(name || 'div')
  if (classes.length) el.className = classes.join(' ')
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue
      if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v)
      else if (k === 'class') el.className = (el.className ? el.className + ' ' : '') + v
      else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v)
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'hidden') el[k] = v
      else if (k === 'dataset') Object.assign(el.dataset, v)
      else el.setAttribute(k, v === true ? '' : String(v))
    }
  }
  append(el, children)
  return el
}

function append(el, children) {
  for (const c of children) {
    if (c == null || c === false) continue
    if (Array.isArray(c)) append(el, c)
    else el.append(c instanceof Node ? c : String(c))
  }
}

/** 子を足す。null と false は飛ばし、配列は中身を足す */
export function add(el, ...children) {
  append(el, children)
  return el
}

export function clear(el) {
  while (el.firstChild) el.firstChild.remove()
  return el
}

const ICONS = {
  sidebar: '<rect x="2" y="3" width="14" height="12" rx="2.5"/><path d="M7 3v12"/>',
  pane: '<rect x="2" y="3" width="14" height="12" rx="2.5"/><path d="M11 3v12"/>',
  graph: '<circle cx="4" cy="5" r="2"/><circle cx="14" cy="4" r="2"/><circle cx="10" cy="14" r="2"/><path d="M6 5l6-1M5 6.7l4 5.6M13.3 5.9l-2.6 6.2"/>',
  home: '<path d="M3 8l6-5 6 5v6.5a1 1 0 01-1 1H4a1 1 0 01-1-1z"/><path d="M7.5 15.5v-4h3v4"/>',
  back: '<path d="M11 4L6 9l5 5"/>',
  forward: '<path d="M7 4l5 5-5 5"/>',
  plus: '<path d="M9 4v10M4 9h10"/>',
  close: '<path d="M5 5l8 8M13 5l-8 8"/>',
  more: '<circle cx="4.5" cy="9" r="1" fill="currentColor"/><circle cx="9" cy="9" r="1" fill="currentColor"/><circle cx="13.5" cy="9" r="1" fill="currentColor"/>',
  search: '<circle cx="7.5" cy="7.5" r="5"/><path d="M11.5 11.5L16 16"/>',
  doc: '<path d="M4.5 2.5h6l3 3v10h-9z"/><path d="M10.5 2.5v3h3"/>',
  lock: '<rect x="4" y="8" width="10" height="7.5" rx="1.5"/><path d="M6.5 8V6a2.5 2.5 0 015 0v2"/>',
  pin: '<path d="M7 2.5h4M8 2.5v5l-2.5 3h7L10 7.5v-5M9 10.5v5"/>',
  send: '<path d="M9 14.5V4M4.5 8.5L9 4l4.5 4.5"/>',
  garden: '<circle cx="9" cy="5" r="2.2"/><circle cx="4.5" cy="13" r="2.2"/><circle cx="13.5" cy="13" r="2.2"/><path d="M8 7L5.5 11M10 7l2.5 4M6.7 13h4.6"/>',
}

export function icon(name) {
  const span = document.createElement('span')
  span.setAttribute('aria-hidden', 'true')
  span.style.display = 'grid'
  span.innerHTML = `<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] ?? ''}</svg>`
  return span
}

/** 日時を、短い形で見せる（今年なら月日、今日なら時刻） */
export function shortDate(ms) {
  if (!ms) return ''
  const d = new Date(ms)
  const now = new Date()
  const p = (n) => String(n).padStart(2, '0')
  if (d.toDateString() === now.toDateString()) return `${p(d.getHours())}:${p(d.getMinutes())}`
  if (d.getFullYear() === now.getFullYear()) return `${p(d.getMonth() + 1)}-${p(d.getDate())}`
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

export function toast(message, { error = false, ms = 2600 } = {}) {
  const box = document.getElementById('toasts')
  if (!box) return
  const el = h('div.toast' + (error ? '.err' : ''), { role: error ? 'alert' : 'status' }, message)
  box.append(el)
  setTimeout(() => el.remove(), error ? ms * 2 : ms)
}

/** 入力の途中（日本語の変換中）の Enter かどうか */
export function isComposingKey(e) {
  return e.isComposing || e.keyCode === 229
}

/**
 * 重ねて出す窓を開く。Esc と、外側のクリックで閉じる。
 * @returns {{el: HTMLElement, close: () => void}}
 */
export function openPop(content, { cls = '', onClose } = {}) {
  const root = document.getElementById('overlay')
  clear(root)
  const pop = h('div.pop' + (cls ? '.' + cls.split(' ').join('.') : ''), { role: 'dialog', 'aria-modal': 'true' }, content)
  const scrim = h('div.scrim', {
    onmousedown: (e) => {
      if (e.target === scrim) close()
    },
  }, pop)
  const previous = document.activeElement
  const focusables = () =>
    [...pop.querySelectorAll('button, input, textarea, select, a[href], [tabindex]:not([tabindex="-1"])')].filter((el) => !el.disabled && !el.hidden && el.getClientRects().length)
  function onKey(e) {
    if (isComposingKey(e)) return
    if (e.key === 'Escape') {
      e.preventDefault()
      e.stopPropagation()
      close()
    } else if (e.key === 'Tab' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      // Tab は、窓の中の押せる所だけを、順に回る
      const items = focusables()
      e.preventDefault()
      if (!items.length) return
      const a = document.activeElement
      let i = items.indexOf(a)
      let next
      if (i >= 0) next = e.shiftKey ? i - 1 : i + 1
      else {
        // 押せる所に居ないとき（窓の中身に居るとき）は、そこから見て次・前の所へ
        i = items.findIndex((el) => a && a.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
        next = e.shiftKey ? (i < 0 ? items.length : i) - 1 : i < 0 ? 0 : i
      }
      items[(next + items.length) % items.length].focus()
    }
  }
  function close() {
    if (!scrim.isConnected) return
    scrim.remove()
    document.removeEventListener('keydown', onKey, true)
    openPop.current = null
    onClose?.()
    if (previous && previous.isConnected && previous.focus) previous.focus()
  }
  document.addEventListener('keydown', onKey, true)
  root.append(scrim)
  openPop.current = { el: pop, close }
  // 開いた側が行き先を決めなかったら、窓の中身へ入る（うしろのノートに、字が入らないように。矢印で流せるように）
  queueMicrotask(() => {
    if (!scrim.isConnected || pop.contains(document.activeElement)) return
    const target = pop.querySelector('.content') ?? pop
    target.tabIndex = -1
    target.focus({ preventScroll: true })
  })
  return openPop.current
}
openPop.current = null

export function closePop() {
  openPop.current?.close()
}

/** 「はい・いいえ」を聞く */
export function confirmPop({ title, text, ok = 'はい', cancel = 'やめる', danger = false }) {
  return new Promise((resolve) => {
    let answered = false
    const done = (v) => {
      answered = true
      pop.close()
      resolve(v)
    }
    const okBtn = h('button.btn' + (danger ? '.primary' : '.accent'), { onclick: () => done(true) }, ok)
    const pop = openPop(
      [
        h('header', null, h('h1', null, title)),
        h('div.content', null, h('p', { style: { margin: '0 0 8px' } }, text)),
        h('footer', null, h('span.grow'), h('button.btn', { onclick: () => done(false) }, cancel), okBtn),
      ],
      { onClose: () => !answered && resolve(false) },
    )
    okBtn.focus()
  })
}
