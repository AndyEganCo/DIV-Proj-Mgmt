import { CircleAlert } from 'lucide-react'
import { Link, useRouteError } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { homePath } from './features'

/** Shown in place of a page that failed to render, so the rest of the app keeps working. */
export function RouteError() {
  const error = useRouteError()
  // Keep the detail in the console for whoever debugs it, not on screen
  console.error(error)
  return (
    <Card className="mx-auto mt-8 max-w-lg">
      <CardContent className="flex flex-col items-center gap-3 py-8 text-center">
        <span className="flex size-10 items-center justify-center rounded-lg bg-div-blue/10 text-div-blue-deep dark:text-div-blue">
          <CircleAlert className="size-5" />
        </span>
        <h1 className="font-display text-lg font-semibold">This page could not open</h1>
        <p className="text-sm text-muted-foreground">Something in its data was not what we expected. Try again, or go back to the issue list.</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => window.location.reload()}>
            Try again
          </Button>
          <Button asChild>
            <Link to={homePath()}>Go to issues</Link>
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
