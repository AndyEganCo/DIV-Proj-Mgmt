/**
 * A very small PDF writer for the demo's mock SharePoint files. It draws text in the
 * 14 standard fonts (no embedding), lines, rectangles and circles, which is all the
 * fictional change orders, drawing sheets and submittals need. Output is plain,
 * uncompressed PDF 1.4 that pdf.js and every desktop viewer open.
 *
 * Coordinates are in points with the origin at the TOP left (y grows down), which
 * is easier to lay out than PDF's bottom left origin. Text y is the baseline.
 */

export type PdfFont = 'regular' | 'bold' | 'italic'
export type Rgb = readonly [number, number, number]

const FONT_RESOURCE: Record<PdfFont, { key: string; base: string }> = {
  regular: { key: 'F1', base: 'Helvetica' },
  bold: { key: 'F2', base: 'Helvetica-Bold' },
  italic: { key: 'F3', base: 'Helvetica-Oblique' },
}

// Advance widths (1/1000 em) for ASCII 32 to 126, from the standard Helvetica AFM files.
const HELVETICA =
  '278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584'
const HELVETICA_BOLD =
  '278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584'
const WIDTHS: Record<PdfFont, number[]> = {
  regular: HELVETICA.split(',').map(Number),
  bold: HELVETICA_BOLD.split(',').map(Number),
  italic: HELVETICA.split(',').map(Number),
}

/** Keep text to printable ASCII so the standard fonts can draw every character. */
export function pdfSafeText(s: string): string {
  return s
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[^\x20-\x7E]/g, '?')
}

/** Width of a string in points. */
export function textWidth(s: string, size: number, font: PdfFont = 'regular'): number {
  const w = WIDTHS[font]
  let total = 0
  for (const ch of pdfSafeText(s)) total += w[ch.charCodeAt(0) - 32] ?? 556
  return (total * size) / 1000
}

/** Split text into lines no wider than maxWidth. */
export function wrapText(s: string, size: number, maxWidth: number, font: PdfFont = 'regular'): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of s.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word
    if (line && textWidth(next, size, font) > maxWidth) {
      lines.push(line)
      line = word
    } else line = next
  }
  if (line) lines.push(line)
  return lines
}

