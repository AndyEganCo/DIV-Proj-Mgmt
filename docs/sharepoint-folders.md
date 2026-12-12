# Project SharePoint folders (DPC structure)

Every Diversified project gets its own SharePoint site (the "DPC" site) with the same numbered folder tree. This page maps that tree, what goes in each folder, the file naming rules, and how the app should use it. The app's copy of the tree is `src/lib/dpcFolders.ts`; keep the two in step.

Sources: the "DPC Folder Structure" standard (rev 2022-04-14, kept as `0000-Project Folder Structure.pdf` at the root of every project library) and a real converted HOW project folder (about 650 files, mapped read only, December 2026). Where the real folder differs from the standard, it is called out under "In practice".

## Site layout

```
<project site>                         one site per project, named "<D365 project id> <project name>"
  Project                              document library, holds the numbered tree below
  PHOTOS                               library: site photos, named by location and date (yyyy-mm-dd)
  THIRD_PARTY                          library, only if requested: shared with people outside Diversified
```

OneDrive syncs the Project library as `OneDiversified-<site name>-Project`. The D365 project id (for example `HOWATLAN-0001234`) is the site key. The app stores the library URL as `Project.sharePointUrl` (mock: `https://diversified.sharepoint.example/sites/<number>/Project`).

The THIRD_PARTY library is turned on from the project's DPC Dashboard form ("Third Party" = Yes plus guest emails); the DPC site admins then set permissions by hand. That is the natural home for client portal files later.

## Numbering

Four digits. First digit = area, second = group, third = sub folder:

| Area | Who it is for |
|---|---|
| 1000-PROJECT_MANAGE | Project office: PMs, PCs, purchasing, shipping and receiving |
| 2000-DESIGN_INSTALL | Design engineers, CAD, install team |
| 3000-FE_PROG | Field engineers and programmers |
| 4000-ISSUED_DOCS | Anything issued outside engineering, and the final turnover |

A number ending in 9 (`1119`, `1690`, `2229`, `3290`, `4290` ...) is always that folder's **Archive**. Superseded files move there; only the current version stays in the parent. Names keep their original case (`1120-Procurement`, `2210-Rcvd`, `3200-VIDEO`), so always use the exact name.

## The tree

