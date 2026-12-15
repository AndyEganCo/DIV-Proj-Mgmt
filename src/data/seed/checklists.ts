import type { Checklist, ChecklistAssignee, ChecklistItem, ChecklistResult, ChecklistTemplate, DemoDatabase, Issue } from '../types'

type LineFixture = string | [text: string, hint: string]
type SectionFixture = [title: string, lines: LineFixture[]]

interface TemplateFixture {
  id: string
  name: string
  category: ChecklistTemplate['category']
  system: string
  activityArea: string
  dpcFolder: string
  description: string
  sections: SectionFixture[]
}

function template(t: TemplateFixture): ChecklistTemplate {
  return {
    id: t.id,
    name: t.name,
    category: t.category,
    description: t.description,
    system: t.system,
    activityArea: t.activityArea,
    dpcFolder: t.dpcFolder,
    sharePointPath: 'DPC/Templates/Commissioning Checklist.xlsx',
    sections: t.sections.map(([title, lines], si) => ({
      id: `${t.id}-s${si + 1}`,
      title,
      lines: lines.map((l, li) => {
        const [text, hint] = typeof l === 'string' ? [l, undefined] : l
        return { id: `${t.id}-s${si + 1}-${li + 1}`, text, ...(hint ? { hint } : {}) }
      }),
    })),
  }
}

const save = (folder: string): LineFixture => ['Save config files to the local ENG PC and the DPC site', `DPC folder ${folder}`]

/**
 * Templates from the Div commissioning workbook: one tab per discipline
 * (Network and KVM, Video, Audio and Intercom, Lighting, Control) plus the
 * pre-commissioning and computer set up lists from its Getting Started tab.
 * Wording follows the workbook. Every checklist also has an Other section for
 * tasks added on site, like the workbook's "insert new row above this line".
 */
