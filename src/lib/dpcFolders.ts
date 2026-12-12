/**
 * The standard DPC project folder tree every Diversified project SharePoint site uses
 * (from the "DPC Folder Structure" standard, rev 2022-04-14). The project's "Project"
 * document library holds the four numbered top folders. PHOTOS and THIRD_PARTY are
 * separate libraries on the same site. See docs/sharepoint-folders.md.
 *
 * Numbering: four digits. The first digit is the area (1 project office, 2 design and
 * install, 3 field engineering and programming, 4 issued docs), the second the group,
 * the third the sub folder. A trailing 9 is always that level's Archive.
 */
export interface DpcFolder {
  /** Folder name exactly as on SharePoint, for example 3200-VIDEO */
  name: string
  /** Plain label for the UI */
  label: string
  /** What goes in it, from the standard */
  use: string
  children?: DpcFolder[]
}

const archive = (n: string): DpcFolder => ({ name: `${n}-Archive`, label: 'Archive', use: 'Superseded files from the parent folder' })

export const DPC_FOLDERS: DpcFolder[] = [
  {
    name: '1000-PROJECT_MANAGE',
    label: 'Project management',
    use: 'Project office: PMs, PCs, purchasing, shipping and receiving',
    children: [
      {
        name: '1100-FINANCE',
        label: 'Finance',
        use: 'All finance documents',
        children: [
          { name: '1110-BOM', label: 'BOM', use: 'Bill of materials for engineers and the client, every sold item including labor', children: [archive('1119')] },
          {
            name: '1120-Procurement',
            label: 'Procurement',
            use: 'POs, RTPs, tracking confirmations, cash flow form, DIV ID requests',
            children: [{ name: '1121-VendorQuotes', label: 'Vendor quotes', use: 'Vendor quotes, one sub folder per vendor' }, archive('1129')],
          },
          { name: '1160-PO_Recvd', label: 'Customer PO', use: 'PO received from the customer', children: [archive('1169')] },
          {
            name: '1170-L-E',
            label: 'Labor and expense',
            use: 'Labor and expense tracking',
            children: [{ name: '1171-SubContractor', label: 'Subcontractors', use: 'Signed SOWs, sub POs and invoices. PMs, PCs and directors only' }, archive('1179')],
          },
          {
            name: '1180-Billing',
            label: 'Billing',
            use: 'Invoice copies and other billing files',
            children: [{ name: '1181-Compliance', label: 'Compliance', use: 'Compliance documents such as prevailing wage' }, archive('1189')],
          },
        ],
      },
      {
        name: '1200-INVENTORY',
        label: 'Inventory',
        use: 'Equipment inventory and location',
        children: [
          { name: '1210-IC_Lists', label: 'IC lists', use: 'Inventory control lists and D365 IR exports', children: [archive('1219')] },
          { name: '1220-PickRequest', label: 'Pick requests', use: 'Copies of pick requests. D365 is the primary record' },
          { name: '1230-RMA', label: 'RMA', use: 'RMA documents' },
          { name: '1240-PackingSlips', label: 'Packing slips', use: 'Packing slips from vendors' },
        ],
      },
      { name: '1300-TRACKING', label: 'Tracking', use: 'Project tracking such as punch lists. Procurement tracking is in 1120' },
      {
        name: '1400-COMMUNICATIONS',
        label: 'Communications',
        use: 'Meeting notes and important email with the client, GC and vendors',
        children: [
          { name: '1410-StatusReports', label: 'Status reports', use: 'Status reports to management and the client' },
          { name: '1420-External', label: 'External', use: 'Important communication with the client, consultants and GC' },
          { name: '1430-Internal', label: 'Internal', use: 'Important internal communication, kickoff, safety' },
          { name: '1440-MeetingNotes', label: 'Meeting notes', use: 'Meeting notes' },
          { name: '1450-RFI', label: 'RFI', use: 'RFIs' },
        ],
      },
      { name: '1500-SCHEDULE', label: 'Schedule', use: 'Project schedule and kickoff and turnover forms', children: [archive('1590')] },
      {
        name: '1600-CHANGE_ORDERS',
        label: 'Change orders',
        use: 'Quotes and COs sent to the customer and signed copies. One sub folder per CO',
        children: [archive('1690')],
      },
    ],
  },
  {
    name: '2000-DESIGN_INSTALL',
    label: 'Design and install',
    use: 'Design engineers, install team and CAD',
    children: [
      {
        name: '2100-DESIGN_DOCS',
        label: 'Design docs',
        use: 'Design documents that are not drawings: drawing index, power and heat loads, cable pull sheet, project manual',
        children: [{ name: '2110-Mfgr', label: 'Manufacturer docs', use: 'Data sheets and manuals, one sub folder per manufacturer' }, archive('2190')],
      },
      {
        name: '2200-DWG',
        label: 'Drawings',
        use: 'DWG, PDF and other drawing files',
        children: [
          { name: '2210-Rcvd', label: 'Received', use: 'Files received from outside, in YYYY-MM-DD sub folders' },
          { name: '2215-Reference', label: 'Reference', use: 'Reference drawings from other projects' },
          {
            name: '2220-InProgress',
            label: 'In progress',
            use: 'All current DWG sheets',
            children: [
              { name: '2221-CurrBkgnds', label: 'Backgrounds', use: 'Architectural backgrounds, xrefs and title blocks' },
              { name: '2222-NewBlocks', label: 'New blocks', use: 'Blocks created for this project' },
              { name: '2223-CableFab', label: 'Cable fab', use: 'Cable fab drawings, 11x17' },
              { name: '2224-ProjTemplates', label: 'Templates', use: 'DWG templates renamed for the project' },
              archive('2229'),
            ],
          },
          {
            name: '2230-CADInfo',
            label: 'CAD requests',
            use: 'CAD request forms and Bluebeam markups for CAD',
            children: [
              { name: '2231-ToBeReviewed', label: 'To be reviewed', use: 'PDFs from CAD for engineering review' },
              { name: '2232-ToBeRevised', label: 'To be revised', use: 'Marked up PDFs for CAD to revise' },
              archive('2239'),
            ],
          },
          {
            name: '2240-Review',
            label: 'Review',
            use: 'PDFs for general use and the drawing review workflow',
            children: [
              { name: '2241-ToBeReviewed', label: 'To be reviewed', use: 'Current set waiting on the lead engineer' },
              { name: '2242-Reviewed', label: 'Reviewed', use: 'Reviewed sets' },
              archive('2249'),
            ],
          },
          { name: '2250-FieldRedlines', label: 'Field redlines', use: 'Scanned or marked up PDFs from the field' },
        ],
      },
      {
        name: '2300-INSTALL',
        label: 'Install',
        use: 'Files for the install supervisor',
        children: [
          { name: '2310-Wirelist', label: 'Wirelist', use: 'Drawings to wirelist, the wirelist and length calcs', children: [archive('2319')] },
          { name: '2320-WorkOrders', label: 'Work orders', use: 'Cable fab work orders and wirelist reports', children: [archive('2329')] },
          { name: '2330-Parts_Materials', label: 'Parts and materials', use: 'Parts and materials requisitions and quotes', children: [archive('2339')] },
          { name: '2340-PunchList', label: 'Punch list', use: 'Install punch list' },
        ],
      },
    ],
  },
  {
    name: '3000-FE_PROG',
    label: 'Field engineering and programming',
    use: 'Field engineers and programmers. Commissioning checklist lives at this level',
    children: [
      { name: '3100-AUDIO', label: 'Audio', use: 'Audio config and DSP programming', children: [archive('3190')] },
      { name: '3200-VIDEO', label: 'Video', use: 'Video config and programming', children: [archive('3290')] },
      {
        name: '3300-CONTROL',
        label: 'Control',
        use: 'Control system config and programming',
        children: [{ name: '3310-ScreenShots', label: 'Screenshots', use: 'Pictures of the GUI on touch panels' }, archive('3390')],
      },
      { name: '3400-NETWORK', label: 'Network', use: 'Switch configs and IP spreadsheets', children: [archive('3490')] },
      { name: '3500-LIGHTING', label: 'Lighting', use: 'Lighting console files', children: [archive('3590')] },
      { name: '3600-PULSE', label: 'Pulse', use: 'Pulse remote control software', children: [archive('3690')] },
      { name: '3700-LICENSES', label: 'Licenses', use: 'License files, one sub folder per manufacturer', children: [archive('3790')] },
    ],
  },
  {
    name: '4000-ISSUED_DOCS',
    label: 'Issued docs',
    use: 'Everything issued outside engineering: review sets, IFC, GUI, programming, As Builts',
    children: [
      { name: '4100-PROJECT_SUBMITTALS', label: 'Submittals', use: 'Files submitted for review, for example DI and DD drawing sets' },
      {
        name: '4200-IFC',
        label: 'IFC',
        use: 'Only the current complete IFC set. Older issues go to 4290-Archive',
        children: [{ name: '4210-PIC', label: 'Post issue changes', use: 'PDFs of only the drawings changed after IFC' }, archive('4290')],
      },
      {
        name: '4300-FINAL_DOCS',
        label: 'Final docs',
        use: 'Everything handed to the client and service',
        children: [
          { name: '4310-Drawings', label: 'As Built drawings', use: 'As Built set as one multi page PDF' },
          { name: '4320-DesignDocs', label: 'As Built design docs', use: 'Client BOM, IP spreadsheets and other As Built docs' },
          { name: '4330-DeviceConfigs', label: 'Device configs', use: 'Final device config files, one sub folder per vendor' },
          { name: '4340-ProjectCloseOut_Docs', label: 'Closeout', use: 'Closeout checklist, QC checklist, certificate of completion, warranty activation notice' },
        ],
      },
    ],
  },
]

