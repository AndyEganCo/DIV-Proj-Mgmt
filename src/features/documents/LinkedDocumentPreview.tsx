import { DocumentPreviewPanel } from '@/components/document-preview'
import { useDocumentFile } from './hooks'

/**
 * Preview of a document revision another record points at, for example the drawing an
 * RFI asks about or the package a submittal sent. Renders nothing without a document.
 */
export function LinkedDocumentPreview({ documentId, revisionId, title }: { documentId: string | null | undefined; revisionId?: string | null; title: string }) {
  const file = useDocumentFile(documentId ?? undefined, revisionId)
  if (!documentId) return null
  return <DocumentPreviewPanel file={file.data} isLoading={file.isLoading} title={title} className="rounded-xl" />
}
