import { readFileSync } from 'node:fs'

/** The sample tracker workbook shipped in public/samples, as bytes. */
export function sampleTracker(): Uint8Array<ArrayBuffer> {
  return new Uint8Array(readFileSync('public/samples/project-issues-tracker-sample.xlsx'))
}
