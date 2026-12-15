import { addAttachment, AttachmentError, canRemoveAttachment, createIssue, DEMO_STORAGE_BUDGET, listAttachments, MAX_DATA_URL_LENGTH, removeAttachment, signInAs, updateIssue } from '../api'
import { read, resetDemo } from '../store'

const tinyJpeg = 'data:image/jpeg;base64,' + 'A'.repeat(4000)

describe('attachments api', () => {
  let issueId = ''
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-wes-harlan')
    issueId = (await createIssue({ projectId: 'p-p-1042', title: 'Wall plate cracked in Room 101' })).id
  })

  it('stores a photo on the task and logs it in history', async () => {
    const photo = await addAttachment(issueId, { name: 'Wall plate.jpg', url: tinyJpeg })
    expect(photo).toMatchObject({ issueId, kind: 'photo', uploadedById: 'u-wes-harlan', name: 'Wall plate.jpg' })
    expect(await listAttachments(issueId)).toHaveLength(1)
    expect(read().activity.find((a) => a.entityId === issueId && a.action === 'attached')).toMatchObject({ field: 'photo', newValue: 'Wall plate.jpg' })
  })

  it('persists photos to localStorage so they survive a reload', async () => {
    const photo = await addAttachment(issueId, { name: 'Rack.jpg', url: tinyJpeg })
    const saved = JSON.parse(localStorage.getItem('dph.db')!)
    expect(saved.attachments.find((a: { id: string }) => a.id === photo.id)?.url).toBe(tinyJpeg)
  })

  it('names unnamed photos and refuses files that are not images', async () => {
    expect((await addAttachment(issueId, { name: '  ', url: tinyJpeg })).name).toBe('Photo')
    await expect(addAttachment(issueId, { name: 'notes.txt', url: 'data:text/plain;base64,AAAA' })).rejects.toBeInstanceOf(AttachmentError)
  })

  it('refuses photos over the size limit', async () => {
    const huge = 'data:image/jpeg;base64,' + 'A'.repeat(MAX_DATA_URL_LENGTH)
    await expect(addAttachment(issueId, { name: 'Huge.jpg', url: huge })).rejects.toThrow(/too large/)
    expect(await listAttachments(issueId)).toHaveLength(0)
  })

  it('refuses photos once demo storage is full instead of losing them', async () => {
    const size = JSON.stringify(read()).length
    const filler = 'data:image/jpeg;base64,' + 'A'.repeat(Math.min(MAX_DATA_URL_LENGTH - 100, DEMO_STORAGE_BUDGET - size + 10))
    if (size + filler.length <= DEMO_STORAGE_BUDGET) {
      // Seed is small: fill storage with photos until the budget is hit
      let added = 0
      await expect(
        (async () => {
          for (;;) {
            await addAttachment(issueId, { name: `Fill ${added}.jpg`, url: filler })
            added += 1
          }
        })(),
      ).rejects.toThrow(/storage is full/)
      expect(added).toBeGreaterThan(0)
    } else {
      await expect(addAttachment(issueId, { name: 'Full.jpg', url: filler })).rejects.toThrow(/storage is full/)
    }
  })

  it('lets the uploader, the task owner and admins remove a photo, nobody else', async () => {
    await updateIssue(issueId, { ownerPmId: 'u-marcus-bell' })
    const photo = await addAttachment(issueId, { name: 'Rack.jpg', url: tinyJpeg })
    expect(canRemoveAttachment('u-wes-harlan', photo)).toBe(true)
    expect(canRemoveAttachment('u-marcus-bell', photo)).toBe(true)
    expect(canRemoveAttachment('u-andy-egan', photo)).toBe(true)
    expect(canRemoveAttachment('u-jordan-pike', photo)).toBe(false)

    await signInAs('u-jordan-pike')
    await expect(removeAttachment(photo.id)).rejects.toThrow(/Only the uploader/)
    await signInAs('u-marcus-bell')
    await removeAttachment(photo.id)
    expect(await listAttachments(issueId)).toHaveLength(0)
    expect(read().activity.some((a) => a.entityId === issueId && a.action === 'removed' && a.oldValue === 'Rack.jpg')).toBe(true)
  })
})

describe('beta photo helpers', () => {
  it('turns a downscaled JPEG data URL into bytes', async () => {
    const { dataUrlToBlob } = await import('@/data/api/attachments')
    const blob = dataUrlToBlob('data:image/jpeg;base64,/9j/4AAQ')
    expect(blob.type).toBe('image/jpeg')
    expect(blob.size).toBe(6)
    expect(() => dataUrlToBlob('data:text/html;base64,PGI+')).toThrow()
    expect(() => dataUrlToBlob('https://example.com/x.jpg')).toThrow()
  })

  it('stores a photo under its project and task', async () => {
    const { photoPath } = await import('@/data/api/attachments')
    expect(photoPath('p-1', 'i-2', 'at-3')).toBe('p-1/i-2/at-3.jpg')
  })
})
