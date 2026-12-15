import { getProfile, removeProfilePhoto, setProfilePhoto, signInAs, updateProfile } from '../api'
import { read, resetDemo } from '../store'

vi.mock('@/lib/images', () => ({ downscaleImage: vi.fn(async () => 'data:image/jpeg;base64,AAAA') }))

const photo = () => new File(['x'], 'me.jpg', { type: 'image/jpeg' })

describe('profiles', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
  })

  it('lets a person edit their own name, phone and holiday calendar', async () => {
    const u = await updateProfile('u-marcus-bell', { name: '  Marcus J. Bell ', phone: '404 555 0100', holidaySet: 'IN' })
    expect(u).toMatchObject({ name: 'Marcus J. Bell', phone: '404 555 0100', holidaySet: 'IN' })
    await updateProfile('u-marcus-bell', { phone: '' })
    expect(read().users.find((x) => x.id === 'u-marcus-bell')!.phone).toBeUndefined()
    await expect(updateProfile('u-marcus-bell', { name: ' ' })).rejects.toThrow('Enter a name')
  })

  it('keeps title and region admin only, and other people off limits', async () => {
    const before = read().users.find((x) => x.id === 'u-marcus-bell')!.title
    await expect(updateProfile('u-marcus-bell', { title: 'Vice President' })).rejects.toThrow('Ask an admin')
    await expect(updateProfile('u-marcus-bell', { region: 'Corporate' })).rejects.toThrow('Ask an admin')
    await expect(updateProfile('u-marcus-bell', { location: 'US-TN-virtual' })).rejects.toThrow('Ask an admin')
    await expect(updateProfile('u-jordan-pike', { phone: '1' })).rejects.toThrow('only change your own')
    await expect(setProfilePhoto('u-jordan-pike', photo())).rejects.toThrow('only change your own')
    expect(read().users.find((x) => x.id === 'u-marcus-bell')!.title).toBe(before)
    const view = await getProfile('u-jordan-pike')
    expect(view).toMatchObject({ isSelf: false, canEdit: false, canEditAdminFields: false })
  })

  it('lets an admin edit anyone, title included', async () => {
    await signInAs('u-andy-egan')
    const u = await updateProfile('u-marcus-bell', { title: 'Senior Project Manager', region: 'Corporate' })
    expect(u).toMatchObject({ title: 'Senior Project Manager', region: 'Corporate' })
    expect(await getProfile('u-marcus-bell')).toMatchObject({ canEdit: true, canEditAdminFields: true })
    expect(await updateProfile('u-marcus-bell', { location: '  US-GA-Atlanta ' })).toMatchObject({ location: 'US-GA-Atlanta' })
    expect((await updateProfile('u-marcus-bell', { location: '' })).location).toBeUndefined()
  })

  it('adds and removes a photo', async () => {
    await setProfilePhoto('u-marcus-bell', photo())
    expect(read().users.find((x) => x.id === 'u-marcus-bell')!.photoPath).toMatch(/^data:image\/jpeg/)
    await removeProfilePhoto('u-marcus-bell')
    expect(read().users.find((x) => x.id === 'u-marcus-bell')!.photoPath).toBeNull()
    await expect(setProfilePhoto('u-marcus-bell', new File(['x'], 'a.pdf', { type: 'application/pdf' }))).rejects.toThrow('image')
  })
})
