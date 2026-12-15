import { ArrowDown, ArrowUp, Pencil, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { addDivision, moveDivision, removeDivision, updateDivision, type Division } from '@/data/api'
import { useAdminAction } from '@/features/admin/hooks'

/** The company's divisions, above departments and teams. People get one; projects follow their D365 business unit. */
export function DivisionsCard({ divisions }: { divisions: Division[] }) {
  const [editing, setEditing] = useState<Division | 'new' | null>(null)
  const move = useAdminAction(moveDivision)
  const remove = useAdminAction(removeDivision, () => 'Division removed')
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Divisions</CardTitle>
        <CardDescription>
          The level above departments and teams, like Sports, Media or Faith and Performance. People see their own division first and can still open
          every project. Projects join a division from the business unit in their D365 Project ID, so HOW covers every HOWATLAN project. A division
          gives no access.
        </CardDescription>
        <CardAction>
          <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
            Add division
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="px-0 sm:px-6">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4 sm:pl-2">Division</TableHead>
              <TableHead>D365 business units</TableHead>
              <TableHead className="text-right">People</TableHead>
              <TableHead className="w-32">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {divisions.map((d, i) => (
              <TableRow key={d.id}>
                <TableCell className="pl-4 font-medium sm:pl-2">{d.name}</TableCell>
                <TableCell className="text-sm">{d.units.length ? d.units.join(', ') : <span className="text-muted-foreground">None</span>}</TableCell>
                <TableCell className="text-right tabular-nums">{d.people}</TableCell>
                <TableCell className="pr-4 sm:pr-2">
                  <div className="flex justify-end gap-0.5">
                    <Button size="icon-sm" variant="ghost" aria-label={`Move ${d.name} up`} disabled={i === 0} onClick={() => move.mutate([d.id, 'up'])}>
                      <ArrowUp />
                    </Button>
                    <Button
                      size="icon-sm"
                      variant="ghost"
                      aria-label={`Move ${d.name} down`}
                      disabled={i === divisions.length - 1}
                      onClick={() => move.mutate([d.id, 'down'])}
                    >
                      <ArrowDown />
                    </Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Edit ${d.name}`} onClick={() => setEditing(d)}>
                      <Pencil />
                    </Button>
                    <Button size="icon-sm" variant="ghost" aria-label={`Remove ${d.name}`} disabled={d.people > 0} onClick={() => remove.mutate([d.id])}>
                      <Trash2 />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
            {divisions.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="py-6 text-center text-muted-foreground">
                  No divisions yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
      {editing && <DivisionDialog division={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  )
}

function DivisionDialog({ division, onClose }: { division: Division | null; onClose: () => void }) {
  const [name, setName] = useState(division?.name ?? '')
  const [units, setUnits] = useState(division?.units.join(', ') ?? '')
  const save = useAdminAction(
    () => (division ? updateDivision(division.id, { name, units }) : addDivision(name, units).then(() => undefined)),
    () => `Saved ${name.trim()}`,
  )
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{division ? `Edit ${division.name}` : 'Add a division'}</DialogTitle>
          <DialogDescription>People keep their division when you rename it.</DialogDescription>
        </DialogHeader>
        <form
          id="division-form"
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            save.mutate([], { onSuccess: onClose })
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor="division-name">Name</Label>
            <Input id="division-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Sports" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="division-units">D365 business units</Label>
            <Input id="division-units" value={units} onChange={(e) => setUnits(e.target.value)} placeholder="SLE" />
            <p className="text-xs text-muted-foreground">The first 3 letters of its D365 Project IDs, comma separated. HOW for HOWATLAN.</p>
          </div>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="division-form" disabled={save.isPending}>
            Save division
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
