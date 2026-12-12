/**
 * Shared PDF previews for SharePoint files. Use on any screen that points at a file:
 *
 *   <DocumentThumbnail file={file} onOpen={() => setOpen(true)} />   list rows
 *   <DocumentPreviewSheet file={file} open={open} onOpenChange={setOpen} />
 *   <DocumentPreviewPanel file={file} isLoading={isLoading} />       detail pages
 *
 * `file` is a SharePointDocumentFile from getDocumentFile (data/api/sharePointFiles.ts) or any
 * PreviewFile with a URL. undefined means loading, null means no file.
 */
export { DocumentPreviewPanel, DocumentPreviewSheet, DocumentThumbnail, FileActions, PdfViewer, type PreviewFile } from './DocumentPreview'
