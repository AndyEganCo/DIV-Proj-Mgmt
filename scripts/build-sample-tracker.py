"""
Builds public/samples/project-issues-tracker-sample.xlsx: a Project Issues
Tracker workbook in the format teams use today, filled with fictional data for
the Metro Broadcast Center Control Room demo project (HOWATLAN-0021185).

It is meant to exercise the importer: title rows above the header, the template
example row, blank rows, typed dates, an unknown status, a duplicate task number,
a row with no short description and names that are not in the directory.

Run: python3 scripts/build-sample-tracker.py
"""
from datetime import date
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.worksheet.datavalidation import DataValidation

HEADERS = [
    'TASK NUM', 'ACTIVITY-AREA', 'SHORT DESC', 'CONCEPT-SYST', 'OWNER-PM', 'MOTIVE', 'START DATE', 'DUE DATE',
    'STATUS', 'CLOSED', 'PRIORITY', 'DETAILS', 'UPDATE-NEXT', 'ASSIGNED TO', 'RESPONSIBLE', 'INFORM-COMPLETE',
    'CONSULTED', 'Include in Meeting Agenda', 'Inform (Keep in the loop)',
]

D = date
# fmt: TASK NUM, AREA, SHORT DESC, SYST, OWNER, MOTIVE, START, DUE, STATUS, CLOSED, PRIORITY, DETAILS, UPDATE-NEXT,
#      ASSIGNED, RESPONSIBLE, INFORM-COMPLETE, CONSULTED, AGENDA, INFORM
ROWS = [
    ['T-101', 'Client / Owner Coordination', 'Confirm control room furniture vendor and lead time', 'Control System', 'Leah Novak', 'Schedule',
     D(2026, 11, 18), D(2026, 12, 4), 'Complete', D(2026, 12, 3), 'High',
     'Owner is choosing between two console vendors. Our rack cutouts depend on the choice.', 'Owner picked the Evans console. Cutout drawing sent.',
     'Olivia Grant', 'Leah Novak', 'Leah Novak', 'Marco Bianchi', '', 'Dana Whitfield'],
    ['T-102', 'Video Routing & Switching', 'Router frame size for 12G upgrade path', 'Video Switching', 'Leah Novak', 'Design Conflict',
     D(2026, 11, 20), D(2026, 12, 18), 'In Progress', None, 'Critical',
     'Owner wants room to grow to 12G later. Current 288 square frame fills on day one.', 'DE pricing the 576 frame as an alternate. Need answer before IFC.',
     'Olivia Grant', 'Victor Huang', 'Leah Novak', 'Marco Bianchi', 'Y', 'Dana Whitfield, Andy Egan'],
    ['T-103', 'Network & IT', 'ST 2110 network design needs owner IT review', 'Network', 'Leah Novak', 'Information Needed',
     D(2026, 11, 21), D(2026, 12, 15), 'Waiting', None, 2,
     'Owner IT has to approve the spine and leaf design and the PTP grandmaster location.', 'Sent design pack Dec 2. Waiting on IT review meeting.',
     'Victor Huang', '', 'Leah Novak', 'Marco Bianchi', 'Y', ''],
    ['T-104', 'Power & Infrastructure', 'Control Room A UPS sizing', 'Network', 'L. Novak', 'Risk',
     D(2026, 11, 24), D(2027, 1, 8), 'Not Started', None, 'Medium',
     'Rack load from the BOM is 14.2 kW. Existing UPS is 10 kVA.', 'Get the electrical one line from the GC.',
     'Maya Brooks', '', 'Leah Novak', 'Carla Mendes', '', ''],
    [None] * 19,
    ['T-105', 'Broadcast & Streaming', 'Multiviewer layouts for master control', 'Video Switching', 'Leah Novak', 'Client Request',
     D(2026, 11, 25), D(2027, 1, 15), 'Not Started', None, 'Low',
     'Chief engineer wants 4 layouts saved as presets.', 'Collect layout sketches from the owner.',
     'Aisha Morgan', '', '', 'Marco Bianchi', '', ''],
    ['T-106', 'Cable & Termination', 'Cable tray fill in the Studio 1 ceiling', 'Network', 'Leah Novak', 'Coordination',
     D(2026, 11, 30), D(2026, 12, 11), 'In Progress', None, 'High',
     'GC tray drawings show 40 percent fill before our pull. Our fiber and SDI adds about 35 percent.', 'Walk the ceiling with the GC super on Thursday.',
     'Rick Alvarez (GC super)', 'Tasha King', 'Leah Novak', '', 'X', ''],
    ['T-107', 'Audio Systems', 'Intercom panel count for Control Room A', 'Intercom', 'Leah Novak', 'Client Request',
     D(2026, 12, 1), '1/15/2027', 'Not Started', None, 'Medium',
     'Owner asked for two more key panels at the producer desk.', 'Price as change order and send to owner.',
     'Nina Petrov', '', 'Leah Novak', 'Marco Bianchi', '', ''],
    ['T-108', 'Display & Projection', 'Monitor wall mount height in Control Room A', 'Display Walls', 'Leah Novak', 'Design Conflict',
     D(2026, 12, 2), 'TBD', 'Not Started', None, 'Medium',
     'Sightline study shows the bottom row is blocked by the console.', 'DE to redo the sightline with the new console height.',
     'Olivia Grant', '', '', '', '', ''],
    ['T-109', 'Client / Owner Coordination', 'Owner wants a tour of a similar room before IFC', 'Control System', 'Leah Novak', 'Client Request',
     D(2026, 12, 3), D(2026, 12, 9), 'Cancelled', D(2026, 12, 8), 'Low',
     'Tour was offered at the Atlanta office.', 'Owner declined, schedule did not work.',
     'Leah Novak', '', '', '', '', ''],
    ['T-110', 'Network & IT', 'Remote support VPN for Diversified service', 'Network', 'Leah Novak', 'Code / Compliance',
     D(2026, 12, 3), D(2026, 12, 30), 'Need quote', None, 'Medium',
     'Owner IT will only allow a vendor VPN through their own appliance.', 'Ask service team what they need for remote support.',
     'Victor Huang', '', 'Leah Novak', '', '', 'Paul Jensen'],
    ['T-111', 'Video Routing & Switching', 'Edit Bay 3 needs a return feed from the router', 'Video Switching', 'Leah Novak', 'Client Request',
     D(2026, 12, 4), D(2026, 12, 22), 'In Progress', None, 'Medium',
     'Editor wants program return on a confidence monitor.', 'Add a router output and a decoder to the BOM.',
     'Olivia Grant', '', '', '', 'Y', ''],
    ['T-111', 'Lighting & Rigging', 'Studio 1 lighting grid load rating', 'Lighting Control', 'Leah Novak', 'Code / Compliance',
     D(2026, 12, 4), D(2027, 1, 6), 'Not Started', None, 'High',
     'Need the structural rating of the existing pipe grid before we hang anything new.', 'Request the structural letter from the owner.',
     'Maya Brooks', '', 'Leah Novak', 'Carla Mendes', 'Y', ''],
    ['', '', '', '', '', '', D(2026, 12, 5), '', '', '', '', 'Owner mentioned a second studio. Not scoped yet.', '', '', '', '', '', '', ''],
    ['T-113', 'Control Systems', 'Touch panel page flow sign off', 'Control System', 'Leah Novak', 'Information Needed',
     D(2026, 12, 7), D(2027, 1, 20), 'Not Started', None, 4,
     'Programmer has a draft page flow for the producer panel.', 'Review with the chief engineer at the next meeting.',
     'Aisha Morgan', 'Ryan Feld', 'Leah Novak', 'Marco Bianchi', '', ''],
    ['T-114', 'Broadcast & Streaming', 'Closed caption encoder placement', 'Streaming Encoders', 'Leah Novak', 'Code / Compliance',
     D(2026, 12, 8), D(2026, 12, 23), 'Not Started', None, 'High',
     'FCC captioning needs to be inserted before the master control switcher.', 'Confirm caption vendor with the owner.',
     'Victor Huang', '', 'Leah Novak', 'Marco Bianchi; Jen Ostrowski', 'Y', ''],
    [None] * 19,
    ['T-115', 'Cable & Termination', 'Fiber count between TOC and Control Room A', 'Network', 'Leah Novak', 'Design Conflict',
     D(2026, 12, 9), D(2027, 1, 13), 'Not Started', None, 'Medium',
     'Backbone drawing shows 24 strands. We need 48 with spares.', 'Ask the GC to price a second 24 strand cable.',
     'Tasha King', '', 'Leah Novak', 'Carla Mendes', '', ''],
    ['T-116', 'Audio Systems', 'Loudness monitoring on program outputs', 'Audio DSP', 'Leah Novak', 'Client Request',
     D(2026, 12, 10), D(2027, 1, 29), 'Not Started', None, 'Low',
     'Chief engineer wants a meter for each program output.', 'Add to the BOM review list.',
     'Nina Petrov', '', '', '', '', 'Dana W'],
]

