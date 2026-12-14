import { selectOption } from '@/test/selectOption'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { read } from '@/data/store'
import { makeXlsx } from '@/test/makeXlsx'
import { renderApp } from '@/test/render'

describe('team schedule setup page', () => {
  it('lets an admin add a person, with sign in off, and put them on a team', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule/setup', 'u-andy-egan')
    expect(await screen.findByRole('heading', { name: 'Team schedule setup' })).toBeInTheDocument()
    const teams = read().teams
    expect((await screen.findAllByText(teams[0].name)).length).toBeGreaterThan(0)
    await user.click(screen.getByRole('button', { name: 'Add person' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'Ravi Kumar')
    await user.type(within(dialog).getByLabelText('Email'), 'ravi.kumar@onediversified.com')
    await selectOption(user, within(dialog).getByLabelText('Schedule team'), teams[1].id)
    await user.click(within(dialog).getByRole('button', { name: 'Add person' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const ravi = read().users.find((u) => u.email === 'ravi.kumar@onediversified.com')!
    expect(ravi).toMatchObject({ teamId: teams[1].id, signInOff: true })
    expect(await screen.findByRole('combobox', { name: 'Schedule team for Ravi Kumar' })).toHaveValue(teams[1].id)
  })

  it('adds people from an uploaded template after showing every row', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule/setup', 'u-andy-egan')
    await user.click(await screen.findByRole('button', { name: 'Add from Excel' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('button', { name: /Download template/ })).toBeInTheDocument()
    const file = new File(
      [makeXlsx([['Name', 'Email', 'Team'], ['Ana Ortiz', 'ana.ortiz@onediversified.com', ''], ['Bad', 'bad@example.com', '']])],
      'people.xlsx',
    )
    await user.upload(within(dialog).getByLabelText('People file'), file)
    expect(await within(dialog).findByRole('heading', { name: 'Check the people' })).toBeInTheDocument()
    expect(within(dialog).getByText('Row 3: Email must end in @onediversified.com')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Add 1 person' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(read().users.find((u) => u.email === 'ana.ortiz@onediversified.com')?.signInOff).toBe(true)
  })

  it('shows the setup tab to admins only, and sends others back to the schedule', async () => {
    await renderApp('/schedule/setup', 'u-dana-whitfield')
    expect(await screen.findByRole('navigation', { name: 'Schedule views' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Team schedule setup' })).not.toBeInTheDocument()
    expect(within(screen.getByRole('navigation', { name: 'Schedule views' })).queryByRole('link', { name: 'Setup' })).not.toBeInTheDocument()
  })

  it('imports the Smartsheet schedule after a preview, and lets the admin add an email later', async () => {
    const user = userEvent.setup()
    await renderApp('/schedule/setup', 'u-andy-egan')
    await user.click(await screen.findByRole('button', { name: 'Import schedule' }))
    const dialog = await screen.findByRole('dialog')
    const header = ['% Complete', 'Task Name', 'Duration', 'Start', 'Finish', 'Assigned To', 'Status']
    const file = new File(
      [
        makeXlsx(
          [header, [null, 'Sprint 1', '12d', 46027, 46038], [1, 'Harbor Church - CD DI', '5d', 46027, 46031, 'Nora Quill', 'Complete'], [null, 'Thing', '1d', 46027, 46027, 'Handy Helper']],
          'Schedule',
          [0, 0, 1, 1],
        ),
      ],
      'fp.xlsx',
    )
    await user.upload(within(dialog).getByLabelText('Schedule file'), file)
    expect(await within(dialog).findByRole('heading', { name: 'Check the import' })).toBeInTheDocument()
    await user.click(within(dialog).getByLabelText(/Handy Helper/))
    await user.click(within(dialog).getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const nora = read().users.find((u) => u.name === 'Nora Quill')!
    expect(nora).toMatchObject({ email: '', signInOff: true })
    expect(read().users.some((u) => u.name === 'Handy Helper')).toBe(false)
    expect(read().assignments.filter((a) => a.userId === nora.id)).toHaveLength(1)

    await user.click(await screen.findByRole('button', { name: 'Edit Nora Quill' }))
    const edit = await screen.findByRole('dialog')
    await user.type(within(edit).getByLabelText('Email'), 'nora.quill@onediversified.com')
    await user.click(within(edit).getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(read().users.find((u) => u.id === nora.id)?.email).toBe('nora.quill@onediversified.com'))
    expect(read().users.find((u) => u.id === nora.id)?.signInOff).toBe(true)
  })
})
