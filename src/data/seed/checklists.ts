import type { Checklist, ChecklistItem, ChecklistResult, ChecklistTemplate, DemoDatabase, Issue } from '../types'

type SectionFixture = [title: string, lines: (string | [text: string, hint: string])[]]

function template(
  id: string,
  name: string,
  category: ChecklistTemplate['category'],
  system: string,
  activityArea: string,
  description: string,
  sections: SectionFixture[],
): ChecklistTemplate {
  return {
    id,
    name,
    category,
    description,
    system,
    activityArea,
    sharePointPath: `DPC/Templates/Checklists/${name}.xlsx`,
    sections: sections.map(([title, lines], si) => ({
      id: `${id}-s${si + 1}`,
      title,
      lines: lines.map((l, li) => {
        const [text, hint] = typeof l === 'string' ? [l, undefined] : l
        return { id: `${id}-s${si + 1}-${li + 1}`, text, ...(hint ? { hint } : {}) }
      }),
    })),
  }
}

/** DPC checklist templates. Steps follow the standard Diversified commissioning process. */
export const CHECKLIST_TEMPLATES: ChecklistTemplate[] = [
  template('tpl-rack', 'Rack build', 'Rack build', 'Network', 'Power & Infrastructure', 'Shop or field rack build check before the rack ships or is powered on site.', [
    [
      'Mechanical',
      [
        ['Rack is level, plumb and bolted to the floor or seismic base', 'Check with a level on two faces'],
        'Rear rails set to the depth on the rack elevation',
        'All equipment matches the IFC rack elevation, position and model',
        'Blank panels and vent panels installed in every open space',
        'Doors, side panels and locks fitted, keys tagged and handed to the lead',
      ],
    ],
    [
      'Power and grounding',
      [
        ['Rack bonded to the technical ground bar with a #6 green conductor', 'Torque the lug and photograph the bond'],
        'Rack PDU and UPS installed and fed from the dedicated circuit on the panel schedule',
        'Measured load under 80 percent of the circuit rating',
        'Sequenced power on order matches the system drawings',
      ],
    ],
    [
      'Cable management',
      [
        'Power and signal cables separated, crossing at 90 degrees only',
        'Service loops dressed and secured with hook and loop, no zip ties on data cable',
        ['Every cable labeled at both ends to the cable schedule', 'Spot check ten labels against the run sheet'],
        'Bend radius respected on fiber and coax',
      ],
    ],
  ]),
  template('tpl-audio', 'Audio commissioning', 'Audio', 'Audio DSP', 'Audio Systems', 'DSP, amplifiers and loudspeakers from first power on to final tuning.', [
    [
      'Signal flow',
      [
        ['Every input on the mic and line schedule passes signal to the DSP', 'Use a tone generator, check meters at the DSP input'],
        'Dante or AES67 subscriptions match the audio flow drawing',
        'Clock master set and every device locked, no clock slips in Dante Controller',
        'Wireless mic frequencies coordinated and saved to the receivers',
      ],
    ],
    [
      'Amplifiers and loudspeakers',
      [
        ['Polarity checked on every loudspeaker circuit', 'Polarity tester at the box, log any reversed circuits'],
        'Amplifier channel limiters set to the loudspeaker manufacturer ratings',
        'No hum, buzz or RF on any loudspeaker zone at idle',
        ['Line impedance measured on 70V zones and within 10 percent of design', 'Record the reading in the note'],
      ],
    ],
    [
      'Tuning and coverage',
      [
        'System EQ and delays set with Smaart or equivalent, files saved to SharePoint',
        ['Coverage within plus or minus 3 dB across listening area', 'Walk the room with pink noise, note any dead seats'],
        'Gain before feedback verified on every lectern and lav position',
        'Presets and scenes recall correctly from the control system',
      ],
    ],
  ]),
  template('tpl-video', 'Video commissioning', 'Video', 'Video Switching', 'Video Routing & Switching', 'Sources, switching, displays and projection checked end to end.', [
    [
      'Sources and switching',
      [
        ['Every source routes to every destination on the video flow drawing', 'Run the full matrix, not a sample'],
        'EDID management set so each source outputs the native display resolution',
        'HDCP compliant sources show content on every allowed display',
        'Switch time under 3 seconds on all routes',
      ],
    ],
    [
      'Displays and projection',
      [
        'Displays and projectors mounted per the IFC elevations, level and secure',
        ['Image geometry, focus and keystone correct with test pattern', 'Use the crosshatch pattern from the signal generator'],
        'Projector lamp or laser hours logged at handover',
        'Display power and input control respond from the control system',
      ],
    ],
    [
      'Cameras and streaming',
      [
        'Camera presets stored for every position on the shot list',
        'Streaming encoder sends a stable stream for 30 minutes with no dropped frames',
        'Lip sync within one frame at the record and stream outputs',
      ],
    ],
  ]),
  template('tpl-control', 'Control system', 'Control', 'Control System', 'Control Systems', 'Touch panels, control logic and room scheduling against the approved control description.', [
    [
      'Hardware',
      [
        'Processor and touch panels on the latest approved firmware',
        'Touch panels mounted at ADA height and tilt per the IFC elevations',
        'Control cabling and IR emitters secured and labeled',
      ],
    ],
    [
      'Functional test',
      [
        ['Every button on every page works as written in the control description', 'Use the signed control description as the script'],
        'System power on and off runs the full sequence with no errors',
        'Volume and mute controls track the DSP in both directions',
        'Room scheduling panel shows the right calendar and books a test meeting',
      ],
    ],
    [
      'Handover',
      [
        'Source code and compiled files uploaded to SharePoint',
        'Admin and tech passwords recorded in the project vault',
        'Client walkthrough done with the room owner',
      ],
    ],
  ]),
  template('tpl-network', 'Network', 'Network', 'Network', 'Network & IT', 'AV network switches, VLANs and remote access checked with client IT.', [
    [
      'Switches and addressing',
      [
        'Switch firmware and config match the approved network design',
        ['Every AV device has the IP on the IP schedule', 'Export the switch ARP table and compare'],
        'VLANs for control, Dante and video set and trunked to the core',
        'QoS and IGMP snooping configured for Dante and AV over IP',
      ],
    ],
    [
      'Security and access',
      [
        'Default passwords changed on every networked device',
        'Remote monitoring reaches every device from the NOC',
        'Client IT signed off on the firewall rules',
      ],
    ],
  ]),
]