export const CHECKLIST_TEMPLATES: ChecklistTemplate[] = [
  template({
    id: 'tpl-precom',
    name: 'Pre-commissioning',
    category: 'Pre-commissioning',
    system: '',
    activityArea: 'Client / Owner Coordination',
    dpcFolder: '3000-FE_PROG',
    description: 'What the lead commissioner pulls together before going to site: narrative, COs, IP schedule, client inputs and the schedule.',
    sections: [
      ['Review the job', ['Read through the functional narrative and BOM', 'Read through all COs', 'Review IFC FPs and CDs', 'Check with the PM for any additional information']],
      [
        'Documents from the client',
        [
          ['Create the IP schedule', 'Coordinate with client IT. Every username and password goes here, set to bold once set.'],
          ['Have the client complete an intercom panel layout', 'Use the template'],
          'Build the multiview layout documentation',
          'Have the client provide an audio input list',
          ['Create the LX fixture schedule', 'Only if it is not in the drawing set already. Give it to the install team.'],
        ],
      ],
      [
        'Ready to commission',
        [
          'Check with the PM that QSYS programming is complete',
          ['Confirm needed licenses are in the DPC site', 'DPC folder 3700-LICENSES, for example QSYS and Dante'],
          'Work with the PM to create the commissioning and training schedule',
        ],
      ],
    ],
  }),
  template({
    id: 'tpl-network',
    name: 'Network and KVM',
    category: 'Network',
    system: 'Network',
    activityArea: 'Network & IT',
    dpcFolder: '3400-NETWORK',
    description: 'Switches, router, VLANs and WAPs, then the KVM manager, transmitters and receivers.',
    sections: [
      [
        'Network',
        [
          'Confirm uplink connection to all switches',
          ['Set time and date to NTP', 'So logs are accurate'],
          ['Set up the router', 'Including the DHCP server and any inter VLAN routing'],
          'Confirm WAN connection to the router',
          'Set static IP address on all switches',
          ['Document static IPs, usernames and passwords of all network devices', 'In the IP network schedule'],
          'Firmware update all switches',
          'Set up all VLANs needed per the IP schedule and drawings',
          'Set up WAPs',
          'Power cycle all switches and verify functionality',
          ['Export config files of all switches to the local ENG PC and the DPC site', 'DPC folder 3400-NETWORK'],
        ],
      ],
      [
        'KVM',
        [
          'Set up the manager and backup manager',
          ['Set up TX and RX units', 'Name each TX the same as the drawing. Leave DHCP on.'],
          'Firmware update all components',
          'Create a few basic groups if applicable',
          'Test the backup manager',
          'Power cycle components and verify functionality',
          save('3400-NETWORK'),
        ],
      ],
    ],
  }),
  template({
    id: 'tpl-video',
    name: 'Video',
    category: 'Video',
    system: 'Video Switching',
    activityArea: 'Video Routing & Switching',
    dpcFolder: '3200-VIDEO',
    description: 'Engineering PCs, master clock, terminal gear, router and switcher, cameras and every other video system in scope.',
    sections: [
      ['Engineering computers', ['Set up the ENG computers first']],
      ['Master clock', ['Set static IP and time and date', 'Firmware update', 'Set up basic config', 'Check auto failover if applicable', save('3200-VIDEO')]],
      ['Terminal equipment (OG, EMB/DMB, UDX, clocks)', ['Set static IPs on openGear frames', 'Firmware update openGear frames', 'Set up and configure cards in frames']],
      [
        'Router',
        [
          'Set static IP and time and date',
          'Firmware update',
          'Build the router database',
          'Confirm patchbay labeling matches the database',
          'Build the multiview layout',
          'Make initial routes',
          'Create a starting salvo',
          'Set up RCPs',
          save('3200-VIDEO'),
        ],
      ],
      ['Switcher', ['Set static IP', ['Firmware update', 'Put the version in the note'], 'Build the initial bus map', save('3200-VIDEO')]],
      ['Cameras', ['Build rigs', 'Set static IP and time and date', 'White balance', 'Shader control', 'Lens control', 'Set static IPs on camera RCPs', 'Set up bump control on camera RCPs']],
      [
        'Other video systems',
        [
          'Scope and shading monitor',
          'GFX computers and other video PCs',
          'RESI and stream devices',
          'Tally',
          'Capture and record devices',
          'Network storage',
          'Control room TVs',
          'Control room audio',
          'Projectors',
          'LED walls',
          'Circulation displays',
          'Digital signage players',
        ],
      ],
    ],
  }),
  template({
    id: 'tpl-audio',
    name: 'Audio and intercom',
    category: 'Audio',
    system: 'Audio DSP',
    activityArea: 'Audio Systems',
    dpcFolder: '3100-AUDIO',
    description: 'Intercom frame, party lines and panels, then consoles, wireless, assisted listening and PA tuning.',
    sections: [
      [
        'Intercom',
        [
          'Set static IPs on the main frame and stations',
          'Set up party line groups',
          ['Program panels per the intercom panel layout from the client', 'From the pre-commissioning list'],
          'Set up stage announce and MD listen',
          'Set up program audio',
          'Intercom to camera CCUs',
          'Wireless intercoms',
          'Two way radio interface',
          'Test call lights',
        ],
      ],
      [
        'Audio',
        [
          'FOH console',
          'MON console or PMM system',
          'Broadcast console',
          'Wireless mics and ears: network control',
          'Wireless mics and ears: label all devices',
          'Wireless mics and ears: RF coordination',
          'Assisted listening',
          'Translation station if applicable',
          'Multitrack record and virtual soundcheck if applicable',
          'Confirm correct wiring on all speaker components before PA tuning',
          'Oversee manufacturer PA tuning',
          ['Store tuning files to the local ENG PC and the DPC site', 'DPC folder 3100-AUDIO'],
          'Load all needed software on the audio ENG computers',
          save('3100-AUDIO'),
          'Test fire alarm PA cut',
          'Tune circulation speakers and set program levels',
        ],
      ],
    ],
  }),
  template({
    id: 'tpl-lighting',
    name: 'Lighting',
    category: 'Lighting',
    system: 'Lighting Control',
    activityArea: 'Lighting & Rigging',
    dpcFolder: '3500-LIGHTING',
    description: 'DMX gateways, fixture addressing and patch, positions and color, house lights and the fire alarm override.',
    sections: [
      [
        'LX',
        [
          'Set up DMX gateways',
          ['Set fixture addresses and modes', 'Per the fixture schedule'],
          'Patch fixtures on the console',
          ['Set basic positions', 'Manual focus or positions in the console'],
          'Set basic colors',
          'Work with the video commissioners so cameras look right',
          'Program house light control',
          ['Set up entry stations with presets', 'Typical presets are 100, 75, 50, 25 percent and off'],
          'Test fire alarm house lighting override',
          save('3500-LIGHTING'),
          'Confirm DMX control of the LED wall or media server if applicable',
          'Confirm timecode if applicable',
        ],
      ],
    ],
  }),
  template({
    id: 'tpl-control',
    name: 'Control',
    category: 'Control',
    system: 'Control System',
    activityArea: 'Control Systems',
    dpcFolder: '3300-CONTROL',
    description: 'Load the program, address devices, then test control of everything in scope.',
    sections: [
      [
        'Control',
        ['Load the config file', 'Set static IPs and time and date on all required devices', 'Test control of all components in scope', 'Test touch screens and UCI', 'Test fire alarm cut if applicable'],
      ],
    ],
  }),
  template({
    id: 'tpl-computer',
    name: 'Computer set up',
    category: 'Computer setup',
    system: 'Network',
    activityArea: 'Network & IT',
    dpcFolder: '3000-FE_PROG',
    description: 'One per production computer. Name it, address it, lock down updates and load what the room needs.',
    sections: [
      [
        'Computer set up',
        [
          ['Set the computer name', 'Use names like ENG PC 1, GFX 1 or FOH Audio'],
          ['Set the password', 'Use the Div standard password unless the client asks for another, and record it in the IP schedule'],
          'Set a static IP',
          'Run all updates',
          'Turn off automatic updates',
          'Turn off notifications and sound effects',
          'Remove unneeded programs',
          'Set the desktop wallpaper to black',
          "Set the client's logo as the profile photo",
          ['Install all needed programs', 'Including Splashtop on ENG computers'],
          'Pin needed programs to the taskbar or dock and remove the rest',
        ],
      ],
    ],
  }),
  template({
    id: 'tpl-punch',
    name: 'Installer punch list',
    category: 'Installer punch list',
    system: '',
    activityArea: 'Cable & Termination',
    dpcFolder: '1300-TRACKING',
    description: 'The install team walks the site before commissioning and fixes what it finds. Add anything else found on the walk.',
    sections: [
      [
        'Racks and cable',
        [
          'Every rack screw and blank panel in place',
          'Cables dressed, tied and supported, no strain on connectors',
          ['Every cable labeled at both ends', 'Labels match the cable numbers on the drawings'],
          'Rack doors, side panels and fans installed',
          'Rack power and grounding checked',
        ],
      ],
      [
        'Devices and rooms',
        [
          'Every device mounted, level and secure',
          'Device and plate labels installed',
          'Ceiling tiles, wall plates and covers back in place',
          'Displays and projectors free of film and fingerprints',
        ],
      ],
      [
        'Site',
        [
          'Packaging, scrap and tools removed',
          'Spare parts and attic stock boxed and labeled for the client',
          'Photos of racks and devices taken for the As Builts',
          ['Redlines handed to the DE', 'Mark every change from the drawings'],
        ],
      ],
    ],
  }),
]

