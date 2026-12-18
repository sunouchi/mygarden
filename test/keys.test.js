// 操作とキーの台帳の試験。

import test from 'node:test'
import assert from 'node:assert/strict'
import { COMMANDS, MENUS, RESERVED, Keymap, keyFromEvent, formatKey, formatKeys, normalizeKey, keyProblem, commandById } from '../web/src/core/keys.js'

const ev = (key, code, mods = {}) => ({ key, code, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, ...mods })

test('押されたキーを、名前にする', () => {
  assert.equal(keyFromEvent(ev('k', 'KeyK', { metaKey: true })), 'cmd+k')
  assert.equal(keyFromEvent(ev('P', 'KeyP', { metaKey: true, shiftKey: true })), 'shift+cmd+p')
  assert.equal(keyFromEvent(ev('Enter', 'Enter', { metaKey: true })), 'cmd+enter')
  assert.equal(keyFromEvent(ev('Backspace', 'Backspace', { metaKey: true, shiftKey: true })), 'shift+cmd+backspace')
  assert.equal(keyFromEvent(ev(';', 'Semicolon', { metaKey: true })), 'cmd+;')
  assert.equal(keyFromEvent(ev('1', 'Digit1', { metaKey: true })), 'cmd+1')
  assert.equal(keyFromEvent(ev('Escape', 'Escape')), 'escape')
  assert.equal(keyFromEvent(ev('ArrowDown', 'ArrowDown')), 'down')
  assert.equal(keyFromEvent(ev(' ', 'Space')), 'space')
})

test('⌥ を押して別の文字になっても、キーの位置から読む', () => {
  // ⌥P は「π」になる
  assert.equal(keyFromEvent(ev('π', 'KeyP', { metaKey: true, altKey: true })), 'alt+cmd+p')
})

test('かな入力でも、キーの位置から読む', () => {
  assert.equal(keyFromEvent(ev('せ', 'KeyP', { metaKey: true })), 'cmd+p')
  assert.equal(keyFromEvent(ev('ぬ', 'Digit1', { metaKey: true })), 'cmd+1')
})

test('修飾キーだけのときは、何も返さない', () => {
  assert.equal(keyFromEvent(ev('Meta', 'MetaLeft', { metaKey: true })), null)
  assert.equal(keyFromEvent(ev('Shift', 'ShiftLeft', { shiftKey: true })), null)
})

test('Mac でなければ、Ctrl を ⌘ の代わりにする', () => {
  assert.equal(keyFromEvent(ev('k', 'KeyK', { ctrlKey: true }), false), 'cmd+k')
})

test('画面に出す形', () => {
  assert.equal(formatKey('shift+cmd+p'), '⇧⌘P')
  assert.equal(formatKey('alt+cmd+p'), '⌥⌘P')
  assert.equal(formatKey('shift+cmd+backspace'), '⇧⌘⌫')
  assert.equal(formatKey('cmd+;'), '⌘;')
  assert.equal(formatKeys(['cmd+k', 'cmd+o']), '⌘K ／ ⌘O')
  assert.equal(normalizeKey('Cmd+Shift+P'), 'shift+cmd+p')
})

test('初めの割り当て: 持ち主が決めた表のとおり', () => {
  const km = new Keymap()
  const want = {
    'cmd+1': 'focusList',
    'cmd+2': 'focusBody',
    'cmd+3': 'focusPane',
    'cmd+;': 'hints',
    'shift+cmd+p': 'togglePublish',
    'alt+cmd+p': 'toggleImage',
    'shift+cmd+d': 'pin',
    'shift+cmd+backspace': 'trash',
    'cmd+l': 'quote',
    'cmd+k': 'switcher',
    'cmd+o': 'switcher',
    'cmd+n': 'new',
    'cmd+p': 'palette',
    'shift+cmd+h': 'home',
    'shift+cmd+l': 'sidebar',
    'cmd+j': 'pane',
    'shift+cmd+b': 'browser',
    'shift+cmd+g': 'graph',
    'shift+cmd+u': 'publish',
    'shift+cmd+f': 'search',
    'cmd+,': 'settings',
    'cmd+/': 'help',
    'shift+cmd+o': 'openVault',
    'cmd+[': 'back',
    'cmd+]': 'forward',
  }
  for (const [key, id] of Object.entries(want)) assert.equal(km.resolve(key, 'app'), id, key)
})

test('右ペインのブラウザに居るときは、同じキーが、ブラウザの操作になる', () => {
  const km = new Keymap()
  assert.equal(km.resolve('cmd+l', 'browser'), 'browserAddress')
  assert.equal(km.resolve('cmd+r', 'browser'), 'browserReload')
  assert.equal(km.resolve('cmd+[', 'browser'), 'browserBack')
  assert.equal(km.resolve('cmd+]', 'browser'), 'browserForward')
  // ブラウザの操作は、ノートの画面では効かない
  assert.equal(km.resolve('cmd+r', 'app'), null)
  // どこでも効く操作は、ブラウザに居ても効く
  assert.equal(km.resolve('cmd+j', 'browser'), 'pane')
  assert.equal(km.resolve('cmd+2', 'browser'), 'focusBody')
})

