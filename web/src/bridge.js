// 画面と、その外側（Mac のアプリ、または開発用のサーバー）をつなぐ橋。
// 画面の側は、ここの call・on・fileURL だけを使う。

const handlers = new Map()
const native = !!(globalThis.webkit && globalThis.webkit.messageHandlers && globalThis.webkit.messageHandlers.garden)

/** 外側から知らせが来たときに呼ばれる（Mac のアプリが呼ぶ） */
globalThis.__gardenEvent = (name, data) => {
  for (const fn of handlers.get(name) ?? []) {
    try {
      fn(data)
    } catch (e) {
      console.error(e)
    }
  }
}

export class BridgeError extends Error {
  constructor(code, message, data) {
    super(message || code)
    this.code = code
    this.data = data
  }
}

/**
 * 外側の働きを呼ぶ。
 * @param {string} method 例: `vault.read`
 * @param {object} [params]
 */
export async function call(method, params = {}) {
  let res
  if (native) {
    res = await globalThis.webkit.messageHandlers.garden.postMessage({ method, params })
  } else {
    const r = await fetch('/bridge', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method, params }) })
    res = await r.json()
  }
  if (res && res.error) throw new BridgeError(res.error.code, res.error.message, res.error.data)
  return res ? res.result : undefined
}

/** 外側からの知らせを受ける。戻り値を呼ぶと、受けるのをやめる */
export function on(name, fn) {
  if (!handlers.has(name)) handlers.set(name, new Set())
  handlers.get(name).add(fn)
  return () => handlers.get(name).delete(fn)
}

/** 保管庫の中のファイル（画像など）を、画面に出すための URL */
export function fileURL(path, version = '') {
  const enc = path.split('/').map(encodeURIComponent).join('/')
  const q = version ? `?v=${encodeURIComponent(version)}` : ''
  return (native ? 'garden://vault/' : '/vault-file/') + enc + q
}

export const isNative = native

// 開発用のサーバーでは、知らせを 1 本の流れで受ける
if (!native && typeof EventSource !== 'undefined') {
  const who = (typeof document !== 'undefined' && document.documentElement.dataset.pane) || 'main'
  const es = new EventSource('/events?pane=' + who)
  es.onmessage = (ev) => {
    try {
      const { name, data } = JSON.parse(ev.data)
      globalThis.__gardenEvent(name, data)
    } catch {}
  }
}
