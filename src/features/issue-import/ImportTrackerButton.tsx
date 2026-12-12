import { FileSpreadsheet } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { ImportTrackerDialog } from './ImportTrackerDialog'

/** Opens the Excel tracker import for one project. */
export function ImportTrackerButton({ projectId, projectCode }: { projectId: string; projectCode: string }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        <FileSpreadsheet />
        <span className="max-sm:sr-only">Import from Excel</span>
      </Button>
      <ImportTrackerDialog open={open} onOpenChange={setOpen} projectId={projectId} projectCode={projectCode} />
    </>
  )
}
