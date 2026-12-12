/**
 * Browser side photo downscaling. Phone cameras produce 3 to 12 MB images; the
 * demo store keeps photos as data URLs in localStorage, so each one is resized
 * and recompressed to stay under a byte budget before it is saved.
 */

export interface DownscaleOptions {
  /** Longest edge in pixels */
  maxEdge?: number
  /** Target size of the decoded image in bytes */
  maxBytes?: number
}

/** Scale (width, height) so the longest edge is at most maxEdge. Never upscales. */
export function fitWithin(width: number, height: number, maxEdge: number) {
  const longest = Math.max(width, height)
  if (longest <= maxEdge || longest === 0) return { width, height }
  const scale = maxEdge / longest
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

/** Approximate decoded size of a base64 data URL in bytes. */
export function dataUrlBytes(dataUrl: string) {
  const comma = dataUrl.indexOf(',')
  const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0
  return Math.floor((b64.length * 3) / 4) - padding
}

/** Quality and edge steps tried in order until the image fits the budget. */
export const COMPRESSION_STEPS: { edge: number; quality: number }[] = [
  { edge: 1600, quality: 0.8 },
  { edge: 1600, quality: 0.65 },
  { edge: 1280, quality: 0.65 },
  { edge: 1024, quality: 0.6 },
  { edge: 800, quality: 0.55 },
  { edge: 640, quality: 0.5 },
]

/** Friendly default file name for a camera capture. */
export function photoName(file: { name?: string }, index = 0) {
  const raw = file.name?.replace(/\.[^.]+$/, '').trim()
  if (raw && !/^(image|IMG_?\d*|photo)$/i.test(raw)) return `${raw}.jpg`
  return `Photo ${index + 1}.jpg`
}

async function loadBitmap(file: Blob): Promise<{ source: CanvasImageSource; width: number; height: number; close: () => void }> {
  if ('createImageBitmap' in window) {
    try {
      // imageOrientation keeps portrait phone photos upright
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() }
    } catch {
      // fall back to an <img> for formats createImageBitmap rejects
    }
  }
  const url = URL.createObjectURL(file)
  const img = new Image()
  img.decoding = 'async'
  img.src = url
  await img.decode()
  return { source: img, width: img.naturalWidth, height: img.naturalHeight, close: () => URL.revokeObjectURL(url) }
}

/** Resize and JPEG compress an image file to a data URL under maxBytes. */
export async function downscaleImage(file: Blob, { maxEdge = 1600, maxBytes = 200 * 1024 }: DownscaleOptions = {}): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('That file is not an image.')
  const bmp = await loadBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('This browser cannot resize photos.')
    let last = ''
    for (const step of COMPRESSION_STEPS) {
      const { width, height } = fitWithin(bmp.width, bmp.height, Math.min(step.edge, maxEdge))
      canvas.width = width
      canvas.height = height
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, width, height)
      ctx.drawImage(bmp.source, 0, 0, width, height)
      last = canvas.toDataURL('image/jpeg', step.quality)
      if (dataUrlBytes(last) <= maxBytes) return last
    }
    throw new Error('That photo could not be made small enough.')
  } finally {
    bmp.close()
  }
}
