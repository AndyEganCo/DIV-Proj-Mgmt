import { parseISO } from 'date-fns'
import { shiftISO, todayISO } from '@/lib/dates'
import { findLateShipments } from '../api/demo'
import type { DelayCause, DemoDatabase, ISODate, SiteLog, SiteLogDelivery, SiteWeather } from '../types'

/**
 * Daily site logs for the projects that have crews on site. Fixed values only
 * (no random calls), mapped onto the workdays before today so the timeline
 * always looks current. Grace Fellowship's logs carry the late mounts story.
 */

type Day = {
  weather: SiteWeather
  /** Extra Div people or subs: [name, company, hours] */
  subs?: [string, string, number][]
  /** Hours for the Div field team, in team order. Missing means 8. */
  hours?: number[]
  work: [area: string, description: string][]
  delays?: [cause: DelayCause, hours: number, description: string][]
  toolbox?: string
  safetyNote?: string
  photos?: [file: string, caption: string][]
  notes?: string
}

const ELECTRIC = 'Peachtree Electric'
const LOWVOLT = 'Summit Low Voltage'

/** Grace Fellowship (P-1042), install. Oldest day first. */
const GRACE: Day[] = [
  {
    weather: 'Clear',
    work: [
      ['Main Auditorium', 'Set the main L/R array rigging points and pulled speaker cable to the grid'],
      ['Broadcast Control', 'Unloaded and staged racks 1 to 3'],
    ],
    toolbox: 'Ladder and lift safety',
    photos: [['rack.svg', 'Racks 1 to 3 staged in Broadcast Control']],
  },
  {
    weather: 'Cloudy',
    subs: [['Ray Dalton', ELECTRIC, 8]],
    work: [
      ['Main Auditorium', 'Flew the main L/R arrays, trim height set per IFC Rev 2'],
      ['FOH Booth', 'Pulled snake and network home runs from stage to FOH'],
    ],
    photos: [['array.svg', 'Main left array flown and trimmed']],
  },
  {
    weather: 'Rain',
    subs: [['Ray Dalton', ELECTRIC, 6]],
    work: [
      ['Stage', 'Set stage boxes SB-1 to SB-6 and terminated audio tie lines'],
      ['Main Auditorium', 'Terminated array speaker cable at the amp rack'],
    ],
    delays: [['Other trades in the way', 3, 'Painters in the house left until 11, could not use the lift on the floor']],
    toolbox: 'Wet floors and cord management',
  },
  {
    weather: 'Clear',
    subs: [
      ['Ray Dalton', ELECTRIC, 8],
      ['Dee Harmon', LOWVOLT, 8],
    ],
    work: [
      ['Broadcast Control', 'Built racks 1 and 2, landed power and network'],
      ['Video Switching', 'Pulled SDI and fiber from Broadcast Control to the camera positions'],
    ],
    photos: [
      ['rack.svg', 'Rack 1 dressed and labeled'],
      ['tray.svg', 'Fiber and SDI in the tray above the corridor'],
    ],
  },
  {
    weather: 'Clear',
    subs: [['Dee Harmon', LOWVOLT, 8]],
    hours: [10, 10],
    work: [
      ['Broadcast Control', 'Rack 3 built, all rack power on and tested'],
      ['Green Room', 'Mounted the confidence monitor and pulled the HDMI extender'],
    ],
    delays: [['Material not on site', 4, 'IMAG display mounts were due Tuesday, crew moved to the Green Room instead']],
    toolbox: 'Lockout and tagout on rack power',
    notes: 'Stayed late to finish rack 3 so commissioning can start on the DSP next week.',
  },
  {
    weather: 'Cloudy',
    subs: [['Ray Dalton', ELECTRIC, 4]],
    work: [
      ['Youth Room', 'Hung the projector and screen, pulled cable to the wall plate'],
      ['Audio DSP', 'Loaded the DSP file and checked I/O at the rack'],
    ],
    delays: [['Waiting on GC', 6, 'Lobby ceiling grid still open, could not set the lobby speakers or the display']],
    photos: [['ceiling.svg', 'Lobby ceiling grid still open at 2 PM']],
  },
  {
    weather: 'Clear',
    subs: [['Dee Harmon', LOWVOLT, 8]],
    work: [
      ['Cafe', 'Mounted the menu displays and set the ceiling speakers'],
      ['Intercom', 'Set intercom beltpack stations at FOH, stage left and Broadcast Control'],
    ],
    safetyNote: 'Reminded the sub crew to keep the stage edge taped while the pit cover is off.',
    toolbox: 'Working near open stage edges',
  },
  {
    weather: 'Cold',
    subs: [['Ray Dalton', ELECTRIC, 8]],
    work: [
      ['Main Auditorium', 'Hung the IMAG display frames, displays wait on the mounts'],
      ['FOH Booth', 'Set the FOH console and the producer desk, network patched'],
    ],
    delays: [['Material not on site', 8, 'IMAG display mounts still not here, vendor now says next week. Crew pulled ahead to FOH.']],
    photos: [
      ['display.svg', 'IMAG frames up, waiting on mounts'],
      ['rack.svg', 'FOH console in place'],
    ],
  },
  {
    weather: 'Clear',
    subs: [
      ['Ray Dalton', ELECTRIC, 8],
      ['Dee Harmon', LOWVOLT, 8],
    ],
    work: [
      ['Classroom 204', 'Installed the display, the soundbar and the wall plate, tested from the lectern'],
      ['Main Auditorium', 'Rang out speaker lines and marked two bad terminations for rework'],
    ],
    toolbox: 'Hearing protection during ring out',
  },
  {
    weather: 'Clear',
    subs: [['Dee Harmon', LOWVOLT, 6]],
    work: [
      ['Main Auditorium', 'Reworked the two speaker terminations, all lines pass'],
      ['Stage', 'Labeled stage boxes and tie lines per the cable schedule'],
    ],
    delays: [['Waiting on GC', 2, 'Lift blocked by the flooring crew for the morning']],
    photos: [['stage.svg', 'Stage boxes labeled per the cable schedule']],
    notes: 'Ready for the DSP and FOH commissioning visit once the mounts land.',
  },
]