/** Section for tasks added on site, like the workbook's Other block. */
export const OTHER_SECTION = { id: 'other', title: 'Other' } as const

/** The workbook's General Info block, shown on every checklist. Passwords are left out on purpose. */
export const COMMISSIONING_RULES = [
  "The lead commissioner uploads all documentation and config files to the project's DPC site (3000-FE_PROG) before commissioners leave site.",
  'DFRs are not required for commissioners. Check with the PM on what updates they expect.',
  'If a device needs an RMA, send the PM and PC the make, model, serial number and a short description of the problem.',
  'Record every username and password in the IP network schedule and set the values to bold once they are set.',
  'The PM turns over all documentation at closeout.',
  'Check with the PM before leaving site.',
]

/** Fictional outside parties that commission alongside Div, like the workbook's Assigned To list. */
export const COMMISSIONING_PARTNERS = ['Lumen Camera Services', 'Summit Rigging Group']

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
      assignee: null,
      updatedAt: null,
      updatedById: null,
    })),
  )
}

type Who = 'lead' | 'de' | 'pm' | 'programmer' | 'installer' | 'client' | 'partner0' | 'partner1'
/** Letters used in the seed's assign strings */
const ASSIGN: Record<string, Who> = { L: 'lead', D: 'de', P: 'pm', G: 'programmer', I: 'installer', C: 'client', A: 'partner0', R: 'partner1' }

