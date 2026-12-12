import { latency, read } from '../store'
import { dpcPath, drawingProjectNumber, issuedSetFileName } from '@/lib/dpcFolders'
import { formatDate } from '@/lib/dates'
import type { DemoDatabase, DocumentRevision, Id, ProjectDocument } from '../types'
import { buildChangeOrderPdf, buildDrawingSetPdf, buildSubmittalPdf, type ProjectBlock } from './samplePdfs'
import { requireCurrentUser } from './session'

/**
 * Files in the project SharePoint site, for inline previews.
 *
 * Demo: every change order, drawing set and submittal revision has a fictional PDF that
 * is drawn from the demo data (samplePdfs.ts), so the preview matches the screen. BOMs
 * are Excel workbooks and have no PDF, which shows the "no preview" fallback.
 *
 * Real integration (Microsoft Graph, delegated token of the signed in user, scope
 * Files.Read.All or Sites.Read.All, so SharePoint permissions still apply):
 *   1. Find the file: the revision stores the driveItem id and version id
 *      (ProjectDocument.sharePointItemId, DocumentRevision.sharePointVersionId), or list
 *      the DPC folder with GET /drives/{drive-id}/root:/{dpcPath}:/children.
 *   2. Thumbnail for lists: GET /drives/{drive-id}/items/{item-id}/thumbnails/0/medium
 *      returns an image URL. No pdf.js needed for list rows.
 *   3. Inline viewer, either
 *      a. POST /drives/{drive-id}/items/{item-id}/preview with { viewer: "onedrive" }
 *         returns { getUrl }, an embeddable URL for an iframe (Office Online viewer,
 *         short lived, works for PDF, DWG, Office files), or
 *      b. GET /drives/{drive-id}/items/{item-id}/content?format=pdf follows a 302 to a
 *         pre authenticated download URL; hand that to pdf.js (what the demo does).
 *         Older versions: GET .../items/{item-id}/versions/{version-id}/content.
 *   4. "Open in SharePoint" is driveItem.webUrl. Download is
 *      driveItem["@microsoft.graph.downloadUrl"].
 * The client portal uses a sharing link from the THIRD_PARTY library instead
 * (POST /drives/{drive-id}/items/{item-id}/createLink, type "view").
 */
export interface SharePointDocumentFile {
  documentId: Id
  revisionId: Id
  /** driveItem.name */
  name: string
  /** Folder path inside the project's Project library */
  path: string
  /** Opens the file in SharePoint (driveItem.webUrl) */
  webUrl: string
  mimeType: 'application/pdf' | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  /** Bytes, as SharePoint would report */
  size: number
  /** SharePoint version label, e.g. "3.0" */
  version: string
  modifiedAt: string
  /** True when the app can show the file inline */
  previewable: boolean
  /** PDF content for pdf.js. The real version fetches it from the download URL. */
  data?: Uint8Array
  /** Or a URL pdf.js can load (a static file, or Graph's pre authenticated download URL). */
  url?: string
}

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

function projectBlock(db: DemoDatabase, projectId: Id): ProjectBlock & { libraryUrl: string } {
  const p = db.projects.find((x) => x.id === projectId)
  const client = db.organizations.find((o) => o.id === p?.clientOrgId)?.name ?? 'Client'
  return { name: p?.name ?? 'Project', number: p?.number ?? 'HOWATLAN-0000000', client, site: p?.siteAddress ?? '', libraryUrl: p?.sharePointUrl ?? 'https://diversified.sharepoint.example' }
}

const userName = (db: DemoDatabase, id: Id) => db.users.find((u) => u.id === id)?.name ?? 'Diversified'
const day = (iso: string) => formatDate(iso.slice(0, 10), 'MMM d, yyyy')

/** D365 quote number for a change order, stable per project and CO. */
export function changeOrderQuoteNumber(projectNumber: string, coNumber: string): string {
  const n = coNumber.replace(/\D/g, '').padStart(2, '0').slice(-2)
  return `QUO-${drawingProjectNumber(projectNumber).slice(-6)}-${n}`
}