const n = (v: number) => (Math.round(v * 100) / 100).toString()
const color = (c: Rgb) => c.map((v) => n(v)).join(' ')
const escape = (s: string) => pdfSafeText(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')

/** Hex like "#141A55" to a PDF color. */
export function hex(h: string): Rgb {
  const v = h.replace('#', '')
  return [parseInt(v.slice(0, 2), 16) / 255, parseInt(v.slice(2, 4), 16) / 255, parseInt(v.slice(4, 6), 16) / 255]
}

export interface TextOptions {
  size?: number
  font?: PdfFont
  color?: Rgb
  align?: 'left' | 'center' | 'right'
}

export interface ShapeOptions {
  fill?: Rgb
  stroke?: Rgb
  lineWidth?: number
  dash?: number[]
}

export class PdfPage {
  readonly ops: string[] = []
  readonly width: number
  readonly height: number
  constructor(width: number, height: number) {
    this.width = width
    this.height = height
  }

  private y(y: number) {
    return this.height - y
  }

  text(x: number, y: number, s: string, o: TextOptions = {}) {
    const size = o.size ?? 10
    const font = o.font ?? 'regular'
    const w = o.align && o.align !== 'left' ? textWidth(s, size, font) : 0
    const left = o.align === 'right' ? x - w : o.align === 'center' ? x - w / 2 : x
    this.ops.push(`BT ${color(o.color ?? [0, 0, 0])} rg /${FONT_RESOURCE[font].key} ${n(size)} Tf ${n(left)} ${n(this.y(y))} Td (${escape(s)}) Tj ET`)
    return this
  }

  /** Wrapped paragraph. Returns the y below the last line. */
  paragraph(x: number, y: number, s: string, maxWidth: number, o: TextOptions & { leading?: number } = {}) {
    const size = o.size ?? 10
    const leading = o.leading ?? size * 1.35
    wrapText(s, size, maxWidth, o.font).forEach((line, i) => this.text(x, y + i * leading, line, o))
    return y + wrapText(s, size, maxWidth, o.font).length * leading
  }

  private paint(o: ShapeOptions) {
    const parts: string[] = ['q']
    if (o.fill) parts.push(`${color(o.fill)} rg`)
    if (o.stroke) parts.push(`${color(o.stroke)} RG ${n(o.lineWidth ?? 1)} w`)
    if (o.dash) parts.push(`[${o.dash.map(n).join(' ')}] 0 d`)
    return parts.join(' ')
  }

  private op(o: ShapeOptions) {
    return o.fill && o.stroke ? 'B' : o.fill ? 'f' : 'S'
  }

  rect(x: number, y: number, w: number, h: number, o: ShapeOptions = { stroke: [0, 0, 0] }) {
    this.ops.push(`${this.paint(o)} ${n(x)} ${n(this.y(y + h))} ${n(w)} ${n(h)} re ${this.op(o)} Q`)
    return this
  }

  line(x1: number, y1: number, x2: number, y2: number, o: ShapeOptions = {}) {
    this.ops.push(`${this.paint({ stroke: [0, 0, 0], ...o })} ${n(x1)} ${n(this.y(y1))} m ${n(x2)} ${n(this.y(y2))} l S Q`)
    return this
  }

  circle(cx: number, cy: number, r: number, o: ShapeOptions = { stroke: [0, 0, 0] }) {
    const k = r * 0.5523
    const y = this.y(cy)
    const path = [
      `${n(cx + r)} ${n(y)} m`,
      `${n(cx + r)} ${n(y + k)} ${n(cx + k)} ${n(y + r)} ${n(cx)} ${n(y + r)} c`,
      `${n(cx - k)} ${n(y + r)} ${n(cx - r)} ${n(y + k)} ${n(cx - r)} ${n(y)} c`,
      `${n(cx - r)} ${n(y - k)} ${n(cx - k)} ${n(y - r)} ${n(cx)} ${n(y - r)} c`,
      `${n(cx + k)} ${n(y - r)} ${n(cx + r)} ${n(y - k)} ${n(cx + r)} ${n(y)} c`,
    ].join(' ')
    this.ops.push(`${this.paint(o)} ${path} ${this.op(o)} Q`)
    return this
  }
}

export interface PdfMeta {
  title: string
  author?: string
  subject?: string
}

/** Letter portrait and 11x17 (ANSI B) landscape, the two sizes AV teams print. */
export const PAGE = { letter: [612, 792], tabloidLandscape: [1224, 792] } as const

export class PdfDocument {
  readonly pages: PdfPage[] = []

  addPage(size: readonly [number, number] = PAGE.letter) {
    const page = new PdfPage(size[0], size[1])
    this.pages.push(page)
    return page
  }

  toBytes(meta: PdfMeta): Uint8Array {
    const objects: string[] = []
    const add = (body: string) => objects.push(body) // object number = index + 1
    const fontIds = Object.values(FONT_RESOURCE).map(({ base }) => {
      add(`<< /Type /Font /Subtype /Type1 /BaseFont /${base} /Encoding /WinAnsiEncoding >>`)
      return objects.length
    })
    const fonts = Object.values(FONT_RESOURCE)
      .map(({ key }, i) => `/${key} ${fontIds[i]} 0 R`)
      .join(' ')
    const pagesId = this.pages.length * 2 + fontIds.length + 1
    const pageIds = this.pages.map((p) => {
      const stream = p.ops.join('\n')
      add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
      const contentId = objects.length
      add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${p.width} ${p.height}] /Resources << /Font << ${fonts} >> >> /Contents ${contentId} 0 R >>`)
      return objects.length
    })
    add(`<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`)
    add(`<< /Type /Catalog /Pages ${pagesId} 0 R >>`)
    const catalogId = objects.length
    const info = [`/Title (${escape(meta.title)})`, `/Producer (Diversified Project Hub demo)`]
    if (meta.author) info.push(`/Author (${escape(meta.author)})`)
    if (meta.subject) info.push(`/Subject (${escape(meta.subject)})`)
    add(`<< ${info.join(' ')} >>`)
    const infoId = objects.length

    let out = '%PDF-1.4\n'
    const offsets = objects.map((body, i) => {
      const at = out.length
      out += `${i + 1} 0 obj\n${body}\nendobj\n`
      return at
    })
    const xref = out.length
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
    out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')
    out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalogId} 0 R /Info ${infoId} 0 R >>\nstartxref\n${xref}\n%%EOF\n`
    // Everything above is ASCII, so one char is one byte.
    const bytes = new Uint8Array(out.length)
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i)
    return bytes
  }
}