wb = Workbook()
intro = wb.active
intro.title = 'Instructions'
intro['A1'] = 'Project Issues Tracker'
intro['A1'].font = Font(bold=True, size=14)
intro['A3'] = 'Log every open item on the Tracker tab. One row per issue. Keep the task number when an item is closed.'
intro['A4'] = 'Use the Lists tab for activity areas, systems and motives. Put names as First Last.'

ws = wb.create_sheet('Tracker')
ws['A1'] = 'PROJECT ISSUES TRACKER'
ws['A1'].font = Font(bold=True, size=14)
ws['A2'] = 'Project: Metro Broadcast Center Control Room'
ws['A3'] = 'D365: HOWATLAN-0021185    PM: Leah Novak'

header_row = 5
navy = PatternFill('solid', fgColor='001E62')
for c, h in enumerate(HEADERS, start=1):
    cell = ws.cell(row=header_row, column=c, value=h)
    cell.font = Font(bold=True, color='FFFFFF')
    cell.fill = navy
    cell.alignment = Alignment(wrap_text=True, vertical='center')

example = ['EX', 'Audio Systems', 'Example: wireless mic RF conflict', 'Audio DSP', 'PM name', 'Coordination', D(2026, 1, 1), D(2026, 1, 8),
           'In Progress', None, 'High', 'What is wrong and where.', 'What happens next and who does it.', 'Name', 'Name', 'Name', 'Name', 'Y', 'Name']
