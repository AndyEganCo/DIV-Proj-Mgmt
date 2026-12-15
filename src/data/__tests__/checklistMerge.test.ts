import { rebaseChecklist } from '../cloud/checklistMerge'
import type { Checklist, ChecklistItem } from '../types'

const task = (id: string, patch: Partial<ChecklistItem> = {}): ChecklistItem => ({
  id,
  sectionId: 's1',
  sectionTitle: 'Displays',
  text: `Task ${id}`,
  result: null,
  note: '',
  photo: null,
  issueId: null,
  assignee: null,
  updatedAt: null,
  updatedById: null,
  rev: 0,
  ...patch,
})

const list = (items: ChecklistItem[], patch: Partial<Checklist> = {}): Checklist => ({
  id: 'cl-1',
  projectId: 'p-1',
  templateId: 'tpl-video',
  name: 'Video',
  category: 'Video',
  locationId: null,
  scope: '',
  items,
  signoffs: [],
  createdAt: '2026-12-15T00:00:00.000Z',
  createdById: 'u-1',
  updatedAt: '2026-12-15T00:00:00.000Z',
  ...patch,
})

describe('rebaseChecklist', () => {
  it('keeps a tick made while the save was in flight, on the server revision', () => {
    const sent = list([task('a', { result: 'pass' }), task('b')])
    const server = list([task('a', { result: 'pass', rev: 1, updatedById: 'u-me' }), task('b')])
    const local = list([task('a', { result: 'pass' }), task('b', { result: 'pass' })])
    const out = rebaseChecklist(local, server, sent)
    expect(out.items[0]).toEqual(server.items[0])
    expect(out.items[1]).toMatchObject({ result: 'pass', rev: 0 })
  })

  it('a second change to the same task wins over the first, with the new revision', () => {
    const sent = list([task('a', { result: 'pass' })])
    const server = list([task('a', { result: 'pass', rev: 3 })])
    const local = list([task('a', { result: null })])
    expect(rebaseChecklist(local, server, sent).items[0]).toMatchObject({ result: null, rev: 3 })
  })

  it('picks up tasks someone else added, but not ones removed here', () => {
    const sent = list([task('a')], { removedItemIds: ['x'] })
    const server = list([task('a'), task('c1', { custom: true }), task('c2', { custom: true })])
    const local = list([task('a', { note: 'Checked' })], { removedItemIds: ['x', 'c2'] })
    const out = rebaseChecklist(local, server, sent)
    expect(out.items.map((i) => i.id)).toEqual(['a', 'c1'])
    expect(out.removedItemIds).toEqual(['c2'])
  })

  it('takes the server sign offs unless they changed here', () => {
    const signed = [{ role: 'lead' as const, userId: 'u-1', at: '2026-12-15T01:00:00.000Z' }]
    const sent = list([task('a', { result: 'pass' })])
    const server = list([task('a', { result: 'pass', rev: 1 })], { signoffs: signed })
    expect(rebaseChecklist(list([task('a', { result: 'pass' }), task('b')]), server, sent).signoffs).toEqual(signed)
    const mine = [{ role: 'lead' as const, userId: 'u-2', at: 'x' }]
    expect(rebaseChecklist(list([task('a', { result: 'pass' })], { signoffs: mine }), server, sent).signoffs).toEqual(mine)
  })

  it('takes the order from the server when nothing was moved here', () => {
    const sent = list([task('a'), task('b'), task('c')])
    const server = list([task('c'), task('a'), task('b')], { orderRev: 2 })
    const local = list([task('a', { result: 'pass' }), task('b'), task('c')])
    const out = rebaseChecklist(local, server, sent)
    expect(out.items.map((i) => i.id)).toEqual(['c', 'a', 'b'])
    expect(out.items[1]).toMatchObject({ result: 'pass' })
    expect(out.orderRev).toBe(2)
  })

  it('keeps a move made here while the save was in flight, on the server orderRev', () => {
    const sent = list([task('a'), task('b'), task('c')])
    const server = list([task('a'), task('b'), task('c')], { orderRev: 1 })
    const local = list([task('c'), task('a'), task('b')])
    const out = rebaseChecklist(local, server, sent)
    expect(out.items.map((i) => i.id)).toEqual(['c', 'a', 'b'])
    expect(out.orderRev).toBe(1)
  })

  it('keeps a task added here after the save went out', () => {
    const sent = list([task('a')])
    const server = list([task('a', { rev: 1 })])
    const local = list([task('a'), task('n', { custom: true })])
    expect(rebaseChecklist(local, server, sent).items.map((i) => i.id)).toEqual(['a', 'n'])
  })
})
