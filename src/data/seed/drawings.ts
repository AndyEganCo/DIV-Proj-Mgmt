import type { DemoDatabase, DesignAnswer, DesignCategory, DesignDefault, DesignListKind, DrawingItem, DrawingPhase, ProjectStage } from '../types'
import { DRAWING_PHASES } from '../types'

/**
 * Company default drawing checklist and "Did you think about?" prompts.
 * Drawn from the HOW Project Manual (CD and FP, DI and IFC checklists) plus
 * the things DEs forget most. Admins edit these on the Admin page.
 * Fixed values only, no random calls.
 */

type Row = [category: string, text: string, hint?: string]

const CHECK_CATEGORIES = ['General', 'Cable diagrams', 'Floor plans', 'Procurement']
const PROMPT_CATEGORIES = ['Power', 'Rack room', 'FOH and control', 'Video', 'Audio', 'Network and IT', 'Lighting', 'Structure and pathways', 'Furniture and millwork']

export const DEFAULT_CHECKS: Record<DrawingPhase, Row[]> = {
  received: [
    ['General', 'Turnover meeting held with sales and PM'],
    ['General', 'Functional narrative received'],
    ['General', 'Signed BOM or system detail received', 'Compare against the contract before drawing (told vs sold)'],
    ['Floor plans', 'Architectural CAD backgrounds and floor plan markup received'],
    ['General', 'Site photos received', 'If the site exists'],
    ['General', 'Change orders to date reviewed'],
    ['General', 'Speaker model, router table and console input list received', 'As scope requires'],
  ],
  in_progress: [
    ['Cable diagrams', 'Title block: project ID, client, site address, scope title'],
    ['Cable diagrams', 'Table of contents and information sheet (TA00-201)'],
    ['Cable diagrams', 'Rack elevations, with power rail elevations for amp racks'],
    ['Cable diagrams', 'Panel and patchbay elevations'],
    ['Cable diagrams', 'Conceptual block diagrams, including loose inventory'],
    ['Cable diagrams', 'Video, audio, loudspeaker and intercom diagrams for all components'],
    ['Cable diagrams', 'Production network and fiber diagrams'],
    ['Cable diagrams', 'Cable labels follow HOW syntax', 'LAN-11001: first digit is the TA number, then four for the cable'],
    ['Floor plans', 'Main floor plan and RCP, electrical for AVL'],
    ['Floor plans', 'Structural and dimension RCP for loudspeakers, LED wall and projection'],
    ['Floor plans', 'FOH, control room and equipment room plans and elevations'],
    ['Floor plans', 'Standard rigging details (TA00-A133) and conduit riser'],
    ['Floor plans', 'BTU calcs for equipment rooms'],
  ],
  cad_review: [
    ['Cable diagrams', 'All sheet jump tags verified'],
    ['Cable diagrams', 'Model numbers match the BOM'],
    ['Cable diagrams', 'Mnemonics follow the HOW dictionary'],
    ['Floor plans', 'Device tags match the cable diagrams'],
    ['General', 'Spelling, title block dates and revision table checked'],
    ['General', 'Layers and xrefs clean, no placeholder text'],
  ],
  review: [
    ['General', 'Internal review with the lead engineer'],
    ['General', 'Sales sign off on design intent'],
    ['General', 'Client and architect sign off on the DI floor plan set'],
    ['General', 'Review comments logged and answered'],
    ['General', 'BOM reconciliation change order drafted'],
  ],
  ifc: [
    ['General', 'Internal and client review notes incorporated'],
    ['General', 'Change orders since DI incorporated'],
    ['Cable diagrams', 'Rack power calculations for each rack', 'A gut check. See the lead engineer with questions'],
    ['Cable diagrams', 'Wire labels and wire pull list'],
    ['Cable diagrams', 'Detailed pinouts (tally, GPI)'],
    ['Cable diagrams', 'Network schedule'],
    ['Cable diagrams', 'Cable pull sheet'],
    ['Floor plans', 'HVAC overlay checked for conflicts with AVL devices'],
    ['Floor plans', 'Loudspeaker plot with XYZ, site and azimuth from the latest model'],
    ['Procurement', 'Rack panels quoted and ordered'],
    ['Procurement', 'Custom fiber quoted and ordered'],
    ['General', 'IFC set issued and transmitted to the GC and EC'],
  ],
  as_built: [
    ['General', 'Field redlines incorporated'],
    ['General', 'Rev clouds and deltas removed'],
    ['Cable diagrams', 'Cable numbers verified against installed labels'],
    ['General', 'As Built set issued to the client and filed in 4000-ISSUED_DOCS'],
  ],
}

