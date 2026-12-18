// 操作とキーの台帳。
// キーの受け手、操作の一覧（⌘P）、キーの一覧（⌘/）、設定の「キー」、Mac のメニューは、すべてここから作る。
// 操作を足すとき・初めのキーを変えるときは、ここだけを直す。

/**
 * @typedef {object} Command
 * @property {string} id 操作の名前（app.run に渡すもの）
 * @property {string} title 画面に出す名前
 * @property {'app'|'file'|'note'|'view'|'go'|'help'} menu 入れるメニュー
 * @property {string[]} keys 初めのキー（`shift+cmd+p` の形。無ければ空）
 * @property {'all'|'app'|'browser'} [scope] 効く場所。all: どこでも。app: 右ペインのブラウザに居ないとき。browser: 右ペインのブラウザに居るとき
 * @property {'vault'|'note'} [need] 保管庫・開いているノートが要るか
 * @property {boolean} [sep] メニューで、この上に区切りの線を入れる
 */

export const MENUS = [
  { id: 'app', title: 'mygarden' },
  { id: 'file', title: 'ファイル' },
  { id: 'note', title: 'ノート' },
  { id: 'view', title: '表示' },
  { id: 'go', title: '移動' },
  { id: 'help', title: 'ヘルプ' },
]

/** @type {Command[]} */
export const COMMANDS = [
  { id: 'settings', title: '設定…', menu: 'app', keys: ['cmd+,'] },

  { id: 'new', title: '新しいノート', menu: 'file', keys: ['cmd+n'], need: 'vault' },
  { id: 'switcher', title: 'ノートを開く・作る…', menu: 'file', keys: ['cmd+k', 'cmd+o'], need: 'vault' },
  { id: 'search', title: 'ノートを探す…', menu: 'file', keys: ['shift+cmd+f'], need: 'vault' },
  { id: 'openVault', title: '保管庫を選ぶ…', menu: 'file', keys: ['shift+cmd+o'], sep: true },
  { id: 'openSample', title: '試しの保管庫を開く', menu: 'file', keys: [] },
  { id: 'reload', title: '保管庫を読み直す', menu: 'file', keys: [], need: 'vault' },
  { id: 'publish', title: '公開する…', menu: 'file', keys: ['shift+cmd+u'], need: 'vault', sep: true },

  { id: 'togglePublish', title: 'このノートの公開を切り替える', menu: 'note', keys: ['shift+cmd+p'], need: 'note' },
  { id: 'toggleImage', title: 'カーソルのある写真の公開を切り替える', menu: 'note', keys: ['alt+cmd+p'], need: 'note' },
  { id: 'pin', title: 'ピン留めする・外す', menu: 'note', keys: ['shift+cmd+d'], need: 'note' },
  { id: 'quote', title: '選んだ文を引用して Claude へ', menu: 'note', keys: ['cmd+l'], scope: 'app' },
  { id: 'reveal', title: 'このノートを Finder で見せる', menu: 'note', keys: [], need: 'note', sep: true },
  { id: 'trash', title: 'このノートをごみ箱へ入れる…', menu: 'note', keys: ['shift+cmd+backspace'], need: 'note' },

  { id: 'home', title: 'ホーム', menu: 'view', keys: ['shift+cmd+h'], need: 'vault' },
  { id: 'sidebar', title: '一覧を出す・しまう', menu: 'view', keys: ['shift+cmd+l'] },
  { id: 'graph', title: 'つながりの図', menu: 'view', keys: ['shift+cmd+g'], need: 'vault' },
  { id: 'pane', title: '右ペイン: Claude', menu: 'view', keys: ['cmd+j'], sep: true },
  { id: 'browser', title: '右ペイン: ブラウザ', menu: 'view', keys: ['shift+cmd+b'] },
  { id: 'palette', title: '操作の一覧', menu: 'view', keys: ['cmd+p'], sep: true },
  { id: 'hints', title: '押せる所に札を出す', menu: 'view', keys: ['cmd+;'] },

  { id: 'focusList', title: '左の一覧へ移る', menu: 'go', keys: ['cmd+1'], need: 'vault' },
  { id: 'focusBody', title: '本文へ移る', menu: 'go', keys: ['cmd+2'] },
  { id: 'focusPane', title: '右ペインへ移る', menu: 'go', keys: ['cmd+3'] },
  { id: 'back', title: '前のノートへ戻る', menu: 'go', keys: ['cmd+['], scope: 'app', sep: true },
  { id: 'forward', title: '次のノートへ進む', menu: 'go', keys: ['cmd+]'], scope: 'app' },
  { id: 'browserAddress', title: 'ブラウザ: アドレス欄へ移る', menu: 'go', keys: ['cmd+l'], scope: 'browser', sep: true },
  { id: 'browserReload', title: 'ブラウザ: 読み直す', menu: 'go', keys: ['cmd+r'], scope: 'browser' },
  { id: 'browserBack', title: 'ブラウザ: 戻る', menu: 'go', keys: ['cmd+['], scope: 'browser' },
  { id: 'browserForward', title: 'ブラウザ: 進む', menu: 'go', keys: ['cmd+]'], scope: 'browser' },
  { id: 'browserExternal', title: 'ブラウザ: いつものブラウザで開く', menu: 'go', keys: [], scope: 'browser' },

  { id: 'help', title: 'キーの一覧', menu: 'help', keys: ['cmd+/'] },
]

