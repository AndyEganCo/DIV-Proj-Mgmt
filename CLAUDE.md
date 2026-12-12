# Diversified Project Hub

One place to run a Diversified AV project: issues, people scheduling, documents and shipping, growing into the full lifecycle from sales handoff to closeout. The current goal is an **exec demo MVP**: as much of the product as possible, clickable end to end, running on realistic demo data with no IT approval or Microsoft access needed.

Product plan (source of truth for scope): https://claude.ai/artifact/Kjanyqq8bDVADSfhwgQsRc (Overview and Full plan tabs). Product owner: Andy Egan.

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

### Demo sign in

`data/api/session.ts` stores the current user id in localStorage. The sign in screen lists personas (`DEMO_PERSONAS`): Marcus Bell (PM), Jordan Pike (lead DE), Wes Harlan (install lead), Dana Whitfield (director of engineering), Andy Egan (admin). Microsoft sign in replaces this later with the same function names.

## Design rules (follow onediversified.com)

The app should feel like the Diversified website: navy, electric blue, Montserrat, pill buttons, big rounded cards. Tokens live in `src/index.css`; never hard code a hex in a component when a token exists.

- **Colors**: navy `#001E62` (`div-navy`), midnight `#080E2B`, electric blue `#00ABFA` (`div-blue`), deep blue `#0762C8` (`div-blue-deep`, use for links and small text on light backgrounds for contrast), lavender `#D8DEF8`. Gradient `bg-div-gradient` (blue to deep blue) for primary actions, `bg-div-hero` (navy to midnight) for the side nav and hero areas.
- **Status colors only**: red `#E4002B` overdue or blocking, orange `#FC9630` due soon or waiting, capri `#00BFB2` done or passed, plum `#A5119E` client visible or on hold. Never use them for decoration. Use `StatusBadge`, `PriorityBadge`, `PastDueBadge`.
- **Type**: Montserrat (`font-display`) for headings, nav and big numbers; Inter (`font-sans`) for body, tables, dates and ids.
- **Page titles**: `PageHeader` with one word highlighted in electric blue, like the website's "We are **Diversified**."
- **Buttons**: pill shaped (`rounded-full`). The default variant is the blue gradient; use it once per screen for the main action. `outline`, `secondary` and `ghost` for the rest.
- **Cards**: `rounded-xl` to `rounded-3xl`, generous padding. Dense tables are fine inside cards.
- **Dark mode** is first class (installers use it in the field). Check every screen in both.
- **Mobile**: every screen must work at 375px wide. Installers log issues from a phone.
- **Density over drama**: smaller headings and tighter tables than the website. This is a work tool.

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
