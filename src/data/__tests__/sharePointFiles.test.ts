import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { getDocument as openPdf, GlobalWorkerOptions } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { getDocumentFile, getPortalDocumentFile, signInAs } from '../api'
import { changeOrderLines } from '../api/samplePdfs'
import { read, resetDemo } from '../store'
import { PdfDocument, textWidth, wrapText } from '@/lib/pdf/writer'

// pdf.js runs its worker in process under Node; point it at the worker module on disk
GlobalWorkerOptions.workerSrc = pathToFileURL(path.resolve(process.cwd(), 'node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs')).href

async function pdfText(data: Uint8Array) {
  const task = openPdf({ data: data.slice(), standardFontDataUrl: path.resolve(process.cwd(), 'node_modules/pdfjs-dist/standard_fonts') + '/' })
  const pdf = await task.promise
  const pages: string[] = []
  for (let i = 1; i <= pdf.numPages; i++) {
    const content = await (await pdf.getPage(i)).getTextContent()
    pages.push(content.items.map((it) => ('str' in it ? it.str : '')).join(' '))
  }
  await task.destroy()
  return pages
}

describe('pdf writer', () => {
  it('measures and wraps Helvetica text', () => {
    expect(textWidth('0000', 10)).toBeCloseTo(22.24)
    expect(textWidth('W', 10, 'bold')).toBeCloseTo(9.44)
    expect(wrapText('one two three four five six', 10, 40)).toEqual(['one two', 'three', 'four five', 'six'])
  })

  it('writes a PDF that pdf.js opens, with escaped text and a correct xref', async () => {
    const doc = new PdfDocument()
    doc.addPage().text(40, 40, 'Rack (A) \\ 42 RU, café')
    doc.addPage().rect(10, 10, 50, 50, { fill: [0, 0, 1] })
    const bytes = doc.toBytes({ title: 'Test' })
    const text = new TextDecoder().decode(bytes)
    expect(text.startsWith('%PDF-1.4')).toBe(true)
    const xref = Number(text.match(/startxref\n(\d+)/)![1])
    expect(text.slice(xref, xref + 4)).toBe('xref')
    const pages = await pdfText(bytes)
    expect(pages).toHaveLength(2)
    expect(pages[0]).toContain('Rack (A) \\ 42 RU, caf?')
  })
})

describe('changeOrderLines', () => {
  it('splits a value into lines that add up to it', () => {
    for (const v of [1000, 13500, 19999]) expect(changeOrderLines('Add confidence monitor', v).reduce((s, l) => s + l.amount, 0)).toBe(v)
  })
})

describe('getDocumentFile', () => {
  beforeEach(async () => {
    resetDemo()
    await signInAs('u-marcus-bell')
  })

  it('returns the signed CO as a PDF in its DPC change order folder, with the value from the revision', async () => {
    const doc = read().documents.find((d) => d.type === 'Change Order' && d.currentRevisionId?.endsWith('-s'))!
    const rev = read().revisions.find((r) => r.id === doc.currentRevisionId)!
    const file = (await getDocumentFile(doc.id))!
    expect(file).toMatchObject({ previewable: true, mimeType: 'application/pdf', revisionId: rev.id, version: '2.0' })
    expect(file.name).toBe(`${doc.number} ${doc.title} - signed.pdf`)
    expect(file.path).toMatch(/^1000-PROJECT_MANAGE\/1600-CHANGE_ORDERS\/CO-00\d QUO-\d{6}-\d{2} /)
    expect(file.webUrl).toContain('/1600-CHANGE_ORDERS/')
    const [page] = await pdfText(file.data!)
    expect(page).toContain(doc.number)
    expect(page).toContain('SIGNED')
    expect(page).toContain(`$${rev.value!.toLocaleString('en-US')}.00`)
  })

  it('draws an older revision when asked, and files superseded IFC sets in the archive', async () => {
    const doc = read().documents.find((d) => d.type === 'Drawing Set')!
    const file = (await getDocumentFile(doc.id, `${doc.id}-1`))!
    expect(file.path).toMatch(/^4000-ISSUED_DOCS\/4200-IFC\/4290-Archive\/\d{7} .+ IFC\.pdf$/)
    const pages = await pdfText(file.data!)
    expect(pages).toHaveLength(4)
    expect(pages[0]).toContain('IFC Rev 1')
    expect(pages[0]).not.toContain('IFC Rev 2')
    const current = (await getDocumentFile(doc.id))!
    expect(current.path).toMatch(/^4000-ISSUED_DOCS\/4200-IFC\/\d{7} .+ IFC-01\.pdf$/)
  })

  it('adds the seismic page only to the resubmittal', async () => {
    const doc = read().documents.find((d) => d.type === 'Submittal')!
    const rev0 = await pdfText((await getDocumentFile(doc.id, `${doc.id}-0`))!.data!)
    const rev1 = await pdfText((await getDocumentFile(doc.id))!.data!)
    expect(rev0[0]).toContain('Revise and resubmit')
    expect(rev1.length).toBe(rev0.length + 1)
    expect(rev1.at(-1)).toContain('Seismic mount calculations')
  })

  it('has no preview for a BOM, which is an Excel workbook', async () => {
    const doc = read().documents.find((d) => d.type === 'BOM')!
    const file = (await getDocumentFile(doc.id))!
    expect(file).toMatchObject({ previewable: false, data: undefined })
    expect(file.name).toMatch(/Integration BOM Rev C\.xlsx$/)
    expect(file.path.startsWith('1000-PROJECT_MANAGE/1100-FINANCE/1110-BOM/')).toBe(true)
  })

  it('returns null for an unknown document or revision', async () => {
    expect(await getDocumentFile('nope')).toBeNull()
    const doc = read().documents[0]
    expect(await getDocumentFile(doc.id, 'nope')).toBeNull()
  })
})

describe('getPortalDocumentFile', () => {
  beforeEach(() => resetDemo())

  it('gives a client the current shared file through a view link, and nothing else', async () => {
    await signInAs('u-renee-ellison')
    const db = read()
    const shared = db.documents.find((d) => d.clientVisible)!
    const hidden = db.documents.find((d) => d.projectId === shared.projectId && !d.clientVisible)!
    const file = (await getPortalDocumentFile(shared.id))!
    expect(file.revisionId).toBe(shared.currentRevisionId)
    expect(file.webUrl).toMatch(/\?e=view$/)
    expect(await getPortalDocumentFile(hidden.id)).toBeNull()
  })
})