export const DEFAULT_PROMPTS: Row[] = [
  ['Power', 'Courtesy power at each rack', 'A duplex on the rack face or rear for laptops and tools'],
  ['Power', 'Courtesy power at FOH and production tables'],
  ['Power', 'Rack power requirements sent to the EC', 'Dedicated 20A circuits, isolated ground, count per rack'],
  ['Power', 'UPS for network, control and DSP'],
  ['Power', 'Power sequencing for amplifiers'],
  ['Power', 'Emergency power for life safety paging'],
  ['Rack room', 'Shelf or pull out for the engineering laptop in the rack room'],
  ['Rack room', 'Rack room cooling, BTU load sent to the mechanical engineer'],
  ['Rack room', 'Service clearance front and rear of racks', '36 in is the usual minimum'],
  ['Rack room', 'Spare rack space for growth', 'About 20 percent'],
  ['Rack room', 'Rack grounding and bonding to building ground'],
  ['Rack room', 'Monitor and KVM for the engineering PC'],
  ['FOH and control', 'Sight lines from FOH to stage and screens'],
  ['FOH and control', 'Task lighting at FOH and control desks'],
  ['FOH and control', 'Cable path between FOH and stage', 'Floor boxes, trough or conduit size'],
  ['FOH and control', 'Talkback and program feed at FOH'],
  ['Video', 'Blocking in walls at every display'],
  ['Video', 'Confidence monitors for the stage'],
  ['Video', 'Camera positions with power, network and SDI'],
  ['Audio', 'Assisted listening system and signage (ADA)'],
  ['Audio', 'Wireless frequency coordination and antenna placement'],
  ['Audio', 'Stage boxes or floor pockets at each performance area'],
  ['Network and IT', 'AV VLAN and IP schedule agreed with client IT'],
  ['Network and IT', 'Internet drop for remote support'],
  ['Network and IT', 'Wi-Fi coverage for control tablets'],
  ['Lighting', 'DMX and power at each lighting position'],
  ['Lighting', 'House light control tie in'],
  ['Structure and pathways', 'Rigging points engineered for loudspeaker and LED loads'],
  ['Structure and pathways', 'Conduit fill and pull boxes on long runs'],
  ['Structure and pathways', 'Ceiling access for projectors and speakers'],
  ['Furniture and millwork', 'Ventilation in millwork that holds equipment'],
  ['Furniture and millwork', 'Lectern with mic, power and inputs'],
]

const catId = (kind: DesignListKind, name: string) => `dc-${kind}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`

export function buildDesignDefaults(): { categories: DesignCategory[]; defaults: DesignDefault[] } {
  const categories: DesignCategory[] = [
    ...CHECK_CATEGORIES.map((name, order) => ({ id: catId('check', name), kind: 'check' as const, name, order })),
    ...PROMPT_CATEGORIES.map((name, order) => ({ id: catId('prompt', name), kind: 'prompt' as const, name, order })),
  ]
  const defaults: DesignDefault[] = []
  DRAWING_PHASES.forEach((phase) =>
    DEFAULT_CHECKS[phase].forEach(([cat, text, hint = ''], i) =>
      defaults.push({ id: `dd-check-${phase}-${i + 1}`, kind: 'check', categoryId: catId('check', cat), phase, text, hint, order: defaults.length, hidden: false }),
    ),
  )
  DEFAULT_PROMPTS.forEach(([cat, text, hint = ''], i) =>
    defaults.push({ id: `dd-prompt-${i + 1}`, kind: 'prompt', categoryId: catId('prompt', cat), phase: null, text, hint, order: i, hidden: false }),
  )
  return { categories, defaults }
}

