#!/usr/bin/env node
// 開発用のサーバー。Mac のアプリの代わりになって、画面をブラウザで動かす。
// 何も付けずに起動すると、見本の保管庫（sample-vault）の写しを一時フォルダに作って開く。
//   node tools/dev-server.mjs [--port 4837] [--vault <保管庫のフォルダ>] [--no-vault]
// Claude の右ペインは、作り物の答えを返す（本物の Claude は、Mac のアプリで動く）。

import http from 'node:http'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { BridgeError, resolveIn, listVault } from './lib/vault.mjs'

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const WEB = path.join(ROOT, 'web')
const SAMPLE = path.join(ROOT, 'sample-vault')

const args = process.argv.slice(2)
const opt = (name) => {
  const i = args.indexOf(name)
  return i >= 0 ? args[i + 1] : null
}
const PORT = Number(opt('--port') ?? process.env.PORT ?? 4837)
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'mygarden-dev-'))
const OUT = path.join(TMP, 'site')

let vault = null
let watcher = null
let prefs = {}
let context = { title: null, path: null }
let keyOverrides = {}
let quote = ''
const clients = { main: new Set(), claude: new Set() }

function useSample() {
  const dir = path.join(TMP, 'vault-' + Date.now().toString(36))
  fs.cpSync(SAMPLE, dir, { recursive: true })
  return dir
}

function setVault(dir) {
  vault = dir
  if (watcher) watcher.close()
  watcher = null
  if (!dir) return
  const pending = new Set()
  let timer = 0
  watcher = fs.watch(dir, { recursive: true }, (_type, name) => {
    if (!name) return
    const rel = name.split(path.sep).join('/')
    if (rel.split('/').some((p) => p.startsWith('.'))) return
    pending.add(rel)
    clearTimeout(timer)
    timer = setTimeout(async () => {
      const paths = [...pending]
      pending.clear()
      const changes = []
      for (const p of paths) {
        const st = await fsp.stat(path.join(dir, p)).catch(() => null)
        if (st && st.isDirectory()) return send('main', 'vault.changed', { full: true })
        changes.push({ path: p, exists: !!st, mtime: st ? st.mtimeMs : null })
      }
      send('main', 'vault.changed', { changes })
    }, 120)
  })
}

function send(pane, name, data) {
  const line = `data: ${JSON.stringify({ name, data })}\n\n`
  for (const res of clients[pane] ?? []) res.write(line)
}

async function writeAtomic(full, data) {
  await fsp.mkdir(path.dirname(full), { recursive: true })
  const tmp = path.join(path.dirname(full), `.${path.basename(full)}.${process.pid}.tmp`)
  await fsp.writeFile(tmp, data)
  await fsp.rename(tmp, full)
  return (await fsp.stat(full)).mtimeMs
}

function needVault() {
  if (!vault) throw new BridgeError('no_vault', '保管庫を、まだ選んでいない')
  return vault
}

async function readOne(rel) {
  const full = resolveIn(needVault(), rel)
  const [text, st] = await Promise.all([fsp.readFile(full, 'utf8'), fsp.stat(full)])
  return { path: rel, text, mtime: st.mtimeMs, ctime: st.birthtimeMs || st.mtimeMs, size: st.size }
}

function gardenFile(name) {
  if (typeof name !== 'string' || !/^[a-z0-9][a-z0-9._-]*$/i.test(name)) throw new BridgeError('bad_path', '名前が正しくない')
  return path.join(needVault(), '.mygarden', name)
}

// ---- 作り物の Claude ----

