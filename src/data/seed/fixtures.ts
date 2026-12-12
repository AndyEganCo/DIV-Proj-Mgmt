import type { ProjectStage, Region, WorkType } from '../types'

/**
 * Hand written demo fixtures. All people, clients and projects are fictional,
 * except Andy Egan (product owner). Gear names are real products so the demo
 * reads true to AV people.
 */

export interface PersonFixture {
  name: string
  title: string
  region: Region
  role: 'pm' | 'de' | 'programmer' | 'lead' | 'installer' | 'viewer' | 'cad'
  skills: WorkType[]
  admin?: boolean
}

export const PEOPLE: PersonFixture[] = [
  { name: 'Andy Egan', title: 'Product Owner', region: 'Faith & Performance', role: 'viewer', skills: ['As Built', 'Redlines'], admin: true },
  { name: 'Dana Whitfield', title: 'Director of Engineering', region: 'Faith & Performance', role: 'viewer', skills: [] },
  { name: 'Marcus Bell', title: 'Senior Project Manager', region: 'Faith & Performance', role: 'pm', skills: [] },
  { name: 'Erin Castillo', title: 'Project Manager', region: 'Faith & Performance', role: 'pm', skills: [] },
  { name: 'Tom Okafor', title: 'Project Manager', region: 'Media & Entertainment', role: 'pm', skills: [] },
  { name: 'Priya Raman', title: 'Senior Project Manager', region: 'Media & Entertainment', role: 'pm', skills: [] },
  { name: 'Leah Novak', title: 'Senior Consultant', region: 'Media & Entertainment', role: 'pm', skills: [] },
  { name: 'Jordan Pike', title: 'Lead Design Engineer', region: 'Faith & Performance', role: 'de', skills: ['CD DI', 'CD IFC', 'BOM Review', 'Commissioning'] },
  { name: 'Sam Rivera', title: 'Design Engineer', region: 'Faith & Performance', role: 'de', skills: ['CD DI', 'CD IFC', 'Site Visit'] },
  { name: 'Hannah Cho', title: 'Design Engineer', region: 'Faith & Performance', role: 'de', skills: ['CD DI', 'CD IFC', 'BOM Review'] },
  { name: 'Ben Archer', title: 'Design Engineer', region: 'Faith & Performance', role: 'de', skills: ['CD IFC', 'On Site', 'Commissioning'] },
  { name: 'Olivia Grant', title: 'Senior Design Engineer', region: 'Media & Entertainment', role: 'de', skills: ['CD DI', 'CD IFC', 'Training'] },
  { name: 'Victor Huang', title: 'Design Engineer', region: 'Media & Entertainment', role: 'de', skills: ['CD DI', 'BOM Review', 'Site Visit'] },
  { name: 'Maya Brooks', title: 'Design Engineer', region: 'Media & Entertainment', role: 'de', skills: ['CD IFC', 'Commissioning', 'On Site'] },
  { name: 'Caleb Turner', title: 'Design Engineer', region: 'Faith & Performance', role: 'de', skills: ['CD DI', 'CD IFC'] },
  { name: 'Nina Petrov', title: 'Systems Engineer', region: 'Media & Entertainment', role: 'de', skills: ['Commissioning', 'Training', 'On Site'] },
  { name: 'Ryan Feld', title: 'Senior Programmer', region: 'Faith & Performance', role: 'programmer', skills: ['Programming', 'Commissioning', 'On Site'] },
  { name: 'Aisha Morgan', title: 'Programmer', region: 'Media & Entertainment', role: 'programmer', skills: ['Programming', 'Commissioning'] },
  { name: 'Diego Santos', title: 'Programmer', region: 'Faith & Performance', role: 'programmer', skills: ['Programming', 'Training'] },
  { name: 'Grace Liu', title: 'Programmer', region: 'Media & Entertainment', role: 'programmer', skills: ['Programming', 'On Site'] },
  { name: 'Wes Harlan', title: 'Install Lead', region: 'Faith & Performance', role: 'lead', skills: ['On Site'] },
  { name: 'Tasha King', title: 'Install Lead', region: 'Media & Entertainment', role: 'lead', skills: ['On Site'] },
  { name: 'Luis Ortega', title: 'Installer', region: 'Faith & Performance', role: 'installer', skills: ['On Site'] },
  { name: 'Kyle Dempsey', title: 'Installer', region: 'Media & Entertainment', role: 'installer', skills: ['On Site'] },
  { name: 'Arjun Mehta', title: 'Design Engineer, GCC', region: 'GCC India', role: 'de', skills: ['FP DI', 'FP IFC', 'Change Order'] },
  { name: 'Kavya Iyer', title: 'Design Engineer, GCC', region: 'GCC India', role: 'de', skills: ['CD DI', 'CD IFC'] },
  { name: 'Rohan Das', title: 'CAD Designer, GCC', region: 'GCC India', role: 'cad', skills: ['Redlines', 'CD IFC'] },
  { name: 'Sneha Kulkarni', title: 'CAD Designer, GCC', region: 'GCC India', role: 'cad', skills: ['Redlines', 'CD DI'] },
  { name: 'Vikram Rao', title: 'Design Engineer, GCC', region: 'GCC India', role: 'de', skills: ['FP DI', 'FP IFC', 'BOM Review'] },
  { name: 'Meera Nair', title: 'CAD Designer, GCC', region: 'GCC India', role: 'cad', skills: ['Redlines'] },
  { name: 'Paul Jensen', title: 'Operations Manager', region: 'Corporate', role: 'viewer', skills: [] },
]

