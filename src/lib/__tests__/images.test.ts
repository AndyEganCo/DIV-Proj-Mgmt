import { COMPRESSION_STEPS, dataUrlBytes, fitWithin, photoName } from '../images'

describe('image helpers', () => {
  it('fits the longest edge without upscaling', () => {
    expect(fitWithin(4032, 3024, 1600)).toEqual({ width: 1600, height: 1200 })
    expect(fitWithin(3024, 4032, 1600)).toEqual({ width: 1200, height: 1600 })
    expect(fitWithin(800, 600, 1600)).toEqual({ width: 800, height: 600 })
  })

  it('measures the decoded size of a data URL', () => {
    expect(dataUrlBytes('data:image/jpeg;base64,AAAA')).toBe(3)
    expect(dataUrlBytes('data:image/jpeg;base64,AAA=')).toBe(2)
    expect(dataUrlBytes('data:image/jpeg;base64,AA==')).toBe(1)
  })

  it('tries smaller and lower quality steps in order', () => {
    for (let i = 1; i < COMPRESSION_STEPS.length; i++) {
      const [a, b] = [COMPRESSION_STEPS[i - 1], COMPRESSION_STEPS[i]]
      expect(b.edge <= a.edge && b.quality <= a.quality).toBe(true)
    }
  })

  it('gives camera captures a readable name', () => {
    expect(photoName({ name: 'image.jpg' }, 0)).toBe('Photo 1.jpg')
    expect(photoName({ name: 'IMG_4471.HEIC' }, 2)).toBe('Photo 3.jpg')
    expect(photoName({ name: 'Rack 2 rear.png' })).toBe('Rack 2 rear.jpg')
  })
})
