# Div document templates

How the app produces Div documents from data it already holds, so nothing is typed twice. A PM opens a project's **Generate** tab, picks a template, optionally starts from an issue, a register document or a transmittal, reviews the filled fields next to a Div-formatted preview, then downloads the native file, prints to PDF, and files both to the project's SharePoint folder (mocked).

Source: a real Div project's SharePoint "Project" library (DPC folder tree), read only. Templates and filled examples were read for fields, layout and use. No client content is copied: seed data stays fictional.

Code: `src/data/api/docgen.ts` (forms, drafts, math, numbering, file names, filing), `src/features/docgen/` (screens, previews, exporters, guides), seed in `src/data/seed/docgen.ts`, types `GeneratedDocument` and the `*Form` types in `src/data/types.ts`.

## What we found in the project folder

| Document | Template in the folder | Filled examples | Folder | Native format | Built here |
| --- | --- | --- | --- | --- | --- |
| Change order ("Contract modification") | `1600-CHANGE_ORDERS/Change Order Template.xlsx` | CO-01 to CO-07, each in its own `CO-NN - title` folder with xlsx, PDF and vendor quotes | 1600 | xlsx, sent as PDF | Yes |
| RFI | `Diversified RFI.docx` | RFI-01 to RFI-11, each in `RFI-NN title` with docx, PDF and `(Response) ...pdf` | 1450 | docx, sent as PDF | Yes |
| RFI tracker | `RFI Tracker <date>.xlsx` (RFI Log, Review Notes, Sources) | Weekly copies | 1450 | xlsx | RFI thread (`buildRfiLog`) |
| Submittal transmittal | GC's transmittal on the returned submittal (Submittal no 274116-1.8F, We are sending, Submitted for, Due date, reviewer stamp) | Submittals tracker PDF | 4100 | PDF | Yes, Div cover in the same layout |
| Implementation kickoff and turnover | `Implementation Kickoff and Turnover Form v1 2.2023.pdf` plus instructions | Blank form | 1500 | PDF form | Yes |
| Status report | `ProjectStatusReport_Template V4/V7.html` plus a JSON data file per week | Weekly PDFs | 1410 | HTML to PDF | Status report tab (already built) |
| Cost change tracker | `Cost Change Tracker - <project>.xlsx` (sold vs updated cost and price per line, CO number) | Dated copies | 1600 | xlsx | Later, from D365 IR told vs sold |
| Submittal task tracker | `Submittal Task Tracker.xlsx` (task, workstream, owner, priority, status, dates, depends on) | One | 1300 | xlsx | Covered by issues and schedule |
| Meeting notes | Teams transcript docx, no template | One | 1440 | docx | Meeting tab agenda export |
| Good to order / first order items | D365 Items Required export | Dated copies | 1122 | xlsx | D365 IR equipment view |
| Drawing QC log | `<project>_v4_<date>_QC_Log.xlsx` (ID, type, sheet, page, finding, visual check, fix) | Three | 2242 | xlsx | drawing-qc skill |
| Closeout checklist | Link to the KB (`Closeout Checklist.url`) | none | 4340 | SharePoint list | Checklists |

## Change order

Template sheet layout (print area A1:I86, cost columns K to N outside it):

| Template field | Cell | Filled from |
| --- | --- | --- |
| CLIENT, ATTN, ADDRESS x2 | B12:C15 | Client organization, first client contact, project site address |
| CONTRACT MODIFICATION / CHANGE ORDER # | F12:F13 | Next CO number after the register and earlier drafts (`CO-NN`) |
| PROJECT IMPACT: schedule, equipment, services, other | F16:G19 | Set when lines exist; PM ticks the rest |
| Reason: client request, scope change | F20:G21 | PM |
| SHIP TO: Norcross, client site, other | H15:I17 | Default client site |
| TERMS: Bill complete, 50/40/10, other | H19:I21 | Default 50/40/10 (standard, no approval) |
| CLIENT NAME, INTERNAL PROJECT NUMBER, MODIFICATION NUMBER | D17:D19 | Project name, D365 project number, CO number |
| PROJECT MANAGER, ACCOUNT MANAGER | D20:D21 | Project PM and account exec |
| SUBMISSION DATE, WRITTEN BY | D22:D23 | Today, signed in user |
| MODIFICATION TITLE | F23 | Source issue or register CO title; real titles name the RFI ("... per RFI0209") |
| Narrative summary | B26 | Source issue text; PM edits |
| Equipment lines: item, manufacturer, model, description, qty, unit price, extended price | B30:H59 | Source CO value, or PM lines. Credits are negative qty. Room or rack in parentheses |
| Unit cost, margin %, margin calc, ext. cost, notes | K:O | PM. Unit price = cost / (1 - margin), extended = price x qty |
| Professional services: ENG, PM, PC, INSTALL LEAD, INSTALL TECH, G&A | B63:H72 | Standard rows with demo hourly costs, qty 0 |
| NET MODIFICATION PRICE IMPACT | H75 | Equipment + services |
| BASE CONTRACT VALUE | H76 | Project contract value (D365) |
| PRIOR MODIFICATIONS VALUE | H77 | Sum of other COs in the register |
| CURRENT PROJECT VALUE | H78 | Net + base + prior |
| Completion date before and after | B75, B77 | Substantial completion |
| Internal rules | K19, K79 | Margin under 20% or Bill complete over $25k needs approval (shown as a warning, not printed) |
| CO checklist | K80:K86 | Shown in the guide and in the xlsx |