test('初めの割り当てに、同じ場所で重なるキーが無い。予約のキーも使っていない', () => {
  const km = new Keymap()
  for (const c of COMMANDS) {
    for (const key of c.keys) {
      assert.deepEqual(km.conflicts(c.id, key), [], `${c.id} の ${key}`)
      assert.equal(RESERVED[key], undefined, `${c.id} の ${key} は予約のキー`)
      assert.equal(keyProblem(key), null, `${c.id} の ${key}`)
      assert.equal(normalizeKey(key), key, `${c.id} の ${key} の書き方`)
    }
  }
})

test('操作の名前は重ならず、どれもメニューに入る', () => {
  const ids = COMMANDS.map((c) => c.id)
  assert.equal(new Set(ids).size, ids.length)
  const menus = new Set(MENUS.map((m) => m.id))
  for (const c of COMMANDS) assert.ok(menus.has(c.menu), c.id)
  assert.equal(commandById('publish').title, '公開する…')
  assert.equal(commandById('無い操作'), null)
})

test('割り当てられないキー', () => {
  assert.match(keyProblem('cmd+c'), /コピー/)
  assert.match(keyProblem('cmd+q'), /終える/)
  assert.match(keyProblem('a'), /⌘ か ⌃/)
  assert.match(keyProblem('shift+a'), /⌘ か ⌃/)
  assert.equal(keyProblem('ctrl+a'), null)
  assert.equal(keyProblem('f5'), null)
  assert.equal(keyProblem('shift+cmd+y'), null)
})

test('割り当てを変える', () => {
  const km = new Keymap()
  km.set('pane', ['cmd+e'])
  assert.equal(km.resolve('cmd+e'), 'pane')
  assert.equal(km.resolve('cmd+j'), null)
  assert.equal(km.isChanged('pane'), true)
  assert.deepEqual(km.overrides, { pane: ['cmd+e'] })
  // 初めのキーに戻すと、変えた印も消える
  km.set('pane', ['cmd+j'])
  assert.equal(km.isChanged('pane'), false)
  assert.deepEqual(km.overrides, {})
})

test('キーを外す', () => {
  const km = new Keymap()
  km.set('graph', [])
  assert.equal(km.resolve('shift+cmd+g'), null)
  assert.equal(km.label('graph'), '')
  // 覚えた形から作り直しても、外したまま
  assert.equal(new Keymap(km.overrides).resolve('shift+cmd+g'), null)
})

test('重なりを知らせる。同じキーでも、場所が違えば重ならない', () => {
  const km = new Keymap()
  assert.deepEqual(km.conflicts('graph', 'cmd+j'), ['pane'])
  // ⌘L は、ノートの画面では「引用」、ブラウザでは「アドレス欄」。互いに重ならない
  assert.deepEqual(km.conflicts('quote', 'cmd+l'), [])
  assert.deepEqual(km.conflicts('browserAddress', 'cmd+l'), [])
  // どこでも効く操作に付けると、両方と重なる
  assert.deepEqual(km.conflicts('graph', 'cmd+l').sort(), ['browserAddress', 'quote'])
})

test('ほかの操作からキーを取って、付け替える', () => {
  const km = new Keymap()
  km.take('graph', 'cmd+j')
  assert.equal(km.resolve('cmd+j'), 'graph')
  assert.deepEqual(km.keysOf('pane'), [])
  // 2 つのキーを持つ操作からは、そのキーだけを外す
  km.take('home', 'cmd+o')
  assert.equal(km.resolve('cmd+o'), 'home')
  assert.deepEqual(km.keysOf('switcher'), ['cmd+k'])
})

test('初めに戻すと、そのキーを取っていた操作からは外れる', () => {
  const km = new Keymap()
  km.take('graph', 'cmd+j')
  km.reset('pane')
  assert.equal(km.resolve('cmd+j'), 'pane')
  assert.deepEqual(km.keysOf('graph'), [])
  km.resetAll()
  assert.equal(km.resolve('shift+cmd+g'), 'graph')
  assert.deepEqual(km.overrides, {})
})

test('覚えた割り当ての、知らない操作と、おかしな値は捨てる', () => {
  const km = new Keymap({ 無い操作: ['cmd+e'], pane: 'cmd+e', graph: ['Cmd+Shift+Y', '', 'cmd+shift+y'] })
  assert.deepEqual(km.overrides, { graph: ['shift+cmd+y'] })
  assert.equal(km.resolve('cmd+j'), 'pane')
})

test('写しを変えても、元は変わらない', () => {
  const km = new Keymap()
  const copy = km.clone()
  copy.set('pane', ['cmd+e'])
  assert.equal(km.resolve('cmd+j'), 'pane')
  assert.equal(copy.resolve('cmd+j'), null)
})

test('Mac のメニューに渡す形', () => {
  const km = new Keymap()
  km.set('pane', ['cmd+e'])
  const spec = km.menuSpec()
  assert.deepEqual(spec.map((m) => m.id), MENUS.map((m) => m.id))
  const view = spec.find((m) => m.id === 'view')
  assert.deepEqual(view.items.find((i) => i.id === 'pane').keys, ['cmd+e'])
  // 区切りの線は、メニューの頭には入れない
  for (const m of spec) assert.notEqual(m.items[0]?.sep, true, m.id)
  // どの操作も、どこかのメニューにある
  const inMenus = spec.flatMap((m) => m.items.filter((i) => !i.sep).map((i) => i.id))
  assert.deepEqual(inMenus.sort(), COMMANDS.map((c) => c.id).sort())
})
