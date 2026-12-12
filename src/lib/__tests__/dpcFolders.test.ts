import { describe, expect, it } from 'vitest'
import { allDpcFolders, dpcFolderUrl, dpcPath, drawingProjectNumber, findDpcFolder, issuedSetFileName, redlineFileName } from '../dpcFolders'

describe('DPC folder tree', () => {
  it('has the four numbered areas at the top', () => {
    const top = allDpcFolders().filter((f) => !f.path.includes('/')).map((f) => f.folder.name)
    expect(top).toEqual(['1000-PROJECT_MANAGE', '2000-DESIGN_INSTALL', '3000-FE_PROG', '4000-ISSUED_DOCS'])
  })

  it('numbers every folder uniquely and nests each under its parent number', () => {
    const all = allDpcFolders()
    const codes = all.map((f) => f.folder.name.split('-')[0])
    expect(new Set(codes).size).toBe(codes.length)
    for (const { path } of all) {
      const parts = path.split('/').map((p) => p.split('-')[0])
      for (let i = 1; i < parts.length; i++) expect(parts[i].slice(0, i)).toBe(parts[i - 1].slice(0, i))
    }
  })

  it('finds folders by number or name and builds paths', () => {
    expect(findDpcFolder('3200')?.name).toBe('3200-VIDEO')
    expect(dpcPath('3200-VIDEO')).toBe('3000-FE_PROG/3200-VIDEO')
    expect(dpcPath('4210')).toBe('4000-ISSUED_DOCS/4200-IFC/4210-PIC')
    expect(dpcPath('1121-VendorQuotes')).toBe('1000-PROJECT_MANAGE/1100-FINANCE/1120-Procurement/1121-VendorQuotes')
    expect(() => dpcPath('9999')).toThrow()
  })

  it('builds folder URLs under the project library', () => {
    expect(dpcFolderUrl('https://x.example/sites/HOWATLAN-0024017/Project', '1600', 'CO-001')).toBe(
      'https://x.example/sites/HOWATLAN-0024017/Project/1000-PROJECT_MANAGE/1600-CHANGE_ORDERS/CO-001',
    )
  })

  it('names issued sets and redlines the DPC way', () => {
    expect(drawingProjectNumber('HOWATLAN-0001234')).toBe('0001234')
    expect(drawingProjectNumber('HOWATLAN-24017')).toBe('0024017')
    expect(issuedSetFileName('HOWATLAN-0001234', 'CBS Nashville Studio', 'IFC')).toBe('0001234 CBS Nashville IFC.pdf')
    expect(issuedSetFileName('HOWATLAN-0001234', 'CBS Nashville Studio', 'PIC', 1)).toBe('0001234 CBS Nashville PIC-01.pdf')
    expect(redlineFileName('HOWATLAN-0001234', '2026-12-12')).toBe('0001234-RedLines-2026-12-12.pdf')
  })
})