export interface ProjectFixture {
  code: string
  number: string
  name: string
  client: string
  site: string
  region: Region
  stage: ProjectStage
  /** days relative to today */
  startOffset: number
  installOffset: number
  completionOffset: number
  pm: string
  color: string
  buildings: { building: string; rooms: string[] }[]
}

export const PROJECTS: ProjectFixture[] = [
  {
    code: 'P-1042',
    number: 'HOWATLAN-0021142',
    name: 'Grace Fellowship Worship Center',
    client: 'Grace Fellowship Church',
    site: '4100 Peachtree Pkwy, Suwanee, GA',
    region: 'Faith & Performance',
    stage: 'install',
    startOffset: -160,
    installOffset: -21,
    completionOffset: 45,
    pm: 'Marcus Bell',
    color: '#0762C8',
    buildings: [
      { building: 'Worship Center', rooms: ['Main Auditorium', 'FOH Booth', 'Broadcast Control', 'Green Room', 'Stage'] },
      { building: 'Student Building', rooms: ['Youth Room', 'Cafe', 'Classroom 204'] },
    ],
  },
  {
    code: 'P-1057',
    number: 'HOWATLAN-0021157',
    name: 'Riverside Performing Arts Center',
    client: 'City of Riverside Arts Commission',
    site: '220 River Walk Dr, Fort Worth, TX',
    region: 'Faith & Performance',
    stage: 'commissioning',
    startOffset: -240,
    installOffset: -75,
    completionOffset: 14,
    pm: 'Erin Castillo',
    color: '#141A55',
    buildings: [
      { building: 'Main Hall', rooms: ['Proscenium Theater', 'Orchestra Pit', 'Control Booth', 'Amp Room'] },
      { building: 'Black Box', rooms: ['Studio Theater', 'Rehearsal Room A'] },
    ],
  },
  {
    code: 'P-1063',
    number: 'HOWATLAN-0021163',
    name: 'Northgate Arena Broadcast Upgrade',
    client: 'Northgate Sports & Entertainment',
    site: '1 Arena Plaza, Newark, NJ',
    region: 'Media & Entertainment',
    stage: 'engineering',
    startOffset: -60,
    installOffset: 70,
    completionOffset: 150,
    pm: 'Priya Raman',
    color: '#5B4BD6',
    buildings: [
      { building: 'Arena', rooms: ['Production Control Room', 'Replay Room', 'Center Hung Display', 'Ribbon Boards', 'TOC'] },
    ],
  },
  {
    code: 'P-1071',
    number: 'HOWATLAN-0021171',
    name: 'Harbor Point Church Campus Refresh',
    client: 'Harbor Point Community Church',
    site: '800 Harbor Point Rd, Nashville, TN',
    region: 'Faith & Performance',
    stage: 'procurement',
    startOffset: -90,
    installOffset: 28,
    completionOffset: 95,
    pm: 'Marcus Bell',
    color: '#3F7C99',
    buildings: [
      { building: 'Sanctuary', rooms: ['Sanctuary', 'FOH', 'Video Control', 'Lobby'] },
      { building: 'Children\'s Wing', rooms: ['Kids Theater', 'Check In'] },
    ],
  },
  {
    code: 'P-1078',
    number: 'HOWATLAN-0021178',
    name: 'Lakeside University Esports and Media Lab',
    client: 'Lakeside University',
    site: '5500 Campus Dr, Irvine, CA',
    region: 'Media & Entertainment',
    stage: 'install',
    startOffset: -120,
    installOffset: -7,
    completionOffset: 60,
    pm: 'Tom Okafor',
    color: '#00ABFA',
    buildings: [
      { building: 'Student Union', rooms: ['Esports Arena', 'Shoutcast Booth', 'Media Lab 1', 'Media Lab 2', 'Server Room'] },
    ],
  },
  {
    code: 'P-1085',
    number: 'HOWATLAN-0021185',
    name: 'Metro Broadcast Center Control Room',
    client: 'Metro Broadcast Group',
    site: '75 Fifth St NW, Atlanta, GA',
    region: 'Media & Entertainment',
    stage: 'handoff',
    startOffset: -14,
    installOffset: 120,
    completionOffset: 210,
    pm: 'Leah Novak',
    color: '#0046D0',
    buildings: [{ building: 'Broadcast Center', rooms: ['Control Room A', 'Studio 1', 'Edit Bay 3', 'Master Control'] }],
  },
]

