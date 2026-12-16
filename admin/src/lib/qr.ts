import QRCode from "qrcode"

export const DEFAULT_VERIFY_URL = "https://yc.comesa.cc/YellowCard-policy-verify.html"

export type QrExportFormat = "png-transparent" | "png-white" | "svg"

export interface BatchQrItem {
  yellow_card_number: string
}

export interface BatchQrZipResult {
  blob: Blob
  filename: string
  count: number
  durationMs: number
}

// Precompute CRC32 table once for PNG chunk generation
const CRC_TABLE = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) {
    c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  }
  CRC_TABLE[n] = c >>> 0
}

function crc32(typeBytes: Uint8Array, data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < typeBytes.length; i++) {
    c = CRC_TABLE[(c ^ typeBytes[i]) & 0xff] ^ (c >>> 8)
  }
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new Uint8Array([
    type.charCodeAt(0),
    type.charCodeAt(1),
    type.charCodeAt(2),
    type.charCodeAt(3),
  ])
  const chunk = new Uint8Array(12 + data.length)
  const view = new DataView(chunk.buffer)
  view.setUint32(0, data.length, false)
  chunk.set(typeBytes, 4)
  if (data.length > 0) chunk.set(data, 8)
  view.setUint32(8 + data.length, crc32(typeBytes, data), false)
  return chunk
}

const PNG_SIGNATURE = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])
const PLTE_WHITE_BLACK = new Uint8Array([255, 255, 255, 0, 0, 0])
const TRNS_TRANSPARENT_BG = new Uint8Array([0])
const IEND_CHUNK = makePngChunk("IEND", new Uint8Array(0))

const singleQrCache = new Map<string, Uint8Array | string>()
const MAX_QR_CACHE_ENTRIES = 80

function cacheGet<T extends Uint8Array | string>(key: string): T | undefined {
  return singleQrCache.get(key) as T | undefined
}

function cacheSet(key: string, value: Uint8Array | string): void {
  if (singleQrCache.size >= MAX_QR_CACHE_ENTRIES) {
    const firstKey = singleQrCache.keys().next().value
    if (firstKey !== undefined) singleQrCache.delete(firstKey)
  }
  singleQrCache.set(key, value)
}

export function getVerifyUrl(yellowCardNumber: string, verifyUrl = DEFAULT_VERIFY_URL): string {
  return `${verifyUrl}?yellow_card_number=${encodeURIComponent(yellowCardNumber.trim())}`
}

function buildIndexedScanlines(
  yellowCardNumber: string,
  verifyUrl: string,
  targetSize: number,
  margin: number
): { raw: Uint8Array; width: number } {
  const qr = QRCode.create(getVerifyUrl(yellowCardNumber, verifyUrl), {
    errorCorrectionLevel: "M",
  })
  const count = qr.modules.size
  const totalMods = count + margin * 2
  const scale = Math.max(1, Math.floor(targetSize / totalMods))
  const width = totalMods * scale
  const rowBytes = Math.ceil(width / 8)
  const stride = 1 + rowBytes
  const raw = new Uint8Array(width * stride)
  const modules = qr.modules.data

  for (let mr = 0; mr < count; mr++) {
    const baseY = (mr + margin) * scale
    const bandOffset = baseY * stride

    for (let mc = 0; mc < count; mc++) {
      if (!modules[mr * count + mc]) continue
      const startX = (mc + margin) * scale
      const endX = startX + scale
      for (let x = startX; x < endX; x++) {
        raw[bandOffset + 1 + (x >> 3)] |= 0x80 >> (x & 7)
      }
    }

    const rowSlice = raw.subarray(bandOffset, bandOffset + stride)
    for (let dy = 1; dy < scale; dy++) {
      raw.set(rowSlice, (baseY + dy) * stride)
    }
  }

  return { raw, width }
}

async function deflateZlib(raw: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === "undefined") return null
  try {
    const cs = new CompressionStream("deflate")
    const writer = cs.writable.getWriter()
    const copy = new Uint8Array(raw.byteLength)
    copy.set(raw)
    const writePromise = writer.write(copy).then(() => writer.close())
    const readPromise = new Response(cs.readable).arrayBuffer()
    const [, ab] = await Promise.all([writePromise, readPromise])
    const out = new Uint8Array(ab)
    // Valid zlib stream starts with CMF=0x78 (deflate + 32K window)
    if (out.length < 6 || (out[0] & 0x0f) !== 8) return null
    return out
  } catch {
    return null
  }
}