grey = Font(italic=True, color='808080')
for c, v in enumerate(example, start=1):
    cell = ws.cell(row=header_row + 1, column=c, value=v)
    cell.font = grey

date_cols = {7, 8, 10}
for r, row in enumerate(ROWS, start=header_row + 2):
    for c, v in enumerate(row, start=1):
        if v is None or v == '':
            continue
        cell = ws.cell(row=r, column=c, value=v)
        if c in date_cols and isinstance(v, date):
            cell.number_format = 'm/d/yyyy'
        if c in (12, 13):
            cell.alignment = Alignment(wrap_text=True, vertical='top')

# Formatted but empty rows below the data, as in the real template
for r in range(header_row + 2 + len(ROWS), header_row + 2 + len(ROWS) + 10):
    ws.cell(row=r, column=7).number_format = 'm/d/yyyy'

widths = [10, 24, 44, 18, 16, 18, 12, 12, 14, 12, 10, 48, 48, 20, 18, 18, 24, 12, 24]
for i, w in enumerate(widths):
    ws.column_dimensions[chr(65 + i)].width = w
ws.freeze_panes = ws.cell(row=header_row + 1, column=4)

dv = DataValidation(type='list', formula1='"Not Started,In Progress,Waiting,On Hold,Complete,Cancelled"', allow_blank=True)
ws.add_data_validation(dv)
dv.add(f'I{header_row + 1}:I200')

lists = wb.create_sheet('Lists')
lists['A1'] = 'STATUS'
for i, s in enumerate(['Not Started', 'In Progress', 'Waiting', 'On Hold', 'Complete', 'Cancelled'], start=2):
    lists.cell(row=i, column=1, value=s)
lists['B1'] = 'PRIORITY'
for i, s in enumerate(['Critical', 'High', 'Medium', 'Low'], start=2):
    lists.cell(row=i, column=2, value=s)

out = Path(__file__).resolve().parent.parent / 'public' / 'samples' / 'project-issues-tracker-sample.xlsx'
wb.save(out)
print(f'Wrote {out}')