/** Riverside (P-1057), commissioning */
const RIVERSIDE: Day[] = [
  {
    weather: 'Indoors only',
    work: [
      ['Proscenium Theater', 'Tuned the main system, delays and EQ set from FOH'],
      ['Control Booth', 'Verified the touch panel pages against the control matrix'],
    ],
    toolbox: 'Hearing protection during tuning',
  },
  {
    weather: 'Indoors only',
    work: [
      ['Orchestra Pit', 'Tested pit monitor mixes and the conductor camera feed'],
      ['Lighting Control', 'Patched the house lights into the console and tested presets'],
    ],
    delays: [['Power or network not ready', 3, 'Owner IT had not opened the VLAN for the lighting network until after lunch']],
  },
  {
    weather: 'Cloudy',
    work: [
      ['Studio Theater', 'Commissioned the black box patch panels and the portable rack'],
      ['Amp Room', 'Logged amp temperatures under load, all within spec'],
    ],
    photos: [['rack.svg', 'Amp room under load test']],
  },
  {
    weather: 'Clear',
    work: [
      ['Rehearsal Room A', 'Tested the record and playback system with the client'],
      ['Control System', 'Fixed two panel pages from the punch walk'],
    ],
    notes: 'Client training on the booth system set for next week.',
  },
]

/** Lakeside esports (P-1078), install */
const LAKESIDE: Day[] = [
  {
    weather: 'Clear',
    subs: [['Marco Velez', LOWVOLT, 8]],
    work: [
      ['Esports Arena', 'Set the stage LED wall frame and pulled power'],
      ['Server Room', 'Installed the core switch and the encoder rack'],
    ],
    toolbox: 'Lift operation and spotters',
  },
  {
    weather: 'Windy',
    subs: [['Marco Velez', LOWVOLT, 8]],
    work: [
      ['Esports Arena', 'Hung the LED wall panels, first half'],
      ['Shoutcast Booth', 'Mounted the caster displays and pulled mic lines'],
    ],
    delays: [['Site access', 2, 'Union hall event in the arena until 10, crew started in the booth']],
    photos: [['display.svg', 'LED wall, first half hung']],
  },
  {
    weather: 'Clear',
    subs: [['Marco Velez', LOWVOLT, 8]],
    work: [
      ['Esports Arena', 'Finished the LED wall, processor configured'],
      ['Media Lab 1', 'Installed 12 workstation displays and the lab audio'],
    ],
  },
]

