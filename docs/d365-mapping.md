# D365 to hub field mapping

How the hub's data lines up with Dynamics 365 (Finance and Operations, Project management and accounting), so a real sync can replace the demo seed without screen changes. Built from three D365 exports: the project header form (Projects > General), the Projects list, and the Order lines (Items Required) export for one project.

Today every value below is demo data seeded in `src/data/seed/d365Record.ts`, read through `src/data/api/d365.ts`. The mock sync is `syncProjectFromD365(projectId)`. A real sync writes the same two tables and nothing else changes.

D365 is the source of truth for everything here. The hub reads it and never writes back. Fields the hub adds on top (issues, checklists, schedule, receiving) live in their own tables.

## Project ID and team prefix

| D365 | Hub | Notes |
| --- | --- | --- |
| Project ID, e.g. `HOWATLAN-0020648` | `Project.number`, `D365ProjectHeader.d365ProjectId` | `<prefix>-<7 digit number>`. The number is one company wide sequence. |
| Prefix, e.g. `HOWATLAN` | `D365ProjectHeader.idPrefix` | Business unit (3 chars) plus office (5 chars). Parsed by `parseProjectId()`, catalogue in `PROJECT_ID_PREFIXES`. |

Prefixes seen in the Projects list (1,108 projects): `HOWATLAN` (House of Worship, Atlanta, this team), `AV1` to `AV5` with an office (`AV3ATLAN`, `AV2NASHV`, `AV4KENIL`...), `SLECHICA`, `ESSSTERL`, `FSGATLAN`, `MaE` with an office (`MaEKENIL`, `MaEATLAN`...). Internal jobs use `P-`, service jobs `SV-`. Unit names other than HOW are a best guess and should be confirmed (`unitNames` in `api/d365.ts`). A new team only needs a row there; nothing in the hub keys on the prefix.

People only ever see the D365 Project ID. `Project.code` holds it too (it prefixes issue refs, e.g. `HOWATLAN-0021142 T-0012`). The demo seed is built on short keys like P-1042, kept as the hidden `Project.key`; ids such as `p-p-1042` derive from it. `showD365Numbers()` at the end of the seed swaps any P- key in visible text for the number. All demo projects use `HOWATLAN-00211xx` and `HOWATLAN-00212xx` numbers. A project created at runtime should set `code` to its D365 number.

## Project header (`D365ProjectHeader`, table `d365Projects`, one row per project)