/** Copy a template's lines into fresh checklist items. */
export function itemsFromTemplate(tpl: ChecklistTemplate): ChecklistItem[] {
  return tpl.sections.flatMap((s) =>
    s.lines.map((l) => ({
      id: l.id,
      sectionId: s.id,
      sectionTitle: s.title,
      text: l.text,
      ...(l.hint ? { hint: l.hint } : {}),
      result: null,
      note: '',
      photo: null,
      issueId: null,
      updatedAt: null,
      updatedById: null,
    })),
  )
}

interface SeedChecklist {
  id: string
  projectCode: string
  templateId: string
  room: string
  scope: string
  /** One letter per line: p pass, f fail, n N/A, - open */
  results: string
  /** Notes by line index */
  notes?: Record<number, string>
  /** Failed line index that already has a logged issue */
  loggedFail?: { index: number; title: string; priority: Issue['priority'] }
  signedBy?: ('lead' | 'de' | 'pm')[]
  daysAgo: number
}

/** Fixed demo state, no random calls, so adding checklists does not shift the rest of the seed. */
const SEED_CHECKLISTS: SeedChecklist[] = [
  // Riverside is in commissioning: most rooms well along
  { id: 'cl-1057-1', projectCode: 'P-1057', templateId: 'tpl-rack', room: 'Amp Room', scope: 'Racks 1 to 3', results: 'ppppppppppppp', signedBy: ['lead', 'de', 'pm'], daysAgo: 20 },
  { id: 'cl-1057-2', projectCode: 'P-1057', templateId: 'tpl-audio', room: 'Proscenium Theater', scope: 'Main PA and fills', results: 'ppppppfppppn', notes: { 6: 'Under balcony fill zone 3 hums at idle. Suspect ground loop at amp 4.' }, loggedFail: { index: 6, title: 'Hum on under balcony fill zone 3', priority: 'High' }, daysAgo: 6 },
  { id: 'cl-1057-3', projectCode: 'P-1057', templateId: 'tpl-video', room: 'Control Booth', scope: '', results: 'pppnpppppf-', notes: { 9: 'Stream dropped frames at minute 18. Encoder on old firmware.' }, daysAgo: 2 },
  { id: 'cl-1057-4', projectCode: 'P-1057', templateId: 'tpl-control', room: 'Control Booth', scope: 'Stage manager panel', results: 'ppppppp---', daysAgo: 1 },
  { id: 'cl-1057-5', projectCode: 'P-1057', templateId: 'tpl-network', room: 'Amp Room', scope: 'AV core switch', results: 'ppppppp', signedBy: ['lead', 'de'], daysAgo: 4 },
  { id: 'cl-1057-6', projectCode: 'P-1057', templateId: 'tpl-audio', room: 'Studio Theater', scope: '', results: 'pppp--------', daysAgo: 1 },
  // Grace Fellowship is in install: rack builds and early audio
  { id: 'cl-1042-1', projectCode: 'P-1042', templateId: 'tpl-rack', room: 'Broadcast Control', scope: 'Rack 2', results: 'pppppppfppppp', notes: { 7: 'Measured 86 percent on circuit 14. Needs a second circuit or load moved.' }, loggedFail: { index: 7, title: 'Rack 2 load over 80 percent of circuit 14', priority: 'Critical' }, signedBy: ['lead'], daysAgo: 3 },
  { id: 'cl-1042-2', projectCode: 'P-1042', templateId: 'tpl-rack', room: 'FOH Booth', scope: 'FOH rack', results: 'ppppp-ppp----', daysAgo: 1 },
  { id: 'cl-1042-3', projectCode: 'P-1042', templateId: 'tpl-audio', room: 'Main Auditorium', scope: 'Main PA', results: 'ppf---------', notes: { 2: 'Clock slips every few minutes on the stage box. Two clock masters on the network.' }, daysAgo: 0 },
  { id: 'cl-1042-4', projectCode: 'P-1042', templateId: 'tpl-network', room: 'Broadcast Control', scope: 'AV core switch', results: '-------', daysAgo: 0 },
]