export const ACTIVITY_AREAS = [
  'Video Routing & Switching',
  'Audio Systems',
  'Lighting & Rigging',
  'Control Systems',
  'Network & IT',
  'Display & Projection',
  'Broadcast & Streaming',
  'Power & Infrastructure',
  'Cable & Termination',
  'Client / Owner Coordination',
]

export const SYSTEMS = [
  'Video Switching',
  'Audio DSP',
  'Intercom',
  'Lighting Control',
  'Control System',
  'Network',
  'Streaming Encoders',
  'Cameras',
  'PA / Loudspeakers',
  'Display Walls',
]

export const REASONS = [
  'Client Request',
  'Design Conflict',
  'Code / Compliance',
  'Coordination',
  'Cost',
  'Schedule',
  'Risk',
  'Information Needed',
]

/** Realistic AV issue templates: [title, activity area index, system index, reason index, next step] */
export const ISSUE_TEMPLATES: [string, number, number, number, string][] = [
  ['Confirm conduit path from FOH to stage box', 8, 8, 3, 'GC to confirm sleeve locations on level 2'],
  ['DSP firmware mismatch with design file', 1, 1, 1, 'Programmer to roll back to approved firmware'],
  ['LED wall power circuit not delivered', 7, 9, 3, 'Electrician to land 3 dedicated 30A circuits'],
  ['Camera 3 position blocked by new speaker cluster', 6, 7, 1, 'DE to propose alternate mount on catwalk'],
  ['Owner wants second confidence monitor at pulpit', 9, 9, 0, 'Price as change order'],
  ['Fiber patch panel labels do not match drawings', 8, 5, 3, 'Lead to relabel per rev C cable schedule'],
  ['Intercom beltpacks dropping in balcony', 1, 2, 6, 'Add antenna splitter and re-survey RF'],
  ['Network switch VLANs not configured by IT', 4, 5, 7, 'Send VLAN plan to owner IT for approval'],
  ['Projector lamp hours high on delivered unit', 5, 9, 6, 'RMA with vendor'],
  ['Stage pocket count short by 2 versus IFC', 8, 8, 1, 'Add two pockets, update as builts'],
  ['Lighting console showfile needs house cue list', 2, 3, 0, 'Meet with production director'],
  ['Rack 3 thermal load over spec', 7, 5, 6, 'Add fan panel and re-check'],
  ['Streaming encoder audio out of sync by 3 frames', 6, 6, 1, 'Adjust delay in DSP and verify on stream'],
  ['Touch panel layout needs owner approval', 3, 4, 7, 'Send screenshots to owner rep'],
  ['Loudspeaker rigging points need structural sign off', 2, 8, 2, 'Structural engineer letter required before fly'],
  ['Replay server licence not activated', 6, 0, 7, 'Vendor to issue licence key'],
  ['Wireless mic frequencies conflict with venue TV channels', 1, 1, 2, 'Rescan and coordinate with venue'],
  ['Control room desk millwork cutouts wrong size', 9, 4, 3, 'Send revised cutout drawing to millwork vendor'],
  ['Video router crosspoints missing for broadcast feed', 0, 0, 1, 'Update router config and test'],
  ['Floor box covers wrong finish', 9, 8, 0, 'Order brushed steel covers'],
  ['Owner IT requires firewall rules for remote support', 4, 5, 2, 'Submit port list to owner IT'],
  ['Amp rack AC not balanced across phases', 7, 8, 6, 'Rebalance per power riser'],
  ['Training date not confirmed with volunteers', 9, 4, 5, 'PM to schedule with tech director'],
  ['Display wall seam visible in bright scenes', 5, 9, 6, 'Run colour calibration'],
  ['PTZ camera presets lost after power cycle', 6, 7, 6, 'Programmer to save presets to controller'],
  ['Missing as built for Classroom 204', 9, 4, 5, 'CAD to update and reissue'],
  ['Choir mic cabling run exceeds max length', 8, 1, 1, 'Add Dante endpoint near choir loft'],
  ['GC ceiling grid conflicts with projector mount', 9, 9, 3, 'Coordinate with GC superintendent on site'],
  ['Intercom matrix needs second IFB for talent', 6, 2, 0, 'Price and add to CO-003'],
  ['Spare parts list not delivered to owner', 9, 4, 7, 'Assemble per closeout checklist'],
]

