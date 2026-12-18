// 切り替えの窓: ノートを開く・探す・作る。`>` で始めると、操作の一覧。

import { h, add, clear, openPop, isComposingKey, shortDate } from './dom.js'
import { titleKey, safeTitle, subsequenceScore } from '../core/text.js'

export function openPalette(app, initial = '') {
  const input = h('input', { type: 'text', placeholder: 'ノートの題名・本文の言葉。 > で操作、# でタグ', 'aria-label': 'ノートを開く・探す', spellcheck: 'false', autocomplete: 'off' })
  const list = h('ul', { role: 'listbox' })
  const foot = h('div.foot', null, h('span', null, '↑↓ 選ぶ'), h('span', null, 'Enter 開く'), h('span', null, 'Esc 閉じる'))
  const pop = openPop([input, list, foot], { cls: 'palette' })
  let items = []
  let index = 0

  const choose = (it) => {
    pop.close()
    it.run()
  }

  const compute = () => {
    const q = input.value.trim()
    if (q.startsWith('>')) {
      const key = titleKey(q.slice(1))
      return app
        .commands()
        .map((c) => ({ c, score: key ? (titleKey(c.name).includes(key) ? 10 : subsequenceScore(key, titleKey(c.name))) : 1 }))
        .filter((x) => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .map(({ c }) => ({ name: c.name, hint: '', key: c.key, run: () => app.run(c.run) }))
    }
    if (!app.vault) return []
    const garden = app.garden
    const open = (n) => ({ name: n.title, hint: n.excerpt, key: shortDate(n.updated), run: () => app.openNote(n.path, { focus: true }) })
    if (q.startsWith('#')) {
      const tag = titleKey(q.slice(1))
      return garden
        .cards({ sort: 'updated' })
        .filter((n) => n.tags.some((t) => titleKey(t).startsWith(tag)))
        .slice(0, 60)
        .map((n) => ({ ...open(n), hint: n.tags.map((t) => '#' + t).join(' ') }))
    }
    if (!q) {
      const recent = app.recent.map((p) => garden.get(p)).filter(Boolean)
      const seen = new Set(recent.map((n) => n.path))
      const rest = garden.cards({ sort: 'updated' }).filter((n) => !seen.has(n.path))
      return [...recent, ...rest].slice(0, 40).map(open)
    }
    const out = garden.search(q, 40).map((hit) => ({ ...open(hit.note), hint: hit.where === 'body' ? hit.snippet : hit.note.excerpt }))
    const title = safeTitle(q)
    if (title && !garden.exists(title)) out.push({ name: `「${title}」を新しく作る`, hint: '', key: '新しいノート', run: () => app.openDraft(title) })
    return out
  }

  const render = () => {
    items = compute()
    if (index >= items.length) index = Math.max(0, items.length - 1)
    clear(list)
    if (!items.length) {
      add(list, h('li', { 'aria-disabled': 'true' }, h('span.hint', null, '見つからない')))
      return
    }
    items.forEach((it, i) => {
      const li = h(
        'li',
        { role: 'option', 'aria-selected': String(i === index), onmousemove: () => i !== index && select(i), onclick: () => choose(it) },
        h('span.name', null, it.name),
        h('span.hint', null, it.hint),
        h('span.key', null, it.key),
      )
      add(list, li)
    })
  }

  const select = (i) => {
    const old = list.children[index]
    if (old) old.setAttribute('aria-selected', 'false')
    index = i
    const el = list.children[index]
    if (el) {
      el.setAttribute('aria-selected', 'true')
      el.scrollIntoView({ block: 'nearest' })
    }
  }

  input.addEventListener('input', () => {
    index = 0
    render()
  })
  input.addEventListener('keydown', (e) => {
    if (isComposingKey(e)) return
    const down = e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n')
    const up = e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p')
    if (down || up) {
      e.preventDefault()
      if (items.length) select((index + (down ? 1 : items.length - 1)) % items.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      if (items[index]) choose(items[index])
    }
  })
  input.value = initial
  render()
  input.focus()
  input.setSelectionRange(input.value.length, input.value.length)
}
