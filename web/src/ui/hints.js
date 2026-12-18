// 押せる所に、文字の札を出す。札の文字を打つと、そこを押したことになる。
// ほかのファイルを読み込まない 1 枚の台本にしてある。アプリの画面でも、右ペインのブラウザで開いたページでも、同じものを使うため。
// 見た目も、ここで直に付ける（開いたページの決まりに左右されないようにする）。
;(() => {
  if (globalThis.__gardenHints) return

  // 押しやすい順（中段、上段、下段）
  const LETTERS = 'asdfghjklqwertyuiopzxcvbnm'
  const CLICKABLE =
    'a[href], button, input:not([type="hidden"]), textarea, select, summary, label[for], ' +
    '[role="button"], [role="link"], [role="switch"], [role="tab"], [role="checkbox"], [role="radio"], [role="menuitem"], [role="option"], ' +
    '[tabindex]:not([tabindex="-1"]), [contenteditable=""], [contenteditable="true"], [onclick]'

  let state = null

  /** 中身を切り取って見せる親（流して見る枠など）の四角を、内側から順に集める */
  function clipBoxes(el) {
    const out = []
    for (let p = el.parentElement; p && p !== document.documentElement; p = p.parentElement) {
      const s = getComputedStyle(p)
      if (/auto|scroll|hidden|clip/.test(s.overflowX + ' ' + s.overflowY)) out.push(p.getBoundingClientRect())
    }
    return out
  }

  /** 見えている部分の四角。隠れていれば null */
  function visibleRect(el) {
    const boxes = clipBoxes(el)
    for (const r of el.getClientRects()) {
      let left = Math.max(r.left, 0)
      let top = Math.max(r.top, 0)
      let right = Math.min(r.right, innerWidth)
      let bottom = Math.min(r.bottom, innerHeight)
      // 流して見る枠の外へはみ出た分は、見えていない
      for (const b of boxes) {
        left = Math.max(left, b.left)
        top = Math.max(top, b.top)
        right = Math.min(right, b.right)
        bottom = Math.min(bottom, b.bottom)
      }
      if (right - left < 4 || bottom - top < 4) continue
      // 真ん中か、左上の角が、ほかのものの下に隠れていないこと
      const points = [
        [(left + right) / 2, (top + bottom) / 2],
        [left + 3, top + 3],
      ]
      for (const [x, y] of points) {
        const hit = document.elementFromPoint(x, y)
        if (hit && (hit === el || el.contains(hit))) return { left, top, right, bottom, x, y }
      }
    }
    return null
  }

  function collect(extra) {
    const sel = extra ? CLICKABLE + ', ' + extra : CLICKABLE
    const out = []
    for (const el of document.querySelectorAll(sel)) {
      if (el.disabled || el.getAttribute('aria-disabled') === 'true' || el.closest('[data-garden-hints]')) continue
      const rect = visibleRect(el)
      if (!rect) continue
      // 同じ場所に重なる親子は、内側だけに札を出す
      const twin = out.findIndex((o) => (o.el.contains(el) || el.contains(o.el)) && Math.abs(o.rect.left - rect.left) < 6 && Math.abs(o.rect.top - rect.top) < 6)
      if (twin >= 0) {
        if (out[twin].el.contains(el)) out[twin] = { el, rect }
        continue
      }
      out.push({ el, rect })
    }
    return out
  }

  function labels(count) {
    const n = LETTERS.length
    if (count <= n) return [...LETTERS].slice(0, count)
    const out = []
    // 2 文字。1 文字目に使う文字の数を、足りる分だけにする
    const heads = Math.min(n, Math.ceil(count / n))
    for (let i = 0; i < heads && out.length < count; i++) for (let j = 0; j < n && out.length < count; j++) out.push(LETTERS[i] + LETTERS[j])
    return out
  }

  function isTextTarget(el) {
    const tag = el.tagName
    if (tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable) return true
    return tag === 'INPUT' && !/^(button|submit|reset|checkbox|radio|file|image|color|range)$/i.test(el.type)
  }

  function press(item) {
    const el = item.el
    if (!el.isConnected) return
    if (isTextTarget(el)) {
      el.focus()
      return
    }
    // 本文の中のリンクは、カーソルのある行では ⌘ を押しながらでないと開かない。札で選んだときは、いつも開く
    const opts = { bubbles: true, cancelable: true, view: window, button: 0, clientX: item.rect.x, clientY: item.rect.y, metaKey: !!el.closest('.cm-content') }
    el.dispatchEvent(new MouseEvent('mousedown', opts))
    el.dispatchEvent(new MouseEvent('mouseup', opts))
    if (typeof el.click === 'function') el.click()
    else el.dispatchEvent(new MouseEvent('click', opts))
  }

  function paint() {
    for (const it of state.items) {
      const on = it.label.startsWith(state.typed)
      it.tag.style.display = on ? 'block' : 'none'
      if (!on) continue
      it.tag.textContent = ''
      const done = document.createElement('span')
      done.style.opacity = '0.45'
      done.textContent = it.label.slice(0, state.typed.length).toUpperCase()
      it.tag.append(done, it.label.slice(state.typed.length).toUpperCase())
    }
  }

  function onKey(e) {
    if (!state) return
    // ⌘ や ⌃ と一緒のキーは、そのまま通す（札は、受け取った側がしまう）
    if (e.metaKey || e.ctrlKey) return
    if (['Shift', 'Alt', 'Meta', 'Control', 'CapsLock'].includes(e.key)) return
    e.preventDefault()
    e.stopImmediatePropagation()
    if (!state.ready) return
    if (e.key === 'Escape') return stop()
    if (e.key === 'Backspace') {
      state.typed = state.typed.slice(0, -1)
      return paint()
    }
    // 日本語入力のままでも読めるように、キーの位置から文字を取り出す
    const m = /^Key([A-Z])$/.exec(e.code || '')
    const ch = m ? m[1].toLowerCase() : e.key.length === 1 ? e.key.toLowerCase() : ''
    if (!ch || !LETTERS.includes(ch)) return stop()
    const typed = state.typed + ch
    const left = state.items.filter((it) => it.label.startsWith(typed))
    if (!left.length) return stop()
    state.typed = typed
    if (left.length === 1 && left[0].label === typed) {
      const hit = left[0]
      stop()
      press(hit)
      return
    }
    paint()
  }

  const swallow = (e) => {
    if (!state || e.metaKey || e.ctrlKey) return
    e.preventDefault()
    e.stopImmediatePropagation()
  }
  const cancel = () => stop()

  /**
   * 札を出す。
   * @param {{extra?: string}} [opt] extra: 札を出す所を足す（CSS のセレクタ）
   */
  function start(opt = {}) {
    if (state) return
    const box = document.createElement('div')
    box.setAttribute('data-garden-hints', '')
    box.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none;margin:0;padding:0;border:0;background:none;'
    // 文字を打つ所に居たままだと、日本語入力がキーを先に受け取る。打てない所へ、いったん移る
    const catcher = document.createElement('div')
    catcher.tabIndex = -1
    catcher.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;outline:none;'
    box.append(catcher)
    const previous = document.activeElement
    ;(document.body || document.documentElement).append(box)
    state = { box, previous, items: [], typed: '', ready: false, extra: opt.extra || '' }
    catcher.focus({ preventScroll: true })
    addEventListener('keydown', onKey, true)
    addEventListener('keypress', swallow, true)
    addEventListener('keyup', swallow, true)
    // 移ったあと、画面が落ち着いてから、押せる所を数える
    const mine = state
    setTimeout(() => {
      if (state !== mine) return
      const found = collect(mine.extra)
      if (!found.length) return stop()
      const names = labels(found.length)
      mine.items = found.slice(0, names.length).map((f, i) => {
        const tag = document.createElement('div')
        tag.style.cssText =
          'position:absolute;display:block;box-sizing:border-box;margin:0;padding:0 5px;border:0;border-radius:5px;' +
          'background:#1d1d1f;color:#fff;font:600 11px/17px ui-monospace,"SF Mono",Menlo,monospace;letter-spacing:.04em;' +
          'box-shadow:0 0 0 1px rgba(255,255,255,.75),0 2px 6px rgba(0,0,0,.35);white-space:nowrap;text-transform:none;'
        tag.style.left = Math.max(0, Math.min(f.rect.left, innerWidth - 30)) + 'px'
        tag.style.top = Math.max(0, Math.min(f.rect.top, innerHeight - 18)) + 'px'
        box.append(tag)
        return { ...f, label: names[i], tag }
      })
      mine.ready = true
      paint()
      addEventListener('mousedown', cancel, true)
      addEventListener('wheel', cancel, { capture: true, passive: true })
      addEventListener('resize', cancel, true)
      addEventListener('blur', cancel, true)
    }, 45)
  }

  function stop() {
    if (!state) return
    const s = state
    state = null
    removeEventListener('keydown', onKey, true)
    removeEventListener('keypress', swallow, true)
    removeEventListener('keyup', swallow, true)
    removeEventListener('mousedown', cancel, true)
    removeEventListener('wheel', cancel, true)
    removeEventListener('resize', cancel, true)
    removeEventListener('blur', cancel, true)
    s.box.remove()
    // 札を出す前に居た所へ戻る
    if (s.previous && s.previous.isConnected && typeof s.previous.focus === 'function' && s.previous !== document.body) s.previous.focus({ preventScroll: true })
  }

  globalThis.__gardenHints = {
    start,
    stop,
    toggle: (opt) => (state ? stop() : start(opt)),
    active: () => !!state,
    /** いま出ている札の文字（確かめるための道具が使う） */
    labels: () => (state ? state.items.map((it) => it.label) : []),
  }
})()