/** Where a revision's file lives and what it is called, per the DPC standard (docs/sharepoint-folders.md). */
export function sharePointLocation(db: DemoDatabase, doc: ProjectDocument, rev: DocumentRevision): { folder: string; name: string } {
  const project = db.projects.find((p) => p.id === doc.projectId)
  const pn = project?.number ?? 'HOWATLAN-0000000'
  const pname = project?.name ?? 'Project'
  const current = rev.status === 'current'
  switch (doc.type) {
    case 'Change Order': {
      const sub = `${doc.number} ${changeOrderQuoteNumber(pn, doc.number)} ${doc.title}`
      const name = rev.fileName ?? `${doc.number} ${doc.title}${rev.purpose === 'Signed' ? ' - signed' : ''}.pdf`
      return { folder: `${dpcPath('1600')}/${sub}${current || rev.purpose === 'Draft' ? '' : '/Archive'}`, name }
    }
    case 'Drawing Set': {
      if (rev.purpose !== 'IFC') return { folder: current ? dpcPath('4100') : dpcPath('4290'), name: rev.fileName ?? issuedSetFileName(pn, pname, rev.label.split(' ')[0]) }
      const n = Number(rev.label.match(/(\d+)\s*$/)?.[1] ?? 0)
      return { folder: current ? dpcPath('4200') : dpcPath('4290'), name: rev.fileName ?? issuedSetFileName(pn, pname, 'IFC', n > 1 ? n - 1 : undefined) }
    }
    case 'Submittal':
      return { folder: current ? dpcPath('4100') : `${dpcPath('4100')}/Archive`, name: rev.fileName ?? `${drawingProjectNumber(pn)} ${doc.number} ${doc.title} ${rev.label}.pdf` }
    case 'BOM':
      return { folder: current ? dpcPath('1110') : dpcPath('1119'), name: rev.fileName ?? `${projectBlock(db, doc.projectId).client} ${pname} - Integration BOM ${rev.label}.xlsx` }
  }
}

/** Mock of GET .../items/{id}/content: draws the fictional PDF for a revision. Null when the file is not a PDF. */
export function renderRevisionPdf(db: DemoDatabase, doc: ProjectDocument, rev: DocumentRevision): Uint8Array | null {
  const project = projectBlock(db, doc.projectId)
  const all = db.revisions.filter((r) => r.documentId === doc.id).sort((a, b) => a.issuedAt.localeCompare(b.issuedAt))
  const bom = db.documents.find((d) => d.projectId === doc.projectId && d.type === 'BOM')
  const bomLines = db.revisions.find((r) => r.id === bom?.currentRevisionId)?.bomLines ?? []
  const gear = bomLines.map((l) => ({ part: l.partNumber, manufacturer: l.manufacturer, description: l.description }))
  if (rev.fileName && !rev.fileName.toLowerCase().endsWith('.pdf')) return null
  switch (doc.type) {
    case 'Change Order': {
      const pm = db.projects.find((p) => p.id === doc.projectId)?.pmId ?? rev.issuedById
      const signer = db.users.find((u) => db.projectMembers.some((m) => m.projectId === doc.projectId && m.userId === u.id && m.role === 'client'))
      return buildChangeOrderPdf({
        project,
        coNumber: doc.number,
        title: doc.title,
        purpose: rev.purpose,
        value: rev.value ?? 0,
        issuedDate: day((all.find((r) => r.purpose === 'Draft') ?? rev).issuedAt),
        pmName: userName(db, pm),
        quoteNumber: changeOrderQuoteNumber(project.number, doc.number),
        signedDate: rev.purpose === 'Signed' ? day(rev.issuedAt) : undefined,
        signedBy: signer?.name ?? 'Owner representative',
      })
    }
    case 'Drawing Set': {
      const upTo = all.filter((r) => r.issuedAt <= rev.issuedAt)
      return buildDrawingSetPdf({
        project,
        revisionLabel: rev.label,
        purpose: rev.purpose,
        issuedDate: day(rev.issuedAt),
        changeSummary: rev.changeSummary,
        history: upTo.map((r) => ({ label: r.label, date: day(r.issuedAt), summary: r.changeSummary })),
        engineer: userName(db, rev.issuedById),
        rooms: [...new Set(db.locations.filter((l) => l.projectId === doc.projectId).map((l) => l.room))],
        rackItems: gear.slice(0, 10),
      })
    }
    case 'Submittal': {
      const displays = gear.filter((g) => /display|mount|monitor|projector/i.test(g.description))
      return buildSubmittalPdf({
        project,
        number: doc.number,
        title: doc.title,
        revisionLabel: rev.label,
        issuedDate: day(rev.issuedAt),
        changeSummary: rev.changeSummary,
        engineer: userName(db, rev.issuedById),
        reviewed: rev.status !== 'current',
        items: [...displays, ...gear.filter((g) => !displays.includes(g))].slice(0, 2),
        seismic: /seismic/i.test(rev.changeSummary),
      })
    }
    case 'BOM':
      return null
  }
}