async function renderCanvasPngBytes(
  yellowCardNumber: string,
  { transparent, verifyUrl, size }: { transparent: boolean; verifyUrl: string; size: number }
): Promise<Uint8Array> {
  const canvas = document.createElement("canvas")
  await QRCode.toCanvas(canvas, getVerifyUrl(yellowCardNumber, verifyUrl), {
    width: size,
    margin: 2,
    errorCorrectionLevel: "M",
    color: {
      dark: "#000000",
      light: transparent ? "#00000000" : "#ffffff",
    },
  })
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("Failed to encode QR PNG"))), "image/png")
  })
  return new Uint8Array(await blob.arrayBuffer())
}

/**
 * Render a razor-sharp integer-scaled 1-bit indexed QR PNG as raw bytes (~1ms per image).
 * Falls back cleanly to HTML5 canvas if native CompressionStream is unavailable.
 */
export async function renderQrPngBytes(
  yellowCardNumber: string,
  {
    transparent = false,
    verifyUrl = DEFAULT_VERIFY_URL,
    size = 1000,
    margin = 2,
    useCache = false,
  }: {
    transparent?: boolean
    verifyUrl?: string
    size?: number
    margin?: number
    useCache?: boolean
  } = {}
): Promise<Uint8Array> {
  const cacheKey = `png:${transparent ? 1 : 0}:${size}:${margin}:${verifyUrl}:${yellowCardNumber}`
  if (useCache) {
    const cached = cacheGet<Uint8Array>(cacheKey)
    if (cached) return cached
  }

  const { raw, width } = buildIndexedScanlines(yellowCardNumber, verifyUrl, size, margin)
  const compressed = await deflateZlib(raw)

  if (!compressed) {
    const fallback = await renderCanvasPngBytes(yellowCardNumber, { transparent, verifyUrl, size })
    if (useCache) cacheSet(cacheKey, fallback)
    return fallback
  }

  const ihdrData = new Uint8Array(13)
  const ihdrView = new DataView(ihdrData.buffer)
  ihdrView.setUint32(0, width, false)
  ihdrView.setUint32(4, width, false)
  ihdrData[8] = 1 // 1-bit depth
  ihdrData[9] = 3 // indexed palette
  ihdrData[10] = 0
  ihdrData[11] = 0
  ihdrData[12] = 0

  const ihdr = makePngChunk("IHDR", ihdrData)
  const plte = makePngChunk("PLTE", PLTE_WHITE_BLACK)
  const trns = transparent ? makePngChunk("tRNS", TRNS_TRANSPARENT_BG) : null
  const idat = makePngChunk("IDAT", compressed)

  const totalLen =
    PNG_SIGNATURE.length +
    ihdr.length +
    plte.length +
    (trns ? trns.length : 0) +
    idat.length +
    IEND_CHUNK.length

  const png = new Uint8Array(totalLen)
  let offset = 0
  png.set(PNG_SIGNATURE, offset)
  offset += PNG_SIGNATURE.length
  png.set(ihdr, offset)
  offset += ihdr.length
  png.set(plte, offset)
  offset += plte.length
  if (trns) {
    png.set(trns, offset)
    offset += trns.length
  }
  png.set(idat, offset)
  offset += idat.length
  png.set(IEND_CHUNK, offset)

  if (useCache) cacheSet(cacheKey, png)
  return png
}

/**
 * Render a Yellow Card verification QR code PNG as a Blob.
 */
export async function renderQrPngBlob(
  yellowCardNumber: string,
  options: {
    transparent?: boolean
    verifyUrl?: string
    size?: number
    margin?: number
    useCache?: boolean
  } = {}
): Promise<Blob> {
  const bytes = await renderQrPngBytes(yellowCardNumber, options)
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return new Blob([copy.buffer], { type: "image/png" })
}

