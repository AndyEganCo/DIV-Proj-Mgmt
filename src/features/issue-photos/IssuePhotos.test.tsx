import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { addAttachment, createIssue, signInAs } from '@/data/api'
import { resetDemo } from '@/data/store'
import { renderWithProviders } from '@/test/render'
import { IssuePhotos } from './IssuePhotos'

const jpeg = 'data:image/jpeg;base64,' + 'C'.repeat(1000)

describe('IssuePhotos', () => {
  it('shows the photo strip and opens a lightbox that steps through photos', async () => {
    resetDemo()
    await signInAs('u-wes-harlan')
    const issue = await createIssue({ projectId: 'p-p-1042', title: 'Speaker grille dented' })
    await addAttachment(issue.id, { name: 'Grille front.jpg', url: jpeg })
    await addAttachment(issue.id, { name: 'Grille side.jpg', url: jpeg })

    const user = userEvent.setup()
    renderWithProviders(<IssuePhotos issueId={issue.id} />)
    await user.click(await screen.findByRole('button', { name: 'Open Grille front.jpg' }))

    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('img', { name: 'Grille front.jpg' })).toBeInTheDocument()
    expect(within(dialog).getByText(/1 of 2/)).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Next photo' }))
    expect(within(dialog).getByRole('img', { name: 'Grille side.jpg' })).toBeInTheDocument()
    await user.keyboard('{ArrowRight}')
    expect(within(dialog).getByRole('img', { name: 'Grille front.jpg' })).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: /remove/i })).toBeInTheDocument()
  })

  it('shows an empty state with a way to add a photo', async () => {
    resetDemo()
    await signInAs('u-wes-harlan')
    const issue = await createIssue({ projectId: 'p-p-1042', title: 'No photos yet' })
    renderWithProviders(<IssuePhotos issueId={issue.id} />)
    expect(await screen.findByText(/No photos yet/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /take photo/i })).toBeInTheDocument()
  })
})
