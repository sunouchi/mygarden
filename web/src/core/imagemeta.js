// 公開する画像から、付帯情報（撮った場所・日時・機種・書き込みなど）を取り除く。
// 画素には触れない。向き（Orientation）だけは、見え方が変わらないように残す。
// 取り除けない形式は ok: false を返す（呼ぶ側は、その画像を出さない）。

const ascii = (b, from, len) => String.fromCharCode(...b.subarray(from, from + len))

function concat(parts) {
  let n = 0
  for (const p of parts) n += p.length
  const out = new Uint8Array(n)
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** Exif の中から、向きの値（1〜8）を読む。無ければ 0 */
function exifOrientation(seg) {
  // seg: FF E1 長さ(2) "Exif\0\0" TIFF…
  if (seg.length < 20 || ascii(seg, 4, 4) !== 'Exif') return 0
  const t = 10
  const le = seg[t] === 0x49
  const u16 = (o) => (le ? seg[o] | (seg[o + 1] << 8) : (seg[o] << 8) | seg[o + 1])
  const u32 = (o) => (le ? (seg[o] | (seg[o + 1] << 8) | (seg[o + 2] << 16) | (seg[o + 3] << 24)) >>> 0 : ((seg[o] << 24) | (seg[o + 1] << 16) | (seg[o + 2] << 8) | seg[o + 3]) >>> 0)
  if (u16(t + 2) !== 0x2a) return 0
  const ifd = t + u32(t + 4)
  if (ifd + 2 > seg.length) return 0
  const count = u16(ifd)
  for (let i = 0; i < count; i++) {
    const e = ifd + 2 + i * 12
    if (e + 12 > seg.length) break
    if (u16(e) === 0x0112) {
      const v = u16(e + 8)
      return v >= 1 && v <= 8 ? v : 0
    }
  }
  return 0
}

function orientationSegment(v) {
  // 向きだけを書いた、最小の Exif
  return Uint8Array.from([
    0xff, 0xe1, 0x00, 0x22, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08, 0x00, 0x01, 0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, v, 0x00, 0x00, 0x00,
    0x00, 0x00, 0x00,
  ])
}

function stripJpeg(b) {
  if (b.length < 4 || b[0] !== 0xff || b[1] !== 0xd8) return null
  const kept = []
  let orientation = 0
  let i = 2
  let ended = false
  while (i + 1 < b.length) {
    if (b[i] !== 0xff) return null
    while (b[i + 1] === 0xff) i++
    const m = b[i + 1]
    if (m === 0xd9) {
      kept.push(b.subarray(i, i + 2))
      ended = true
      break
    }
    if ((m >= 0xd0 && m <= 0xd7) || m === 0x01) {
      kept.push(b.subarray(i, i + 2))
      i += 2
      continue
    }
    if (i + 3 >= b.length) return null
    const len = (b[i + 2] << 8) | b[i + 3]
    if (len < 2 || i + 2 + len > b.length) return null
    if (m === 0xda) {
      // 画素のデータ。次の印（FF のあとが 00・D0〜D7 でないもの）まで続く
      let j = i + 2 + len
      while (j < b.length) {
        if (b[j] === 0xff) {
          const n = b[j + 1]
          if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) {
            j += 2
            continue
          }
          if (n === 0xff) {
            j++
            continue
          }
          break
        }
        j++
      }
      kept.push(b.subarray(i, j))
      i = j
      continue
    }
    const seg = b.subarray(i, i + 2 + len)
    let keep = true
    if (m === 0xe1) {
      keep = false
      orientation = orientation || exifOrientation(seg)
    } else if (m === 0xe2) keep = len >= 14 && ascii(seg, 4, 11) === 'ICC_PROFILE'
    else if (m === 0xe0 || m === 0xee) keep = true
    else if ((m >= 0xe3 && m <= 0xef) || m === 0xfe) keep = false
    if (keep) kept.push(seg)
    i += 2 + len
  }
  if (!ended) kept.push(Uint8Array.from([0xff, 0xd9]))
  const head = [b.subarray(0, 2)]
  // JFIF の印（APP0）があれば、その後ろに向きを入れる
  let rest = kept
  if (kept.length && kept[0].length > 3 && kept[0][1] === 0xe0) {
    head.push(kept[0])
    rest = kept.slice(1)
  }
  if (orientation > 1) head.push(orientationSegment(orientation))
  return concat([...head, ...rest])
}

const PNG_KEEP = new Set(['tRNS', 'gAMA', 'cHRM', 'sRGB', 'iCCP', 'sBIT', 'bKGD', 'pHYs', 'hIST', 'sPLT', 'acTL', 'fcTL', 'fdAT', 'cICP', 'mDCv', 'cLLi'])

