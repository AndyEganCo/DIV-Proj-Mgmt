import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { FEATURES, featureOn, type FeatureKey } from '@/app/features'

/**
 * What is switched on, and how email works. Read only on purpose: a feature turns on with a
 * release once it works on real data, so nobody can switch one on by accident from here.
 */
export function SettingsTab() {
  const keys = Object.keys(FEATURES) as FeatureKey[]
  const on = keys.filter((k) => featureOn(k))
  const off = keys.filter((k) => !featureOn(k))
  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Email</CardTitle>
          <CardDescription>How the hub reaches people.</CardDescription>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 text-sm sm:grid-cols-[12rem_1fr]">
            <dt className="font-medium">Sign in</dt>
            <dd className="text-muted-foreground">A sign in link by email, only for people whose sign in is on (Users tab). Nobody is emailed when you add them.</dd>
            <dt className="font-medium">Issue emails</dt>
            <dd className="text-muted-foreground">
              Sent to people on the project team when an issue is created, assigned to them, mentions them, changes status or closes. Never to the person who
              made the change, and never to someone whose sign in is off. People turn kinds off for themselves.
            </dd>
            <dt className="font-medium">Outside contacts</dt>
            <dd className="text-muted-foreground">Never emailed by the hub.</dd>
          </dl>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Features</CardTitle>
          <CardDescription>
            {on.length} on, {off.length} off. A feature turns on with a release once it works on real data. Features that need Microsoft stay off until IT
            approves access.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-0 sm:px-6">
          <Table aria-label="Features">
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4 sm:pl-2">Feature</TableHead>
                <TableHead className="w-28 pr-4 text-right sm:pr-2">Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[...on, ...off].map((k) => {
                const f = FEATURES[k]
                const ms = 'microsoft' in f && f.microsoft
                return (
                  <TableRow key={k}>
                    <TableCell className="pl-4 whitespace-normal sm:pl-2">
                      {f.label}
                      {ms && !featureOn(k) && <span className="ml-2 text-xs text-muted-foreground">Needs Microsoft</span>}
                    </TableCell>
                    <TableCell className="pr-4 text-right sm:pr-2">
                      {featureOn(k) ? <Badge variant="secondary">On</Badge> : <span className="text-sm text-muted-foreground">Off</span>}
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
