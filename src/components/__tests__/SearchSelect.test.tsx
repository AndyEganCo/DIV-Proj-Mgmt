import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { SearchSelect, SearchSelectGroup, SearchSelectOption } from '../SearchSelect'
import { matchOptions } from '../search-select-match'

const projects = Array.from({ length: 1100 }, (_, i) => ({
  id: `p-${i}`,
  number: `HOWATLAN-${String(17000 + i).padStart(7, '0')}`,
  name: i === 969 ? 'Boca New Construction AVL' : `Campus project ${i}`,
  client: i === 969 ? 'Christ Fellowship Church' : `Client ${i % 40}`,
}))

function Picker({ onPick }: { onPick: (v: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <>
      <label htmlFor="pp">Project</label>
      <SearchSelect
        id="pp"
        value={value}
        placeholder="Pick a project"
        onChange={(e) => {
          setValue(e.target.value)
          onPick(e.target.value)
        }}
      >
        <SearchSelectGroup label="Projects">
          {projects.map((p) => (
            <SearchSelectOption key={p.id} value={p.id} keywords={p.client} hint={p.client}>
              {p.number} {p.name}
            </SearchSelectOption>
          ))}
        </SearchSelectGroup>
      </SearchSelect>
    </>
  )
}

describe('matchOptions', () => {
  const opts = [
    { text: 'HOWATLAN-0017969 Boca New Construction AVL', keywords: 'Christ Fellowship' },
    { text: 'HOWATLAN-0020648 The Village Phase 2', keywords: 'Village Church' },
    { text: 'Construction office refresh' },
  ]

  it('needs every word, in any order, across text and keywords', () => {
    expect(matchOptions(opts, 'avl 17969').map((o) => o.text)).toEqual([opts[0].text])
    expect(matchOptions(opts, 'fellowship boca')).toEqual([opts[0]])
    expect(matchOptions(opts, 'church')).toEqual([opts[1]])
    expect(matchOptions(opts, 'nothing here')).toEqual([])
  })

  it('puts options that start with the query first and ignores case and accents', () => {
    expect(matchOptions(opts, 'construction')[0]).toBe(opts[2])
    expect(matchOptions([{ text: 'Café Rack' }], 'cafe rack')).toHaveLength(1)
  })

  it('returns everything for an empty query', () => {
    expect(matchOptions(opts, '  ')).toBe(opts)
  })
})

describe('SearchSelect', () => {
  it('finds one project in 1,100 by typing, and picks it with the keyboard', async () => {
    const user = userEvent.setup()
    const onPick = vi.fn()
    render(<Picker onPick={onPick} />)
    const trigger = screen.getByLabelText('Project')
    expect(trigger).toHaveTextContent('Pick a project')
    await user.click(trigger)
    // Only the first 100 render, with a note to keep typing
    expect(screen.getAllByRole('option')).toHaveLength(100)
    expect(screen.getByText(/Showing 100 of 1100/)).toBeInTheDocument()
    await user.type(screen.getByPlaceholderText('Type to search'), 'christ boca')
    expect(screen.getAllByRole('option')).toHaveLength(1)
    await user.keyboard('{Enter}')
    expect(onPick).toHaveBeenCalledWith('p-969')
    expect(trigger).toHaveTextContent('HOWATLAN-0017969 Boca New Construction AVL')
    expect(trigger).toHaveValue('p-969')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
  })

  it('opens with the letter typed on the closed picker', async () => {
    const user = userEvent.setup()
    render(<Picker onPick={() => {}} />)
    screen.getByLabelText('Project').focus()
    await user.keyboard('9')
    expect(screen.getByPlaceholderText('Type to search')).toHaveValue('9')
  })

  it('keeps short lists plain, with no search box', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <SearchSelect aria-label="Priority" value="Med" onChange={(e) => onChange(e.target.value)}>
        <SearchSelectOption value="Low">Low</SearchSelectOption>
        <SearchSelectOption value="Med">Med</SearchSelectOption>
        <option value="High">High</option>
      </SearchSelect>,
    )
    await user.click(screen.getByRole('combobox', { name: 'Priority' }))
    expect(screen.queryByPlaceholderText('Type to search')).not.toBeInTheDocument()
    expect(screen.getByRole('option', { name: 'Med' })).toHaveAttribute('aria-selected', 'true')
    await user.click(screen.getByRole('option', { name: 'High' }))
    expect(onChange).toHaveBeenCalledWith('High')
  })
})