/** 割り当て直せないキー。キーの一覧に、そのまま出す */
export const FIXED = [
  {
    title: '場所を移ったあと',
    rows: [
      ['本文へ戻る（どこに居ても）', 'esc'],
      ['一覧・カード・関連ノート・つながりの図の中を動く', '↑ ↓ ← →'],
      ['選んだものを開く', '↩'],
      ['押せる所を、順にたどる', '⇥ ／ ⇧⇥'],
    ],
  },
  {
    title: '札を出しているとき',
    rows: [
      ['札の文字を打つと、そこを押す', 'A 〜 Z'],
      ['1 文字戻す', '⌫'],
      ['やめる', 'esc'],
    ],
  },
  {
    title: '公開の確認の画面',
    rows: [
      ['写真の間を動く', '↑ ↓ ← →'],
      ['写真を出す・出さないを切り替える', 'Space'],
      ['公開する（書き出す）', '⌘↩'],
      ['閉じる', 'esc'],
    ],
  },
  {
    title: '書く',
    rows: [
      ['見出し', '# と空白'],
      ['箇条書き', '- と空白'],
      ['やること', '- [ ] と空白'],
      ['字下げ・字下げを戻す', '⇥ ／ ⇧⇥'],
      ['項目を、子の項目ごと動かす', '⌥↑ ／ ⌥↓'],
      ['ノートへのリンク（候補が出る）', '[[ ／ 「「'],
      ['カーソルの所のリンクを開く', '⌘↩'],
      ['カーソルのある行でも、リンクを開く', '⌘クリック'],
      ['太字・斜体', '⌘B ／ ⌘I'],
      ['本文の中を探す', '⌘F'],
      ['リンクを、いつものブラウザで開く', '⌥クリック'],
    ],
  },
]

/** ほかの働きが決まっていて、操作に割り当てられないキー */
export const RESERVED = {
  'cmd+c': 'コピー',
  'cmd+x': '切り取り',
  'cmd+v': '貼り付け',
  'cmd+a': 'すべてを選ぶ',
  'cmd+z': '取り消す',
  'shift+cmd+z': 'やり直す',
  'cmd+q': 'アプリを終える',
  'cmd+w': '窓を閉じる',
  'cmd+h': 'アプリを隠す',
  'alt+cmd+h': 'ほかを隠す',
  'cmd+m': '窓をしまう',
  'cmd+f': '本文の中を探す',
  'cmd+b': '太字',
  'cmd+i': '斜体',
  'cmd+enter': 'カーソルの所のリンクを開く',
  'cmd+backspace': '行の頭まで消す',
  'cmd+up': '本文の頭へ',
  'cmd+down': '本文の終わりへ',
  'cmd+left': '行の頭へ',
  'cmd+right': '行の終わりへ',
}