let mockTimers = []
function mockClaude({ text, noteTitle }) {
  for (const t of mockTimers) clearTimeout(t)
  mockTimers = []
  const sid = '00000000-0000-4000-8000-000000000000'
  const about = noteTitle || 'デジタルガーデン'
  const answer = [
    `「${about}」の周りを読みました。`,
    '',
    `- [[庭と流れ]] は、時間の順に流れる書きものと、育てていく書きものを比べています。`,
    `- [[ツェッテルカステン]] は、小さな紙片をリンクでつなぐやり方です。`,
    '',
    'この 2 つをつなぐ言葉として、**育てる** が効いていそうです。出典を確かめるなら、[Wikipedia](https://ja.wikipedia.org/wiki/Memex) が入口になります。',
    '',
    `（これは、開発用の作り物の答えです。聞かれたこと: ${text.slice(0, 40)}）`,
  ].join('\n')
  const ev = (event) => ({ type: 'stream_event', session_id: sid, event })
  const steps = [
    [0, { type: 'system', subtype: 'init', session_id: sid, tools: ['Glob', 'Grep', 'Read', 'WebFetch', 'WebSearch'], mcp_servers: [], permissionMode: 'dontAsk' }],
    [150, ev({ type: 'content_block_start', index: 0, content_block: { type: 'thinking' } })],
    [500, ev({ type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id: 't1', name: 'Grep' } })],
    [650, { type: 'assistant', session_id: sid, message: { content: [{ type: 'tool_use', id: 't1', name: 'Grep', input: { pattern: about } }] } }],
    [1000, ev({ type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 't2', name: 'Read' } })],
    [1100, { type: 'assistant', session_id: sid, message: { content: [{ type: 'tool_use', id: 't2', name: 'Read', input: { file_path: `/vault/${about}.md` } }] } }],
    [1500, ev({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })],
  ]
  let at = 1550
  for (let i = 0; i < answer.length; i += 6) {
    steps.push([at, ev({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: answer.slice(i, i + 6) } })])
    at += 22
  }
  steps.push([at + 60, { type: 'assistant', session_id: sid, message: { content: [{ type: 'text', text: answer }] } }])
  steps.push([at + 120, { type: 'result', subtype: 'success', is_error: false, result: answer, session_id: sid }])
  for (const [ms, line] of steps) mockTimers.push(setTimeout(() => send('claude', 'claude.event', { line }), ms))
  mockTimers.push(setTimeout(() => send('claude', 'claude.done', { code: 0 }), at + 160))
}

// ---- 橋 ----

