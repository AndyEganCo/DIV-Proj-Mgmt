import { ArrowLeft, Printer } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useGeneratedDocument } from './hooks'
import { FormPaper } from './Papers'
import { useProjectId } from '@/features/projects/ProjectRefRoute'
import { projectRefOf } from '@/lib/projectRef'

/**
 * /projects/:projectId/generate/:docId/print: the form alone on the page,
 * outside the app chrome. The browser's print dialog saves it as a PDF.
 */
export function DocPrintPage() {
  const { docId = '' } = useParams()
  const projectId = useProjectId() ?? ''
  const { data, isLoading } = useGeneratedDocument(docId)
  return (
    <div className="min-h-dvh bg-muted/50 print:bg-white">
      <div className="sticky top-0 z-10 border-b bg-background/95 print:hidden">
        <div className="mx-auto flex max-w-4xl flex-wrap items-center justify-between gap-2 px-4 py-3">
          <Button variant="ghost" size="sm" asChild>
            <Link to={`/projects/${projectRefOf(projectId)}/generate/${docId}`}>
              <ArrowLeft /> Back to editor
            </Link>
          </Button>
          {data && <span className="hidden text-xs text-muted-foreground sm:inline">Save as {data.target.base}.pdf</span>}
          <Button onClick={() => window.print()} disabled={!data}>
            <Printer /> Print or save PDF
          </Button>
        </div>
      </div>
      <div className="mx-auto max-w-4xl p-3 sm:p-6 print:p-0">
        {isLoading ? <Skeleton className="h-[80vh] rounded-xl" /> : !data ? <p className="text-sm">Document not found.</p> : <FormPaper form={data.doc.form} />}
      </div>
    </div>
  )
}
