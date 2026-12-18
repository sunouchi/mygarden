// 公開の書き出しと、画像の付帯情報の試験。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Garden } from '../web/src/core/garden.js'
import { planSite, buildSite } from '../web/src/core/site.js'
import { stripMetadata, hashBytes } from '../web/src/core/imagemeta.js'

const VAULT = fileURLToPath(new URL('../sample-vault/', import.meta.url))

function loadVault(dir) {
  const g = new Garden()
  const files = []
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name.startsWith('.')) continue
      const full = join(d, name)
      const st = statSync(full)
      if (st.isDirectory()) walk(full)
      else {
        const rel = relative(dir, full).split('\\').join('/')
        if (/\.md$/i.test(rel)) g.setNote(rel.normalize('NFC'), readFileSync(full, 'utf8'), { mtime: st.mtimeMs, ctime: st.birthtimeMs })
        else files.push(rel.normalize('NFC'))
      }
    }
  }
  walk(dir)
  g.setFiles(files)
  return g
}

async function build(garden, previous = null) {
  const plan = planSite({ garden, previous })
  const res = await buildSite({
    garden,
    config: { site: { title: '試しの庭', basePath: '/notes/', url: 'https://example.com' } },
    plan,
    readBinary: async (p) => new Uint8Array(readFileSync(join(VAULT, p))),
  })
  return { plan, ...res, byPath: new Map(res.files.map((f) => [f.path, f])) }
}

test('書き出し: 公開の印のあるノートだけが出る', async () => {
  const g = loadVault(VAULT)
  const { plan, byPath, warnings } = await build(g)
  assert.deepEqual(warnings, [])
  const titles = plan.notes.map((e) => e.note.title).sort()
  assert.deepEqual(titles, ['Memex', 'はじめに', 'ツェッテルカステン', 'デジタルガーデン', '庭と流れ'].sort())
  assert.ok(byPath.has('notes/index.html'))
  assert.ok(byPath.has('notes/garden-and-stream/index.html'))
  assert.ok(byPath.has('notes/_assets/site.css'))
  // 非公開のノートは、ページも、題名の一覧にも無い
  assert.ok(![...byPath.keys()].some((p) => p.includes('vannevar-bush') || p.includes('reading-group')))
  const index = byPath.get('notes/index.html').text
  assert.ok(index.includes('庭と流れ'))
  assert.ok(!index.includes('読書会の記録'))
  // 公開のノートの本文に書いた名前は、文字としては残る。ページへのつながりは無い
  assert.ok(!index.includes('niklas-luhmann'))
})

test('書き出し: 非公開の写真は、ページにもファイルにも出ない', async () => {
  const g = loadVault(VAULT)
  const { plan, byPath } = await build(g)
  const page = byPath.get('notes/garden-and-stream/index.html').text
  const imgs = [...page.matchAll(/<img [^>]*src="([^"]+)"/g)].map((m) => m[1])
  assert.equal(imgs.length, 1)
  assert.match(imgs[0], /^\/notes\/_img\/[a-z0-9]+\.svg$/)
  // 出ない写真は、名前も説明の文字も残らない
  assert.ok(!page.includes('slide-1'))
  assert.ok(!page.includes('会場のスライドの写真'))
  const out = [...byPath.keys()].filter((p) => p.startsWith('notes/_img/'))
  // 出るのは、公開のノートで印を付けた 2 枚だけ（育ち具合の図と、流れと庭の図）
  assert.equal(out.length, 2)
  assert.deepEqual(plan.images.withheld.map((w) => w.path), ['images/slide-1.svg'])
  // もとのファイル名は、出たファイルの名前に残らない
  assert.ok(!out.some((p) => /growth|stream|slide|timeline/.test(p)))
})

test('書き出し: リンクは、公開のノートへだけつながる', async () => {
  const g = loadVault(VAULT)
  const { byPath } = await build(g)
  const memex = byPath.get('notes/memex/index.html').text
  // ヴァネヴァー・ブッシュ と ハイパーテキスト は非公開: 文字だけ
  assert.match(memex, /<span class="nolink">ヴァネヴァー・ブッシュ<\/span>/)
  assert.match(memex, /<span class="nolink">ハイパーテキスト<\/span>/)
  assert.ok(!memex.includes('vannevar-bush'))
  const garden = byPath.get('notes/digital-garden/index.html').text
  assert.match(garden, /<a class="wikilink" href="\/notes\/garden-and-stream\/">庭と流れ<\/a>/)
  // 関連ノートにも、非公開のノートは出ない
  assert.ok(garden.includes('関連ノート'))
  assert.match(garden, /<span class="nolink">育ち具合<\/span>/)
  assert.ok(!/class="card"[^>]*>[^<]*<span class="name">育ち具合/.test(garden))
  assert.ok(!garden.includes('道具と思考'))
  // 外へのリンクは残る
  const start = byPath.get('notes/start/index.html').text
  assert.match(start, /<a href="https:\/\/github\.com\/sunouchi\/mygarden" rel="noopener noreferrer">/)
  assert.match(start, /<input type="checkbox" disabled checked>/)
  assert.match(start, /<span class="nolink">これから書くノート<\/span>/)
})

