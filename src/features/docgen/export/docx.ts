import { strToU8, zipSync } from 'fflate'

/*
  A small Word (.docx) writer: paragraphs and tables, a header with the Circle
  D and the "diversified" wordmark, and a footer with page numbers. Enough to
  reproduce Div's forms (RFI, transmittal, kickoff) without a heavy library.
  Hex values here are Word colors, not UI tokens: navy #141A55 is the brand
  navy, gray #7B7B7B is the section band the real RFI form uses.
*/

export interface DocxRun {
  text: string
  bold?: boolean
  italic?: boolean
  /** Points */
  size?: number
  color?: string
}

export interface DocxParagraph {
  type: 'p'
  runs: DocxRun[]
  align?: 'left' | 'center' | 'right'
  /** Points after the paragraph */
  after?: number
}

export interface DocxCell {
  paras: DocxParagraph[]
  /** Fill color, for example 7B7B7B */
  shade?: string
  span?: number
  vAlign?: 'top' | 'center'
}

export interface DocxTable {
  type: 'table'
  /** Column widths in twentieths of a point (1440 per inch) */
  widths: number[]
  rows: DocxCell[][]
  borders?: boolean
}

export type DocxBlock = DocxParagraph | DocxTable

export interface DocxDocument {
  blocks: DocxBlock[]
  /** PNG bytes of the Circle D for the header */
  logo?: Uint8Array
  /** Text right of the logo, for example "REQUEST FOR INFORMATION (RFI)" */
  headerTitle?: string
  footerText?: string
  landscape?: boolean
}

export const NAVY = '141A55'
export const BAND = '7B7B7B'

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Text helpers */
export const p = (text: string, opts: Omit<DocxRun, 'text'> & Pick<DocxParagraph, 'align' | 'after'> = {}): DocxParagraph => {
  const { align, after, ...run } = opts
  return { type: 'p', runs: [{ text, ...run }], align, after }
}
export const cell = (text: string | DocxParagraph[], opts: Omit<DocxCell, 'paras'> & Omit<DocxRun, 'text'> = {}): DocxCell => {
  const { shade, span, vAlign, ...run } = opts
  const paras = typeof text === 'string' ? text.split('\n').map((line) => p(line, { ...run, after: 0 })) : text
  return { paras, shade, span, vAlign }
}
/** Label in bold then the value, in one cell, as on the RFI form ("RFI #: 05") */
export const labelCell = (label: string, value: string, opts: Omit<DocxCell, 'paras'> = {}): DocxCell => ({
  paras: [{ type: 'p', runs: [{ text: `${label} `, bold: true }, { text: value }], after: 0 }],
  ...opts,
})
/** Gray band with white bold text across the table, as the RFI form's section rows */
export const bandCell = (text: string, span: number): DocxCell => ({ paras: [p(text, { bold: true, color: 'FFFFFF', align: 'center', after: 0 })], shade: BAND, span })

function runXml(r: DocxRun) {
  const props = [
    r.bold ? '<w:b/>' : '',
    r.italic ? '<w:i/>' : '',
    r.color ? `<w:color w:val="${r.color}"/>` : '',
    r.size ? `<w:sz w:val="${Math.round(r.size * 2)}"/><w:szCs w:val="${Math.round(r.size * 2)}"/>` : '',
  ].join('')
  // Keep line breaks inside one run as Word breaks
  const parts = r.text.split('\n').map((t) => `<w:t xml:space="preserve">${esc(t)}</w:t>`)
  return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}${parts.join('<w:br/>')}</w:r>`
}

function paraXml(para: DocxParagraph) {
  const ppr = [para.align ? `<w:jc w:val="${para.align}"/>` : '', `<w:spacing w:after="${Math.round((para.after ?? 6) * 20)}"/>`].join('')
  return `<w:p><w:pPr>${ppr}</w:pPr>${para.runs.map(runXml).join('')}</w:p>`
}

function tableXml(t: DocxTable) {
  const total = t.widths.reduce((a, b) => a + b, 0)
  const border = t.borders === false ? 'nil' : 'single'
  const borders = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="${border}" w:sz="4" w:space="0" w:color="000000"/>`).join('')
  const grid = t.widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')
  const rows = t.rows
    .map((row) => {
      let col = 0
      const cells = row
        .map((c) => {
          const span = c.span ?? 1
          const w = t.widths.slice(col, col + span).reduce((a, b) => a + b, 0)
          col += span
          const tcPr = [
            `<w:tcW w:w="${w}" w:type="dxa"/>`,
            span > 1 ? `<w:gridSpan w:val="${span}"/>` : '',
            c.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${c.shade}"/>` : '',
            c.vAlign ? `<w:vAlign w:val="${c.vAlign}"/>` : '',
          ].join('')
          const body = c.paras.length ? c.paras.map(paraXml).join('') : '<w:p/>'
          return `<w:tc><w:tcPr>${tcPr}</w:tcPr>${body}</w:tc>`
        })
        .join('')
      return `<w:tr><w:trPr><w:cantSplit/></w:trPr>${cells}</w:tr>`
    })
    .join('')
  return `<w:tbl><w:tblPr><w:tblW w:w="${total}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>`
}

