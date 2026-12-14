import type { User } from '@/data/types'

/**
 * Who an issue can be assigned to, or have people added from: the project team first as
 * suggestions, then everyone else in the company you can search. Someone from outside the team
 * joins it when they are assigned (a server trigger on the beta), so they can open the issue.
 * Outside people (clients, contractors) and anyone deactivated are left out.
 */
export function issuePeopleChoices(team: User[], users: User[]): { team: User[]; others: User[] } {
  const onTeam = new Set(team.map((u) => u.id))
  const byName = (a: User, b: User) => a.name.localeCompare(b.name)
  const others = users.filter((u) => !onTeam.has(u.id) && !u.deactivated && u.orgId === 'org-div').sort(byName)
  return { team: team.filter((u) => !u.deactivated).sort(byName), others }
}
