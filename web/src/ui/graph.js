// つながりの図。そのノートの周り、または庭の全体を、点と線で見せる。

import { h, add, clear, openPop, icon } from './dom.js'

const NS = 'http://www.w3.org/2000/svg'
const s = (tag, attrs, ...children) => {
  const el = document.createElementNS(NS, tag)
  for (const [k, v] of Object.entries(attrs ?? {})) el.setAttribute(k, String(v))
  add(el, ...children)
  return el
}

/** 点の置き場所を決める（つながった点は近く、ほかの点は離す） */
export function layout(nodes, edges) {
  const n = nodes.length
  const index = new Map(nodes.map((nd, i) => [nd.id, i]))
  const x = new Float64Array(n)
  const y = new Float64Array(n)
  nodes.forEach((nd, i) => {
    const a = i * 2.399963
    const r = nd.center ? 0 : 36 * Math.sqrt(i + 1)
    x[i] = r * Math.cos(a)
    y[i] = r * Math.sin(a)
  })
  const pairs = edges.map((e) => [index.get(e.source), index.get(e.target)]).filter(([a, b]) => a != null && b != null)
  const k = 86
  const steps = n > 600 ? 40 : n > 250 ? 90 : n > 80 ? 180 : 320
  let temp = 60
  const dx = new Float64Array(n)
  const dy = new Float64Array(n)
  for (let step = 0; step < steps; step++) {
    dx.fill(0)
    dy.fill(0)
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let vx = x[i] - x[j]
        let vy = y[i] - y[j]
        let d2 = vx * vx + vy * vy
        if (d2 < 0.01) {
          vx = (i - j) * 0.1 + 0.1
          vy = 0.1
          d2 = vx * vx + vy * vy
        }
        if (d2 > 250000) continue
        const f = (k * k) / d2
        dx[i] += vx * f
        dy[i] += vy * f
        dx[j] -= vx * f
        dy[j] -= vy * f
      }
    }
    for (const [a, b] of pairs) {
      const vx = x[a] - x[b]
      const vy = y[a] - y[b]
      const d = Math.sqrt(vx * vx + vy * vy) || 0.01
      const f = d / k
      dx[a] -= vx * f
      dy[a] -= vy * f
      dx[b] += vx * f
      dy[b] += vy * f
    }
    for (let i = 0; i < n; i++) {
      dx[i] -= x[i] * 0.03
      dy[i] -= y[i] * 0.03
      if (nodes[i].center) continue
      const d = Math.sqrt(dx[i] * dx[i] + dy[i] * dy[i]) || 0.01
      const m = Math.min(d, temp) / d
      x[i] += dx[i] * m
      y[i] += dy[i] * m * 0.82
    }
    temp = Math.max(1.5, temp * 0.985)
  }
  return nodes.map((nd, i) => ({ ...nd, x: x[i], y: y[i] }))
}

