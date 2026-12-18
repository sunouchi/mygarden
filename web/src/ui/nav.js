// 一覧・カード・関連ノート・つながりの図・公開の確認の写真の中を、矢印のキーで動く。
// どれも「同じ仲間の、押せるものの集まり」として扱い、画面の上の位置で、次に移る先を決める。

/** 矢印で動ける集まり。root: 集まりの外枠、item: その中の、動く先 */
const GROUPS = [
  { root: 'aside.sidebar', item: 'button.sideitem' },
  { root: '.homegrid', item: 'button.homecard', wrap: true },
  { root: '.related', item: 'button', wrap: true },
  { root: '.graph', item: '[tabindex="0"]' },
  { root: '.pubnav', item: '[data-nav]', wrap: true },
]

const DIR = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] }

function visible(el) {
  const r = el.getBoundingClientRect()
  return r.width > 0 && r.height > 0
}

function center(el) {
  const r = el.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, r }
}

/** いま居る所から、その向きにある、いちばん近いもの */
export function nextInDirection(items, current, dir) {
  const [dx, dy] = DIR[dir]
  const from = center(current)
  let best = null
  let bestScore = Infinity
  for (const el of items) {
    if (el === current) continue
    const to = center(el)
    const along = (to.x - from.x) * dx + (to.y - from.y) * dy
    const across = Math.abs((to.x - from.x) * dy) + Math.abs((to.y - from.y) * dx)
    if (along < 4) continue
    const score = along + across * 2.5
    if (score < bestScore) {
      bestScore = score
      best = el
    }
  }
  return best
}

function groupOf(el) {
  if (!el || !el.closest) return null
  for (const g of GROUPS) {
    const root = el.closest(g.root)
    if (root && el.matches(g.item)) return { ...g, rootEl: root }
  }
  return null
}

function focusItem(el) {
  el.focus({ preventScroll: true })
  if (el.scrollIntoView) el.scrollIntoView({ block: 'nearest', inline: 'nearest' })
}

/**
 * 矢印・Home・End を受ける。動いたら true。
 * @param {string} name `up`・`down`・`left`・`right`・`home`・`end`
 */
export function moveFocus(name) {
  const cur = document.activeElement
  const g = groupOf(cur)
  if (!g) return false
  const items = [...g.rootEl.querySelectorAll(g.item)].filter(visible)
  if (items.length < 2) return true
  let next = null
  if (name === 'home') next = items[0]
  else if (name === 'end') next = items[items.length - 1]
  else {
    next = nextInDirection(items, cur, name)
    // 行の端では、並びの順で、次の行・前の行へ移る
    if (!next && g.wrap && (name === 'left' || name === 'right')) next = items[items.indexOf(cur) + (name === 'right' ? 1 : -1)] ?? null
  }
  if (next) focusItem(next)
  return true
}

/** 集まりの中の、いま選んでいるもの（無ければ先頭）へ移る。移れたら true */
export function focusFirst(root, item, currentSelector) {
  if (!root) return false
  const el = (currentSelector && root.querySelector(currentSelector)) || [...root.querySelectorAll(item)].find(visible)
  if (!el) return false
  focusItem(el)
  return true
}

/** 作り直す前に居た場所を覚えておき、作り直したあとで、同じ順番の所へ戻る */
export function keepFocus(root, item, render) {
  const cur = document.activeElement
  const index = cur && root.contains(cur) && cur.matches(item) ? [...root.querySelectorAll(item)].indexOf(cur) : -1
  render()
  if (index < 0) return
  const items = [...root.querySelectorAll(item)]
  const el = items[Math.min(index, items.length - 1)]
  if (el) el.focus({ preventScroll: true })
}