/**
 * Render an ultra-compact vector SVG QR code with merged horizontal module runs.
 */
export function renderQrSvg(
  yellowCardNumber: string,
  {
    transparent = true,
    verifyUrl = DEFAULT_VERIFY_URL,
    margin = 2,
    useCache = false,
  }: {
    transparent?: boolean
    verifyUrl?: string
    margin?: number
    useCache?: boolean
  } = {}
): string {
  const cacheKey = `svg:${transparent ? 1 : 0}:${margin}:${verifyUrl}:${yellowCardNumber}`
  if (useCache) {
    const cached = cacheGet<string>(cacheKey)
    if (cached) return cached
  }

  const qr = QRCode.create(getVerifyUrl(yellowCardNumber, verifyUrl), {
    errorCorrectionLevel: "M",
  })
  const count = qr.modules.size
  const total = count + margin * 2
  const modules = qr.modules.data
  const paths: string[] = []

  for (let r = 0; r < count; r++) {
    let c = 0
    while (c < count) {
      if (!modules[r * count + c]) {
        c++
        continue
      }
      const start = c
      while (c < count && modules[r * count + c]) {
        c++
      }
      const runLen = c - start
      paths.push(`M${start + margin} ${r + margin}h${runLen}v1h-${runLen}z`)
    }
  }

  const bg = transparent ? "" : `<rect width="${total}" height="${total}" fill="#ffffff"/>`
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges">` +
    bg +
    `<path fill="#000000" d="${paths.join("")}"/>` +
    `</svg>`

  if (useCache) cacheSet(cacheKey, svg)
  return svg
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const objectUrl = URL.createObjectURL(blob)
  try {
    const link = document.createElement("a")
    link.download = filename
    link.href = objectUrl
    document.body.appendChild(link)
    link.click()
    link.remove()
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500)
  }
}

/**
 * Generate and download a single QR code PNG instantaneously.
 */
export async function downloadQrPng(
  yellowCardNumber: string,
  {
    transparent = false,
    verifyUrl = DEFAULT_VERIFY_URL,
    suffix = transparent ? "-transparent" : "",
    size = 1000,
  }: {
    transparent?: boolean
    verifyUrl?: string
    suffix?: string
    size?: number
  } = {}
): Promise<void> {
  const blob = await renderQrPngBlob(yellowCardNumber, {
    transparent,
    verifyUrl,
    size,
    useCache: true,
  })
  triggerBlobDownload(blob, `${yellowCardNumber}${suffix}.png`)
}

/**
 * Generate and download a single vector SVG QR code instantaneously.
 */
export function downloadQrSvg(
  yellowCardNumber: string,
  {
    transparent = true,
    verifyUrl = DEFAULT_VERIFY_URL,
    suffix = "",
  }: {
    transparent?: boolean
    verifyUrl?: string
    suffix?: string
  } = {}
): void {
  const svg = renderQrSvg(yellowCardNumber, { transparent, verifyUrl, useCache: true })
  const blob = new Blob([svg], { type: "image/svg+xml;charset=utf-8" })
  triggerBlobDownload(blob, `${yellowCardNumber}${suffix}.svg`)
}

/**
 * Generate a ZIP archive of QR codes in PNG or SVG format using bounded parallelism.
 */
