import { Hammer } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'

/** Placeholder for screens still in the backlog. Replace when the feature lands. */
export function ComingSoon({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <Card className="border-dashed">
      <CardContent className="flex flex-col items-center gap-3 py-16 text-center">
        <span className="flex size-10 items-center justify-center rounded-lg bg-div-blue/10 text-div-blue-deep dark:text-div-blue">
          <Hammer className="size-5" />
        </span>
        <h2 className="text-lg font-bold">{title}</h2>
        <div className="max-w-md text-sm text-muted-foreground">{children ?? 'This screen is on the build backlog.'}</div>
      </CardContent>
    </Card>
  )
}
