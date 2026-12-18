// 左の一覧: ピン留め・最近・すべて。フォルダの木は出さない。

import { h, add, clear, icon } from './dom.js'

/** 書類のアイコン（一覧の行の頭に置く） */
function docIcon() {
  const el = icon('doc')
  el.classList.add('doc')
  return el
}

export function renderSidebar(app, mount) {
  const garden = app.garden
  const currentPath = app.current ? app.current.path : null
  const item = (n) =>
    h(
      'button.sideitem' + (n.path === currentPath ? '.is-current' : ''),
      { onclick: () => app.openNote(n.path), title: n.title },
      docIcon(),
      h('span', null, n.title),
      n.publish ? h('i.dot', { title: '公開する' }) : null,
    )
  const pinned = (app.config.pinned ?? []).map((t) => garden.byTitle(t)).filter(Boolean)
  const recent = app.recent
    .map((p) => garden.get(p))
    .filter(Boolean)
    .slice(0, 8)
  const all = garden.cards({ sort: 'updated' })
  const top = mount.scrollTop
  clear(mount)
  if (pinned.length) add(mount, h('h2', null, 'ピン留め'), pinned.map(item))
  if (recent.length) add(mount, h('h2', null, '最近'), recent.map(item))
  add(mount, h('h2', null, h('span', null, 'すべて'), h('span', null, String(all.length))), all.map(item))
  mount.scrollTop = top
}