export async function buildQrZip(
  items: BatchQrItem[],
  {
    format = "png-white",
    size = 1000,
    verifyUrl = DEFAULT_VERIFY_URL,
    filenamePrefix = "qr-codes",
    signal,
    onProgress,
  }: {
    format?: QrExportFormat
    size?: number
    verifyUrl?: string
    filenamePrefix?: string
    signal?: AbortSignal
    onProgress?: (completed: number, total: number, percent: number) => void
  } = {}
): Promise<BatchQrZipResult> {
  const startedAt = performance.now()
  const uniqueItems: BatchQrItem[] = []
  const seen = new Set<string>()
  for (const item of items) {
    const card = item.yellow_card_number?.trim()
    if (!card || seen.has(card)) continue
    seen.add(card)
    uniqueItems.push({ yellow_card_number: card })
  }

  if (uniqueItems.length === 0) {
    throw new Error("No valid Yellow Card numbers to export")
  }
  if (signal?.aborted) {
    throw new DOMException("Export cancelled", "AbortError")
  }

  const { default: JSZip } = await import("jszip")
  const zip = new JSZip()

  const folderName =
    format === "svg"
      ? `${filenamePrefix}-svg`
      : format === "png-transparent"
      ? `${filenamePrefix}-transparent`
      : `${filenamePrefix}-white`
  const folder = zip.folder(folderName)
  const ext = format === "svg" ? "svg" : "png"
  const fileSuffix = format === "png-transparent" ? "-transparent" : ""

  const total = uniqueItems.length
  const generated = new Array<Uint8Array | string>(total)
  let nextIndex = 0
  let completed = 0
  let lastPct = -1

  const reportProgress = () => {
    const pct = Math.round((completed / total) * 100)
    if (pct !== lastPct || completed === total) {
      lastPct = pct
      onProgress?.(completed, total, pct)
    }
  }

  const concurrency = format === "svg" ? 1 : Math.min(12, total)
  const transparent = format === "png-transparent"

  const runWorker = async () => {
    while (nextIndex < total) {
      if (signal?.aborted) throw new DOMException("Export cancelled", "AbortError")
      const idx = nextIndex++
      const card = uniqueItems[idx].yellow_card_number

      if (format === "svg") {
        generated[idx] = renderQrSvg(card, { transparent: true, verifyUrl })
      } else {
        generated[idx] = await renderQrPngBytes(card, {
          transparent,
          verifyUrl,
          size,
          useCache: false,
        })
      }

      completed++
      if (completed % 25 === 0 || completed === total) {
        reportProgress()
        await new Promise((r) => setTimeout(r, 0))
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, runWorker))
  if (signal?.aborted) {
    throw new DOMException("Export cancelled", "AbortError")
  }

  for (let i = 0; i < total; i++) {
    const card = uniqueItems[i].yellow_card_number
    folder?.file(`${card}${fileSuffix}.${ext}`, generated[i])
  }

  // PNGs are already deflate-compressed; SVGs compress quickly and cleanly with STORE or DEFLATE
  const content = await zip.generateAsync({
    type: "blob",
    compression: format === "svg" ? "DEFLATE" : "STORE",
    compressionOptions: format === "svg" ? { level: 3 } : undefined,
  })

  if (signal?.aborted) {
    throw new DOMException("Export cancelled", "AbortError")
  }

  return {
    blob: content,
    filename: `${folderName}.zip`,
    count: total,
    durationMs: Math.round(performance.now() - startedAt),
  }
}

export function buildPoliciesCsvBlob(rows: Record<string, unknown>[]): Blob {
  if (rows.length === 0) {
    return new Blob(["No rows"], { type: "text/csv;charset=utf-8" })
  }

  const preferredOrder = [
    "id",
    "yellow_card_number",
    "policy_number",
    "pic_name",
    "customer_name",
    "customer_address",
    "issued_on",
    "issued_timestamp",
    "valid_from",
    "valid_upto",
    "vehicle_make",
    "vehicle_reg_number",
    "vehicle_color",
    "vehicle_type",
    "vehicle_usage",
    "vehicle_engine_number",
    "vehicle_chassis_number",
    "no_of_seats",
    "countries_covered",
    "issuing_nb_contact",
    "insurer_address",
    "secretariat_contact",
    "financial_premium",
    "financial_tax",
    "financial_total",
    "serial_number",
    "created_at",
  ]

  const keySet = new Set<string>()
  for (const row of rows) {
    Object.keys(row).forEach((k) => keySet.add(k))
  }
  const headers = [
    ...preferredOrder.filter((k) => keySet.has(k)),
    ...[...keySet].filter((k) => !preferredOrder.includes(k)),
  ]

  const escapeCsv = (val: unknown) => {
    const str = val === null || val === undefined ? "" : String(val)
    if (/[",\r\n]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`
    }
    return str
  }

  const lines = [headers.join(",")]
  for (const row of rows) {
    lines.push(headers.map((h) => escapeCsv(row[h])).join(","))
  }

  // UTF-8 BOM makes Excel open CSV with clean encoding
  return new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" })
}