test('書き出し: 本文の HTML は、そのまま通さない', async () => {
  const g = new Garden()
  g.setNote('危ない.md', '---\npublish: true\n---\n<script>alert(1)</script>\n\n[x](javascript:alert(1)) ![[../../etc/passwd.png]]', { mtime: 1 })
  const plan = planSite({ garden: g })
  const { files } = await buildSite({ garden: g, config: {}, plan, readBinary: async () => new Uint8Array() })
  const page = files.find((f) => f.path.endsWith('/index.html') && f.path !== 'index.html' && f.text.includes('<article>')).text
  assert.ok(!page.includes('<script>alert'))
  assert.ok(!page.includes('href="javascript:'))
  assert.ok(!page.includes('passwd'))
})

test('書き出し: 前の公開との違い（新しく出る・変わる・取り下げる）', async () => {
  const g = loadVault(VAULT)
  const first = await build(g)
  assert.ok(first.plan.notes.every((e) => e.state === 'new'))
  const again = planSite({ garden: g, previous: first.manifest })
  assert.ok(again.notes.every((e) => e.state === 'same'))
  assert.deepEqual(again.removed, [])
  const memex = g.get('Memex.md')
  g.setNote('Memex.md', memex.text.replace('publish: true', 'publish: false'), { mtime: 2 })
  const dg = g.get('デジタルガーデン.md')
  g.setNote('デジタルガーデン.md', dg.text + '\n追記。\n', { mtime: 3 })
  const third = planSite({ garden: g, previous: first.manifest })
  assert.deepEqual(third.removed.map((r) => r.title), ['Memex'])
  assert.deepEqual(third.notes.filter((e) => e.state === 'changed').map((e) => e.note.title), ['デジタルガーデン'])
})

test('書き出し: URL の名前が重なったら、番号を付ける', () => {
  const g = new Garden()
  g.setNote('a.md', '---\npublish: true\nname: same\n---\n', { mtime: 1, ctime: 1 })
  g.setNote('b.md', '---\npublish: true\nname: same\n---\n', { mtime: 2, ctime: 2 })
  g.setNote('日本語 の題名.md', '---\npublish: true\n---\n', { mtime: 3, ctime: 3 })
  const plan = planSite({ garden: g })
  assert.deepEqual([...plan.slugs.values()].sort(), ['same', 'same-2', '日本語-の題名'].sort())
})

// ---- 画像の付帯情報 ----

const bytesOf = (...parts) => Uint8Array.from(parts.flatMap((p) => (typeof p === 'string' ? [...p].map((c) => c.charCodeAt(0)) : p)))
const has = (bytes, text) => Buffer.from(bytes).includes(Buffer.from(text, 'latin1'))
const seg = (marker, ...payload) => {
  const body = bytesOf(...payload)
  return [0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff, ...body]
}

test('画像: JPEG から、場所や書き込みを取り除き、向きだけ残す', () => {
  const exif = ['Exif\0\0', 'II', [0x2a, 0x00, 0x08, 0, 0, 0], [0x02, 0x00], [0x12, 0x01, 0x03, 0x00, 1, 0, 0, 0, 6, 0, 0, 0], [0x25, 0x88, 0x04, 0x00, 1, 0, 0, 0, 0x26, 0, 0, 0], [0, 0, 0, 0], 'GPS-SECRET-PLACE']
  const jpeg = bytesOf(
    [0xff, 0xd8],
    seg(0xe0, 'JFIF\0', [1, 1, 0, 0, 1, 0, 1, 0, 0]),
    seg(0xe1, ...exif),
    seg(0xe1, 'http://ns.adobe.com/xap/1.0/\0<x:xmp>XMP-SECRET</x:xmp>'),
    seg(0xed, 'Photoshop 3.0\0IPTC-SECRET'),
    seg(0xfe, 'COMMENT-SECRET'),
    seg(0xe2, 'ICC_PROFILE\0', [1, 1], 'profile-data'),
    seg(0xdb, [0, 1, 2, 3]),
    seg(0xda, [1, 1, 0, 0, 0x3f, 0]),
    [0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78],
    [0xff, 0xd9],
    'TRAILING-SECRET',
  )
  const { bytes, ok } = stripMetadata(jpeg, 'jpg')
  assert.equal(ok, true)
  for (const secret of ['GPS-SECRET', 'XMP-SECRET', 'IPTC-SECRET', 'COMMENT-SECRET', 'TRAILING-SECRET']) assert.equal(has(bytes, secret), false, secret)
  assert.equal(has(bytes, 'JFIF'), true)
  assert.equal(has(bytes, 'profile-data'), true)
  // 向き（6）だけの小さな Exif が入っている
  const at = Buffer.from(bytes).indexOf(Buffer.from('Exif\0\0MM', 'latin1'))
  assert.ok(at > 0)
  assert.equal(bytes[at + 6 + 8 + 2 + 9], 6)
  // 画素のデータと終わりの印は、そのまま
  assert.deepEqual([...bytes.slice(-10)], [0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78, 0xff, 0xd9])
  // 2 回かけても変わらない
  assert.deepEqual([...stripMetadata(bytes, 'jpg').bytes], [...bytes])
})

