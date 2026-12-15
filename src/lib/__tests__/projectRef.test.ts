import { canonicalProjectPath, findProjectRef, forgetProjectRefs, projectPath, projectRef, projectRefOf, rememberProjectRefs, swapProjectSegment } from '@/lib/projectRef'

afterEach(() => forgetProjectRefs())

describe('project addresses', () => {
  it('uses the D365 number, or the id when the project has no valid number', () => {
    expect(projectRef({ id: 'p-mxnpne4z1jhiz', number: 'HOWATLAN-0017325' })).toBe('HOWATLAN-0017325')
    expect(projectRef({ id: 'p-1', number: 'howatlan-0017325' })).toBe('HOWATLAN-0017325')
    expect(projectRef({ id: 'p-1', number: '' })).toBe('p-1')
    expect(projectRef({ id: 'p-1', number: 'Presales' })).toBe('p-1')
    expect(projectRef({ id: 'p-1', number: '../admin' })).toBe('p-1')
  })

  it('builds links from an id once the numbers are known, and falls back to the id before', () => {
    expect(projectPath('p-1', '/issues')).toBe('/projects/p-1/issues')
    rememberProjectRefs([{ id: 'p-1', number: 'HOWATLAN-0017325' }])
    expect(projectPath('p-1', '/issues')).toBe('/projects/HOWATLAN-0017325/issues')
    expect(projectRefOf(undefined)).toBe('')
  })

  it('finds a project by id first, then by number in any case', () => {
    const refs = [
      { id: 'p-1', ref: 'HOWATLAN-0017325' },
      { id: 'p-2', ref: 'p-2' },
    ]
    expect(findProjectRef(refs, 'p-1')?.id).toBe('p-1')
    expect(findProjectRef(refs, 'HOWATLAN-0017325')?.id).toBe('p-1')
    expect(findProjectRef(refs, 'howatlan-0017325')?.id).toBe('p-1')
    expect(findProjectRef(refs, 'p-2')?.ref).toBe('p-2')
    expect(findProjectRef(refs, 'HOWATLAN-0000000')).toBeNull()
    expect(findProjectRef(refs, '')).toBeNull()
  })

  it('rewrites stored links and swaps the project segment, keeping the rest', () => {
    rememberProjectRefs([{ id: 'p-1', number: 'HOWATLAN-0017325' }])
    expect(canonicalProjectPath('/projects/p-1/issues/i-9')).toBe('/projects/HOWATLAN-0017325/issues/i-9')
    expect(canonicalProjectPath('/portal/projects/p-1?tab=items')).toBe('/portal/projects/HOWATLAN-0017325?tab=items')
    expect(canonicalProjectPath('/projects/p-unknown/client')).toBe('/projects/p-unknown/client')
    expect(canonicalProjectPath('/schedule')).toBe('/schedule')
    expect(swapProjectSegment('/projects/p-1/rfis/r-2', 'p-1', 'HOWATLAN-0017325')).toBe('/projects/HOWATLAN-0017325/rfis/r-2')
    expect(swapProjectSegment('/tracker/projects/p-1', 'p-1', 'HOWATLAN-0017325')).toBe('/tracker/projects/HOWATLAN-0017325')
    expect(swapProjectSegment('/projects/p-2', 'p-1', 'X')).toBe('/projects/p-2')
  })
})
