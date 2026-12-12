import type { HandoffRole, Region } from '../types'

/**
 * Mock D365 data for the sales handoff. Fixed values, no random calls.
 */

export interface D365Conversion {
  code: string
  number: string
  name: string
  client: string
  site: string
  region: Region
  color: string
  opportunityNumber: string
  quoteNumber: string
  contractValue: number
  salesRep: { name: string; email: string }
  /** Roles sales named at handoff, by person name */
  team: Partial<Record<HandoffRole, string>>
  rooms: { building: string; rooms: string[] }
  /** Days from the convert date */
  installOffset: number
  completionOffset: number
}

export const BROOKE = { name: 'Brooke Halvorsen', email: 'brooke.halvorsen@onediversified.example' }
export const GRANT = { name: 'Grant Whitaker', email: 'grant.whitaker@onediversified.example' }
export const SOFIA = { name: 'Sofia Mendez', email: 'sofia.mendez@onediversified.example' }

/** Projects converted in the last few weeks, already in the hub. */
export const CONVERTED: (D365Conversion & { daysAgo: number; hour: number })[] = [
  {
    code: 'P-1092',
    number: 'HOWATLAN-0021301',
    name: 'Cornerstone Church Student Center',
    client: 'Cornerstone Church',
    site: '1200 Old Peachtree Rd, Duluth, GA',
    region: 'Faith & Performance',
    color: '#3F7C99',
    opportunityNumber: 'OPP-25-0418',
    quoteNumber: 'Q-25-1187 Rev 3',
    contractValue: 486250,
    salesRep: BROOKE,
    team: { pm: 'Erin Castillo' },
    rooms: { building: 'Student Center', rooms: ['Worship Room', 'Cafe Stage', 'Control Booth'] },
    installOffset: 95,
    completionOffset: 150,
    daysAgo: 1,
    hour: 15,
  },
  {
    code: 'P-1094',
    number: 'HOWATLAN-0021305',
    name: 'Westlake Medical Center Conference Suite',
    client: 'Westlake Health',
    site: '4400 Westlake Pkwy, Atlanta, GA',
    region: 'Corporate',
    color: '#5B4BD6',
    opportunityNumber: 'OPP-25-0402',
    quoteNumber: 'Q-25-1129 Rev 2',
    contractValue: 212800,
    salesRep: GRANT,
    team: { pm: 'Leah Novak', de: 'Victor Huang' },
    rooms: { building: 'Tower B', rooms: ['Boardroom', 'Training Room 1', 'Training Room 2'] },
    installOffset: 60,
    completionOffset: 90,
    daysAgo: 4,
    hour: 14,
  },
  {
    code: 'P-1096',
    number: 'HOWATLAN-0021309',
    name: 'Summit Sports Network Studio B',
    client: 'Summit Sports Network',
    site: '980 Marietta St NW, Atlanta, GA',
    region: 'Media & Entertainment',
    color: '#0762C8',
    opportunityNumber: 'OPP-25-0377',
    quoteNumber: 'Q-25-1042 Rev 5',
    contractValue: 1148000,
    salesRep: SOFIA,
    team: { pm: 'Priya Raman', de: 'Olivia Grant', lead: 'Tasha King' },
    rooms: { building: 'Studio Building', rooms: ['Studio B', 'Control Room B', 'Audio Suite 2', 'Rack Room'] },
    installOffset: 120,
    completionOffset: 200,
    daysAgo: 9,
    hour: 16,
  },
]

/**
 * Waiting in D365. syncConversionsFromD365() pulls these in as if sales had just converted
 * them, so the demo can show a conversion landing and the team being told.
 */
export const D365_PENDING: D365Conversion[] = [
  {
    code: 'P-1099',
    number: 'HOWATLAN-0021313',
    name: 'New Hope Chapel Sanctuary Audio',
    client: 'New Hope Chapel',
    site: '215 Ridge Rd, Alpharetta, GA',
    region: 'Faith & Performance',
    color: '#0046D0',
    opportunityNumber: 'OPP-25-0431',
    quoteNumber: 'Q-25-1219 Rev 1',
    contractValue: 318400,
    salesRep: BROOKE,
    team: { pm: 'Marcus Bell' },
    rooms: { building: 'Chapel', rooms: ['Sanctuary', 'FOH', 'Amp Room'] },
    installOffset: 75,
    completionOffset: 110,
  },
  {
    code: 'P-1101',
    number: 'HOWATLAN-0021317',
    name: 'Bayview Convention Center Ballroom',
    client: 'Bayview Convention Center',
    site: '600 Harbor Blvd, Savannah, GA',
    region: 'Corporate',
    color: '#141A55',
    opportunityNumber: 'OPP-25-0436',
    quoteNumber: 'Q-25-1233 Rev 2',
    contractValue: 742000,
    salesRep: GRANT,
    team: { pm: 'Tom Okafor', lead: 'Wes Harlan' },
    rooms: { building: 'Convention Hall', rooms: ['Grand Ballroom', 'Ballroom Control', 'Prefunction'] },
    installOffset: 110,
    completionOffset: 170,
  },
]

