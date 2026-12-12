import type { GeneratedDocKind } from '@/data/types'

/**
 * "How we do it" for each Div document: the steps PMs follow today, taken from
 * real project folders (numbering, folder, naming, who signs). Shown next to
 * the editor and on the generate page.
 */
export interface DocGuide {
  when: string
  steps: string[]
  fileAs: string
  /** What the app fills for you, so nobody types it twice */
  filledFrom: string[]
}

export const DOC_GUIDES: Record<GeneratedDocKind, DocGuide> = {
  changeOrder: {
    when: 'Any change to sold scope or price: an RFI answer that changes equipment, a client request, or a told vs sold gap.',
    steps: [
      'Start from the source. Most COs follow an RFI response, so name the RFI in the title, for example "Rack power distribution revisions per RFI-05".',
      'Keep one topic per CO. If a later CO covers the same gear, merge it into the open one and archive the other.',
      'Credit the sold line with a negative quantity, then add the replacement line. Put the room or rack in parentheses in the description.',
      'Enter cost and margin. Price is cost / (1 - margin). The template default margin is 20%.',
      'Add labor lines if the change needs engineering, PM or install hours.',
      'Write the narrative: what changes, why, and the RFI and date it answers. Note items accepted at no cost that are not on the CO.',
      'Run the CO checklist: total formula, tax, labor, restock fees, Experlogix lines, spellcheck.',
      'Margin under 20% or Bill complete over $25,000 needs approval before it goes out.',
      'Send the PDF to the client or GC for signature and log it on the cost change tracker.',
    ],
    fileAs: '1000-PROJECT_MANAGE/1600-CHANGE_ORDERS/CO-NN - title/, the xlsx and the PDF. Vendor quotes go in a Vendor Quotes sub folder. Superseded versions keep their date stamp and move to 1690-Archive.',
    filledFrom: ['Client, attention and address', 'Project name and D365 number', 'PM, account manager and writer', 'Base contract and prior CO values', 'Completion date', 'Lines from the source CO or issue'],
  },
  rfi: {
    when: 'The documents are unclear, wrong or missing something, and the answer changes what we build or buy.',
    steps: [
      'One topic per RFI, numbered in order: RFI-01, RFI-02. The GC gives it its own number (for example RFI0209). Keep both on the tracker.',
      'Address it to the GC and the consultant. Needed by is usually four business days out.',
      'Open with who it is for and the spec section, for example "Section 274116 Audio Video Systems, Equipment List".',
      'Number each question. For each: what the documents say (sheet and item), what is wrong, and what we propose with model numbers and quantities.',
      'Close with "For each item above, please confirm the proposed change or advise."',
      'Log it on the RFI tracker and follow up once it is past needed by.',
      'Save the answer in the same folder as "(Response) ...". If it changes cost, start a change order from it.',
    ],
    fileAs: '1000-PROJECT_MANAGE/1400-COMMUNICATIONS/1450-RFI/RFI-NN title/, the docx and the PDF.',
    filledFrom: ['Project name and D365 number', 'GC and consultant contact', 'Date and needed by', 'Your name', 'The question from the source issue and its location'],
  },
  transmittal: {
    when: 'Any submittal or drawing set sent to the GC, consultant or client for review.',
    steps: [
      'Use the submittal number from the GC register (spec section based, for example 274116-1.8F).',
      'Pick what you are sending (product data, shop drawings) and what for (review and approval, information, record).',
      'List every item with its revision. A resubmittal says what changed in the remarks.',
      'Set the due date. Two weeks is typical for review.',
      'Track the reviewer stamp: Approved, Approved as noted, or Revise and resubmit.',
    ],
    fileAs: '4000-ISSUED_DOCS/4100-PROJECT_SUBMITTALS/, next to the set it covers. Earlier sets move to Archive.',
    filledFrom: ['Project and GC', 'Documents and revisions from the register', 'Distribution and note from the transmittal record', 'Your name and today'],
  },
  kickoff: {
    when: 'At implementation kickoff, before equipment is released to purchasing and fab is scheduled.',
    steps: [
      'Fill it with engineering, purchasing and the fab manager in the room.',
      'Book the shop early: a standard workplace build needs 2 weeks notice, a larger build 4 weeks.',
      'Answer every yes or no question. Link the kitting requirements and the programming SOW where they apply.',
      'Enter hours for fab, control, DSP, shop testing and field commissioning from the BOM labor lines.',
      'Save it in the DPC and update the modified date every time it changes.',
    ],
    fileAs: '1000-PROJECT_MANAGE/1500-SCHEDULE/.',
    filledFrom: ['Customer, project, number and value', 'Sales exec, PM, coordinator, engineer', 'Drawing and BOM release dates from the register', 'Install and turnover dates'],
  },
}