const RESULT: Record<string, ChecklistResult | null> = { p: 'pass', f: 'fail', n: 'na', '-': null }

/**
 * Seeds applied checklists. Runs after issues so failed lines can link to an
 * issue. Takes the project team from projectMembers so sign offs use real roles.
 */
export function seedChecklists(db: DemoDatabase, iso: (offset: number) => string) {
  db.checklistTemplates = CHECKLIST_TEMPLATES.map((t) => structuredClone(t))

  for (const s of SEED_CHECKLISTS) {
    const project = db.projects.find((p) => p.code === s.projectCode)
    const tpl = db.checklistTemplates.find((t) => t.id === s.templateId)
    if (!project || !tpl) continue
    const members = db.projectMembers.filter((m) => m.projectId === project.id)
    const who = (role: 'lead' | 'de' | 'pm' | 'installer') => members.find((m) => m.role === role)?.userId ?? project.pmId
    const location = db.locations.find((l) => l.projectId === project.id && l.room === s.room)
    const at = (offsetDays: number, hour: number) => `${iso(-s.daysAgo + offsetDays)}T${String(hour).padStart(2, '0')}:15:00.000Z`

    const items = itemsFromTemplate(tpl).map((item, i) => {
      const result = RESULT[s.results[i] ?? '-'] ?? null
      if (!result) return item
      return { ...item, result, note: s.notes?.[i] ?? '', updatedAt: at(0, 14 + (i % 4)), updatedById: i % 3 === 0 ? who('installer') : who('lead') }
    })

    const checklist: Checklist = {
      id: s.id,
      projectId: project.id,
      templateId: tpl.id,
      name: tpl.name,
      category: tpl.category,
      locationId: location?.id ?? null,
      scope: s.scope,
      items,
      signoffs: (s.signedBy ?? []).map((role, i) => ({ role, userId: who(role), at: at(0, 18 + i) })),
      createdAt: at(-1, 13),
      createdById: who('lead'),
      updatedAt: at(0, 18),
    }

    if (s.loggedFail) {
      const item = items[s.loggedFail.index]
      const seq = Math.max(0, ...db.issues.filter((x) => x.projectId === project.id).map((x) => x.seq)) + 1
      const issueId = `i-${project.code.toLowerCase()}-${seq}`
      const where = location ? `${location.room}${s.scope ? `, ${s.scope}` : ''}` : s.scope
      const createdAt = item.updatedAt ?? checklist.updatedAt
      db.issues.push({
        id: issueId,
        projectId: project.id,
        seq,
        title: s.loggedFail.title,
        description: `Failed on the ${tpl.name} checklist, ${where}.\n\nStep: ${item.text}\n\n${item.note}`,
        activityArea: tpl.activityArea,
        system: tpl.system,
        reason: 'Risk',
        locationId: location?.id ?? null,
        priority: s.loggedFail.priority,
        status: 'In Progress',
        startDate: createdAt.slice(0, 10),
        dueDate: iso(-s.daysAgo + 5),
        closedDate: null,
        nextStep: 'Fix and retest, then mark the checklist line passed',
        ownerPmId: project.pmId,
        assigneeId: who('lead'),
        meetingAgenda: true,
        clientVisible: false,
        tags: ['checklist', 'blocking commissioning'],
        documentRevisionId: null,
        blockedByIssueIds: [],
        checklistSource: { checklistId: checklist.id, itemId: item.id },
        createdAt,
        createdById: item.updatedById ?? who('lead'),
        updatedAt: createdAt,
        updatedById: item.updatedById ?? who('lead'),
      })
      db.activity.push({ id: `a-${issueId}-c`, entity: 'issue', entityId: issueId, projectId: project.id, actorId: item.updatedById ?? who('lead'), action: 'created', at: createdAt })
      item.issueId = issueId
    }

    db.checklists.push(checklist)
  }
}
