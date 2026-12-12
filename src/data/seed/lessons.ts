import { shiftISO } from '@/lib/dates'
import type { DemoDatabase, Lesson, LessonPhase } from '../types'

type Row = [
  code: string | null,
  title: string,
  body: string,
  phase: LessonPhase,
  kind: Lesson['kind'],
  systems: string[],
  author: string,
  daysAgo: number,
]

const ROWS: Row[] = [
  [
    'P-1019',
    'Get owner IT sign off on multicast before rough in',
    'Dante and NVX both needed IGMP snooping on owner switches. IT did not finish until the week of commissioning and we lost two days. Send the network requirements doc at DI and get a signed date.',
    'Design',
    'Avoid',
    ['Network', 'Audio DSP', 'Video Switching'],
    'u-sam-rivera',
    50,
  ],
  [
    'P-1019',
    'Stage racks off site and drop them in finished',
    'Building and testing racks at the warehouse cut on site rack time from six days to two, and the GC never had to work around us.',
    'Install',
    'Repeat',
    ['Audio DSP', 'Control System'],
    'u-wes-harlan',
    48,
  ],
  [
    'P-1019',
    'Confirm balcony and catwalk power on the electrical set',
    'Delay speaker circuits were not on the EC drawings. Caught late, cost a CO for temporary power. Walk every speaker location against the E sheets at IFC.',
    'Design',
    'Avoid',
    ['PA / Loudspeakers'],
    'u-marcus-bell',
    46,
  ],
  [
    'P-1019',
    'Record the stream encoder config before handoff',
    'The church changed encoder settings after training and we had nothing to roll back to. Back up every config into SharePoint 4340 at closeout.',
    'Closeout',
    'Avoid',
    ['Streaming Encoders'],
    'u-ryan-feld',
    20,
  ],
  [
    'P-1057',
    'Book the programmer for commissioning at handoff',
    'Programmers are the bottleneck every quarter. Requesting the commissioning week at the handoff meeting got us the person we wanted.',
    'Sales handoff',
    'Repeat',
    ['Control System'],
    'u-marcus-bell',
    30,
  ],
  [
    'P-1057',
    'LED processor lead times run 10 to 12 weeks',
    'Order LED processors the day the BOM is released, not with the rest of the gear. Hold a loaner from the rental pool as a backup.',
    'Procurement',
    'Avoid',
    ['Display Walls'],
    'u-erin-castillo',
    26,
  ],
  [
    'P-1078',
    'Esports stations need a separate VLAN from show control',
    'Game traffic flooded the control network during a tournament test. Split it from day one.',
    'Design',
    'Avoid',
    ['Network', 'Control System'],
    'u-olivia-grant',
    22,
  ],
  [
    null,
    'Photograph every rack rear before the doors go on',
    'A quick photo of each rack rear saved hours on three service calls. Attach them to the rack QR label page.',
    'Commissioning',
    'Repeat',
    ['Audio DSP', 'Video Switching'],
    'u-tasha-king',
    15,
  ],
  [
    null,
    'Walk the punch list with the owner rep, not after',
    'Walking punch with the owner rep present cut the second walk entirely on two jobs.',
    'Closeout',
    'Repeat',
    [],
    'u-wes-harlan',
    9,
  ],
  [
    'P-1042',
    'Choir mic approach needs a stage plot at DI',
    'The choir mic plan changed three times. Ask worship staff for a stage plot and service flow during DI.',
    'Design',
    'Avoid',
    ['Audio DSP'],
    'u-jordan-pike',
    4,
  ],
]

/** Lessons from past and current jobs, and two templates. Fixed values only. */
export function seedLessons(db: DemoDatabase, today: string) {
  ROWS.forEach(([code, title, body, phase, kind, systems, author, daysAgo], i) => {
    const project = code ? db.projects.find((p) => p.code === code) : null
    if (code && !project) return
    db.lessons.push({
      id: `ls-${i + 1}`,
      projectId: project?.id ?? null,
      title,
      body,
      phase,
      kind,
      systems,
      authorId: db.users.some((u) => u.id === author) ? author : 'u-marcus-bell',
      createdAt: `${shiftISO(today, -daysAgo)}T18:00:00.000Z`,
      helpfulIds: ['u-dana-whitfield', 'u-jordan-pike', 'u-erin-castillo'].slice(0, (i % 3) + 1),
    })
  })

  db.projectTemplates.push(
    {
      id: 'pt-hw-mid',
      name: 'Mid size worship center',
      description: 'Sanctuary PA, broadcast control, LED wall, Dante and NVX. Built from Cornerstone Chapel.',
      venueType: 'House of worship',
      sourceProjectId: db.projects.some((p) => p.id === 'p-p-1019') ? 'p-p-1019' : null,
      checklistTemplateIds: ['tpl-precom', 'tpl-network', 'tpl-audio', 'tpl-video', 'tpl-control'].filter((id) =>
        db.checklistTemplates.some((t) => t.id === id),
      ),
      milestones: [
        { name: 'Design intent', startDay: 0, endDay: 35 },
        { name: 'IFC drawings', startDay: 35, endDay: 70 },
        { name: 'Procurement', startDay: 60, endDay: 110 },
        { name: 'On site installation', startDay: 110, endDay: 165 },
        { name: 'Commissioning', startDay: 165, endDay: 185 },
        { name: 'Training and closeout', startDay: 185, endDay: 200 },
      ],
      risks: [
        {
          title: 'Owner IT multicast config not ready',
          category: 'Client',
          likelihood: 3,
          impact: 4,
          mitigation: 'Send the network requirements doc at DI with a sign off date',
        },
        {
          title: 'Speaker circuits missing from the electrical set',
          category: 'Site',
          likelihood: 3,
          impact: 4,
          mitigation: 'Walk every speaker location against the E sheets at IFC',
        },
        {
          title: 'LED processor lead time',
          category: 'Supply chain',
          likelihood: 3,
          impact: 3,
          mitigation: 'Order on BOM release, hold a rental loaner',
        },
      ],
      lessonIds: ['ls-1', 'ls-2', 'ls-3', 'ls-4'],
      createdById: 'u-marcus-bell',
      createdAt: `${shiftISO(today, -40)}T15:00:00.000Z`,
    },
    {
      id: 'pt-pac',
      name: 'Performing arts center',
      description: 'Main hall line arrays, intercom, lighting control and show network.',
      venueType: 'Performing arts',
      sourceProjectId: null,
      checklistTemplateIds: ['tpl-precom', 'tpl-network', 'tpl-audio', 'tpl-lighting', 'tpl-control'].filter((id) =>
        db.checklistTemplates.some((t) => t.id === id),
      ),
      milestones: [
        { name: 'Design intent', startDay: 0, endDay: 45 },
        { name: 'IFC drawings', startDay: 45, endDay: 90 },
        { name: 'Procurement', startDay: 80, endDay: 140 },
        { name: 'On site installation', startDay: 140, endDay: 210 },
        { name: 'Commissioning', startDay: 210, endDay: 235 },
        { name: 'Training and closeout', startDay: 235, endDay: 250 },
      ],
      risks: [
        {
          title: 'Rigging points need a stamped structural letter',
          category: 'Technical',
          likelihood: 2,
          impact: 5,
          mitigation: 'Get the structural engineer on point loads at DI, draw a ground stack fallback',
        },
      ],
      lessonIds: ['ls-5', 'ls-6'],
      createdById: 'u-erin-castillo',
      createdAt: `${shiftISO(today, -25)}T15:00:00.000Z`,
    },
  )
}
