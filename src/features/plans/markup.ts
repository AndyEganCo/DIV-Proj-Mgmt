/** Photo markup shapes, in image pixels. Pure helpers so they can be tested without a canvas. */

export type MarkupTool = 'arrow' | 'box' | 'pen' | 'text'

export interface Point {
  x: number
  y: number
}

export type MarkupShape =
  | { kind: 'arrow'; from: Point; to: Point; color: string }
  | { kind: 'box'; from: Point; to: Point; color: string }
  | { kind: 'pen'; points: Point[]; color: string }
  | { kind: 'text'; at: Point; text: string; color: string }

/**
 * Markup colors. Canvas cannot read CSS tokens directly, so these mirror div-red
 * (marks the problem), div-blue and white from index.css.
 */
export const MARKUP_COLORS = [
  { name: 'Red', value: '#E4002B' },
  { name: 'Blue', value: '#00ABFA' },
  { name: 'White', value: '#FFFFFF' },
] as const

/** Line width scales with the photo so marks read the same on a phone shot or a big image */
export const strokeFor = (width: number, height: number) => Math.max(3, Math.round(Math.max(width, height) / 220))

/** Map a pointer position on the shown canvas to image pixels */
export function toImagePoint(
  clientX: number,
  clientY: number,
  box: { left: number; top: number; width: number; height: number },
  w: number,
  h: number,
): Point {
  const x = ((clientX - box.left) / box.width) * w
  const y = ((clientY - box.top) / box.height) * h
  return { x: Math.min(w, Math.max(0, x)), y: Math.min(h, Math.max(0, y)) }
}

export function normalizeRect(a: Point, b: Point) {
  return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) }
}

/** The two barb ends of an arrow head at `to` */
export function arrowHead(from: Point, to: Point, size: number): [Point, Point] {
  const angle = Math.atan2(to.y - from.y, to.x - from.x)
  const spread = Math.PI / 7
  return [
    { x: to.x - size * Math.cos(angle - spread), y: to.y - size * Math.sin(angle - spread) },
    { x: to.x - size * Math.cos(angle + spread), y: to.y - size * Math.sin(angle + spread) },
  ]
}

/** A drag shorter than this is a tap, not a shape */
export function isTooSmall(shape: MarkupShape, min = 6): boolean {
  if (shape.kind === 'pen') return shape.points.length < 2
  if (shape.kind === 'text') return !shape.text.trim()
  return Math.hypot(shape.to.x - shape.from.x, shape.to.y - shape.from.y) < min
}

export function markupName(name: string) {
  const base = name.replace(/\.[a-z0-9]+$/i, '').replace(/ \(marked up\)$/, '')
  return `${base} (marked up).jpg`
}

type Ctx = Pick<
  CanvasRenderingContext2D,
  'beginPath' | 'moveTo' | 'lineTo' | 'stroke' | 'strokeRect' | 'fillText' | 'strokeText' | 'save' | 'restore'
> & {
  strokeStyle: CanvasRenderingContext2D['strokeStyle']
  fillStyle: CanvasRenderingContext2D['fillStyle']
  lineWidth: number
  lineCap: CanvasLineCap
  lineJoin: CanvasLineJoin
  font: string
  textBaseline: CanvasTextBaseline
}

export function drawShapes(ctx: Ctx, shapes: MarkupShape[], stroke: number) {
  for (const s of shapes) {
    ctx.save()
    ctx.strokeStyle = s.color
    ctx.fillStyle = s.color
    ctx.lineWidth = stroke
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    if (s.kind === 'box') {
      const r = normalizeRect(s.from, s.to)
      ctx.strokeRect(r.x, r.y, r.w, r.h)
    } else if (s.kind === 'arrow') {
      const [a, b] = arrowHead(s.from, s.to, stroke * 5)
      ctx.beginPath()
      ctx.moveTo(s.from.x, s.from.y)
      ctx.lineTo(s.to.x, s.to.y)
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(s.to.x, s.to.y)
      ctx.lineTo(b.x, b.y)
      ctx.stroke()
    } else if (s.kind === 'pen') {
      ctx.beginPath()
      s.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)))
      ctx.stroke()
    } else {
      ctx.font = `600 ${stroke * 7}px Inter, sans-serif`
      ctx.textBaseline = 'middle'
      // Dark outline keeps the label readable on any background
      ctx.strokeStyle = s.color === '#FFFFFF' ? '#0F1230' : '#FFFFFF'
      ctx.lineWidth = stroke * 1.5
      ctx.strokeText(s.text, s.at.x, s.at.y)
      ctx.fillText(s.text, s.at.x, s.at.y)
    }
    ctx.restore()
  }
}