| D365 section | D365 field | Hub field | Shown |
| --- | --- | --- | --- |
| Project | Project ID | `d365ProjectId` | Overview card, everywhere as `Project.number` |
| Project | Project name | `projectName` (also `Project.name`) | Page title |
| Project | Project type | `projectType` (`Fixed-price`, `Time and material`, `Internal`) | Overview card |
| Project | Project group | `projectGroup` (e.g. `FPP`) | Overview card |
| Projects list | Legal entity | `legalEntity` (e.g. `opo2`) | All fields |
| Customer | Project stage | `projectStage` (`In process`, `Cost Complete`) | Overview card |
| Customer | Project contract ID | `contractId` (`CNTR-000061541`) | Overview card |
| Customer | Account | `customerAccount` (`C009709`) | Overview card |
| Projects list | Customer name | `customerName` (also the client `Organization`) | Header eyebrow |
| Customer | Default invoice account | `defaultInvoiceAccount` | All fields |
| (top) | Email | `customerEmail` | All fields |
| (top) | Customer PO number | `customerPoNumber` | Overview card |
| (top) | Free-form text | `freeFormText` (risk tier and converted contract value) | All fields |
| Project status | Project status | `projectStatus` (`New`, `Planning`, `Integration`, `Close-out`, `Complete`, `Canceled`) | Overview card |
| Project status | Project review notes | `projectReviewNotes` | All fields |
| Responsible | Account executive | `accountExecutive` (also `Project.accountExecId` when a hub user) | Overview card, status report |
| Responsible | Project manager | `projectManager` (also `Project.pmId`) | Overview card |
| Responsible | Project controller | `projectController` | Overview card |
| (top) | Buyer | `buyer` | All fields |
| (top) | Design engineer | `designEngineer` | Overview card |
| (top) | Sales engineer | `salesEngineer` | Overview card |
| (top) | Project coordinator | `projectCoordinator` (also `Project.coordinatorId`) | Overview card, status report |
| (top) | Program manager | `programManager` | All fields |
| Contract vehicle | Contract vehicle | `contractVehicle` | All fields |
| Dates | Date of creation | `createdDate` | All fields |
| Dates | Projected start date | `projectedStartDate` | Overview card |
| Dates | Projected end date | `projectedEndDate` | Overview card |
| (top) | Extension date | `extensionDate` | All fields |
| (top) | Actual start date | `actualStartDate` | All fields |
| (top) | Actual end date | `actualEndDate` | All fields |
| Project finished date | Date project was set to finished | `finishedDate` | All fields |
| Integration | Integration source | `integrationSource` | All fields |
| (top) | CP/PW Certified Payroll | `certifiedPayroll` | All fields |
| (top) | CRM Opportunity id | `crmOpportunityId` (a GUID) | All fields |
| CRM quotation | CRM Quotation id | `crmQuotationId` (`QUO-113587-D6T8T7`) | Overview card |
| CRM quotation | CRM Parent quotation id | `crmParentQuotationId` | All fields |
| CRM quotation | Box sale | `boxSale` | All fields |
| (top) | Override WBS | `overrideWbs` | All fields |
| (top) | Version id | `versionId` (WBS version, e.g. 45.00) | All fields |
| (top) | WBS status | `wbsStatus` (`Currently published`, `Draft`) | All fields |
| Projects list | Created with project 2.0 | `createdWithProject20` | All fields |
| Projects list | Contract value | `contractValue` (equals `Project.contractValue`) | Overview card, status report |
| Projects list | Service project value | `serviceProjectValue` | All fields |
| Hypercare | Hypercare, Ambassador | `hypercareAmbassador` | All fields |
| Service project | Original project ID | `originalProjectId` | All fields |
| Service project | Service project ID | `serviceProjectId` | All fields |
| Service project | Service start date (SV only) | `serviceStartDate` | All fields |
| Service project | Service end date (SV only) | `serviceEndDate` | All fields |
| (hub) | | `lastSyncedAt` | "Synced 17 minutes ago" |

People are `D365Worker { name, userId }`. D365 stores workers by name; `userId` links a hub login when one matches (sales, controllers and buyers have none yet). Hub to D365 stage map: handoff to New, engineering to Planning, procurement, install and commissioning to Integration, closeout to Close-out.

Related fields other threads added on `Project` (`accountExecId`, `coordinatorId`, `contractValue`, `contractExecutedDate`) are the hub side links of these header fields. The sync sets both.

## Items Required (`ItemRequirement`, table `itemRequirements`)

The IR holds every piece of equipment and material on the project: ready to order or not, PO or not, tracking or not. Larger Div teams keep it current in D365, so the hub reads equipment from the IR first. One row per D365 order line. A requirement bought on two POs is two lines.

