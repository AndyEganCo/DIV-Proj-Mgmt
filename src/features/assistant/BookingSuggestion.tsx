import { useQuery } from '@tanstack/react-query'
import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { suggestBooking } from '@/data/api'

/** One line above the booking picker: who the assistant would book and why. */
export function BookingSuggestion({
  requestId,
  onUse,
  selectedId,
}: {
  requestId: string
  onUse: (userId: string) => void
  selectedId: string | null
}) {
  const { data } = useQuery({ queryKey: ['assistant', 'booking', requestId], queryFn: () => suggestBooking(requestId) })
  if (!data) return null
  return (
    <div className="flex items-start gap-2 rounded-lg bg-div-blue/10 px-3 py-2 text-sm" role="note" aria-label="Suggested booking">
      <Sparkles className="mt-0.5 size-4 shrink-0 text-div-blue-deep dark:text-div-blue" />
      <p className="min-w-0 flex-1">
        <span className="font-semibold">Suggested: </span>
        {data.reason}
      </p>
      {selectedId !== data.userId && (
        <Button type="button" variant="outline" size="sm" onClick={() => onUse(data.userId)}>
          Use
        </Button>
      )}
    </div>
  )
}
