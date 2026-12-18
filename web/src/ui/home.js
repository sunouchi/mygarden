// ホーム（ノートのカードの一覧）と、左の一覧。

import { h, add, clear, shortDate } from './dom.js'
import { fileURL } from '../bridge.js'

const SORTS = [
  ['updated', '更新した順'],
  ['created', '作った順'],
  ['title', '題名の順'],
  ['links', 'リンクの多い順'],
]

export function renderHome(app, mount) {
  const garden = app.garden
  const notes = garden.cards({ sort: app.homeSort, pinned: app.config.pinned ?? [] })
  const publicCount = notes.filter((n) => n.publish).length
  const seg = h(
    'div.seg',
    { role: 'group', 'aria-label': '並べ方' },
    SORTS.map(([key, label]) =>
      h(
        'button',
        {
          'aria-pressed': String(app.homeSort === key),
          onclick: () => {
            app.homeSort = key
            localStorage.setItem('mygarden.sort', key)
            renderHome(app, mount)
          },
        },
        label,
      ),
    ),
  )
  const card = (n) => {
    const img = n.images.map((i) => garden.resolveImage(n, i.src)).find(Boolean)
    const status = n.props.status == null ? '' : String(n.props.status)
    return h(
      'button.homecard',
      { onclick: () => app.openNote(n.path) },
      h('span.name', null, n.title),
      img && n.excerpt.length < 60 ? h('span.thumb', { style: { backgroundImage: `url("${fileURL(img)}")` } }) : h('span.text', null, n.excerpt || '（まだ何も書いていない）'),
      h(
        'span.foot',
        null,
        h('span.dot' + (n.publish ? '' : '.off'), { title: n.publish ? '公開する' : '非公開' }),
        h('span.grow', null, status),
        app.isPinned(n.title) ? h('span.pin', null, 'ピン留め') : null,
        h('span', null, shortDate(n.updated)),
      ),
    )
  }
  add(clear(mount), 
    h(
      'div.home',
      null,
      h('h1', null, app.vault.name),
      h('div.homebar', null, h('span', null, `ノート ${notes.length}・公開する ${publicCount}`), h('span.grow'), seg),
      notes.length
        ? h('div.homegrid', null, notes.map(card))
        : h('div.empty', null, h('p', null, 'まだノートがありません。'), h('button.btn.accent', { onclick: () => app.run('new') }, '最初のノートを書く')),
    ),
  )
}
