import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import type { Contact } from '@/data/types'
import { useAddOutsideContact } from './hooks'

/**
 * "Not in the list?" under a To or From picker: adds an architect, engineer, GC or owner rep
 * to the contact list and picks them. Not a form of its own, so it can sit inside another form.
 */
export function AddContactInline({ projectId, onAdded }: { projectId: string; onAdded: (c: Contact) => void }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [company, setCompany] = useState('')
  const [role, setRole] = useState('')
  const [email, setEmail] = useState('')
  const add = useAddOutsideContact()

  if (!open)
    return (
      <button type="button" className="w-fit text-xs font-medium text-link hover:underline" onClick={() => setOpen(true)}>
        Add an outside contact
      </button>
    )

  const save = () =>
    add.mutate([projectId, { name, company, role, email }], {
      onSuccess: (c) => {
        toast.success(`${c.name} added`)
        setOpen(false)
        setName('')
        setCompany('')
        setRole('')
        setEmail('')
        onAdded(c)
      },
    })

  return (
    <div
      role="group"
      aria-label="New outside contact"
      className="grid gap-2 rounded-lg border bg-muted/30 p-2.5"
      // Enter adds the contact, never submits the RFI form around it
      onKeyDown={(e) => {
        if (e.key === 'Enter' && e.target instanceof HTMLInputElement) {
          e.preventDefault()
          save()
        }
      }}
    >
      <div className="grid gap-2 sm:grid-cols-2">
        <Input aria-label="Contact name" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} className="h-8 bg-background text-sm" />
        <Input aria-label="Contact company" placeholder="Company" value={company} onChange={(e) => setCompany(e.target.value)} className="h-8 bg-background text-sm" />
        <Input aria-label="Contact role" placeholder="Role, for example Architect" value={role} onChange={(e) => setRole(e.target.value)} className="h-8 bg-background text-sm" />
        <Input aria-label="Contact email" type="email" placeholder="Email (optional)" value={email} onChange={(e) => setEmail(e.target.value)} className="h-8 bg-background text-sm" />
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={add.isPending}
          onClick={save}
        >
          Add contact
        </Button>
      </div>
    </div>
  )
}