Export: xlsx with the same grid and live formulas, cost columns outside a print area of A:I, fit to one page wide; PDF through the print view. Filed as `<7 digit project #> - <short name> CO<n> [RFI<nn>] <title> <MMDDYY>.xlsx` and `.pdf` in `1600-CHANGE_ORDERS/CO-NN - <title>/`. Filing a new CO also adds it to the document register (value from the net impact), so financials and the status report see it.

## RFI

| Form field | Filled from |
| --- | --- |
| RFI # (two digits) | Next RFI number for the project |
| SUBMITTED TO | GC contact, "Company / name" (real RFIs name the GC and the consultant) |
| DATE, NEEDED BY | Today, plus four days |
| SUBMITTED BY (top) | One Diversified |
| PROJECT, PROJECT # | Project name with "- AV", D365 project number |
| RFI DESCRIPTION | Opening line naming who it is for, numbered items (question, reference, proposal), closing line "For each item above, please confirm the proposed change or advise." Starts from the source issue text and location |
| ATTACHMENTS | N/A by default |
| SUBMITTED BY (bottom) | Signed in user |
| RESPONSE TO RFI, RESPONSE BY, DATE | Filled when the answer comes back |

Export: docx in the form's two column table with gray (#7B7B7B) section bands and the Circle D header; PDF through print. Filed as `Diversified RFI-NN <project #> <short name> - <title>.docx` and `.pdf` in `1450-RFI/RFI-NN <title>/`.

## Submittal transmittal

| Field | Filled from |
| --- | --- |
| Number | Next `TR-NN`; overwrite with the GC register number (for example 274116-1.8F) |
| Project, To, Attn, address | Project, GC contact, site address |
| Re | Document title |
| We are sending | Drawing set: shop drawings; submittal: product data |
| Submitted for | Review and approval |
| Due date | Today plus 14 days |
| Items: no, name, revision, type, copies | Register document and revision (from the transmittal record or the current revision) |
| Remarks, CC | Transmittal note and distribution, or the revision change summary |

Filed as `<7 digit #> <short name> Transmittal <no> <re>.docx` and `.pdf` in `4000-ISSUED_DOCS/4100-PROJECT_SUBMITTALS/`.

## Implementation kickoff and turnover

Project information (customer, project, sales exec, number, PM, value, coordinator, shop location, engineer, delivery location, racks, systems), hours (fab, control, DSP, shop testing, field commissioning), dates (rack test, rack ship, client turnover, first operations), engineering deliverables (drawing, runlist, BoM and schedule release), and the form's 17 yes or no questions word for word, in four sections. Filled from the project, team, register (first IFC drawing and BOM revision dates) and install dates. Filed in `1500-SCHEDULE/`.

## Plugging into other areas

The generator takes plain forms, so other areas feed it through small adapters instead of a second copy of their data:

- Change orders (done): `changeOrderToForm(db, changeOrderId, userId)` lays out a CO from the change order log in the Contract modification template. Equipment and other lines go to the equipment table, labor lines fold into the template's service rows by role (Programmer gets its own row), margin per line comes from cost and price, schedule days move the completion date, and an RFI source fills the RFI reference. Prior modifications are the other signed COs. Terms, ship to and attention are not on the CO record and keep the form defaults. Numbers follow the log (CO-001). Filing a CO from the log does not add a register document, since the CO workflow owns that.
- RFIs (done): `rfiToForm(db, rfiId)` in `src/data/api/docgen.ts` lays out a register RFI (subject, question, proposal, spec section and drawing ref, due date, latest logged answer) in the Div form, numbered from the register. Generated RFI numbers continue the register sequence so they never collide. An answered RFI with a cost impact is offered as the start of a CO, which fills the RFI reference, title and narrative. The RFI log export lives with the RFI workflow.
- Submittals (done): `submittalToTransmittal(db, submittalId, userId)` makes the cover sheet for the current submission (SUB number and revision, type, reviewer, due date, distribution as cc).
- Blank drafts: an RFI or CO started on the Generate tab without a register record (blank, or from an issue or RFI answer) creates one right away: a Draft RFI in the RFI log, or a requested CO in the CO log. Saving the form updates that record while it is still a draft (RFI) or being priced (CO); after that the RFI or CO page owns it. Deleting an unused draft removes a record it created, as long as nothing was sent or reviewed.
- D365 Items Required: CO credit and add lines can come from told vs sold differences once IR lines carry cost and price.
- SharePoint (later, Microsoft Graph): `fileGeneratedDocument` becomes an upload of the two files to the same folder path, with the old copy moved to the folder's Archive.
