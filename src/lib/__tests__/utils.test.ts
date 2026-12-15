import { describe, expect, it } from 'vitest'
import { joinParts } from '../utils'

describe('joinParts', () => {
  it('joins title and company', () => {
    expect(joinParts(['Project Manager', 'AE CO'])).toBe('Project Manager, AE CO')
  })
  it('drops a blank title so no stray comma shows', () => {
    expect(joinParts(['', 'AE CO'])).toBe('AE CO')
    expect(joinParts([undefined, 'AE CO'])).toBe('AE CO')
    expect(joinParts([null, 'AE CO'])).toBe('AE CO')
    expect(joinParts(['   ', 'AE CO'])).toBe('AE CO')
  })
  it('drops a blank company too, and returns empty when nothing is left', () => {
    expect(joinParts(['Design Engineer', ''])).toBe('Design Engineer')
    expect(joinParts(['', undefined, false])).toBe('')
  })
  it('takes another separator', () => {
    expect(joinParts(['Design Engineer', '', 'Engineering'], ' · ')).toBe('Design Engineer · Engineering')
  })
})