/** Separate document libraries on the project site, next to the Project library. */
export const DPC_LIBRARIES = {
  project: 'Project',
  photos: 'PHOTOS',
  thirdParty: 'THIRD_PARTY',
} as const

function walk(folders: DpcFolder[], parents: string[], out: Map<string, string[]>) {
  for (const f of folders) {
    const path = [...parents, f.name]
    out.set(f.name.split('-')[0], path)
    if (f.children) walk(f.children, path, out)
  }
}
const PATHS = new Map<string, string[]>()
walk(DPC_FOLDERS, [], PATHS)

/** Every folder, flattened, with its full path. */
export function allDpcFolders(): { folder: DpcFolder; path: string }[] {
  const out: { folder: DpcFolder; path: string }[] = []
  const go = (list: DpcFolder[], parents: string[]) =>
    list.forEach((f) => {
      out.push({ folder: f, path: [...parents, f.name].join('/') })
      if (f.children) go(f.children, [...parents, f.name])
    })
  go(DPC_FOLDERS, [])
  return out
}

/** Find a folder by its number or full name, for example "3200" or "3200-VIDEO". */
export function findDpcFolder(codeOrName: string): DpcFolder | null {
  const path = PATHS.get(codeOrName.split('-')[0])
  if (!path) return null
  const name = path[path.length - 1]
  return allDpcFolders().find((f) => f.folder.name === name)?.folder ?? null
}