export function openGraph(app) {
  const hasNote = !!(app.current && !app.current.draft && app.garden.get(app.current.path))
  let scope = hasNote ? 'near' : 'all'
  let depth = 1
  const box = h('div.graph')
  const count = h('span.grow')
  const seg = (items, get, set) =>
    h(
      'div.seg',
      { role: 'group' },
      items.map(([v, label]) =>
        h(
          'button',
          {
            'aria-pressed': String(get() === v),
            onclick: (e) => {
              set(v)
              for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget))
              draw()
            },
          },
          label,
        ),
      ),
    )
  const depthSeg = seg(
    [
      [1, '1 つ先まで'],
      [2, '2 つ先まで'],
    ],
    () => depth,
    (v) => (depth = v),
  )
  const scopeSeg = seg(
    [
      ['near', 'このノートの周り'],
      ['all', '庭の全体'],
    ],
    () => scope,
    (v) => (scope = v),
  )
  const pop = openPop(
    [
      h(
        'header',
        null,
        h('h1', null, 'つながりの図'),
        hasNote ? scopeSeg : null,
        hasNote ? depthSeg : null,
        h('span.spacer'),
        h('button.btn', { 'aria-label': 'つながりの図を閉じる', title: '閉じる（Esc）', onclick: () => pop.close() }, '閉じる'),
      ),
      box,
      h('footer', null, count, h('span', { style: { fontSize: '12px', color: 'var(--sub)' } }, '点を押すと、そのノートを開く。ドラッグで動かし、スクロールで拡大・縮小')),
    ],
    { cls: 'full' },
  )

  function draw() {
    depthSeg.hidden = scope !== 'near'
    const data = app.garden.graph(scope === 'near' ? { center: app.current.path, depth } : {})
    let nodes = data.nodes
    let edges = data.edges
    let note = ''
    if (nodes.length > 900) {
      const keep = new Set([...nodes].sort((a, b) => b.degree - a.degree).slice(0, 900).map((n) => n.id))
      nodes = nodes.filter((n) => keep.has(n.id))
      edges = edges.filter((e) => keep.has(e.source) && keep.has(e.target))
      note = '（多いので、つながりの多い 900 個だけ）'
    }
    // 点を、題名を入れた丸い札で描く。札が重ならないよう、置き場所を横に広げる
    const placed = layout(nodes, edges).map((n) => ({ ...n, x: n.x * 1.9, y: n.y * 1.35 }))
    const at = new Map(placed.map((n) => [n.id, n]))
    count.textContent = `ノートと行き先 ${nodes.length}・つながり ${edges.length} ${note}`
    let minX = -200
    let maxX = 200
    let minY = -140
    let maxY = 140
    for (const n of placed) {
      minX = Math.min(minX, n.x - 110)
      maxX = Math.max(maxX, n.x + 110)
      minY = Math.min(minY, n.y - 30)
      maxY = Math.max(maxY, n.y + 44)
    }
    const view = { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
    // 点の少ない図を、大きく引き伸ばしすぎない
    const minW = (box.clientWidth || 900) / 1.25
    const minH = (box.clientHeight || 560) / 1.25
    if (view.w < minW) {
      view.x -= (minW - view.w) / 2
      view.w = minW
    }
    if (view.h < minH) {
      view.y -= (minH - view.h) / 2
      view.h = minH
    }
    const svg = s('svg', { role: 'img', 'aria-label': 'ノートのつながりの図' })
    const apply = () => svg.setAttribute('viewBox', `${view.x} ${view.y} ${view.w} ${view.h}`)
    apply()
    const showAll = placed.length <= 140
    for (const e of edges) {
      const a = at.get(e.source)
      const b = at.get(e.target)
      // まだ無いノートへの線は、破線にする
      const toMissing = [a, b].some((x) => x && !x.exists && x.kind !== 'tag')
      if (a && b) add(svg, s('line', { class: 'edge' + (toMissing ? ' is-missing' : ''), x1: a.x, y1: a.y, x2: b.x, y2: b.y }))
    }
    for (const n of placed) {
      const r = n.center ? 11 : Math.min(10, 4 + Math.sqrt(n.degree) * 1.6)
      const cls = 'node' + (n.center ? ' is-center' : '') + (n.exists ? '' : n.kind === 'tag' ? ' is-tag' : ' is-missing')
      const g = s('g', { class: cls, transform: `translate(${n.x.toFixed(1)} ${n.y.toFixed(1)})`, tabindex: '0', role: 'link' })
      const label = (n.kind === 'tag' && !n.exists ? '#' : '') + n.title
      const shown = label.length > 18 ? label.slice(0, 17) + '…' : label
      add(g, s('title', null, label))
      if (showAll || n.center) {
        // 題名を入れた札（幅は字数から見積もる）
        const fs = n.center ? 13 : 12
        const w = [...shown].reduce((sum, ch) => sum + (ch.charCodeAt(0) > 255 ? fs : fs * 0.58), 0) + 28
        const ht = n.center ? 30 : 26
        add(g, s('rect', { x: -w / 2, y: -ht / 2, width: w, height: ht, rx: ht / 2 }), s('text', { 'text-anchor': 'middle', y: 0 }, shown))
      } else {
        // 点が多いときは、小さな丸。つながりの多い点だけ、題名を下に添える
        add(g, s('circle', { r }))
        if (n.degree >= 4) add(g, s('text', { class: 'outside', 'text-anchor': 'middle', y: r + 14 }, shown))
      }
      const go = () => {
        pop.close()
        if (n.path) app.openNote(n.path)
        else if (n.kind === 'tag') app.openTag(n.title)
        else app.openTitle(n.title)
      }
      g.addEventListener('click', go)
      g.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.metaKey || e.ctrlKey || e.altKey) return
        e.preventDefault()
        go()
      })
      add(svg, g)
    }
    // 動かす・拡大する
    let drag = null
    svg.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.node')) return
      drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }
      svg.setPointerCapture(e.pointerId)
    })
    svg.addEventListener('pointermove', (e) => {
      if (!drag) return
      const scale = view.w / svg.clientWidth
      const scaleY = view.h / svg.clientHeight
      const k = Math.max(scale, scaleY)
      view.x = drag.vx - (e.clientX - drag.x) * k
      view.y = drag.vy - (e.clientY - drag.y) * k
      apply()
    })
    svg.addEventListener('pointerup', () => (drag = null))
    svg.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault()
        const f = Math.exp(e.deltaY * 0.0022)
        const rect = svg.getBoundingClientRect()
        const px = view.x + ((e.clientX - rect.left) / rect.width) * view.w
        const py = view.y + ((e.clientY - rect.top) / rect.height) * view.h
        const w = Math.min(Math.max(view.w * f, 160), 20000)
        const ratio = w / view.w
        view.x = px - (px - view.x) * ratio
        view.y = py - (py - view.y) * ratio
        view.w = w
        view.h *= ratio
        apply()
      },
      { passive: false },
    )
    add(clear(box), svg)
  }
  draw()
  // 開いたら、いまのノートの点（無ければ、はじめの点）に居る。矢印で動き、Enter で開く
  ;(box.querySelector('.node.is-center') ?? box.querySelector('.node'))?.focus({ preventScroll: true })
}