```
1000-PROJECT_MANAGE
  1100-FINANCE                     all finance documents
    1110-BOM                       BOM for engineers and the client, every sold item incl. labor
      1119-Archive
    1120-Procurement               POs, RTPs, tracking confirmations, cash flow form, DIV ID requests
      1121-VendorQuotes            one sub folder per vendor, each with its own Archive
      1129-Archive
    1160-PO_Recvd                  PO received from the customer
      1169-Archive
    1170-L-E                       labor and expense tracking
      1171-SubContractor           signed SOWs, sub POs, sub invoices (PMs, PCs, directors only)
      1179-Archive
    1180-Billing                   invoice copies, GMA, tax credits
      1181-Compliance              prevailing wage and other compliance
      1189-Archive
  1200-INVENTORY                   equipment inventory and location
    1210-IC_Lists                  inventory control lists
      1219-Archive
    1220-PickRequest               copies of pick requests (D365 is the record)
    1230-RMA                       RMA documents
    1240-PackingSlips              vendor packing slips
  1300-TRACKING                    project tracking, e.g. punch lists
  1400-COMMUNICATIONS              important email and meeting notes
    1410-StatusReports             status reports to management and the client
    1420-External                  client, consultant, GC communication
    1430-Internal                  internal communication, kickoff, safety
    1440-MeetingNotes
    1450-RFI
  1500-SCHEDULE                    schedule (.mpp), kickoff and turnover forms
    1590-Archive
  1600-CHANGE_ORDERS               quotes and COs sent to the customer, signed copies
    1690-Archive

2000-DESIGN_INSTALL
  2100-DESIGN_DOCS                 non drawing design docs: drawing log, power/heat loads, cable pull
                                   sheet, project manual. IP sheets go in 3400-NETWORK
    2110-Mfgr                      data sheets and manuals, one sub folder per manufacturer
    2190-Archive
  2200-DWG                         DWG, PDF and other drawing files
    2210-Rcvd                      files received from outside, in YYYY-MM-DD sub folders
    2215-Reference                 reference drawings from other projects
    2220-InProgress                all current DWG sheets sit at this level
      2221-CurrBkgnds              architectural backgrounds, xrefs, title blocks
      2222-NewBlocks               blocks made for this project
      2223-CableFab                cable fab drawings (11x17)
      2224-ProjTemplates           DWG templates renamed for the project
      2229-Archive
    2230-CADInfo                   CAD request forms, Bluebeam markups for CAD
      2231-ToBeReviewed            PDFs from CAD for engineering review
      2232-ToBeRevised             marked up PDFs for CAD to revise
      2239-Archive
    2240-Review                    PDFs for general use and the review workflow
      2241-ToBeReviewed            only the current set waiting on the lead engineer
      2242-Reviewed
      2249-Archive
    2250-FieldRedlines             scanned or marked up PDFs from the field
  2300-INSTALL                     files for the install supervisor
    2310-Wirelist                  drawings to wirelist, the wirelist, length calcs
      2319-Archive
    2320-WorkOrders                cable fab work orders, rack sorts
      2329-Archive
    2330-Parts_Materials           P&M requisitions and quotes (materials and hardware list)
      2339-Archive
    2340-PunchList                 install punch list

3000-FE_PROG                       commissioning checklist and programming starter live at this level
  3100-AUDIO                       DSP, console, Dante, RF coordination, speaker system files
    3190-Archive
  3200-VIDEO                       router, switcher, LED processor configs, test patterns
    3290-Archive
  3300-CONTROL                     control programs (e.g. Q-SYS designs), programming scope
    3310-ScreenShots               pictures of the GUI on touch panels
    3390-Archive
  3400-NETWORK                     switch configs, IP spreadsheet, network summary
    3490-Archive
  3500-LIGHTING                    lighting console show files
    3590-Archive
  3600-PULSE                       Pulse remote control software
    3690-Archive
  3700-LICENSES                    license files, one sub folder per manufacturer
    3790-Archive

4000-ISSUED_DOCS
  4100-PROJECT_SUBMITTALS          anything submitted for review: DI, DD, submittal packages
  4200-IFC                         ONLY the current complete IFC set
    4210-PIC                       post issue changes: PDFs of only the changed sheets
    4290-Archive                   obsolete issued sets
  4300-FINAL_DOCS                  everything handed to the client and service
    4310-Drawings                  As Built set as one multi page PDF (DWG only if approved)
    4320-DesignDocs                As Built client BOM, IP sheets, other design docs
    4330-DeviceConfigs             final device configs, one sub folder per vendor
    4340-ProjectCloseOut_Docs      closeout checklist, QC checklist, certificate of completion,
                                   warranty activation notice, project manual
```

## Naming conventions

**Project numbers.** The D365 id (`HOWATLAN-0001234`) prefixes PM and procurement files. Drawings and issued sets use only the 7 digit number (`0001234`). The presales or design phase may have its own number, which shows up on reused backgrounds.

**Drawing sheets** (2220-InProgress): `<7 digit> TA<area>-<letter><sheet> - <title>.dwg`, for example `0001234 TA01-F101 - Video.dwg`.
- `TA00` is project wide (cover sheet `001`, system info `201`); `TA01`, `TA02` ... are buildings or areas.
- Sheet letters seen: A floor plan, rigging, acoustics, elevations, conduit riser, schedules; B and D panel and patchbay elevations; C rack and console elevations; F video (F3xx LED); G audio; J lighting; K fiber backbone; L network; X architectural xrefs.
- Backgrounds keep the architect's date: `... - XREF 20260217.dwg`. Templates use `001####` and `TA##` placeholders.
- A `FP - ` prefix marks floor plan sheets being reworked.

**Issued sets** (standard):
- Submittal or review: `<7 digit> <short name> <release>.pdf`, e.g. `0001234 CBS Nashville 75-DD.pdf`
- IFC: `0001234 CBS Nashville IFC.pdf`, re-issued with revisions `... IFC-01.pdf` (number = latest PIC)
- PIC: `0001234 CBS Nashville PIC-01.pdf` (changed sheets only) in 4210-PIC
- Field redlines: `0001234-RedLines-yyyy-mm-dd.pdf`

