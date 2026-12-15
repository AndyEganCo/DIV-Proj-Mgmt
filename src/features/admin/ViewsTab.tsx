import { useQuery } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { useState } from 'react'
import { UserAvatar } from '@/components/UserAvatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { SearchSelect, SearchSelectOption } from '@/components/SearchSelect'
import { Switch } from '@/components/ui/switch'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { getViewScopeSettings, setPersonViewScope, setRoleViewScope, VIEW_ROLE_LABEL, VIEW_SCOPE_LABEL } from '@/data/api'
import { VIEW_SCOPES, type ViewScope } from '@/data/types'
import { useAdminAction, useUsers } from './hooks'
import { joinParts } from '@/lib/utils'

function ScopeSelect({ label, value, onChange }: { label: string; value: ViewScope; onChange: (v: ViewScope) => void }) {
  return (
    <SearchSelect size="sm" aria-label={label} value={value} onChange={(e) => onChange(e.target.value as ViewScope)}>
      {VIEW_SCOPES.map((s) => (
        <SearchSelectOption key={s} value={s}>
          {VIEW_SCOPE_LABEL[s]}
        </SearchSelectOption>
      ))}
    </SearchSelect>
  )
}

/** Admin: what each person sees when they open the team schedule */
export function ViewsTab() {
  const { data } = useQuery({ queryKey: ['admin', 'viewScopes'], queryFn: getViewScopeSettings })
  const { data: users = [] } = useUsers()
  const setRole = useAdminAction(setRoleViewScope, () => 'Saved the role default')
  const setPerson = useAdminAction(setPersonViewScope, () => 'Saved')
  const [adding, setAdding] = useState('')
  if (!data) return null
  const byId = new Map(users.map((u) => [u.id, u]))
  const overridden = new Set(data.people.map((p) => p.userId))
  const candidates = users.filter((u) => u.orgId === 'org-div' && !u.deactivated && !overridden.has(u.id)).sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="font-display">Team schedule views by role</CardTitle>
          <CardDescription>
            What each role sees when they open the team schedule. People can switch to just themselves, and to everyone when allowed.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0 sm:px-6">
          <Table aria-label="Views by role">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6 sm:pl-2">Role</TableHead>
                <TableHead>Sees by default</TableHead>
                <TableHead>Can see everyone</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.roles.map((r) => {
                const meta = VIEW_ROLE_LABEL[r.role]
                return (
                  <TableRow key={r.role}>
                    <TableCell className="pl-6 sm:pl-2">
                      <div className="font-medium">{meta.label}</div>
                      <div className="text-xs text-muted-foreground">
                        {meta.who}. {data.roleCounts[r.role]} {data.roleCounts[r.role] === 1 ? 'person' : 'people'}
                      </div>
                    </TableCell>
                    <TableCell>
                      <ScopeSelect label={`${meta.label} see`} value={r.scope} onChange={(scope) => setRole.mutate([r.role, scope, r.canSeeAll])} />
                    </TableCell>
                    <TableCell>
                      <Switch
                        aria-label={`${meta.label} can see everyone`}
                        checked={r.canSeeAll || r.scope === 'everyone'}
                        disabled={r.scope === 'everyone'}
                        onCheckedChange={(on) => setRole.mutate([r.role, r.scope, on])}
                      />
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="font-display">People with their own view</CardTitle>
          <CardDescription>A person setting wins over their role. Use it for a manager over several teams, or a PM who should only see their jobs.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 px-0 sm:px-6">
          {data.people.length > 0 && (
            <Table aria-label="People with their own view">
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6 sm:pl-2">Person</TableHead>
                  <TableHead>Sees by default</TableHead>
                  <TableHead>Can see everyone</TableHead>
                  <TableHead className="w-10">
                    <span className="sr-only">Remove</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.people.map((r) => {
                  const u = byId.get(r.userId)
                  if (!u) return null
                  return (
                    <TableRow key={r.userId}>
                      <TableCell className="pl-6 sm:pl-2">
                        <div className="flex items-center gap-2">
                          <UserAvatar user={u} className="size-7 text-[10px]" />
                          <div className="min-w-0">
                            <div className="truncate font-medium">{u.name}</div>
                            <div className="truncate text-xs text-muted-foreground">{u.title}</div>
                          </div>
                        </div>
                      </TableCell>
                      <TableCell>
                        <ScopeSelect label={`${u.name} sees`} value={r.scope} onChange={(scope) => setPerson.mutate([u.id, { scope, canSeeAll: r.canSeeAll }])} />
                      </TableCell>
                      <TableCell>
                        <Switch
                          aria-label={`${u.name} can see everyone`}
                          checked={r.canSeeAll || r.scope === 'everyone'}
                          disabled={r.scope === 'everyone'}
                          onCheckedChange={(on) => setPerson.mutate([u.id, { scope: r.scope, canSeeAll: on }])}
                        />
                      </TableCell>
                      <TableCell className="pr-4 sm:pr-2">
                        <Button size="icon-sm" variant="ghost" aria-label={`Use the role default for ${u.name}`} onClick={() => setPerson.mutate([u.id, null])}>
                          <X />
                        </Button>
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
          <div className="flex flex-wrap items-center gap-2 px-6 sm:px-0">
            <SearchSelect aria-label="Person to give their own view" value={adding} onChange={(e) => setAdding(e.target.value)} className="sm:w-72">
              <SearchSelectOption value="">Pick a person</SearchSelectOption>
              {candidates.map((u) => (
                <SearchSelectOption key={u.id} value={u.id}>
                  {joinParts([u.name, u.title])}
                </SearchSelectOption>
              ))}
            </SearchSelect>
            <Button
              variant="outline"
              disabled={!adding}
              onClick={() => setPerson.mutate([adding, { scope: 'myTeam', canSeeAll: true }], { onSuccess: () => setAdding('') })}
            >
              <Plus /> Add person
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