const NS =
  'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"'

function logoXml(sizeIn: number) {
  const emu = Math.round(sizeIn * 914400)
  return `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${emu}" cy="${emu}"/><wp:docPr id="1" name="Diversified"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="circle-d.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu}" cy="${emu}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`
}

function headerXml(doc: DocxDocument) {
  const mark = doc.logo ? logoXml(0.42) : ''
  const word = `<w:r><w:t xml:space="preserve"> </w:t></w:r>${runXml({ text: 'diversified', bold: true, size: 20, color: NAVY })}`
  const title = doc.headerTitle ? `<w:r><w:tab/></w:r>${runXml({ text: doc.headerTitle, bold: true, size: 14, color: NAVY })}` : ''
  const right = doc.landscape ? 14400 : 10800
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:hdr ${NS}><w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="${right}"/></w:tabs><w:spacing w:after="120"/></w:pPr>${mark}${word}${title}</w:p></w:hdr>`
}

function footerXml(doc: DocxDocument) {
  const text = doc.footerText ? runXml({ text: `${doc.footerText}    `, size: 8, color: '666666' }) : ''
  const page = `<w:r><w:rPr><w:sz w:val="16"/><w:color w:val="666666"/></w:rPr><w:t xml:space="preserve">Page </w:t></w:r><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r>`
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr ${NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${text}${page}</w:p></w:ftr>`
}

/** The document.xml body, exposed for tests */
export function documentXml(doc: DocxDocument) {
  const body = doc.blocks.map((b) => (b.type === 'p' ? paraXml(b) : tableXml(b) + '<w:p><w:pPr><w:spacing w:after="0"/></w:pPr></w:p>')).join('')
  const [w, h] = doc.landscape ? [15840, 12240] : [12240, 15840]
  const sect = `<w:sectPr><w:headerReference w:type="default" r:id="rIdHeader"/><w:footerReference w:type="default" r:id="rIdFooter"/><w:pgSz w:w="${w}" w:h="${h}"${doc.landscape ? ' w:orient="landscape"' : ''}/><w:pgMar w:top="1008" w:right="720" w:bottom="864" w:left="720" w:header="432" w:footer="432" w:gutter="0"/></w:sectPr>`
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${NS}><w:body>${body}${sect}</w:body></w:document>`
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri" w:eastAsia="Calibri"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="252" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style></w:styles>`

/** Build the .docx file bytes */
export function buildDocx(doc: DocxDocument): Uint8Array {
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
    ),
    'docProps/core.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>Diversified Project Hub</dc:creator></cp:coreProperties>`,
    ),
    'word/document.xml': strToU8(documentXml(doc)),
    'word/styles.xml': strToU8(STYLES),
    'word/header1.xml': strToU8(headerXml(doc)),
    'word/footer1.xml': strToU8(footerXml(doc)),
    'word/_rels/document.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdHeader" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rIdFooter" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>`,
    ),
  }
  if (doc.logo) {
    files['word/media/circle-d.png'] = doc.logo
    files['word/_rels/header1.xml.rels'] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/circle-d.png"/></Relationships>`,
    )
  }
  return zipSync(files)
}
