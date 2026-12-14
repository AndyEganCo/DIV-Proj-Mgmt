import { FolderKanban } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/PageHeader'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { isAdmin } from '@/data/api'
import { AddProjectButton } from './AddProjectDialog'
import { useProjects } from './hooks'
import { ImportProjectsButton } from './ImportProjectsDialog'

/**
 * The beta's projects page: every project the person can see, with its D365 fields.
 * Admins add projects one at a time or from a D365 Projects export.
 */
export function ProjectListPage() {
  const { data: projects, isLoading } = useProjects()
  const [q, setQ] = useState('')
  const admin = isAdmin()
  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const list = [...(projects ?? [])].sort((a, b) => a.number.localeCompare(b.number))
    if (!needle) return list
    return list.filter((p) => [p.number, p.name, p.client.name, p.d365?.programManager, p.d365?.coordinator].some((v) => v?.toLowerCase().includes(needle)))
  }, [projects, q])

  return (
    <div className="space-y-4">
      <PageHeader
        title="Projects"
        description={admin ? 'Every project in the hub. Add them from a D365 Projects export.' : 'The projects you are on.'}
        actions={
          admin ? (
            <div className="flex gap-2">
              <AddProjectButton />
              <ImportProjectsButton />
            </div>
          ) : undefined
        }
      />
      {isLoading ? (
        <Skeleton className="h-48 rounded-xl" />
      ) : !projects?.length ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
            <span className="flex size-10 items-center justify-center rounded-lg bg-div-blue/10 text-div-blue-deep dark:text-div-blue">
              <FolderKanban className="size-5" />
            </span>
            <div className="font-display font-semibold">No projects yet</div>
            <p className="max-w-sm text-sm text-muted-foreground">
              {admin ? 'Import a D365 Projects export, or add one project by its D365 Project ID.' : 'An admin adds you to a project team. Projects show here once you are on one.'}
            </p>
          </CardContent>
        </Card>
      ) : (
        <>
          <Input aria-label="Find a project" placeholder="Find by ID, name, client or PM" value={q} onChange={(e) => setQ(e.target.value)} className="max-w-sm" />
          <Card className="py-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Project</TableHead>
                  <TableHead className="max-md:hidden">Client</TableHead>
                  <TableHead className="max-lg:hidden">D365 status</TableHead>
                  <TableHead className="max-lg:hidden">Program manager</TableHead>
                  <TableHead className="text-right">Open issues</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {shown.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="max-w-0 min-w-48 whitespace-normal">
                      <Link to={`/projects/${p.id}/issues`} className="font-medium text-div-blue-deep hover:underline dark:text-div-blue">
                        {p.name}
                      </Link>
                      <div className="font-mono text-xs text-muted-foreground">{p.number}</div>
                      <div className="text-xs text-muted-foreground md:hidden">{p.client.name}</div>
                    </TableCell>
                    <TableCell className="max-md:hidden whitespace-normal">{p.client.name}</TableCell>
                    <TableCell className="max-lg:hidden">{p.d365?.status ?? <span className="text-muted-foreground">Not imported</span>}</TableCell>
                    <TableCell className="max-lg:hidden">{p.d365?.programManager ?? ''}</TableCell>
                    <TableCell className="text-right font-mono">{p.openIssues}</TableCell>
                  </TableRow>
                ))}
                {!shown.length && (
                  <TableRow>
                    <TableCell colSpan={5} className="py-6 text-center text-sm text-muted-foreground">
                      No project matches "{q}".
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        </>
      )}
    </div>
  )
}
