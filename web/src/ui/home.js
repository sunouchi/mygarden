// ホーム（ノートのカードの一覧）と、左の一覧。

import { h, add, clear, shortDate, icon } from './dom.js'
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
  // 並べ方は、Mac の標準のポップアップで選ぶ
  const sort = h(
    'select.popup',
    {
      'aria-label': '並べ方',
      onchange: (e) => {
        app.homeSort = e.currentTarget.value
        localStorage.setItem('mygarden.sort', app.homeSort)
        renderHome(app, mount)
        mount.querySelector('select.popup')?.focus()
      },
    },
    SORTS.map(([key, label]) => h('option', { value: key }, label)),
  )
  sort.value = app.homeSort
  const card = (n) => {
    const img = n.images.map((i) => garden.resolveImage(n, i.src)).find(Boolean)
    const status = n.props.status == null ? '' : String(n.props.status)
    return h(
      'button.homecard',
      { onclick: () => app.openNote(n.path) },
      // 上の面: 写真があれば写真、無ければ抜粋
      h(
        'span.face',
        null,
        img ? h('span.thumb', { style: { backgroundImage: `url("${fileURL(img)}")` } }) : h('span.text', null, n.excerpt || '（まだ何も書いていない）'),
        app.isPinned(n.title) ? h('span.pin', { title: 'ピン留め' }, icon('pin')) : null,
      ),
      h(
        'span.info',
        null,
        h('span.name', null, n.title),
        h(
          'span.foot',
          null,
          h('span' + (n.publish ? '.pub' : ''), null, n.publish ? '公開' : '非公開'),
          h('span.grow', null, status ? '・' + status : ''),
          h('span.date', null, shortDate(n.updated)),
        ),
      ),
    )
  }
  add(clear(mount),
    h(
      'div.home',
      null,
      h(
        'div.homehead',
        null,
        h('h1', null, 'すべてのノート'),
        h('span.vault', { title: app.vault.path }, app.vault.name),
        h('span.grow'),
        h('span.count', null, `${notes.length} 件・公開 ${publicCount}`),
        sort,
      ),
      notes.length
        ? h('div.homegrid', null, notes.map(card))
        : h('div.empty', null, h('p', null, 'まだノートがありません。'), h('button.btn.accent', { onclick: () => app.run('new') }, '最初のノートを書く')),
    ),
  )
}