export const VENDORS = [
  'Northline AV Supply',
  'Crestview Distribution',
  'Summit Pro Audio',
  'BroadcastSource Direct',
  'Keystone Lighting Supply',
]

export const GEAR: { part: string; manufacturer: string; description: string }[] = [
  { part: 'CORE-110F', manufacturer: 'QSC', description: 'Q-SYS Core 110f audio, video and control processor' },
  { part: 'ULXD4Q-G50', manufacturer: 'Shure', description: 'Quad channel digital wireless receiver' },
  { part: 'ATEM-CONST-8K', manufacturer: 'Blackmagic Design', description: 'ATEM Constellation 8K live production switcher' },
  { part: 'CP4N', manufacturer: 'Crestron', description: '4-Series control system' },
  { part: 'ARCADIA-C', manufacturer: 'Clear-Com', description: 'Arcadia central station intercom' },
  { part: 'ION-XE20', manufacturer: 'ETC', description: 'Ion Xe 20 lighting console' },
  { part: 'UDX-4K32', manufacturer: 'Barco', description: '31,000 lumen 4K laser projector' },
  { part: 'M4250-26G4F', manufacturer: 'Netgear', description: 'AV over IP managed switch, 26 port PoE+' },
  { part: 'AW-UE160', manufacturer: 'Panasonic', description: '4K PTZ camera' },
  { part: 'K2-LA', manufacturer: 'L-Acoustics', description: 'K2 line array element' },
  { part: 'LA12X', manufacturer: 'L-Acoustics', description: 'Amplified controller' },
  { part: 'DM-NVX-363', manufacturer: 'Crestron', description: 'DM NVX network AV encoder/decoder' },
  { part: 'ST-1100', manufacturer: 'Middle Atlantic', description: '44RU equipment rack' },
  { part: 'BMC-12G', manufacturer: 'Blackmagic Design', description: '12G-SDI fiber converter' },
  { part: 'MX-55', manufacturer: 'Samsung', description: '55 inch commercial display' },
]

export const CARRIERS = ['UPS', 'FedEx', 'R+L Carriers', 'Estes Freight', 'Old Dominion']

export const CONTACTS = [
  { name: 'Pastor James Holloway', email: 'jholloway@gracefellowship.example', company: 'Grace Fellowship Church', role: 'Owner rep' },
  { name: 'Carla Mendes', email: 'cmendes@brightbuild.example', company: 'BrightBuild Construction', role: 'GC project manager' },
  { name: 'Steve Park', email: 'spark@riversidearts.example', company: 'City of Riverside Arts Commission', role: 'Facilities engineer' },
  { name: 'Alicia Romero', email: 'aromero@northgate.example', company: 'Northgate Sports & Entertainment', role: 'Director of broadcast' },
  { name: 'Ken Watanabe', email: 'kwatanabe@lakeside.example', company: 'Lakeside University', role: 'IT director' },
  { name: 'Beth Sullivan', email: 'bsullivan@harborpoint.example', company: 'Harbor Point Community Church', role: 'Technical director' },
  { name: 'Marco Bianchi', email: 'mbianchi@metrobroadcast.example', company: 'Metro Broadcast Group', role: 'Chief engineer' },
]
