import { SearchSelectGroup, SearchSelectOption } from '@/components/SearchSelect'
import type { User } from '@/data/types'

const option = (u: User) => (
  <SearchSelectOption key={u.id} value={u.id} keywords={`${u.title} ${u.email}`} hint={u.title || undefined}>
    {u.name}
  </SearchSelectOption>
)

/**
 * Options for an assignee SearchSelect: the project team as suggestions, then everyone else in
 * the company, who joins the team once assigned. A plain function, not a component, because
 * SearchSelect reads its option elements directly.
 */
export function assigneeOptions(team: User[], others: User[]) {
  return [
    <SearchSelectGroup key="team" label="Project team">
      {team.map(option)}
    </SearchSelectGroup>,
    others.length ? (
      <SearchSelectGroup key="others" label="Everyone else, joins the team when assigned">
        {others.map(option)}
      </SearchSelectGroup>
    ) : null,
  ]
}
