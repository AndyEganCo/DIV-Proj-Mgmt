import { pinToday } from '@/lib/dates'
import { convertActionToIssue, listMinutes, publishMinutes, saveMinutes, signInAs, startMinutes, newActionItem, updateIssue } from '../api'
import { read, resetDemo } from '../store'

const TODAY = '2026-12-12'

describe('meeting minutes', () => {
  beforeEach(async () => {
    pinToday(new Date(`${TODAY}T12:00:00`))
    resetDemo()
    await signInAs('u-marcus-bell')
  })
  afterEach(() => pinToday(null))

  it('seeds published minutes with linked action items', async () => {
    const list = await listMinutes('p-p-1042')
    expect(list).toHaveLength(2)
    expect(list[0].date > list[1].date).toBe(true)
    expect(list[0].actionItems.some((a) => a.issue)).toBe(true)
  })

  it('starts minutes with the team and carries open action items forward', async () => {
    const m = await startMinutes('p-p-1042')
    expect(m.status).toBe('draft')
    expect(m.attendeeIds).toContain('u-marcus-bell')
    // last call had 3 items, none done
    expect(m.actionItems.map((a) => a.text)).toContain('Book the programmer for commissioning week and name a backup')
  })

  it('turns an action item into an issue and links it back', async () => {
    const m = await startMinutes('p-p-1057')
    const item = { ...newActionItem('Relabel the amp rack per As Built'), ownerId: 'u-wes-harlan', dueDate: '2026-12-18' }
    await saveMinutes(m.id, { actionItems: [item] })
    const issue = await convertActionToIssue(m.id, item.id)
    expect(issue).toMatchObject({
      title: 'Relabel the amp rack per As Built',
      assigneeId: 'u-wes-harlan',
      dueDate: '2026-12-18',
      meetingAgenda: true,
    })
    expect(read().minutes.find((x) => x.id === m.id)!.actionItems[0].issueId).toBe(issue.id)
    await expect(convertActionToIssue(m.id, item.id)).rejects.toThrow('Already an issue')

    // Closing the issue closes the action item
    let view = (await listMinutes('p-p-1057')).find((x) => x.id === m.id)!
    expect(view.openActions).toBe(1)
    await updateIssue(issue.id, { status: 'Complete' })
    view = (await listMinutes('p-p-1057')).find((x) => x.id === m.id)!
    expect(view.openActions).toBe(0)
  })

  it('publishing sends the minutes to attendees, not the author', async () => {
    const m = await startMinutes('p-p-1042')
    await saveMinutes(m.id, { decisions: ['Go with ground stack'] })
    await publishMinutes(m.id)
    const notes = read().notifications.filter((n) => n.event === 'minutes.published' && n.link.endsWith(m.id))
    expect(notes.length).toBeGreaterThan(0)
    expect(notes.some((n) => n.userId === 'u-marcus-bell')).toBe(false)
    expect(notes[0].body).toContain('Go with ground stack')
    expect(read().outbox.some((o) => o.event === 'minutes.published')).toBe(true)
  })
})
