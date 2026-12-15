import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { makeQueryClient, Providers } from '@/app/providers'
import { buildRoutes } from '@/app/router'
import { addOutsideContact, getRfiForm, signInAs } from '@/data/api'
import { read, resetDemo, write } from '@/data/store'
import { setEditionForTests } from '@/lib/edition'
import { screensLoaded } from '@/app/router'

// Screens load as separate downloads: have them all before any test renders a route
await screensLoaded()

const GRACE = 'p-p-1042'

afterEach(() => setEditionForTests('demo'))

async function renderBeta(path: string, userId = 'u-andy-egan') {
  resetDemo()
  setEditionForTests('beta')
  await signInAs(userId)
  const router = createMemoryRouter(buildRoutes('beta'), { initialEntries: [path] })
  render(
    <Providers client={makeQueryClient()}>
      <RouterProvider router={router} />
    </Providers>,
  )
  return router
}

describe('RFIs on the beta', () => {
  it('opens the RFI log as a project tab, with no file attachments', async () => {
    const user = userEvent.setup()
    await renderBeta(`/projects/${GRACE}/rfis`)
    expect(await screen.findByRole('heading', { name: 'RFIs' })).toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Project sections' })).getByRole('link', { name: 'RFIs' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /New RFI/ }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByRole('button', { name: /Attach/ })).toBeNull()
    expect(within(dialog).getByText(/tells the people copied at Diversified/)).toBeInTheDocument()
  })

  it('adds an outside contact from the To picker and sends the RFI to them', async () => {
    const user = userEvent.setup()
    await renderBeta(`/projects/${GRACE}/rfis`)
    await user.click(await screen.findByRole('button', { name: /New RFI/ }))
    await user.type(screen.getByLabelText('Subject'), 'Projector mount')
    await user.type(screen.getByLabelText('Question'), 'Can the mount hang from the catwalk steel?')
    await user.click(screen.getByRole('button', { name: 'Add an outside contact' }))
    const group = screen.getByRole('group', { name: 'New outside contact' })
    await user.type(within(group).getByLabelText('Contact name'), 'Lee Structural')
    await user.type(within(group).getByLabelText('Contact company'), 'Beam and Bolt Engineers')
    // Enter adds the contact and does not send the RFI
    await user.type(within(group).getByLabelText('Contact role'), 'Structural engineer{Enter}')
    await waitFor(() => expect(read().contacts.some((c) => c.name === 'Lee Structural')).toBe(true))
    expect(read().rfis.some((r) => r.subject === 'Projector mount')).toBe(false)
    const contact = read().contacts.find((c) => c.name === 'Lee Structural')!
    expect(screen.getByLabelText('To (must answer)')).toHaveValue(`contact:${contact.id}`)
    await user.click(screen.getByRole('button', { name: 'Send RFI' }))
    await waitFor(() => expect(read().rfis.find((r) => r.subject === 'Projector mount')?.assignedTo).toEqual({ kind: 'contact', id: contact.id }))
    expect(await screen.findByRole('heading', { name: 'Projector mount' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /RFI form/ })).toBeInTheDocument()
    expect(screen.queryByText('Change orders')).toBeNull()
  })

  it('is view only for staff off the project team', async () => {
    resetDemo()
    write((db) => {
      db.users.push({ ...db.users.find((u) => u.id === 'u-andy-egan')!, id: 'u-staff', name: 'Sam Staff', email: 'sam.staff@onediversified.com', appRole: 'member', title: 'Engineer' })
    })
    const rfi = read().rfis.find((r) => r.projectId === GRACE && r.status === 'Open')!
    setEditionForTests('beta')
    await signInAs('u-staff')
    const router = createMemoryRouter(buildRoutes('beta'), { initialEntries: [`/projects/${GRACE}/rfis/${rfi.id}`] })
    render(
      <Providers client={makeQueryClient()}>
        <RouterProvider router={router} />
      </Providers>,
    )
    expect(await screen.findByRole('heading', { name: rfi.subject })).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('note')).toBeInTheDocument())
    expect(screen.queryByRole('button', { name: 'Log answer' })).toBeNull()
    expect(screen.getByRole('button', { name: /RFI form/ })).toBeInTheDocument()
    expect(screen.queryByLabelText('Answer due')).toBeNull()
  })
})

describe('RFI api for the beta', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
  })

  it('reuses a contact with the same email and checks the fields', async () => {
    const existing = read().contacts[0]
    const again = await addOutsideContact(GRACE, { name: 'Someone', company: 'X', email: existing.email.toUpperCase() })
    expect(again.id).toBe(existing.id)
    await expect(addOutsideContact(GRACE, { name: '', company: 'X' })).rejects.toThrow('Enter their name.')
    await expect(addOutsideContact(GRACE, { name: 'A', company: '' })).rejects.toThrow('Enter their company.')
    await expect(addOutsideContact(GRACE, { name: 'A', company: 'B', email: 'nope' })).rejects.toThrow(/full email/)
    const added = await addOutsideContact(GRACE, { name: ' Ada  Arch ', company: 'Studio', role: 'Architect' })
    expect(added).toMatchObject({ name: 'Ada Arch', company: 'Studio', email: '' })
  })

  it('refuses people who cannot change the project', async () => {
    write((db) => {
      db.users.push({ ...db.users.find((u) => u.id === 'u-marcus-bell')!, id: 'u-off', appRole: 'member', title: 'Engineer' })
    })
    await signInAs('u-off')
    await expect(addOutsideContact(GRACE, { name: 'A', company: 'B' })).rejects.toThrow(/project team and leads/)
  })

  it('builds the Div RFI form with the RFI number and the file name Div uses', async () => {
    const rfi = read().rfis.find((r) => r.projectId === GRACE)!
    const { form, fileName } = await getRfiForm(rfi.id)
    expect(form.number).toMatch(/^RFI-\d{2}$/)
    expect(form.title).toBe(rfi.subject)
    expect(fileName).toMatch(new RegExp(`^Diversified ${form.number} .*\\.docx$`))
  })
})