const methods = {
  'vault.info': () => (vault ? { path: vault, name: path.basename(SAMPLE) === path.basename(vault) || vault.startsWith(TMP) ? '見本の庭' : path.basename(vault) } : { path: null }),
  'vault.list': async () => ({ files: await listVault(needVault()) }),
  'vault.read': ({ path: rel }) => readOne(rel),
  'vault.readMany': async ({ paths }) => ({ files: (await Promise.all((paths ?? []).map((p) => readOne(p).catch(() => null)))).filter(Boolean) }),
  'vault.write': async ({ path: rel, text, baseMtime }) => {
    const full = resolveIn(needVault(), rel)
    if (baseMtime) {
      const st = await fsp.stat(full).catch(() => null)
      if (!st || Math.abs(st.mtimeMs - baseMtime) > 2) throw new BridgeError('conflict', 'ほかの場所で書き換えられている')
    }
    return { mtime: await writeAtomic(full, String(text ?? '')) }
  },
  'vault.create': async ({ path: rel, text }) => {
    const full = resolveIn(needVault(), rel)
    if (fs.existsSync(full)) throw new BridgeError('exists', '同じ名前のファイルが、もうある')
    return { mtime: await writeAtomic(full, String(text ?? '')) }
  },
  'vault.rename': async ({ from, to }) => {
    const a = resolveIn(needVault(), from)
    const b = resolveIn(needVault(), to)
    const sa = await fsp.stat(a)
    const sb = await fsp.stat(b).catch(() => null)
    if (sb && sb.ino !== sa.ino) throw new BridgeError('exists', '同じ名前のファイルが、もうある')
    await fsp.mkdir(path.dirname(b), { recursive: true })
    await fsp.rename(a, b)
    return { mtime: (await fsp.stat(b)).mtimeMs }
  },
  'vault.trash': async ({ path: rel }) => {
    const full = resolveIn(needVault(), rel)
    const bin = path.join(needVault(), '.trash')
    await fsp.mkdir(bin, { recursive: true })
    await fsp.rename(full, path.join(bin, Date.now() + '-' + path.basename(full)))
    return {}
  },
  'vault.writeBinary': async ({ path: rel, base64 }) => ({ mtime: await writeAtomic(resolveIn(needVault(), rel), Buffer.from(String(base64 ?? ''), 'base64')) }),
  'vault.readBinary': async ({ path: rel }) => ({ base64: (await fsp.readFile(resolveIn(needVault(), rel))).toString('base64') }),
  'garden.readFile': async ({ name }) => ({ text: await fsp.readFile(gardenFile(name), 'utf8').catch(() => null) }),
  'garden.writeFile': async ({ name, text }) => {
    await writeAtomic(gardenFile(name), String(text ?? ''))
    return {}
  },
  'prefs.get': () => prefs,
  'prefs.set': ({ value }) => {
    prefs = value && typeof value === 'object' ? value : {}
    return {}
  },
  'pane.context': (c) => {
    context = { title: c.title ?? null, path: c.path ?? null }
    send('claude', 'context', context)
    return {}
  },
  'pane.getContext': () => context,
  'pane.show': () => ({}),
  // キーの割り当て。開発用の画面では、サーバーを止めると消える
  'keys.get': () => ({ overrides: keyOverrides }),
  'keys.set': ({ overrides }) => {
    keyOverrides = overrides && typeof overrides === 'object' ? overrides : {}
    return {}
  },
  // Mac のアプリの殻（メニュー、右ペインとの行き来、ブラウザ）にさせること。開発用の画面には殻が無いので、何もしない
  'keys.menu': () => ({}),
  'pane.focus': () => ({}),
  'pane.hints': ({ target }) => {
    if (target === 'claude') send('claude', 'hints', {})
    return {}
  },
  'browser.do': () => ({}),
  'claude.quote': ({ text }) => {
    quote = String(text ?? '')
    send('claude', 'quote', {})
    return {}
  },
  'claude.takeQuote': () => {
    const text = quote
    quote = ''
    return { text }
  },
  'app.focusMain': () => {
    send('main', 'menu', { command: 'focusBody', from: 'claude' })
    return {}
  },
  'app.openNote': ({ title }) => {
    send('main', 'openNote', { title: String(title ?? '') })
    return {}
  },
  'app.openURL': () => ({}),
  'app.openExternal': () => ({}),
  'app.reveal': () => ({}),
  'app.pickVault': () => {
    throw new BridgeError('dev', '開発用の画面では、保管庫は起動のときに --vault で選ぶ')
  },
  'app.openSample': () => {
    setVault(useSample())
    return { path: vault }
  },
  'image.convert': ({ path: rel }) =>
    new Promise((resolve, reject) => {
      const full = resolveIn(needVault(), rel)
      const out = path.join(TMP, 'conv-' + Date.now() + '.jpg')
      execFile('/usr/bin/sips', ['-s', 'format', 'jpeg', full, '--out', out], (e) => {
        if (e) return reject(new BridgeError('convert', 'この形式は、変換できなかった'))
        resolve({ base64: fs.readFileSync(out).toString('base64'), ext: 'jpg' })
        fs.rmSync(out, { force: true })
      })
    }),
  'publish.begin': async () => {
    await fsp.rm(OUT, { recursive: true, force: true })
    await fsp.mkdir(OUT, { recursive: true })
    return {}
  },
  'publish.write': async ({ path: rel, text, base64 }) => {
    await writeAtomic(resolveIn(OUT, rel), text != null ? String(text) : Buffer.from(String(base64 ?? ''), 'base64'))
    return {}
  },
  'publish.finish': ({ deploy }) => ({ ok: true, outDir: OUT, log: deploy ? '開発用の画面では、公開のコマンドは走らせない。書き出しだけを行った。' : '' }),
  'claude.send': (p) => {
    mockClaude({ text: String(p.text ?? ''), noteTitle: p.noteTitle })
    return { started: true }
  },
  'claude.stop': () => {
    for (const t of mockTimers) clearTimeout(t)
    mockTimers = []
    return {}
  },
}

// ---- サーバー ----

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.heic': 'image/heic',
  '.md': 'text/markdown; charset=utf-8',
}

