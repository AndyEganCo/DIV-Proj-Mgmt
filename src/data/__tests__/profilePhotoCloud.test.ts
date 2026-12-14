import { setProfilePhoto } from '../api'
import { uploadAvatar } from '../cloud/avatars'
import { read, resetDemo } from '../store'

// A real JPEG data URL, as the downscaler returns it
vi.mock('@/lib/images', () => ({ downscaleImage: vi.fn(async () => 'data:image/jpeg;base64,/9j/4AAQ') }))
// Signed in to Supabase as Marcus
vi.mock('../cloud/sync', async (orig) => ({
  ...(await orig<typeof import('../cloud/sync')>()),
  cloudConfigured: () => true,
  getCloudState: () => ({ status: 'ready', userId: 'u-marcus-bell' }),
}))
vi.mock('../cloud/avatars', () => ({ uploadAvatar: vi.fn(async (id: string) => `${id}/abc.jpg`), removeAvatar: vi.fn(), downloadAvatar: vi.fn() }))

describe('profile photo upload on the beta', () => {
  it('uploads the photo bytes without fetching a data URL (the CSP blocks that)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch')
    resetDemo()
    await setProfilePhoto('u-marcus-bell', new File(['x'], 'me.jpg', { type: 'image/jpeg' }))
    expect(fetchSpy).not.toHaveBeenCalled()
    const blob = vi.mocked(uploadAvatar).mock.calls[0][1]
    expect(blob.type).toBe('image/jpeg')
    expect(blob.size).toBe(6)
    expect(read().users.find((u) => u.id === 'u-marcus-bell')!.photoPath).toBe('u-marcus-bell/abc.jpg')
  })
})