const MODS = ['ctrl', 'alt', 'shift', 'cmd']
const NAMED = {
  Enter: 'enter',
  Backspace: 'backspace',
  Delete: 'delete',
  Escape: 'escape',
  Tab: 'tab',
  ' ': 'space',
  '+': 'plus',
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  Home: 'home',
  End: 'end',
  PageUp: 'pageup',
  PageDown: 'pagedown',
}
const CODES = {
  Semicolon: ';',
  Comma: ',',
  Period: '.',
  Slash: '/',
  BracketLeft: '[',
  BracketRight: ']',
  Quote: "'",
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  Backslash: '\\',
  Space: 'space',
}
const SYMBOL = {
  enter: '↩',
  backspace: '⌫',
  delete: '⌦',
  escape: 'esc',
  tab: '⇥',
  space: 'Space',
  plus: '+',
  up: '↑',
  down: '↓',
  left: '←',
  right: '→',
  home: '↖',
  end: '↘',
  pageup: '⇞',
  pagedown: '⇟',
}
const MOD_SYMBOL = { ctrl: '⌃', alt: '⌥', shift: '⇧', cmd: '⌘' }
const IGNORED = new Set(['Meta', 'Control', 'Shift', 'Alt', 'AltGraph', 'CapsLock', 'Fn', 'Dead', 'Process', 'Unidentified', 'Eisu', 'KanaMode', 'Lang1', 'Lang2'])

/**
 * 押されたキーを、`shift+cmd+p` の形の名前にする。修飾キーだけのときは null。
 * @param {{key: string, code?: string, metaKey?: boolean, ctrlKey?: boolean, altKey?: boolean, shiftKey?: boolean}} e
 * @param {boolean} [mac] Mac かどうか。Mac でなければ、Ctrl を ⌘ の代わりにする
 */
export function keyFromEvent(e, mac = true) {
  const raw = e.key ?? ''
  const code = e.code ?? ''
  let name = ''
  // ⌥ を押していると別の文字になり、かな入力ではかなになる。そのときは、キーの位置から文字と数字を取り出す
  const odd = e.altKey || raw.length !== 1 || raw.charCodeAt(0) > 0x7e
  if (odd) {
    const letter = /^Key([A-Z])$/.exec(code)
    const digit = /^(?:Digit|Numpad)(\d)$/.exec(code)
    if (letter) name = letter[1].toLowerCase()
    else if (digit) name = digit[1]
    else if (e.altKey && CODES[code]) name = CODES[code]
  }
  if (!name) {
    if (IGNORED.has(raw) || !raw) return null
    if (NAMED[raw]) name = NAMED[raw]
    else if (raw.length === 1) name = raw.toLowerCase()
    else if (/^F\d{1,2}$/.test(raw)) name = raw.toLowerCase()
    else return null
  }
  const on = {
    ctrl: mac ? !!e.ctrlKey : false,
    alt: !!e.altKey,
    shift: !!e.shiftKey,
    cmd: mac ? !!e.metaKey : !!e.ctrlKey,
  }
  return MODS.filter((m) => on[m]).join('+') + (MODS.some((m) => on[m]) ? '+' : '') + name
}

/** キーの名前を、修飾キーと、キーに分ける */
export function parseKey(key) {
  const parts = String(key).split('+')
  const name = parts.pop() ?? ''
  return { mods: MODS.filter((m) => parts.includes(m)), name }
}

/** 並びをそろえた名前にする（`cmd+shift+P` → `shift+cmd+p`） */
export function normalizeKey(key) {
  const { mods, name } = parseKey(String(key).trim().toLowerCase())
  if (!name) return ''
  return [...mods, name].join('+')
}

/** 画面に出す形（`shift+cmd+p` → `⇧⌘P`） */
export function formatKey(key) {
  const { mods, name } = parseKey(key)
  const shown = SYMBOL[name] ?? (/^f\d{1,2}$/.test(name) ? name.toUpperCase() : name.length === 1 ? name.toUpperCase() : name)
  return mods.map((m) => MOD_SYMBOL[m]).join('') + shown
}

export function formatKeys(keys) {
  return keys.map(formatKey).join(' ／ ')
}

