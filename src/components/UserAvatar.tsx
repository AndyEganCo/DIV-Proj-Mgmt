import { cn } from '@/lib/utils'
import type { User } from '@/data/types'

export function initials(name: string) {
  return name
    .split(' ')
    .map((p) => p[0])
    .slice(0, 2)
    .join('')
    .toUpperCase()
}

export function UserAvatar({ user, className }: { user: Pick<User, 'name' | 'avatarColor'> | null | undefined; className?: string }) {
  if (!user) return null
  return (
    <span
      title={user.name}
      className={cn('inline-flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white', className)}
      style={{ backgroundColor: user.avatarColor }}
    >
      {initials(user.name)}
    </span>
  )
}
