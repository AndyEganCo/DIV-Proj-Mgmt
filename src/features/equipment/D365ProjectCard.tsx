import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import type { D365HeaderView } from '@/data/api'
import type { D365Worker } from '@/data/types'
import { formatDate } from '@/lib/dates'
import { D365SyncButton, FromD365, money } from './components'
import { useD365Header } from './hooks'
import { F } from './ItemSheet'

const w = (x: D365Worker | null) => x?.name ?? null
const d = (v: string | null) => (v ? formatDate(v) : null)
const yn = (b: boolean) => (b ? 'Yes' : 'No')

/** The D365 project header on the project overview: the fields people ask about, with every field one click away. */
export function D365ProjectCard({ projectId }: { projectId: string }) {
  const { data: h } = useD365Header(projectId)
  const [all, setAll] = useState(false)
  if (!h) return null
  return (
    <Card className="gap-3 py-4" aria-label="D365 project">
      <CardHeader className="px-4">
        <div className="flex items-center gap-2">
          <CardTitle className="font-display text-base">D365 project</CardTitle>
          <FromD365 />
        </div>
        <div className="font-mono text-sm font-semibold">{h.d365ProjectId}</div>
        {h.team && <div className="text-xs text-muted-foreground">{h.team}</div>}
      </CardHeader>
      <CardContent className="space-y-4 px-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-2">
          <F label="Project status" value={h.projectStatus} />
          <F label="Project stage" value={h.projectStage} />
          <F label="Contract value" value={money(h.contractValue)} />
          <F label="Type and group" value={`${h.projectType}, ${h.projectGroup}`} />
          <F label="Contract ID" value={h.contractId} mono />
          <F label="Customer account" value={h.customerAccount} mono />
          <F label="Customer PO" value={h.customerPoNumber} wide />
          <F label="Account executive" value={w(h.accountExecutive)} />
          <F label="Project manager" value={w(h.projectManager)} />
          <F label="Design engineer" value={w(h.designEngineer)} />
          <F label="Sales engineer" value={w(h.salesEngineer)} />
          <F label="Coordinator" value={w(h.projectCoordinator)} />
          <F label="Controller" value={w(h.projectController)} />
          <F label="Projected start" value={d(h.projectedStartDate)} />
          <F label="Projected end" value={d(h.projectedEndDate)} />
          <F label="CRM quotation" value={h.crmQuotationId} mono wide />
        </dl>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button variant="ghost" size="sm" className="-ml-2" onClick={() => setAll(true)}>
            All D365 fields
          </Button>
          <D365SyncButton projectId={projectId} lastSyncedAt={h.lastSyncedAt} />
        </div>
      </CardContent>
      <AllFieldsDialog h={h} open={all} onOpenChange={setAll} />
    </Card>
  )
}

function AllFieldsDialog({ h, open, onOpenChange }: { h: D365HeaderView; open: boolean; onOpenChange: (o: boolean) => void }) {
  const sections: [string, [string, string | number | null, boolean?][]][] = [
    ['Project', [['Project ID', h.d365ProjectId, true], ['Project name', h.projectName], ['Project type', h.projectType], ['Project group', h.projectGroup], ['Legal entity', h.legalEntity], ['Team prefix', `${h.idPrefix}${h.team ? `, ${h.team}` : ''}`]]],
    ['Customer', [['Project stage', h.projectStage], ['Project contract ID', h.contractId, true], ['Account', h.customerAccount, true], ['Customer name', h.customerName], ['Default invoice account', h.defaultInvoiceAccount], ['Email', h.customerEmail], ['Customer PO number', h.customerPoNumber], ['Free-form text', h.freeFormText]]],
    ['Project status', [['Project status', h.projectStatus], ['Project review notes', h.projectReviewNotes]]],
    ['Responsible', [['Account executive', w(h.accountExecutive)], ['Project manager', w(h.projectManager)], ['Project controller', w(h.projectController)], ['Buyer', w(h.buyer)], ['Design engineer', w(h.designEngineer)], ['Sales engineer', w(h.salesEngineer)], ['Project coordinator', w(h.projectCoordinator)], ['Program manager', w(h.programManager)]]],
    ['Contract vehicle and dates', [['Contract vehicle', h.contractVehicle], ['Date of creation', d(h.createdDate)], ['Projected start date', d(h.projectedStartDate)], ['Projected end date', d(h.projectedEndDate)], ['Extension date', d(h.extensionDate)], ['Actual start date', d(h.actualStartDate)], ['Actual end date', d(h.actualEndDate)], ['Date project was set to finished', d(h.finishedDate)], ['Integration source', h.integrationSource]]],
    ['CRM and WBS', [['CP/PW certified payroll', yn(h.certifiedPayroll)], ['CRM opportunity ID', h.crmOpportunityId, true], ['CRM quotation ID', h.crmQuotationId, true], ['CRM parent quotation ID', h.crmParentQuotationId, true], ['Box sale', yn(h.boxSale)], ['Override WBS', yn(h.overrideWbs)], ['Version ID', h.versionId.toFixed(2)], ['WBS status', h.wbsStatus], ['Created with project 2.0', yn(h.createdWithProject20)]]],
    ['Value', [['Contract value', money(h.contractValue, true)], ['Service project value', money(h.serviceProjectValue, true)]]],
    ['Hypercare and service project', [['Hypercare ambassador', w(h.hypercareAmbassador)], ['Original project ID', h.originalProjectId, true], ['Service project ID', h.serviceProjectId, true], ['Service start date', d(h.serviceStartDate)], ['Service end date', d(h.serviceEndDate)]]],
  ]
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="font-display">
            {h.d365ProjectId} : {h.projectName}
          </DialogTitle>
          <DialogDescription>Read only. Edit the project in D365; the hub reads it on the next sync.</DialogDescription>
        </DialogHeader>
        <div className="space-y-5">
          {sections.map(([title, fields]) => (
            <section key={title}>
              <h3 className="mb-2 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">{title}</h3>
              <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3">
                {fields.map(([label, value, mono]) => (
                  <F key={label} label={label} value={value} mono={mono} />
                ))}
              </dl>
            </section>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
