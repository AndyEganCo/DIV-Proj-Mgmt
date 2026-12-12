import circleD from '@/assets/circle-d.png'
import type { GeneratedForm } from '@/data/types'
import { buildDocx, type DocxDocument } from './docx'
import { coXlsxBytes, kickoffDocx, rfiDocx, transmittalDocx } from './forms'

/** Circle D bytes for the file headers. Missing in tests or offline: the file just has no image. */
async function logoBytes(): Promise<ArrayBuffer | undefined> {
  try {
    const res = await fetch(circleD)
    return res.ok ? await res.arrayBuffer() : undefined
  } catch {
    return undefined
  }
}

export function docxFor(form: GeneratedForm, logo?: Uint8Array): DocxDocument | null {
  switch (form.kind) {
    case 'rfi':
      return rfiDocx(form, logo)
    case 'transmittal':
      return transmittalDocx(form, logo)
    case 'kickoff':
      return kickoffDocx(form, logo)
    default:
      return null
  }
}

/** The native file for a form: xlsx for a change order, docx for the rest */
export async function nativeFile(form: GeneratedForm): Promise<Blob> {
  const logo = await logoBytes()
  if (form.kind === 'changeOrder')
    return new Blob([(await coXlsxBytes(form, logo)) as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
  const doc = docxFor(form, logo ? new Uint8Array(logo) : undefined)!
  const bytes = buildDocx(doc)
  return new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
}

export function saveBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