/** 操作に割り当ててよいキーか。だめなら、わけを返す */
export function keyProblem(key) {
  const { mods, name } = parseKey(key)
  if (!name) return 'キーを読み取れなかった'
  if (RESERVED[key]) return `${formatKey(key)} は「${RESERVED[key]}」に使うので、割り当てられない`
  const fn = /^f\d{1,2}$/.test(name)
  if (!fn && !mods.includes('cmd') && !mods.includes('ctrl')) return '⌘ か ⌃ と一緒に押す（文字だけのキーは、書くときに使うため）'
  return null
}

const scopeOf = (c) => c.scope ?? 'all'
const overlap = (a, b) => a === 'all' || b === 'all' || a === b

/** いまの割り当て。初めの割り当てに、この Mac で変えた分を重ねたもの */
export class Keymap {
  /** @param {Record<string, string[]>} [overrides] 操作の名前 → キーの並び（空の並びは、キーを外した印） */
  constructor(overrides = {}) {
    this.overrides = {}
    for (const c of COMMANDS) {
      const v = overrides[c.id]
      if (!Array.isArray(v)) continue
      const keys = [...new Set(v.map(normalizeKey).filter(Boolean))]
      if (keys.join(' ') !== c.keys.join(' ')) this.overrides[c.id] = keys
    }
  }

  clone() {
    return new Keymap(this.overrides)
  }

  /** この操作のキー */
  keysOf(id) {
    const c = COMMANDS.find((x) => x.id === id)
    if (!c) return []
    return this.overrides[id] ?? c.keys
  }

  /** 画面に出す形。キーが無ければ空の文字 */
  label(id) {
    return formatKeys(this.keysOf(id))
  }

  /** いちばん目のキーだけ（ボタンの説明に添える） */
  short(id) {
    const k = this.keysOf(id)[0]
    return k ? formatKey(k) : ''
  }

  isChanged(id) {
    return id in this.overrides
  }

  /**
   * 押されたキーから、操作を決める。
   * @param {string} key
   * @param {'app'|'browser'} where 居る場所
   */
  resolve(key, where = 'app') {
    let found = null
    for (const c of COMMANDS) {
      if (!this.keysOf(c.id).includes(key)) continue
      const s = scopeOf(c)
      if (s === where) return c.id
      if (s === 'all' && !found) found = c.id
    }
    return found
  }

  /** そのキーを、同じ場所で使っている、ほかの操作 */
  conflicts(id, key) {
    const me = COMMANDS.find((c) => c.id === id)
    if (!me) return []
    return COMMANDS.filter((c) => c.id !== id && this.keysOf(c.id).includes(key) && overlap(scopeOf(c), scopeOf(me))).map((c) => c.id)
  }

  set(id, keys) {
    const c = COMMANDS.find((x) => x.id === id)
    if (!c) return
    const next = [...new Set(keys.map(normalizeKey).filter(Boolean))]
    if (next.join(' ') === c.keys.join(' ')) delete this.overrides[id]
    else this.overrides[id] = next
  }

  /** ほかの操作からそのキーを外して、この操作に付ける */
  take(id, key) {
    for (const other of this.conflicts(id, key)) this.set(other, this.keysOf(other).filter((k) => k !== key))
    this.set(id, [key])
  }

  /** 初めのキーに戻す。そのキーを、ほかの操作が使っていたら、そちらから外す */
  reset(id) {
    delete this.overrides[id]
    for (const key of this.keysOf(id)) for (const other of this.conflicts(id, key)) this.set(other, this.keysOf(other).filter((k) => k !== key))
  }

  resetAll() {
    this.overrides = {}
  }

  /** Mac のメニューに渡す形 */
  menuSpec() {
    return MENUS.map((m) => {
      const items = []
      for (const c of COMMANDS) {
        if (c.menu !== m.id) continue
        if (c.sep && items.length) items.push({ sep: true })
        items.push({ id: c.id, title: c.title, keys: this.keysOf(c.id) })
      }
      return { id: m.id, title: m.title, items }
    })
  }
}

export function commandById(id) {
  return COMMANDS.find((c) => c.id === id) ?? null
}