interface SeedChecklist {
  id: string
  projectCode: string
  templateId: string
  /** Room name, or null for the whole site */
  room: string | null
  scope: string
  /** One letter per line: p done, f problem, n N/A, - open */
  results: string
  /** One letter per line, see ASSIGN. A space means nobody yet. */
  assign?: string
  notes?: Record<number, string>
  /** Problem line that already has a logged issue */
  loggedFail?: { index: number; title: string; priority: Issue['priority'] }
  /** Tasks added on site, in the Other section */
  extra?: { text: string; result: string; assign: string; note?: string }[]
  signedBy?: ('lead' | 'de' | 'pm')[]
  daysAgo: number
}

/** Fixed demo state, no random calls, so adding checklists does not shift the rest of the seed. */
export const SEED_CHECKLISTS: SeedChecklist[] = [
  // Riverside is in commissioning: one checklist per discipline for the whole site, like the workbook
  { id: 'cl-1057-1', projectCode: 'P-1057', templateId: 'tpl-precom', room: null, scope: '', results: 'pppppppppppp', assign: 'DDDPDCDCDGDP', signedBy: ['lead', 'de', 'pm'], daysAgo: 24 },
  { id: 'cl-1057-2', projectCode: 'P-1057', templateId: 'tpl-network', room: null, scope: 'AV network and KVM', results: 'ppppppppppppppnpp-', assign: 'GGGGIGIGIIGGGGGGGG', daysAgo: 6 },
  {
    id: 'cl-1057-3',
    projectCode: 'P-1057',
    templateId: 'tpl-video',
    room: null,
    scope: '',
    results: 'p' + 'pppp-' + 'ppp' + 'pppfpppp-' + 'ppp-' + 'ppppppp' + 'pppfp-pnpp--',
    assign: 'D' + 'DDDDD' + 'III' + 'DDDDDDDDD' + 'GGGG' + 'AAAAGGG' + 'DGGDDDDDDDDD',
    notes: {
      12: 'Patchbay rows 3 and 4 do not match the router database. Labels were printed from rev B.',
      19: 'Firmware 9.2.2 loaded.',
      32: 'Cam 2 not getting red tally. Temp fix in place, the TX side DB25 needs to be re-terminated.',
    },
    loggedFail: { index: 12, title: 'Video patchbay labels do not match the router database', priority: 'High' },
    extra: [
      { text: 'Media server actor setup', result: 'p', assign: 'C' },
      { text: 'Media server director setup', result: '-', assign: 'C', note: 'Client team is doing this one.' },
    ],
    daysAgo: 2,
  },
  {
    id: 'cl-1057-4',
    projectCode: 'P-1057',
    templateId: 'tpl-audio',
    room: null,
    scope: '',
    results: 'ppppppp-p' + 'ppppppp' + 'nnf' + '------',
    assign: 'GGGGGGGGG' + 'DDDDDDDDDLDDDDDD',
    notes: { 18: 'Two under balcony fills wired out of polarity on amp 4. Found before tuning.' },
    loggedFail: { index: 18, title: 'Under balcony fills wired out of polarity on amp 4', priority: 'High' },
    daysAgo: 1,
  },
  { id: 'cl-1057-5', projectCode: 'P-1057', templateId: 'tpl-control', room: null, scope: '', results: 'ppppn', assign: 'GGGGG', notes: { 4: 'No fire alarm tie in on this job per the narrative.' }, signedBy: ['lead', 'de'], daysAgo: 4 },
  { id: 'cl-1057-6', projectCode: 'P-1057', templateId: 'tpl-lighting', room: null, scope: '', results: 'pppp--------', assign: 'RRRRRRDDLRDD', daysAgo: 1 },
  { id: 'cl-1057-7', projectCode: 'P-1057', templateId: 'tpl-computer', room: 'Control Booth', scope: 'ENG PC 1', results: 'ppppppppppp', assign: 'GGGGGGGGGGG', signedBy: ['lead'], daysAgo: 8 },
  // Grace Fellowship is in install: prep under way and early network and audio work
  { id: 'cl-1042-1', projectCode: 'P-1042', templateId: 'tpl-precom', room: null, scope: '', results: 'pppppp-p-p--', assign: 'DDDPDCDCDGDP', daysAgo: 3 },
  { id: 'cl-1042-2', projectCode: 'P-1042', templateId: 'tpl-network', room: null, scope: 'AV network', results: 'ppp-pp', assign: 'IIIGIG', daysAgo: 0 },
  {
    id: 'cl-1042-3',
    projectCode: 'P-1042',
    templateId: 'tpl-audio',
    room: null,
    scope: '',
    results: 'ppppp----' + 'pppppf',
    assign: 'GGGGGGGGG' + 'DDDDDD',
    notes: { 14: 'Two IEM channels collide with a local TV station. Need a new frequency plan.' },
    daysAgo: 0,
  },
  { id: 'cl-1042-4', projectCode: 'P-1042', templateId: 'tpl-video', room: null, scope: '', results: '', daysAgo: 0 },
]

