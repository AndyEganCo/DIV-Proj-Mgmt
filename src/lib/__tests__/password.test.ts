import { passwordProblem } from '../password'

describe('password rules', () => {
  it.each([
    ['Short1A', /12 characters/],
    ['alllowercase123', /lowercase and uppercase/],
    ['NoNumbersHereAtAll', /number/],
    ['Andy.Egan2026x!', /email name/],
    ['NoSymbolHere2026', /symbol/],
    ['MyPassword2026x!', /common words/],
    ['Diversified2026!', /common words/],
    ['x'.repeat(70) + 'Aa1!', /at most 72/],
  ])('refuses %s', (pw, message) => {
    expect(passwordProblem(pw, 'andy.egan@onediversified.com')).toMatch(message)
  })

  it('accepts a strong one', () => {
    expect(passwordProblem('Rack7-Stage-Patch', 'andy.egan@onediversified.com')).toBeNull()
  })
})
