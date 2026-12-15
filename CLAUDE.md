# Diversified Project Hub

One place to run a Diversified AV project: issues, people scheduling, documents and shipping, growing into the full lifecycle from sales handoff to closeout. The current goal is an **exec demo MVP**: as much of the product as possible, clickable end to end, running on realistic demo data with no IT approval or Microsoft access needed.

Product plan (source of truth for scope): https://claude.ai/artifact/Kjanyqq8bDVADSfhwgQsRc (Overview and Full plan tabs). Product owner: Andy Egan.

## Beta (branch `beta`, beta.divprojecthub.com)

The beta is the real product, built up one feature at a time. `main` stays the exec demo.

- `src/lib/edition.ts`: the build is `beta` by default, `demo` with `VITE_EDITION=demo` and in tests (so the suite covers every screen).
- `src/app/features.ts` lists every feature. On the beta only features with `beta: true` exist: routes, nav, project tabs and cross links check `featureOn()`. Turn one on only once it works on real data. Features that need Microsoft stay off until IT approves.
- The beta starts with no demo data (`buildBetaSeed()`), keeps its data under its own storage key and never wipes it on a `DB_VERSION` bump.
- Security first: open PRs into `beta` for Andy's review, never auto merge. Every Supabase table has RLS, only the anon key reaches the browser, and the Supabase security advisors must be clean before a PR.
- Supabase (beta only, when `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` are set): `src/data/cloud/` loads everything the signed in person may see into the in memory store and saves each `write()` as row upserts and deletes (`cloud/tables.ts` maps store tables to Postgres tables). Nothing is kept in localStorage in cloud mode. Schema and policies live in `supabase/migrations/`; the server stamps ids, project, author and time. `npm run test:rls` runs the migrations and `supabase/tests/rls_test.sql` on a throwaway local Postgres: add a check there for every new table or policy.
- Fast start (Dec 15): there is no full page loading screen. `CloudGate` shows the top bar and a page outline until the person is known, then the app; `enter()` in `cloud/sync.ts` starts `portal_me`, profiles and every table at once, shows the app once profiles arrive, and `latency()` makes api calls wait for `storeReady()` so pages show their own placeholders (`PageOutline`) instead of empty lists. In cloud mode there is no fake delay. Screens load on first open (`page()` in `app/router.tsx`, `PageSuspense` around each layout's `Outlet`). Read policies must keep per person checks in `(select private.is_staff())` style init plans, never `private.can_view(project_id)` per row (`*_rls_read_initplans.sql`: 1 s to 40 ms).
- Refresh (Dec 15): the 2 minute refresh asks only for rows with `updated_at` newer than the last load (2 minute margin) plus `public.sync_deletes` (row ids logged by `z_sync_delete` after delete triggers and on task soft delete, staff read only, pruned after 7 days), and loads everything every 30 minutes (`loadChanges` in `cloud/sync.ts`). Give every new synced table an `updated_at` stamp, a `z_sync_delete` trigger and an `updated_at` index. `refreshChanges()` is what live nudges call.
- Sign in is a magic link (`features/auth/CloudGate.tsx`), invite only: people are added in Supabase Auth, and only an admin (set in the database) manages projects; project teams are managed by admins and anyone who can edit the project.
- Admin area on the beta (`/admin`, `features/admin/beta/`): tabs for users (add, Excel add, title, department, schedule team, sign in, admin), departments (company list in `lookups`, list `department`; a person's `data.departmentId`, admin set, grants nothing; a department's `scheduleMode` (always, booked, off) decides who shows on the team schedule: booked shows people only with a booking in view, but `board.bookable` always offers them in booking pickers; departments with `projectTeams` are the only people on the schedule's Project teams tab, grouped by department, project start to finish; people with no department keep the old team or bookings rule), schedule teams, project teams, projects (D365 import), holidays, schedule views, settings and the audit log. `public.admin_audit` is written only by triggers (`private.audit_row`) and readable by admins only; `private.role_guard` stops anyone changing their own role. Add new admin tables to the audit triggers. Deactivated people (`profiles.data.deactivated`, set by `schedule-people` action `deactivate`) get nothing from the database: `private.is_active()` gates every helper, and every public table has a restrictive `active_only` policy. Give each new table that policy too.
- Deleting issues on the beta is soft (`supabase/migrations/*_issue_delete.sql`): `issues.deleted_at`, set only by the functions `delete_issues` and `restore_issues` (the logger, a PM on the project team, or an admin; `data.ownerPmId` grants nothing since any member can edit it). Deleted issues, their updates, people and photos are hidden by RLS; a deleted issue keeps its number. Admin > Deleted issues restores or deletes for good (`purge_issue`, admin only, after the app removes the photos with the Storage API). The app calls these through `data/api/issueDelete.ts` and reloads from the cloud after each.
- Who sees and changes a project on the beta (`*_staff_see_all_projects.sql`, Andy Dec 14): every active Diversified staff member (`private.is_staff`) sees every project and everything in it (`private.can_view`). Only the project team, admins and leads (directors, VPs, schedule team leads: `private.is_scheduler`) change issues, updates, people, photos, locations and lists (`private.can_edit`); project details stay admin only. Clients and contractors see only projects they are on. The app mirrors this in `canEditProjectIn` (`data/api/projects.ts`): New issue is hidden and the issue page is view only (`ViewOnlyNote`) for everyone else. New project tables: read with `can_view`, write with `can_edit`.
- Naming (Andy, Dec 15): people see issues as **Tasks** (pages, buttons, emails, notices; app paths `/tasks` and `/projects/:id/tasks/:issueId`, old `/issues` links redirect through `IssuesToTasks` and `issuesPathToTasks`). Code, tables and functions keep the `issue` names. So "task" means only a tracker item: schedule bars are **bookings** and checklist lines are **checklist items**.
- Issue pickers (assignee, issue people) suggest the project team, then search all active Diversified staff (`features/issues/people.ts`).
- Project teams (`*_project_team_rules.sql`, Andy Dec 15): NOTHING adds people to a team on its own. Schedule bookings, assigning an issue, issue people and @mentions never do (staff already see every project). Only the D365 projects import (PM, PC and the design engineer as EOR, names matched in `data/api/nameMatch.ts`, unmatched names reported) and people managing the team. Anyone who can edit the project (`private.can_manage_team`) manages its team from Manage team on the project page (`features/projects/TeamEditor.tsx`, also in Admin > Project teams): Diversified staff and staff roles only, clients and contractors through the portal invite. One DE per project may be the engineer of record (`project_members.data.eor`). An assignee or responsible person off the team may change that one issue and post updates on it (`private.works_on_issue`, app `issueRights`).
- Notifications on the beta (`supabase/migrations/*_notifications.sql`): server triggers add rows to `public.notifications` (issue assigned, new issue, status, closed, mentions, replies to your update, new updates on issues you are on, bookings, booking and move request decisions). Each person reads only their own and may change only `read_at`; the app reads them in `data/cloud/notifications.ts` (bell in the top bar, polls every minute; opening an issue marks its notices read). Instant emails go out only for assigned and mentioned (`private.notify_issue`); the rest reach people through the bell and the morning digest: pg_cron `notification-digest` hourly, due 7 to 10 local time (`profiles.data.timeZone`, Eastern by default), unread notices only, never twice a day, through the same `email_allowed` guard and `email.digest` setting, sent by `send-issue-emails` in digest mode (`src/emails/digest.ts`). Imports and service role changes add no notices. Add a notice for any new event in SQL with `private.add_notice`.
- Client and contractor portal on the beta (`*_outside_portal.sql`, switch `outsidePortal`): people outside Diversified read NO table. Every public table has a restrictive `staff_only` policy (profiles: `staff_or_self`, storage too); give each new table one (a test checks). Outsiders get the portal only, through security definer functions: `portal_me`, `portal_projects`, `portal_project` (client safe fields: client visible issues and shared updates for clients, assigned issues for contractors, team names, titles and work emails, the conversation, people on their side), `portal_messages_for`, `portal_send_message` (notifies the team, kind `portal_message`). Access lives in `portal_members` (audited) and is given or taken only by the Edge Function `portal-access` (caller must pass `portal_can_manage`: staff who can edit the project; staff pressing Invite is the approval: no address list, at most 25 new invites a day per staff member, resend at most every 10 minutes; removing the last access turns sign in off). `CloudGate` sends anyone `portal_me` says is not staff to `features/portal/outside/OutsideApp` (its own router, no staff routes). Staff side: project tab Client portal (`BetaClientPortalTab`). Tests: `supabase/tests/outside_portal_rls_test.sql`.
- Status reports on the beta (`*_status_reports.sql`, switch `statusReports`): `public.status_reports`, read with `can_view` (clients and contractors on a team see published reports only), written by `can_edit` staff. The server stamps the author and the publish (`published_at`, `data.publishedById`, `data.publishedAt`), allows one open draft per project, and freezes a published report (no update, no delete, even for admins). Publishing adds a `status_report` notice for the team (not viewers). With no project schedule (the beta) the PM keeps key dates and the client phase on the report itself (`StatusReport.schedule`, `phaseIndex`), carried to the next draft. Financials stay hidden until D365 is reached; nothing is emailed. Status report activity rows send their `project_id` (`cloud/tables.ts`).
- Feature requests board on the beta (`/feature-requests`, `*_feature_requests.sql`, lightbulb in the top bar, account menu on phones): staff only (`private.is_staff`), one vote per person (`feature_request_votes`, own rows only), the author upvotes their own post, score/counts/status stamps kept by triggers and column grants, only admins set status. Status changes notify the author and upvoters; comments notify the author (`feature_status`, `feature_comment` notices). The app reads Supabase directly in `data/cloud/featureRequests.ts`, outside the store sync.
- Purchase orders and shipping on the beta (`*_purchase_orders.sql`, switch `purchaseOrders`, project tabs Purchase orders and Shipping, no global page): `public.purchase_orders`, `po_lines`, `shipments` mirror the store tables. D365 is not connected, so the team enters POs by hand (`data/api/purchasing.ts`: `savePurchaseOrder`, `addTracking`, `updateShipment`, `detectCarrier`). Read with `can_view`, write with `can_edit`, `staff_only` and `active_only` like every table. The server takes `po_id` and `project_id` for items and shipments from `data.poId` (a row never moves PO), keeps the PO `number` column (trimmed, upper case, unique per project) and the shipment `tracking` column (upper case, no spaces) for matching forwarded emails later, and checks field shapes (`private.purchasing_check`). Tracking links open the carrier's own page (`carrierTrackingUrl`); the demo's mock tracking timeline is not used on the beta. Tests: `supabase/tests/purchasing_rls_test.sql`. Upload IR on the Purchase orders tab (`data/api/irImport.ts`, `IrImportDialog`) reads the D365 Items Required (Order lines) export: POs matched on number, items on `irLineId` (`ir:<project>:<line>`) so a re-upload updates, tracking text parsed (`parseIrTrackingText`), lines with no PO, OFE and TBD skipped, costs and prices never read, nothing removed, preview before saving.
- Forwarded vendor emails on the beta (`*_project_emails.sql`, switch `emailIntake`): staff forward to projects@divprojecthub.com with the D365 project number in the subject. Resend receives it (MX on the root domain) and posts a signed webhook to the Edge Function `inbound-email` (verify_jwt off; Svix signature and a five minute window checked instead). It files only mail from active @onediversified.com profiles with DMARC pass, under the project whose number is in the subject, else in the admin inbox (`project_id` null, admins only, Admin > Email inbox). Rows and the private bucket `project-emails` are written only by the function; browsers may change only `project_id` (admins) and `status` (column grant, `private.project_email_guard`). Text helpers live in `supabase/functions/inbound-email/extract.ts` and the app imports the same file. The Shipping tab lists the emails and offers found tracking numbers as one click Add to PO. After filing under a project the function calls `email_auto_file` (service role only, `*_shipments_without_po.sql`): as the sender, and only when they can edit the project, it adds PO numbers written as PO-0012345 (vendor from the first outside sender in the chain) and the tracking numbers found, on that PO when there is exactly one, else on the project with no PO. Tracking may have no PO (`shipments.po_id` null, project from the browser); the app asks before adding one and lets it be linked to a PO of the same project later. Tests: `supabase/tests/project_emails_rls_test.sql`.
- Team schedule on the beta: admins set up teams and people in Admin (the old `/schedule/setup` redirects there). Adding a person calls the Edge Function `supabase/functions/schedule-people` (admin checked there; the service role key lives only in the function), which creates an Auth account with sign in off until an admin turns it on. Who can book whom is enforced by RLS (`private.manages`), mirroring `data/api/bookingRights.ts`. Projects the person is not on come from `project_directory` (number, name, client only, staff only). Booking someone on a project does not put them on its team. Admin > Users > Import schedule loads the FP Engineering Smartsheet export (`data/api/scheduleImport.ts`): ids come from row content (`fp-`, `fpto-`) so a re-run adds only new rows; a newer export can also remove imported rows the sheet no longer has (only for people in the file, inside its dates, never app-made bookings) and copy status and % complete, both ticked in the preview; and names nobody has become people with no email (SQL functions `add_person_without_email` and `set_person_email`, service role only) so nothing can be mailed to them. An import never calls `notify()`.

## Commands

```bash
npm install
npm run dev        # http://localhost:5173
npm run check      # typecheck + lint + tests. Must pass before every PR.
npm run typecheck  # tsc -b
npm run lint       # oxlint
npm test           # vitest run
npm run build
```

## Stack

Vite 8, React 19, TypeScript (strict), React Router 8 (`react-router`, data router), TanStack Query 5, Tailwind CSS 4, shadcn/ui (new-york, Radix via the `radix-ui` package), lucide-react, sonner, date-fns, zod, react-hook-form, recharts. Vitest + Testing Library. Hosted on Vercel. Later: Supabase (Postgres, Auth with the Azure provider, Edge Functions, cron), Resend, Microsoft Graph.

The shadcn registry (ui.shadcn.com) is blocked in the cloud build environment. To add a component, copy it from the shadcn GitHub repo (`apps/v4/registry/new-york-v4/ui/<name>.tsx`), change `from "cn"` to `from "@/lib/utils"` and `@/registry/new-york-v4/ui/` to `@/components/ui/`, then install any new npm deps.

## Architecture

```
src/
  app/            router, layout, providers, nav
  components/     shared app components (PageHeader, StatusBadge, UserAvatar ...)
  components/ui/  shadcn primitives. Edit only to apply the Div theme.
  data/
    types.ts      the domain model (mirrors the plan's data model)
    store.ts      demo store: in memory + localStorage. ONLY src/data/api imports it.
    seed/         deterministic demo data, dates relative to today
    api/          async functions the UI calls. One module per domain.
  features/<area>/  pages, components and hooks for one area
  lib/            utils, dates, theme
  test/           test setup and render helpers
```

### Rules

1. **UI never touches the store.** Pages call `@/data/api` through TanStack Query hooks in `features/<area>/hooks.ts`. This is what lets us swap the demo store for Supabase later without touching screens.
2. **Every api function is async**, calls `await latency()` first, and uses `read()` for reads and `write(db => ...)` for changes. Any `write` refreshes every query automatically (see `app/providers.tsx`), so you rarely need manual invalidation.
3. **Notifications go through `notify()`** in `data/api/notify.ts`, called inside `write()`. It creates in app notifications and queues mock email and Teams messages in `db.outbox`, which the Email and Teams page shows. Never notify the actor.
4. **Audit everything.** Changes to tracked fields add `ActivityEntry` rows with old and new values.
5. **Dates**: use `src/lib/dates.ts` (`todayISO`, `daysPast`, `formatDate`). Date only values are `YYYY-MM-DD` strings.
6. **Seed changes**: the seed is deterministic (`seed/random.ts`). If you add a table, add it to `DemoDatabase`, seed it in `seed/index.ts`, and bump `DB_VERSION` so browsers reseed. Keep all people, clients and projects fictional (Andy Egan is the only real person).
7. **Mocks for things we cannot reach yet**: SharePoint, D365, Teams, Outlook and carrier tracking are faked in the api layer with realistic data and clearly named functions (for example `syncFromD365()` that reads seed data). The UI should look exactly like the real integration will.
8. **Routes are stable.** Notification links point at them. Add new top level screens to `app/nav.ts` and `app/router.tsx`. Replace a `ComingSoon` placeholder when you build its screen.

### Site password gate

`middleware.ts` (Vercel Routing Middleware) runs `server/siteGate.ts` on every request: without the `div_site_gate` cookie, every path returns a password page. The password lives only in the Vercel env var `SITE_PASSWORD` (production and preview); changing it signs everyone out. With no `SITE_PASSWORD` the site stays locked. `/__gate/logout` clears the cookie. Local `npm run dev` is not gated.

### Demo sign in

`data/api/session.ts` stores the current user id in localStorage. The sign in screen lists personas (`DEMO_PERSONAS`): Marcus Bell (PM), Jordan Pike (lead DE), Wes Harlan (install lead), Dana Whitfield (director of engineering), Andy Egan (admin). Microsoft sign in replaces this later with the same function names.

## Design rules (follow onediversified.com)

The app is a professional work tool in the Diversified brand: a calm enterprise dashboard, not a marketing page and not a "generated" look. Flat surfaces, thin borders, modest corners, restrained color, dense readable tables. Tokens live in `src/index.css`; never hard code a hex in a component when a token exists.

- **Logo**: the official Circle D symbol is `src/assets/circle-d.png` (full size in `public/brand/`). Use `DivMark` for the symbol and `DivLogo` for symbol plus the lowercase "diversified" wordmark. Never redraw or recolor it. Favicon and PWA icons are generated from the same file.
- **Colors**: navy `#141A55` (`div-navy`, the website's top bar, also the side nav), midnight `#0F1230` (`div-midnight`, dark mode background), electric blue `#00ABFA` (`div-blue`), cobalt `#0046D0` (`div-cobalt`, logo gradient end), deep blue `#0762C8` (`div-blue-deep`, links and small text on light backgrounds), lavender `#D8DEF8`.
- **One gradient**: `bg-div-gradient` (the logo gradient, azure to cobalt) is for the primary button only. `bg-div-hero` is now a flat navy surface kept for older code. `bg-div-ring` (blue to purple to red, from the website) is decoration for the sign in screen only. No other gradients, glows, blurs, blobs or colored shadows.
- **Status colors only**: red `#E4002B` overdue or blocking, orange `#FC9630` due soon or waiting, capri `#00BFB2` done or passed, plum `#A5119E` client visible or on hold. Never use them for decoration, avatars or project colors. Use `StatusBadge`, `PriorityBadge`, `PastDueBadge`.
- **No emojis** anywhere in the UI, copy or seed data. Icons come from lucide-react only, used sparingly: one small icon where it helps scanning, not on every heading. Icon tiles are `rounded-lg bg-div-blue/10 text-div-blue-deep`, never filled with a gradient.
- **Type**: Montserrat (`font-display`) for headings, nav and big numbers; Inter (`font-sans`) for body, tables, dates and ids (`font-mono` maps to Inter with tabular figures). Page titles `text-xl md:text-2xl`, card titles `text-sm` to `text-base`, big numbers `text-2xl sm:text-3xl` at most.
- **Page titles**: `PageHeader`, one color (navy, white in dark mode). No highlighted word, no greetings ("My work", not "Good to see you, Marcus").
- **Buttons**: pill shaped (`rounded-full`) like the website. The default variant is the gradient; use it once per screen for the main action. `outline`, `secondary` and `ghost` for the rest. Filters and view switches are segmented controls (`rounded-lg border p-0.5`, items `rounded-md`), not pills.
- **Cards and corners**: `Card` is flat (`rounded-xl border`, no shadow). Radius tokens are capped: `rounded-lg` (8px) for inner tiles and inputs, `rounded-xl` (10px) for cards, `rounded-2xl`/`3xl` resolve to 12px. Badges are `rounded-md`. Shadows only on floating layers (menus, dialogs, toasts, drag previews).
- **Color budget**: most of the screen is white or midnight, navy text, gray secondary text. Blue marks the action and the current selection. Status color marks status.
- **Dark mode** is first class (installers use it in the field). Check every screen in both.
- **Mobile**: every screen must work at 375px wide. Installers log issues from a phone.
- **Density over drama**: tight spacing (`gap-4`, card padding `p-4` to `p-5`), dense tables. This is a work tool.

## Writing style for UI copy and docs

- Plain, calm, specific. Talk like a good PM: "3 issues block commissioning", not marketing language.
- No exclamation points. No em dashes or en dashes in UI copy; use commas, periods or "to".
- Sentence case for buttons, headings and labels.
- Use AV and Diversified terms: DI, IFC, As Built, BOM, CO, RFI, punch list, FOH, rack, DSP, commissioning, told vs sold.

## How we build (agent workflow)

- Work comes from GitHub issues labeled `mvp`. Each issue has a "Done when" checklist. One issue per branch and PR.
- Branch: `<issue number>-<short-slug>`, for example `12-issue-list-view`.
- Read the issue, this file, and the files it names. Check `src/data/types.ts` and `src/data/api` before adding new data.
- Keep PRs small and focused. If an issue is too big, do the core and open a follow up issue for the rest.
- Every PR: tests for logic (api functions, calculations), at least one render test for a new screen, `npm run check` passing, and "Closes #N" in the body.
- Do not edit shared files in ways that break other work: add to `types.ts`, `nav.ts`, `router.tsx` and seed rather than restructure them. Rebase on `main` before opening the PR and resolve conflicts carefully.
- Labels: `mvp`, `phase-1` to `phase-3`, `foundation`, `demo-polish`, `later`.