test('画像: PNG・WebP・GIF・SVG', () => {
  const chunk = (type, ...data) => {
    const d = bytesOf(...data)
    return [(d.length >> 24) & 255, (d.length >> 16) & 255, (d.length >> 8) & 255, d.length & 255, ...bytesOf(type), ...d, 0, 0, 0, 0]
  }
  const png = bytesOf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], chunk('IHDR', [0, 0, 0, 1, 0, 0, 0, 1, 8, 2, 0, 0, 0]), chunk('tEXt', 'Comment\0PNG-SECRET'), chunk('eXIf', 'EXIF-SECRET'), chunk('pHYs', [0, 0, 0, 1, 0, 0, 0, 1, 0]), chunk('IDAT', [1, 2, 3]), chunk('IEND'), 'AFTER-SECRET')
  const p = stripMetadata(png, 'png')
  assert.equal(p.ok, true)
  for (const s of ['PNG-SECRET', 'EXIF-SECRET', 'AFTER-SECRET']) assert.equal(has(p.bytes, s), false)
  for (const s of ['IHDR', 'pHYs', 'IDAT', 'IEND']) assert.equal(has(p.bytes, s), true)

  const riff = (type, ...data) => {
    const d = bytesOf(...data)
    return [...bytesOf(type), d.length & 255, (d.length >> 8) & 255, 0, 0, ...d, ...(d.length & 1 ? [0] : [])]
  }
  const body = [...riff('VP8X', [0x0c, 0, 0, 0, 0, 0, 0, 0, 0, 0]), ...riff('VP8 ', [1, 2, 3]), ...riff('EXIF', 'WEBP-SECRET'), ...riff('XMP ', 'XMP2-SECRET!')]
  const webp = bytesOf('RIFF', [(body.length + 4) & 255, ((body.length + 4) >> 8) & 255, 0, 0], 'WEBP', body)
  const w = stripMetadata(webp, 'webp')
  assert.equal(w.ok, true)
  assert.equal(has(w.bytes, 'WEBP-SECRET'), false)
  assert.equal(has(w.bytes, 'XMP2-SECRET'), false)
  assert.equal(w.bytes[20], 0)
  assert.equal(w.bytes[4] | (w.bytes[5] << 8), w.bytes.length - 8)

  const gif = bytesOf('GIF89a', [1, 0, 1, 0, 0, 0, 0], [0x21, 0xfe, 10], 'GIF-SECRET', [0], [0x21, 0xf9, 4, 0, 0, 0, 0, 0], [0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0], [2, 2, 0x44, 1, 0], [0x3b])
  const gf = stripMetadata(gif, 'gif')
  assert.equal(gf.ok, true)
  assert.equal(has(gf.bytes, 'GIF-SECRET'), false)
  assert.equal(gf.bytes[gf.bytes.length - 1], 0x3b)

  const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg" onload="x()"><!-- 書いた人 --><metadata>秘密</metadata><script>alert(1)</script><rect width="1" height="1"/></svg>')
  const sv = new TextDecoder().decode(stripMetadata(svg, 'svg').bytes)
  assert.equal(sv, '<svg xmlns="http://www.w3.org/2000/svg"><rect width="1" height="1"/></svg>')

  // 知らない形式・壊れたファイルは、取り除けないと答える（呼ぶ側は出さない）
  assert.equal(stripMetadata(bytesOf('not an image'), 'jpg').ok, false)
  assert.equal(stripMetadata(bytesOf('heic'), 'heic').ok, false)
  assert.equal(hashBytes(bytesOf('a')).length, 14)
})
