// 画面を持たない部分（メタ情報・リンク・索引）の試験。node --test test/ で動かす。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { splitNote, joinNote, readProps, setProps, asList, asBool } from '../web/src/core/frontmatter.js'
import { scanBody, rewriteLinks } from '../web/src/core/links.js'
import { Garden } from '../web/src/core/garden.js'
import { titleKey, excerpt, slugFromTitle, safeTitle, normalizePath, parseDateTime } from '../web/src/core/text.js'

test('メタ情報: 分けて戻すと、もとの文字と同じ', () => {
  for (const src of [
    '---\npublish: false\ntags: []\nname:\n---\n本文\n',
    '---\npublish: true\n---\n\n\n# 見出し\n',
    '本文だけ\n',
    '---\n---\n本文',
    '',
    '--- これは区切りではない\n本文',
  ]) {
    assert.equal(joinNote(splitNote(src)), src)
  }
})

test('メタ情報: 本文の中の --- を、終わりの印と取り違えない', () => {
  const s = splitNote('---\na: 1\n---\n本文\n\n---\n\n続き')
  assert.equal(s.yamlText, 'a: 1')
  assert.equal(s.body, '本文\n\n---\n\n続き')
})

test('メタ情報: 読む', () => {
  const { props, error } = readProps('publish: true\ntags:\n  - a\n  - b\nname:\ncreated_at: 2026-12-19 04:20')
  assert.equal(error, null)
  assert.equal(props.publish, true)
  assert.deepEqual(props.tags, ['a', 'b'])
  assert.equal(props.name, null)
  assert.equal(props.created_at, '2026-12-19 04:20')
})

test('メタ情報: 壊れた YAML は、理由つきで空として読む', () => {
  const { props, error } = readProps('a: [1, 2\nb: {')
  assert.deepEqual(props, {})
  assert.ok(error)
})

test('メタ情報: 変えなければ 1 文字も変わらない', () => {
  const y = 'publish:   false   # 出さない\ntags: [ a,b ]\nname:'
  assert.equal(setProps(y, { publish: false }), y)
  assert.equal(setProps(y, { tags: ['a', 'b'] }), y)
})