function stripPng(b) {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (b.length < 20 || sig.some((v, i) => b[i] !== v)) return null
  const parts = [b.subarray(0, 8)]
  let i = 8
  while (i + 12 <= b.length) {
    const len = ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0
    const type = ascii(b, i + 4, 4)
    const end = i + 12 + len
    if (end > b.length) return null
    const critical = type.charCodeAt(0) >= 65 && type.charCodeAt(0) <= 90
    if (critical || PNG_KEEP.has(type)) parts.push(b.subarray(i, end))
    i = end
    if (type === 'IEND') return concat(parts)
  }
  return null
}

function stripWebp(b) {
  if (b.length < 16 || ascii(b, 0, 4) !== 'RIFF' || ascii(b, 8, 4) !== 'WEBP') return null
  const parts = []
  let i = 12
  while (i + 8 <= b.length) {
    const type = ascii(b, i, 4)
    const len = (b[i + 4] | (b[i + 5] << 8) | (b[i + 6] << 16) | (b[i + 7] << 24)) >>> 0
    const end = i + 8 + len + (len & 1)
    if (i + 8 + len > b.length) return null
    if (type !== 'EXIF' && type !== 'XMP ') {
      const chunk = b.slice(i, Math.min(end, b.length))
      if (type === 'VP8X' && chunk.length > 8) chunk[8] &= ~0x0c
      parts.push(chunk)
      if (chunk.length < end - i) parts.push(Uint8Array.from([0]))
    }
    i = end
  }
  const body = concat(parts)
  const head = new Uint8Array(12)
  head.set(b.subarray(0, 12))
  const size = body.length + 4
  head[4] = size & 0xff
  head[5] = (size >> 8) & 0xff
  head[6] = (size >> 16) & 0xff
  head[7] = (size >> 24) & 0xff
  return concat([head, body])
}

function stripGif(b) {
  const sig = ascii(b, 0, 6)
  if (b.length < 14 || (sig !== 'GIF89a' && sig !== 'GIF87a')) return null
  const parts = []
  let i = 13
  if (b[10] & 0x80) i += 3 * (1 << ((b[10] & 7) + 1))
  parts.push(b.subarray(0, i))
  const subBlocks = (from) => {
    let j = from
    while (j < b.length && b[j] !== 0) j += b[j] + 1
    return j + 1
  }
  while (i < b.length) {
    const kind = b[i]
    if (kind === 0x3b) {
      parts.push(b.subarray(i, i + 1))
      return concat(parts)
    }
    if (kind === 0x21) {
      const label = b[i + 1]
      const end = subBlocks(i + 2)
      if (end > b.length) return null
      // 残すのは、絵の出し方（F9）と、くり返しの回数（NETSCAPE2.0・ANIMEXTS1.0）だけ
      const app = label === 0xff ? ascii(b, i + 3, 11) : ''
      if (label === 0xf9 || app === 'NETSCAPE2.0' || app === 'ANIMEXTS1.0') parts.push(b.subarray(i, end))
      i = end
    } else if (kind === 0x2c) {
      let j = i + 10
      if (b[i + 9] & 0x80) j += 3 * (1 << ((b[i + 9] & 7) + 1))
      const end = subBlocks(j + 1)
      if (end > b.length) return null
      parts.push(b.subarray(i, end))
      i = end
    } else return null
  }
  return null
}

function stripSvg(b) {
  let text = new TextDecoder().decode(b)
  text = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<metadata[\s\S]*?<\/metadata\s*>/gi, '')
    .replace(/<script[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*("[^"]*"|'[^']*')/gi, '')
  return new TextEncoder().encode(text)
}

/**
 * 付帯情報を取り除く。
 * @param {Uint8Array} bytes
 * @param {string} ext 拡張子（点なし）
 * @returns {{bytes: Uint8Array, ok: boolean}}
 */
export function stripMetadata(bytes, ext) {
  const e = ext.toLowerCase()
  let out = null
  try {
    if (e === 'jpg' || e === 'jpeg') out = stripJpeg(bytes)
    else if (e === 'png') out = stripPng(bytes)
    else if (e === 'webp') out = stripWebp(bytes)
    else if (e === 'gif') out = stripGif(bytes)
    else if (e === 'svg') out = stripSvg(bytes)
  } catch {
    out = null
  }
  return out ? { bytes: out, ok: true } : { bytes, ok: false }
}

/** 取り除ける形式か */
export function canStrip(ext) {
  return /^(jpe?g|png|webp|gif|svg)$/i.test(ext)
}

/** 中身から、ファイルの名前に使う短い印を作る（暗号の用途ではない） */
export function hashBytes(bytes) {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < bytes.length; i++) {
    const c = bytes[i]
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(36).padStart(7, '0') + (h1 >>> 0).toString(36).padStart(7, '0')
}

export function hashText(text) {
  return hashBytes(new TextEncoder().encode(text))
}
