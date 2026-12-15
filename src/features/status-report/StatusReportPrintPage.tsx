import { ArrowLeft, Printer } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { formatDate } from '@/lib/dates'
import { useStatusReport } from './hooks'
import { StatusReportDocument } from './StatusReportDocument'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

/**
 * /projects/:projectId/status/:reportId/print: the report alone on the page,
 * outside the app chrome. The browser's print dialog saves it as a PDF.
 */
export function StatusReportPrintPage() {
  const { reportId = '' } = useParams()
  const projectId = useProjectId() ?? ''
  const { data, isLoading } = useStatusReport(reportId)
  const r = data?.report

  return (
    <div className="min-h-dvh bg-muted/50 print:bg-white">
      <div className="sticky top-0 z-10 border-b bg-background/95 print:hidden">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <Button variant="ghost" size="sm" asChild>
            <Link to={`/projects/${projectRefOf(projectId)}/status/${reportId}`}>
              <ArrowLeft /> Status reports
            </Link>
          </Button>
          <Button onClick={() => window.print()} disabled={!data}>
            <Printer /> Print or save PDF
          </Button>
        </div>
      </div>
      <div className="mx-auto max-w-4xl p-3 sm:p-6 print:p-0">
        {isLoading ? (
          <Skeleton className="h-[80vh] rounded-xl" />
        ) : !data || !r ? (
          <p className="text-sm">Report not found.</p>
        ) : (
          <StatusReportDocument
            weekOf={r.weekOf}
            health={r.health}
            estCompletion={r.estCompletion}
            narrative={r.narrative}
            snapshot={data.snapshot}
            footerNote={r.status === 'draft' ? 'Draft' : `Sent ${formatDate(r.publishedAt?.slice(0, 10))} by ${data.publishedByName}`}
          />
        )}
      </div>
    </div>
  )
}