test('メタ情報: 変えた項目だけが変わり、ほかの書き方とコメントは残る', () => {
  const y = 'publish: false # 出さない\nstatus: memo\ntags: []\nname:'
  const out = setProps(y, { publish: true, updated_at: '2026-12-19 04:20' })
  assert.match(out, /^publish: true # 出さない$/m)
  assert.match(out, /^status: memo$/m)
  assert.match(out, /^tags: \[\]$/m)
  assert.match(out, /^updated_at: 2026-12-19 04:20$/m)
  assert.equal(readProps(out).props.updated_at, '2026-12-19 04:20')
})

test('メタ情報: 無いところに足す・消す', () => {
  assert.equal(setProps(null, { publish: true }), 'publish: true')
  assert.equal(setProps('a: 1', { a: undefined }), '')
  assert.equal(setProps(null, { a: undefined }), null)
  const list = setProps('a: 1', { public_images: ['images/図 1.png', 'images/b.png'] })
  assert.deepEqual(readProps(list).props.public_images, ['images/図 1.png', 'images/b.png'])
})

test('メタ情報: 値をそろえる', () => {
  assert.deepEqual(asList('a, #b、c'), ['a', 'b', 'c'])
  assert.deepEqual(asList(['#x', ' y ']), ['x', 'y'])
  assert.deepEqual(asList(null), [])
  assert.equal(asBool(true), true)
  assert.equal(asBool('yes'), true)
  assert.equal(asBool('false'), false)
  assert.equal(asBool(null), false)
})

test('リンク: [[ ]] の形（別名・見出し・フォルダつき）', () => {
  const items = scanBody('[[庭と流れ]] と [[Memex|メメックス]] と [[メモ/ハイパーテキスト#歴史]]')
  const links = items.filter((i) => i.type === 'link')
  assert.deepEqual(links.map((l) => [l.title, l.alias, l.heading]), [
    ['庭と流れ', null, null],
    ['Memex', 'メメックス', null],
    ['ハイパーテキスト', null, '歴史'],
  ])
})

test('リンク: Markdown の形（% の形・空白・外へのリンク）', () => {
  const items = scanBody('[読む](%E5%BA%AD%E3%81%A8%E6%B5%81%E3%82%8C.md) [a](<My Note.md>) [外](https://example.com/a.md) [b](sub/Other%20Note.md#top)')
  const links = items.filter((i) => i.type === 'link')
  assert.deepEqual(links.map((l) => l.title), ['庭と流れ', 'My Note', 'Other Note'])
  assert.equal(links[2].heading, 'top')
  const urls = items.filter((i) => i.type === 'url')
  assert.equal(urls.length, 1)
  assert.equal(urls[0].href, 'https://example.com/a.md')
})

test('リンク: 画像は、2 つの書き方とも拾う', () => {
  const items = scanBody('![図](images/fig%201.png)\n![[IMG_0001.jpeg]]\n![[IMG_0002.jpeg|300]]\n![外](https://example.com/x.png)')
  const images = items.filter((i) => i.type === 'image')
  assert.deepEqual(images.map((i) => [i.src, i.form, i.alt]), [
    ['images/fig 1.png', 'md', '図'],
    ['IMG_0001.jpeg', 'wiki', ''],
    ['IMG_0002.jpeg', 'wiki', ''],
  ])
})

test('リンク: タグ（見出しの # や、URL の # は拾わない）', () => {
  const items = scanBody('# 見出し\n#ウェブの歴史 と（#道具）と https://example.com/#frag と #2026 と a#b')
  assert.deepEqual(items.filter((i) => i.type === 'tag').map((t) => t.tag), ['ウェブの歴史', '道具'])
})

test('リンク: コードの中は拾わない', () => {
  const body = '`[[コード]]` と [[本物]]\n```\n[[囲みの中]] #tag\n```\n~~~\n[[これも]]\n~~~\n[[あと]]'
  assert.deepEqual(scanBody(body).filter((i) => i.type === 'link').map((l) => l.title), ['本物', 'あと'])
})

test('リンク: 位置が本文の文字と合う', () => {
  const body = '一行目\nここに [[庭]] と #木'
  for (const it of scanBody(body)) {
    const raw = body.slice(it.from, it.to)
    if (it.type === 'link') assert.equal(raw, '[[庭]]')
    if (it.type === 'tag') assert.equal(raw, '#木')
  }
})

test('題名を変える: リンクを書き換える（別名・見出し・Markdown の形を保つ）', () => {
  const body = '[[古い題名]] [[古い題名|別名]] [[古い題名#節]] [[ほか]] [読む](%E5%8F%A4%E3%81%84%E9%A1%8C%E5%90%8D.md#節) `[[古い題名]]`'
  const out = rewriteLinks(body, (k) => k === titleKey('古い題名'), '新しい 題名', titleKey)
  assert.equal(out, '[[新しい 題名]] [[新しい 題名|別名]] [[新しい 題名#節]] [[ほか]] [読む](%E6%96%B0%E3%81%97%E3%81%84%20%E9%A1%8C%E5%90%8D.md#節) `[[古い題名]]`')
})

function sampleGarden() {
  const g = new Garden()
  const add = (path, text, mtime) => g.setNote(path, text, { mtime, ctime: mtime })
  add('庭と流れ.md', '---\npublish: true\ntags: [ウェブの歴史]\npublic_images:\n  - images/図.png\n---\n[[デジタルガーデン]] と [[Memex]] と [[テクノパストラル]]\n![写真](images/slide.jpeg)\n![図](images/図.png)', 50)
  add('デジタルガーデン.md', '---\npublish: true\n---\n公開しながら育てる。[[育ち具合]]', 40)
  add('Memex.md', '[[ヴァネヴァー・ブッシュ]] の構想。#ウェブの歴史', 30)
  add('育ち具合.md', '[[庭と流れ]] を参照。[[デジタルガーデン]]', 20)
  add('ツェッテルカステン.md', '[[デジタルガーデン]] に近い。[[孤立した先]]', 10)
  add('メモ/ヴァネヴァー・ブッシュ.md', '---\naliases: [Vannevar Bush]\n---\n1945 年。', 5)
  g.setFiles(['images/slide.jpeg', 'images/図.png', '添付/深い/slide.jpeg'])
  return g
}

test('索引: 題名で引く（大文字と小文字、別名、フォルダの中）', () => {
  const g = sampleGarden()
  assert.equal(g.byTitle('memex').path, 'Memex.md')
  assert.equal(g.byTitle('Vannevar Bush').path, 'メモ/ヴァネヴァー・ブッシュ.md')
  assert.equal(g.byTitle('無い'), null)
  assert.equal(g.exists('ヴァネヴァー・ブッシュ'), true)
  assert.equal(g.exists('テクノパストラル'), false)
})

test('索引: 逆リンク', () => {
  const g = sampleGarden()
  assert.deepEqual(g.backlinks(g.get('デジタルガーデン.md')).map((n) => n.title).sort(), ['ツェッテルカステン', '庭と流れ', '育ち具合'].sort())
})

test('関連ノート: リンクと逆リンク、同じ先につながる束、まだ無いノート', () => {
  const g = sampleGarden()
  const r = g.related('庭と流れ.md')
  const links = Object.fromEntries(r.links.map((l) => [l.note.title, [l.out, l.back]]))
  assert.deepEqual(links, { デジタルガーデン: [true, false], Memex: [true, false], 育ち具合: [false, true] })
  const groups = Object.fromEntries(r.groups.map((x) => [x.title, x.items.map((n) => n.title)]))
  // デジタルガーデン につながるほかのノート（デジタルガーデン自身は入らない）
  assert.deepEqual(groups['デジタルガーデン'], ['育ち具合', 'ツェッテルカステン'])
  // タグもリンク先と同じに扱う
  assert.deepEqual(groups['ウェブの歴史'], ['Memex'])
  assert.deepEqual(r.missing.map((m) => m.title), ['テクノパストラル'])
})

test('関連ノート: 絞り込み（公開のノートだけ）', () => {
  const g = sampleGarden()
  const r = g.related('庭と流れ.md', (n) => n.publish)
  assert.deepEqual(r.links.map((l) => l.note.title), ['デジタルガーデン'])
  assert.deepEqual(r.groups, [])
})

test('つながりの図: そのノートの周りと、庭の全体', () => {
  const g = sampleGarden()
  const near = g.graph({ center: '庭と流れ.md', depth: 1 })
  const titles = near.nodes.map((n) => n.title).sort()
  assert.deepEqual(titles, ['Memex', 'ウェブの歴史', 'デジタルガーデン', 'テクノパストラル', '庭と流れ', '育ち具合'].sort())
  assert.equal(near.nodes.find((n) => n.center).title, '庭と流れ')
  assert.equal(near.nodes.find((n) => n.title === 'テクノパストラル').exists, false)
  // 周りの点どうしの線（育ち具合 → デジタルガーデン）も引かれる
  const has = (a, b) => near.edges.some((e) => [e.source, e.target].sort().join() === [titleKey(a), titleKey(b)].sort().join())
  assert.ok(has('育ち具合', 'デジタルガーデン'))
  const whole = g.graph()
  assert.ok(whole.nodes.length >= 9)
})

test('索引: カードの並び（ピン留めが先、更新が新しい順）', () => {
  const g = sampleGarden()
  const titles = g.cards({ pinned: ['ツェッテルカステン'] }).map((n) => n.title)
  assert.deepEqual(titles.slice(0, 3), ['ツェッテルカステン', '庭と流れ', 'デジタルガーデン'])
  assert.equal(g.cards({ sort: 'links' })[0].title, 'デジタルガーデン')
})

test('索引: 探す（題名が先、本文はあと）', () => {
  const g = sampleGarden()
  const hits = g.search('ガーデン')
  assert.equal(hits[0].note.title, 'デジタルガーデン')
  assert.ok(hits.some((h) => h.where === 'body'))
  assert.deepEqual(g.search(''), [])
})

test('索引: 画像の場所と、公開の印', () => {
  const g = sampleGarden()
  const n = g.get('庭と流れ.md')
  assert.equal(g.resolveImage(n, 'images/slide.jpeg'), 'images/slide.jpeg')
  assert.equal(g.resolveImage(n, 'slide.jpeg'), 'images/slide.jpeg')
  assert.equal(g.resolveImage(n, '../外.png'), null)
  assert.equal(g.isPublicImage(n, 'images/図.png'), true)
  assert.equal(g.isPublicImage(n, 'images/slide.jpeg'), false)
  // 印の無いノートの写真は、どれも出ない
  assert.equal(g.isPublicImage(g.get('Memex.md'), 'images/図.png'), false)
})

test('索引: 題名を変える計画', () => {
  const g = sampleGarden()
  const plan = g.renamePlan('デジタルガーデン.md', 'デジタルの庭')
  assert.equal(plan.to, 'デジタルの庭.md')
  assert.deepEqual(plan.changes.map((c) => c.path).sort(), ['ツェッテルカステン.md', '庭と流れ.md', '育ち具合.md'].sort())
  const c = plan.changes.find((x) => x.path === '庭と流れ.md')
  assert.match(c.text, /\[\[デジタルの庭\]\] と \[\[Memex\]\]/)
  assert.match(c.text, /^---\npublish: true\n/)
})

test('索引: 使われた値の候補', () => {
  const g = sampleGarden()
  assert.deepEqual(g.usedValues('tags'), ['ウェブの歴史'])
})

test('文字: 冒頭の文・URL 用の名前・ファイル名', () => {
  assert.equal(excerpt('# 見出し\n\n- [[庭]] と **太字** と `コード`\n![x](a.png)\n```\ncode\n```\n続き'), '見出し 庭 と 太字 と コード 続き')
  assert.equal(slugFromTitle('庭と 流れ / Garden?'), '庭と-流れ-garden')
  assert.equal(safeTitle(' a/b:c [d] '), 'a b c d')
  assert.equal(normalizePath('a/./b/../c'), 'a/c')
  assert.equal(normalizePath('../x'), null)
  assert.equal(parseDateTime('2026-12-19 04:20'), new Date(2026, 11, 19, 4, 20).getTime())
  assert.equal(parseDateTime('2026-12-19T04:20:30'), new Date(2026, 11, 19, 4, 20, 30).getTime())
  assert.equal(parseDateTime('なし'), null)
})