function fileFor(db: DemoDatabase, doc: ProjectDocument, rev: DocumentRevision): SharePointDocumentFile {
  const { folder, name } = sharePointLocation(db, doc, rev)
  const project = projectBlock(db, doc.projectId)
  const data = name.toLowerCase().endsWith('.pdf') ? (renderRevisionPdf(db, doc, rev) ?? undefined) : undefined
  return {
    documentId: doc.id,
    revisionId: rev.id,
    name,
    path: `${folder}/${name}`,
    webUrl: `${project.libraryUrl.replace(/\/$/, '')}/${`${folder}/${name}`.split('/').map(encodeURIComponent).join('/')}?web=1`,
    mimeType: data ? 'application/pdf' : XLSX,
    size: data?.length ?? 48_000 + (rev.bomLines?.length ?? 0) * 900,
    version: rev.sharePointVersionId,
    modifiedAt: rev.issuedAt,
    previewable: Boolean(data),
    data,
  }
}

/**
 * The file behind a document revision (the current one when revisionId is left out).
 * Null when the document or revision does not exist.
 */
export async function getDocumentFile(documentId: Id, revisionId?: Id | null): Promise<SharePointDocumentFile | null> {
  await latency()
  const db = read()
  const doc = db.documents.find((d) => d.id === documentId)
  if (!doc) return null
  const rev = db.revisions.find((r) => r.documentId === doc.id && r.id === (revisionId ?? doc.currentRevisionId))
  return rev ? fileFor(db, doc, rev) : null
}

/**
 * Client portal version: current revision of a document shared with the client only,
 * opened through a view only sharing link rather than the internal library URL.
 */
export async function getPortalDocumentFile(documentId: Id): Promise<SharePointDocumentFile | null> {
  await latency()
  const db = read()
  const me = requireCurrentUser()
  const doc = db.documents.find((d) => d.id === documentId)
  if (!doc?.clientVisible) return null
  const project = db.projects.find((p) => p.id === doc.projectId)
  const client = db.projectMembers.some((m) => m.projectId === doc.projectId && m.userId === me.id && m.role === 'client') && project?.clientOrgId === me.orgId
  // Invited contractors see the shared drawing sets only
  const contractor = db.projectMembers.some((m) => m.projectId === doc.projectId && m.userId === me.id && m.role === 'contractor') && doc.type === 'Drawing Set'
  if (!project || !(client || contractor)) return null
  const rev = db.revisions.find((r) => r.id === doc.currentRevisionId)
  if (!rev) return null
  const file = fileFor(db, doc, rev)
  return { ...file, webUrl: `https://diversified.sharepoint.example/:b:/s/${drawingProjectNumber(project.number)}/${doc.sharePointItemId}?e=view` }
}
