import { useMutation } from '@tanstack/react-query'
import { KeyRound } from 'lucide-react'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { adminSetPassword, changeMyPassword, PASSWORD_MIN, passwordProblem } from '@/data/api'

/** Who the password is for: the signed in person, or someone an admin sets it for. */
export type PasswordFor = { mode: 'mine'; email: string } | { mode: 'admin'; userId: string; name: string; email: string }

/** Sets a password: your own from the account menu, or someone else's as an admin. */
export function PasswordDialog({ target, open, onOpenChange }: { target: PasswordFor; open: boolean; onOpenChange: (open: boolean) => void }) {
  const id = useId()
  const [password, setPassword] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState<string | null>(null)
  const close = (next: boolean) => {
    if (!next) {
      setPassword('')
      setAgain('')
      setError(null)
    }
    onOpenChange(next)
  }
  const save = useMutation({
    mutationFn: () => (target.mode === 'mine' ? changeMyPassword(password) : adminSetPassword(target.userId, target.email, password)),
    onSuccess: () => {
      toast.success(target.mode === 'mine' ? 'Password changed' : `Password set for ${target.name}`)
      close(false)
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'Could not save the password'),
  })
  const mine = target.mode === 'mine'
  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{mine ? 'Change your password' : `Set a password for ${target.name}`}</DialogTitle>
          <DialogDescription>
            {mine
              ? `At least ${PASSWORD_MIN} characters, with lowercase and uppercase letters, a number and a symbol.`
              : `Give it to ${target.name} in person or by phone, not by email. They can change it from their account menu. This does not turn their sign in on. At least ${PASSWORD_MIN} characters, with lowercase and uppercase letters, a number and a symbol.`}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault()
            const problem = password !== again ? 'The two passwords do not match.' : passwordProblem(password, target.email)
            setError(problem)
            if (!problem) save.mutate()
          }}
        >
          <input type="email" autoComplete="username" value={target.email} readOnly hidden />
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-new`}>New password</Label>
            <Input id={`${id}-new`} type="password" autoComplete="new-password" maxLength={72} value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${id}-again`}>Type it again</Label>
            <Input id={`${id}-again`} type="password" autoComplete="new-password" maxLength={72} value={again} onChange={(e) => setAgain(e.target.value)} required />
          </div>
          {error && (
            <p role="alert" className="text-sm text-div-red">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => close(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={save.isPending}>
              <KeyRound /> {mine ? 'Change password' : 'Set password'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
