import { arrowHead, drawShapes, isTooSmall, markupName, normalizeRect, strokeFor, toImagePoint, type MarkupShape } from '../markup'

describe('photo markup helpers', () => {
  it('maps a pointer on the shown canvas to image pixels and clamps it', () => {
    const box = { left: 10, top: 20, width: 400, height: 300 }
    expect(toImagePoint(210, 170, box, 1600, 1200)).toEqual({ x: 800, y: 600 })
    expect(toImagePoint(-50, 900, box, 1600, 1200)).toEqual({ x: 0, y: 1200 })
  })

  it('normalizes a box dragged in any direction', () => {
    expect(normalizeRect({ x: 50, y: 80 }, { x: 10, y: 20 })).toEqual({ x: 10, y: 20, w: 40, h: 60 })
  })

  it('puts the arrow head barbs behind the tip', () => {
    const [a, b] = arrowHead({ x: 0, y: 0 }, { x: 100, y: 0 }, 20)
    expect(a.x).toBeLessThan(100)
    expect(b.x).toBeLessThan(100)
    expect(a.y).toBeCloseTo(-b.y)
  })

  it('ignores taps and empty labels', () => {
    expect(isTooSmall({ kind: 'arrow', from: { x: 0, y: 0 }, to: { x: 2, y: 2 }, color: '#fff' })).toBe(true)
    expect(isTooSmall({ kind: 'box', from: { x: 0, y: 0 }, to: { x: 40, y: 2 }, color: '#fff' })).toBe(false)
    expect(isTooSmall({ kind: 'pen', points: [{ x: 1, y: 1 }], color: '#fff' })).toBe(true)
    expect(isTooSmall({ kind: 'text', at: { x: 1, y: 1 }, text: ' ', color: '#fff' })).toBe(true)
  })

  it('names the copy and scales the stroke', () => {
    expect(markupName('IMG_2041.jpg')).toBe('IMG_2041 (marked up).jpg')
    expect(markupName('IMG_2041 (marked up).jpg')).toBe('IMG_2041 (marked up).jpg')
    expect(strokeFor(1600, 1200)).toBeGreaterThan(strokeFor(400, 300))
  })

  it('draws every shape', () => {
    const calls: string[] = []
    const ctx = new Proxy({} as Record<string, unknown>, {
      get: (_t, k: string) =>
        ['strokeStyle', 'fillStyle', 'lineWidth', 'lineCap', 'lineJoin', 'font', 'textBaseline'].includes(k) ? '' : () => calls.push(k),
      set: () => true,
    })
    const shapes: MarkupShape[] = [
      { kind: 'box', from: { x: 0, y: 0 }, to: { x: 10, y: 10 }, color: '#E4002B' },
      { kind: 'arrow', from: { x: 0, y: 0 }, to: { x: 10, y: 10 }, color: '#E4002B' },
      {
        kind: 'pen',
        points: [
          { x: 0, y: 0 },
          { x: 5, y: 5 },
        ],
        color: '#E4002B',
      },
      { kind: 'text', at: { x: 0, y: 0 }, text: 'Loose', color: '#E4002B' },
    ]
    drawShapes(ctx as never, shapes, 4)
    expect(calls).toContain('strokeRect')
    expect(calls).toContain('fillText')
    expect(calls.filter((c) => c === 'stroke').length).toBe(2)
  })
})