/** Where each project's drawings are, from its stage */
const PHASE_FOR_STAGE: Record<ProjectStage, DrawingPhase> = {
  handoff: 'received',
  engineering: 'cad_review',
  procurement: 'ifc',
  install: 'ifc',
  commissioning: 'ifc',
  closeout: 'as_built',
}

/** Prompts answered "no" on purpose, so the demo shows notes and the raise an RFI step */
const SEEDED_NOS: Record<string, { prompt: number; note: string }[]> = {
  'P-1063': [
    { prompt: 7, note: 'Rack room is tight. No room for a shelf unless we lose a rack. Ask the client about a wall shelf by the door.' },
    { prompt: 3, note: 'EC has one 20A circuit per rack. Amp rack needs two. Need an RFI to the EC.' },
  ],
  'P-1042': [{ prompt: 24, note: 'Client IT will not allow an outside drop. Remote support goes over their VPN.' }],
}

/**
 * Copies the defaults to every project and answers them up to the project's
 * phase: earlier phases done, the current phase about half done.
 */
export function seedDrawings(db: DemoDatabase, iso: (offset: number) => string) {
  const { categories, defaults } = buildDesignDefaults()
  db.designCategories.push(...categories)
  db.designDefaults.push(...defaults)
  const at = (offset: number) => `${iso(offset)}T15:30:00.000Z`

  db.projects.forEach((project) => {
    const pc = project.code.toLowerCase()
    const de = db.projectMembers.find((m) => m.projectId === project.id && m.role === 'de')?.userId ?? project.pmId
    const phase = PHASE_FOR_STAGE[project.stage]
    const phaseIndex = DRAWING_PHASES.indexOf(phase)
    const dwg = db.documents.find((d) => d.projectId === project.id && d.type === 'Drawing Set')
    const revFor = (p: DrawingPhase) => {
      if (!dwg) return null
      const idx = DRAWING_PHASES.indexOf(p)
      if (idx < DRAWING_PHASES.indexOf('review')) return null
      if (p === 'review') return `${dwg.id}-0`
      return dwg.currentRevisionId
    }
    const nos = SEEDED_NOS[project.code] ?? []

    db.drawingStatus.push({ projectId: project.id, phase, updatedAt: at(-6 + phaseIndex), updatedById: de })
    let n = 0
    defaults.forEach((d) => {
      n++
      let answer: DesignAnswer | null = null
      let note = ''
      let daysAgo = 0
      if (d.kind === 'check') {
        const idx = DRAWING_PHASES.indexOf(d.phase!)
        const inPhase = DEFAULT_CHECKS[d.phase!].findIndex((row) => row[1] === d.text)
        if (idx < phaseIndex || (idx === phaseIndex && inPhase < Math.floor(DEFAULT_CHECKS[d.phase!].length / 2))) {
          answer = n % 9 === 0 ? 'na' : 'yes'
          daysAgo = 60 - idx * 10
        }
      } else if (phaseIndex >= DRAWING_PHASES.indexOf('cad_review')) {
        const num = Number(d.id.split('-').pop())
        const no = nos.find((x) => x.prompt === num)
        // An engineering project still has the second half of the prompts to work through
        const answered = phaseIndex > DRAWING_PHASES.indexOf('cad_review') || num <= 20 || !!no
        if (no) {
          answer = 'no'
          note = no.note
        } else if (answered) answer = num % 8 === 0 ? 'na' : 'yes'
        daysAgo = 20
      }
      const item: DrawingItem = {
        id: `di-${pc}-${d.id.slice(3)}`,
        projectId: project.id,
        kind: d.kind,
        defaultId: d.id,
        categoryId: d.categoryId,
        phase: d.phase,
        text: d.text,
        hint: d.hint,
        order: d.order,
        removed: false,
        answer,
        note,
        revisionId: answer && d.phase ? revFor(d.phase) : null,
        issueId: null,
        answeredById: answer ? de : null,
        answeredAt: answer ? at(-daysAgo) : null,
      }
      db.drawingItems.push(item)
    })
  })
}
