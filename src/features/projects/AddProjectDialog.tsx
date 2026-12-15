import { useMutation } from '@tanstack/react-query'
import { FolderPlus } from 'lucide-react'
import { useId, useState } from 'react'
import { useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createProject, isAdmin } from '@/data/api'
import { projectRefOf } from '@/lib/projectRef'

/** Admins add a project by its D365 Project ID, so the team can log issues on it. */
export function AddProjectButton({ variant = 'outline' }: { variant?: 'default' | 'outline' }) {
  const [open, setOpen] = useState(false)
  if (!isAdmin()) return null
  return (
    <>
      <Button variant={variant} onClick={() => setOpen(true)}>
        <FolderPlus />
        <span className={variant === 'outline' ? 'max-sm:sr-only' : undefined}>Add project</span>
      </Button>
      <AddProjectDialog open={open} onOpenChange={setOpen} />
    </>
  )
}

export function AddProjectDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const id = useId()
  const navigate = useNavigate()
  const [number, setNumber] = useState('')
  const [name, setName] = useState('')
  const [clientName, setClientName] = useState('')
  const [error, setError] = useState<string | null>(null)
  const save = useMutation({
    mutationFn: () => createProject({ number, name, clientName }),
    onSuccess: (project) => {
      toast.success(`${project.number} added`)
      onOpenChange(false)
      setNumber('')
      setName('')
      setClientName('')
      setError(null)
      navigate(`/projects/${projectRefOf(project.id)}`)
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Something went wrong'),
  })
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add project</DialogTitle>
          <DialogDescription>Use the project's D365 Project ID, so it lines up with D365 later.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            setError(null)
            save.mutate()
          }}
        >
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-number`}>D365 Project ID</Label>
            <Input
              id={`${id}-number`}
              value={number}
              onChange={(e) => setNumber(e.target.value.toUpperCase())}
              placeholder="HOWATLAN-0020648"
              autoComplete="off"
              spellCheck={false}
              maxLength={20}
              required
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-name`}>Project name</Label>
            <Input id={`${id}-name`} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-client`}>Client</Label>
            <Input id={`${id}-client`} value={clientName} onChange={(e) => setClientName(e.target.value)} maxLength={120} required />
          </div>
          {error && (
            <p role="alert" className="text-sm text-div-red">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              Add project
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