function sendFile(res, full, extra = {}) {
  fs.stat(full, (e, st) => {
    if (e || !st.isFile()) {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
      return res.end('見つからない')
    }
    res.writeHead(200, { 'content-type': TYPES[path.extname(full).toLowerCase()] ?? 'application/octet-stream', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...extra })
    fs.createReadStream(full).pipe(res)
  })
}

function inside(root, rel) {
  const full = path.join(root, rel)
  return full === root || full.startsWith(root + path.sep) ? full : null
}

const server = http.createServer(async (req, res) => {
  // ほかのサイトから、この開発用のサーバーを呼べないようにする
  const host = String(req.headers.host ?? '')
  if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host)) {
    res.writeHead(403)
    return res.end()
  }
  const url = new URL(req.url, 'http://localhost')
  let pathname
  try {
    pathname = decodeURIComponent(url.pathname)
  } catch {
    res.writeHead(400)
    return res.end()
  }
  if (pathname.includes('\0') || pathname.split('/').includes('..')) {
    res.writeHead(400)
    return res.end()
  }

  if (req.method === 'POST' && pathname === '/bridge') {
    if (!String(req.headers['content-type'] ?? '').startsWith('application/json') || (req.headers.origin && new URL(req.headers.origin).host !== host)) {
      res.writeHead(403)
      return res.end()
    }
    let body = ''
    for await (const chunk of req) body += chunk
    let out
    try {
      const { method, params } = JSON.parse(body)
      const fn = methods[method]
      if (!fn) throw new BridgeError('unknown', '知らない働き: ' + method)
      out = { result: (await fn(params ?? {})) ?? {} }
    } catch (e) {
      out = { error: { code: e.code && typeof e.code === 'string' ? (e.code === 'ENOENT' ? 'not_found' : e.code) : 'error', message: e.code === 'ENOENT' ? 'ファイルが見つからない' : String(e.message ?? e) } }
    }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
    return res.end(JSON.stringify(out))
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405)
    return res.end()
  }
  if (pathname === '/events') {
    const pane = url.searchParams.get('pane') === 'claude' ? 'claude' : 'main'
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive' })
    res.write(': つないだ\n\n')
    clients[pane].add(res)
    const beat = setInterval(() => res.write(': 生きている\n\n'), 25000)
    req.on('close', () => {
      clearInterval(beat)
      clients[pane].delete(res)
    })
    return
  }
  if (pathname.startsWith('/vault-file/')) {
    try {
      // 保管庫の中の画像は、その場で開いても、中のプログラムが動かないようにして渡す
      return sendFile(res, resolveIn(needVault(), pathname.slice('/vault-file/'.length)), { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" })
    } catch {
      res.writeHead(404)
      return res.end()
    }
  }
  const rel = pathname === '/' ? 'index.html' : pathname.slice(1)
  if (rel === 'index.html' || rel === 'claude.html' || /^(src|styles|vendor)\//.test(rel)) {
    const full = inside(WEB, rel)
    if (full) return sendFile(res, full)
  }
  // 書き出したサイトを、その場で見られるようにする（例: /notes/）
  const site = inside(OUT, rel.endsWith('/') ? rel + 'index.html' : rel)
  if (site && fs.existsSync(site)) {
    if (fs.statSync(site).isDirectory()) {
      res.writeHead(302, { location: pathname + '/' })
      return res.end()
    }
    return sendFile(res, site)
  }
  res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' })
  res.end('見つからない')
})

const vaultArg = opt('--vault')
if (vaultArg) {
  const dir = path.resolve(vaultArg)
  if (!fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) {
    console.error('保管庫のフォルダが見つからない: ' + dir)
    process.exit(1)
  }
  setVault(dir)
} else if (!args.includes('--no-vault')) setVault(useSample())

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mygarden の開発用の画面: http://localhost:${PORT}/`)
  console.log(vault ? `保管庫: ${vault}` : '保管庫: （選んでいない）')
})

function cleanup() {
  if (watcher) watcher.close()
  fs.rmSync(TMP, { recursive: true, force: true })
  process.exit(0)
}
process.on('SIGINT', cleanup)
process.on('SIGTERM', cleanup)