/** The last n workdays before today, oldest first */
function lastWorkdays(today: ISODate, n: number): ISODate[] {
  const out: ISODate[] = []
  let d = shiftISO(today, -1)
  while (out.length < n) {
    const day = parseISO(d).getDay()
    if (day !== 0 && day !== 6) out.unshift(d)
    d = shiftISO(d, -1)
  }
  return out
}

export function seedSiteLogs(db: DemoDatabase, today: ISODate = todayISO()) {
  const plan: [projectId: string, days: Day[]][] = [
    ['p-p-1042', GRACE],
    ['p-p-1057', RIVERSIDE],
    ['p-p-1078', LAKESIDE],
  ]
  plan.forEach(([projectId, script]) => {
    const project = db.projects.find((p) => p.id === projectId)
    if (!project) return
    const pc = projectId.slice(2)
    const members = db.projectMembers.filter((m) => m.projectId === project.id)
    const lead = members.find((m) => m.role === 'lead')?.userId ?? project.pmId
    const field = members.filter((m) => m.role === 'lead' || m.role === 'installer').map((m) => db.users.find((u) => u.id === m.userId)!)
    const rooms = db.locations.filter((l) => l.projectId === project.id)
    const dates = lastWorkdays(today, script.length)
    const pos = db.purchaseOrders.filter((p) => p.projectId === project.id)
    const shipments = db.shipments.filter((s) => pos.some((p) => p.id === s.poId) && s.deliveredDate)

    script.forEach((day, di) => {
      const date = dates[di]
      const prev = di > 0 ? dates[di - 1] : shiftISO(date, -3)
      const id = `sl-${pc}-${di + 1}`
      // Deliveries that landed since the last log
      const deliveries: SiteLogDelivery[] = shipments
        .filter((s) => s.deliveredDate! > prev && s.deliveredDate! <= date)
        .map((s, i) => {
          const po = pos.find((p) => p.id === s.poId)!
          const lines = db.poLines.filter((l) => s.lineIds.includes(l.id))
          return {
            id: `${id}-dl${i}`,
            shipmentId: s.id,
            poNumber: po.number,
            description: lines.map((l) => `${l.qty} x ${l.partNumber}`).join(', '),
            condition: 'Good' as const,
            note: s.status === 'Received' ? 'Counted and checked in against the PO' : 'Signed for at the dock, count pending',
          }
        })
      const signedAt = `${date}T22:${String(10 + di).padStart(2, '0')}:00.000Z`
      const log: SiteLog = {
        id,
        projectId: project.id,
        date,
        status: 'signed',
        weather: day.weather,
        crew: [
          ...field.map((u, i) => ({ id: `${id}-c${i}`, userId: u.id, name: u.name, company: 'Diversified', hours: day.hours?.[i] ?? 8 })),
          ...(day.subs ?? []).map(([name, company, hours], i) => ({ id: `${id}-s${i}`, userId: null, name, company, hours })),
        ],
        work: day.work.map(([area, description], i) => ({
          id: `${id}-w${i}`,
          area,
          locationId: rooms.find((r) => r.room === area)?.id ?? null,
          description,
        })),
        delays: (day.delays ?? []).map(([cause, hoursLost, description], i) => ({ id: `${id}-d${i}`, cause, hoursLost, description })),
        deliveries,
        safety: { toolboxTalk: day.toolbox ?? '', incidents: 0, notes: day.safetyNote ?? '' },
        photos: (day.photos ?? []).map(([file, caption], i) => ({ id: `${id}-p${i}`, name: file.replace('.svg', ''), url: `/demo/site/${file}`, caption })),
        notes: day.notes ?? '',
        authorId: lead,
        signedById: lead,
        signedAt,
        createdAt: `${date}T13:00:00.000Z`,
        updatedAt: signedAt,
      }
      db.siteLogs.push(log)
    })
  })

  // Grace Fellowship's late shipment shows up in the crew's delay notes by PO number
  const late = findLateShipments(db, 'p-p-1042', today)[0]
  if (late) {
    db.siteLogs
      .filter((l) => l.projectId === 'p-p-1042')
      .forEach((l) =>
        l.delays.forEach((d) => {
          if (d.cause === 'Material not on site') d.description = d.description.replace('IMAG display mounts', `IMAG display mounts on ${late.po.number}`)
        }),
      )
  }
}