/** Full path inside the Project library, for example "3000-FE_PROG/3200-VIDEO". Throws on an unknown folder. */
export function dpcPath(codeOrName: string): string {
  const path = PATHS.get(codeOrName.split('-')[0])
  if (!path) throw new Error(`Unknown DPC folder ${codeOrName}`)
  return path.join('/')
}

/** Web URL of a folder, given the project's site library URL (Project.sharePointUrl). */
export function dpcFolderUrl(libraryUrl: string, codeOrName: string, ...sub: string[]): string {
  return [libraryUrl.replace(/\/$/, ''), ...dpcPath(codeOrName).split('/'), ...sub].map((s, i) => (i === 0 ? s : encodeURIComponent(s))).join('/')
}

/**
 * The 7 digit project number used in drawing and issued doc file names.
 * "HOWATLAN-0001234" becomes "0001234".
 */
export function drawingProjectNumber(projectNumber: string): string {
  const digits = projectNumber.replace(/\D/g, '')
  return digits.padStart(7, '0').slice(-7)
}

/** Short project name for file names: the first two words of the project name. */
export function shortProjectName(name: string): string {
  return name.split(/\s+/).slice(0, 2).join(' ')
}

/**
 * Issued drawing set file names from the standard:
 * IFC "0001234 CBS Nashville IFC.pdf", re-issued "... IFC-01.pdf",
 * changed sheets only "... PIC-01.pdf", review sets "... DI.pdf".
 */
export function issuedSetFileName(projectNumber: string, projectName: string, release: string, n?: number): string {
  const suffix = n ? `${release}-${String(n).padStart(2, '0')}` : release
  return `${drawingProjectNumber(projectNumber)} ${shortProjectName(projectName)} ${suffix}.pdf`
}

/** Field redline file name: "0001234-RedLines-2026-12-12.pdf". */
export function redlineFileName(projectNumber: string, date: string): string {
  return `${drawingProjectNumber(projectNumber)}-RedLines-${date}.pdf`
}