In practice teams also write `0001234 - <short> - IFC Release v3 111026.1.pdf` and put a `- CHANGES ONLY` copy next to it in 4200-IFC instead of 4210-PIC. The app should generate the standard names.

**Change orders** (1600-CHANGE_ORDERS): one sub folder per CO, `CO-## QUO-######-XXXXXX <short name>` where the QUO number is the D365 quote. Inside:
- `CO-## <name>.xlsx` working pricing (`v2`, `v3` as it changes; older ones to `Archive`)
- `CO-## <name>.pdf` as sent, `CO-## <name> - signed.pdf` once signed
- the D365 "Project Conversion-Change Order" approval email (.msg)
- `<D365 id> CO# Category Summary Report - yyyy-mm-dd.xlsx` and `... Contract Admin Report - yyyy-mm-dd.xlsx`
- vendor quote sub folders backing the CO
- `ICO-##` = internal change order (no client signature, e.g. resolving TBD lines); `CO-00 Template.xlsx` at the top; a Cost Change Tracker and a Contract and Baseline Budget Summary workbook sit beside the CO folders.

**Procurement** (1120-Procurement):
- Requests to purchase: `<D365 id> <vendor> <ship method> <destination> MM-DD-YYYY.xlsx`. Ship method is Ground, 2-Day or Overnight; destination is a warehouse code or direct delivery. Prefixes `URGENT` and `Updated` mark priority and resends.
- `DIV ID Request Form <D365 id> <vendor> MM-DD-YYYY.xlsx` to create new D365 item ids.
- BOM change reports from the business office: `<D365 id> <what changed> MM-DD-YYYY <initials>.xlsx`.

**BOM and proposal**: `<client> <project> - Integration BOM Rev9.2 <initials> M-DD-YY.xlsx`; the signed proposal sits at the root of 1000-PROJECT_MANAGE as `... Installation Proposal - Rev9.2 yyyymmdd - signed.pdf`.

**Programming files**: versioned in the name, older ones in the folder's Archive, e.g. `<Client>_<Site>_<Room>[<designer version>]_v2.2.1_MMDDYY[_initials].qsys`. Switch backups are named by device tag (`NWS-111.cfg`) in a dated folder.

**Status reports**: `1410-StatusReports/Published/MM-DD-YYYY/<D365 id> Project Status Report.pdf`, one folder per week.

**Revisions in general**: there is no single rule. You will see `Rev9.2`, `v2`, `- Rev4`, `R2`, and dates in `MM-DD-YYYY`, `MMDDYY` and `yyyymmdd`. The one constant is that the current file stays in the folder and older ones go to the nearest Archive. The app should treat the newest non archived file as current and, when it writes files, use `Rev <letter or number>` plus a `yyyy-mm-dd` date.

## In practice (differences from the standard)

Seen in the real project, worth supporting rather than fighting:
- Extra working folders: `1110-BOM/WBS Change Summary Reports`, `1120-Procurement/RTP`, `1120-Procurement/DIV ID Request`, `1120-Procurement/Cost Change Tracker`, `1200-INVENTORY/IR Exports/<date>` (D365 Items Required "Order lines" exports), `1600-CHANGE_ORDERS/Cost Change Tracker`.
- Some folders use a plain `Archive` instead of the numbered one, and a stray `New folder` appears.
- Vendor quotes are copied into the CO folder they back and into 2110-Mfgr.
- Tool specific trees: wire and symbol tool data under 2220-InProgress, a full grandMA3 library under 3500-LIGHTING/MA.
- Some folders stay empty on a project (1300-TRACKING, 1440, 1450, 2310, 2320, 3600, 3700). The app should show them as empty, not hide them.
- The commissioning checklist and device programming starter workbooks sit at the 3000-FE_PROG root; the project manual is copied into 4340 at closeout.

## How the app uses it