const RESULT: Record<string, ChecklistResult | null> = { p: 'pass', f: 'fail', n: 'na', '-': null }

/**
 * Seeds applied checklists. Runs after issues so problem lines can link to an
 * issue. Takes the project team from projectMembers so assignees and sign offs
 * use real roles.
 */
export function seedChecklists(db: DemoDatabase, iso: (offset: number) => string) {
  db.checklistTemplates = CHECKLIST_TEMPLATES.map((t) => structuredClone(t))

  for (const s of SEED_CHECKLISTS) {
    const project = db.projects.find((p) => p.code === s.projectCode)
    const tpl = db.checklistTemplates.find((t) => t.id === s.templateId)
    if (!project || !tpl) continue
    const members = db.projectMembers.filter((m) => m.projectId === project.id)
    const memberOf = (role: 'lead' | 'de' | 'pm' | 'installer' | 'programmer') =>
      role === 'pm' ? project.pmId : (members.find((m) => m.role === role)?.userId ?? project.pmId)
    const client = db.organizations.find((o) => o.id === project.clientOrgId)
    const assigneeFor = (letter: string | undefined): ChecklistAssignee | null => {
      const who = letter ? ASSIGN[letter] : undefined
      if (!who) return null
      if (who === 'client') return { userId: null, name: `Client (${client?.name ?? 'owner'})` }
      if (who === 'partner0' || who === 'partner1') return { userId: null, name: COMMISSIONING_PARTNERS[who === 'partner0' ? 0 : 1] }
      const id = memberOf(who)
      return { userId: id, name: db.users.find((u) => u.id === id)?.name ?? '' }
    }
    const location = s.room ? db.locations.find((l) => l.projectId === project.id && l.room === s.room) : undefined
    const at = (offsetDays: number, hour: number) => `${iso(-s.daysAgo + offsetDays)}T${String(hour).padStart(2, '0')}:15:00.000Z`

    const fromTemplate = itemsFromTemplate(tpl)
    const extras: ChecklistItem[] = (s.extra ?? []).map((e, i) => ({
      id: `${s.id}-x${i + 1}`,
      sectionId: OTHER_SECTION.id,
      sectionTitle: OTHER_SECTION.title,
      text: e.text,
      result: null,
      note: e.note ?? '',
      photo: null,
      issueId: null,
      assignee: null,
      custom: true,
      updatedAt: null,
      updatedById: null,
    }))
    const results = s.results + (s.extra ?? []).map((e) => e.result).join('')
    const assign = (s.assign ?? '').padEnd(fromTemplate.length, ' ') + (s.extra ?? []).map((e) => e.assign).join('')
    const all = [...fromTemplate, ...extras]

    const items = all.map((item, i) => {
      const assignee = assigneeFor(assign[i])
      const result = RESULT[results[i] ?? '-'] ?? null
      const base = { ...item, assignee }
      if (!result) return base
      // Whoever it is assigned to checked it off, when that is a Div person
      const by = assignee?.userId ?? memberOf('lead')
      // Spread the work over the days before, the way a commissioning week runs
      const daysBefore = Math.floor((all.length - 1 - i) / 8)
      return { ...base, result, note: s.notes?.[i] ?? item.note, updatedAt: at(-daysBefore, 13 + (i % 5)), updatedById: by }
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
      signoffs: (s.signedBy ?? []).map((role, i) => ({ role, userId: memberOf(role), at: at(0, 18 + i) })),
      createdAt: at(-6, 12),
      createdById: memberOf('lead'),
      updatedAt: at(0, 18),
    }

    if (s.loggedFail) {
      const item = items[s.loggedFail.index]
      const seq = Math.max(0, ...db.issues.filter((x) => x.projectId === project.id).map((x) => x.seq)) + 1
      const issueId = `i-${project.code.toLowerCase()}-${seq}`
      const where = [location?.room, s.scope].filter(Boolean).join(', ') || 'whole site'
      const createdAt = item.updatedAt ?? checklist.updatedAt
      const owner = item.assignee?.userId ?? memberOf('lead')
      db.issues.push({
        id: issueId,
        projectId: project.id,
        seq,
        title: s.loggedFail.title,
        description: `Problem on the ${tpl.name} commissioning checklist, ${where}.\n\n${item.sectionTitle}: ${item.text}\n\n${item.note}`,
        activityArea: tpl.activityArea,
        system: tpl.system,
        reason: 'Risk',
        locationId: location?.id ?? null,
        priority: s.loggedFail.priority,
        status: 'In Progress',
        startDate: createdAt.slice(0, 10),
        dueDate: iso(-s.daysAgo + 5),
        closedDate: null,
        nextStep: 'Fix and retest, then mark the checklist task done',
        ownerPmId: project.pmId,
        assigneeId: owner,
        meetingAgenda: true,
        clientVisible: false,
        tags: ['checklist', 'punch', 'blocking commissioning'],
        documentRevisionId: null,
        blockedByIssueIds: [],
        checklistSource: { checklistId: checklist.id, itemId: item.id },
        createdAt,
        createdById: item.updatedById ?? owner,
        updatedAt: createdAt,
        updatedById: item.updatedById ?? owner,
      })
      db.activity.push({ id: `a-${issueId}-c`, entity: 'issue', entityId: issueId, projectId: project.id, actorId: item.updatedById ?? owner, action: 'created', at: createdAt })
      item.issueId = issueId
    }

    db.checklists.push(checklist)
  }
}