| D365 column | Hub field | Notes |
| --- | --- | --- |
| Project ID | `projectId` | Hub project id, found by `Project.number` |
| Line number | `lineNumber` | Row id is `ir-<code>-<lineNumber>` |
| WBS ID | `wbsId` | |
| Task | `task` | WBS task name, e.g. Video System, CO-01 BOM Reconciliation |
| Item number | `itemNumber` | `DIV-A50000001` TBD equipment, `DIV-A50000002` TBD material |
| OFE | `ofe` | Owner furnished. Not bought. |
| Release to order | `releasedToOrder` | Ready to order when there is no PO yet |
| Notes | `notes` | |
| Engineering Notes | `engineeringNotes` | |
| Manufacturer name | `manufacturer` | |
| Manufacturer part number | `partNumber` | Key for told vs sold and the BOM |
| Item description | `description` | |
| Quantity | `qty` | |
| Project unit cost | `unitCost` | Internal only, never in the client portal |
| Ext project cost | `extCost` | |
| Unit price | `unitPrice` | Sell |
| Ext price | `extPrice` | |
| Requested ship date | `requestedShipDate` | D365 uses 2099-12-31 for unset; the sync maps it to null |
| Vendor quote number | `vendorQuote` | Free text in D365 |
| Purchase order | `poNumber` | Joins `PurchaseOrder.number` |
| ETA | `eta` | Hub shipment ETA wins when newer |
| PO confirmed delivery date | `poConfirmedDeliveryDate` | |
| PO Tracking number | `poTrackingNumber` | Hub shipment tracking wins when present |
| PO Product Receipt Date | `poReceiptDate` | |
| Received qty | `receivedQty` | Hub receiving shows first, D365 catches up |
| Reservation qty | `reservationQty` | |
| Deliver remainder | `deliverRemainder` | |
| WBS Notes | `wbsNotes` | |
| Line status | `lineStatus` (`Open order`, `Invoiced`, `Canceled`) | |
| Purchase order line status | `poLineStatus` (`Open order`, `Received`, `Invoiced`) | |
| PO vendor name | `poVendorName` | |
| PO vendor account | `poVendorAccount` | `V00####` |
| VSP Vendor account | `vspVendorAccount` | |
| RMA, RMA consumed, RMA returned quantity, RMA replacement, RMA qty consumed, RMA (Non consumed), RMA qty (Non-consumed) | `rma.open`, `rma.consumed`, `rma.returnedQty`, `rma.replacement`, `rma.qtyConsumed`, `rma.nonConsumed`, `rma.qtyNonConsumed` | |
| Original item requirement Quantity | `originalQty` | |
| Net qty | `netQty` | |
| CRM System | `crmSystem` | Quote section, or `CO-01` for change order lines |
| Line property | `lineProperty` | `BILL` |
| Category | `category` (`Equipment`, `Material`, `Manufacturer Services`) | |
| Activity number | `activityNumber` | `ACT-######` |
| Misc. / Freeform | `freeform` | Transfers, "no longer needed" notes |
| Modified by | `modifiedBy` | |
| Modified date and time | `modifiedAt` | |

### Equipment status

`buildItemsRequired()` joins each line to its PO and shipment and gives it one state:

| State | Rule |
| --- | --- |
| TBD | TBD bucket item numbers. Allowance, not gear yet. |
| Owner furnished | `ofe` |
| Not ready | No PO, not released to order |
| Ready to order | No PO, released to order |
| Ordered | On a PO, not shipped |
| Shipped | Shipment Shipped, In Transit, Delayed or Delivered, or some received |
| Received | Received qty covers the line |

Late uses the same rule as Shipping (`shipmentLateness` against the PO's needed by date). The Equipment tab (`/projects/:id/equipment`) shows the rollup, filters, PO links to Shipping (`#PO-4501`), carrier tracking links and every field of a line.

### Shipping POs come from the IR

`syncPurchaseOrdersFromIr` (`data/api/irPurchasing.ts`) runs on every D365 sync and in the seed. IR lines with a `poNumber` (not OFE, not TBD) are grouped by PO number:

| Hub | From the IR |
| --- | --- |
| `PurchaseOrder.number` | `poNumber` |
| `PurchaseOrder.vendor` | `poVendorName` (D365 stores it in capitals, the hub title cases it), else `manufacturer` |
| `PurchaseOrder.orderedAt` | earliest `modifiedAt` on the PO's lines |
| `PurchaseOrder.neededBy` | earliest `requestedShipDate` plus 7 days, else `poConfirmedDeliveryDate` |
| `PoLine` (one per IR line, `irLineId`) | `partNumber`, `description`, `qty` |
| `PoLine.receivedQty` | the larger of the IR's `receivedQty` and what was received on site |
| `PoLine.room` | the part's room on the current BOM, else Not assigned |
| `Shipment` carrier and tracking | `poTrackingNumber` ("UPS 1Z..." split into carrier and number) |
| `Shipment.eta` | `eta` |

D365 owns what is on a PO and how many. The hub owns what it learned since: tracking from forwarded carrier emails, receipts on site and rooms. The sync only fills tracking and ETA in when the hub has none, and it is safe to run again. A hub PO line with no IR line shows "Not on IR".

### Told vs sold

`compareToldVsSold(bom, ir)` compares the current BOM revision (told: what engineering says to build) with the IR (sold: the quote plus signed change orders), by part number. TBD and OFE lines are counted, not compared. States: Match, More on BOM, BOM only (needs a CO or a design change), More on IR, IR only (sold but not drawn; confirm before buying). Shown on the Equipment tab.

## Not mapped yet

- Projects list columns already covered above; nothing else in that export.
- PO numbers in the demo are `PO-4501`. Real D365 POs look like `PO-000321232`; the join is by string so either works.