| App feature | DPC folder |
|---|---|
| Project overview "Files in SharePoint" card | 4200-IFC (current IFC only), 4100-PROJECT_SUBMITTALS, 1600-CHANGE_ORDERS, 2250-FieldRedlines, 4310-Drawings |
| Documents register, Drawing Set | issued revisions in 4200-IFC, review sets in 4100, PIC sets in 4210-PIC, As Built in 4310-Drawings |
| Documents register, BOM | 1100-FINANCE/1110-BOM |
| Documents register, Change Order | 1600-CHANGE_ORDERS/`CO-## QUO-... <name>` |
| Documents register, Submittal | 4100-PROJECT_SUBMITTALS |
| Checklists "config files go in" link | 3100-AUDIO, 3200-VIDEO, 3300-CONTROL, 3400-NETWORK, 3500-LIGHTING, 3700-LICENSES, else 3000-FE_PROG |
| Issue and punch photos | PHOTOS library |
| Status reports | 1400-COMMUNICATIONS/1410-StatusReports/Published/<date> |
| Shipping (later) | packing slips 1240-PackingSlips, RMAs 1230-RMA, IR exports 1210-IC_Lists |
| Closeout (later) | 4300-FINAL_DOCS and 4340-ProjectCloseOut_Docs |
| Client portal (later) | THIRD_PARTY library or sharing links from 4000-ISSUED_DOCS |

Helpers in `src/lib/dpcFolders.ts`: `dpcPath('3200')` gives `3000-FE_PROG/3200-VIDEO`, `dpcFolderUrl(project.sharePointUrl, '1600', 'CO-01 ...')` gives the folder link, and `issuedSetFileName` / `redlineFileName` build standard file names.

### Microsoft Graph plan

- Resolve the site from the D365 project id: `GET /sites?search=<project id>`, then the `Project` drive: `GET /sites/{site-id}/drives`.
- List a folder by path: `GET /drives/{drive-id}/root:/{dpcPath}:/children`. Paths come from `dpcPath()`, never typed by hand.
- Current vs old: skip anything under a `*9-Archive` or `Archive` folder unless the user asks for history.
- Upload an issued revision with `PUT /drives/{drive-id}/root:/{dpcPath}/{fileName}:/content`, then move the previous file into the folder's Archive. Store the returned `driveItem.id` and version id on the revision (`sharePointItemId`, `sharePointVersionId`).
- New project: create the empty tree from `DPC_FOLDERS` only if the DPC dashboard has not already provisioned it.

## Inline PDF previews

Every screen that points at a SharePoint file shows it inline when it is a PDF: the document register (first page thumbnails, click to open a drawer), the document page for the selected revision (viewer with page buttons, zoom, fit to width, expand, download, Open in SharePoint), RFIs (the drawing they ask about), submittals (the package) and the client portal's shared documents. Files that are not PDFs, such as BOM workbooks, show a quiet fallback with the SharePoint link.

- Shared UI: `src/components/document-preview` (`DocumentThumbnail`, `DocumentPreviewSheet`, `DocumentPreviewPanel`, `PdfViewer`). It takes any file with `name`, `webUrl`, `previewable` and `data` or `url`. pdf.js (legacy build, for older iPad Safari) loads on first use, so it stays out of the main bundle. `LinkedDocumentPreview` in features/documents shows the revision another record points at.
- Demo: `data/api/sharePointFiles.ts` (`getDocumentFile`, `getPortalDocumentFile`) names and files each revision per the DPC rules above and draws a fictional PDF from the demo data (`data/api/samplePdfs.ts`, tiny writer in `lib/pdf/writer.ts`), so a CO preview shows the same value, number and signer as the screen.
- Real integration, with the signed in user's delegated Graph token (SharePoint permissions still apply):
  - List thumbnails: `GET /drives/{drive-id}/items/{item-id}/thumbnails/0/medium`, an image URL. No pdf.js needed for lists.
  - Inline viewer, either `POST /drives/{drive-id}/items/{item-id}/preview` (returns `getUrl`, an embeddable short lived viewer URL for an iframe that also handles Office files and DWG), or `GET /drives/{drive-id}/items/{item-id}/content` (older versions: `.../versions/{version-id}/content`), which redirects to a pre authenticated download URL that goes to pdf.js as `url`.
  - Open in SharePoint is `driveItem.webUrl`; download is `@microsoft.graph.downloadUrl`. The portal uses a view only sharing link (`POST .../createLink`, type `view`) from the THIRD_PARTY library.
