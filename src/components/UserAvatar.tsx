import { useSyncExternalStore } from 'react'
import { photoSrc, subscribePhotos } from '@/data/api'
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

export function UserAvatar({
  user,
  className,
}: {
  user: (Pick<User, 'name' | 'avatarColor'> & { photoPath?: string | null }) | null | undefined
  className?: string
}) {
  const src = useSyncExternalStore(subscribePhotos, () => photoSrc(user?.photoPath))
  if (!user) return null
  if (src) {
    return <img src={src} alt="" title={user.name} className={cn('inline-block size-8 shrink-0 rounded-full object-cover', className)} />
  }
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
