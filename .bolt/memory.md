# Project memory

## Product intent & audience

- LIVE RUSSIA GAMING — a gaming community website with member accounts, chat, radio, live stage, events, and staff/admin/moderation tooling.
- Audience: registered community members; staff/admins manage moderation, announcements, events, support, complaints, and suggestions.

## Brand personality & voice

- Dark + gold "premium" theme with glowing accents; gold used for branding, section icons, and headings.
- Community-first, member-facing tone; original site styling and logo preserved as brand identity anchors.

## Visual design & UX direction

- Framework: Vite + React (JSX), Tailwind CSS, Lucide React icons, `@/` path alias → `src/`.
- Homepage (Community Platform) redesigned and now the landing page for all members: login redirects there, sidebar "Home" and logo link to it. Old dashboard persists as "My Portal" but nothing lands on it.
- Homepage layout: branded hero (logo, gold site name, live DB totals — no fake numbers) → six large section cards in a two-column grid (single column on mobile): Community Announcements, Rules, News, Loan Center, Support Center, Complaints. Each card: gold icon container, description, real thread/message counts, lock indicator, Copy Link, expandable latest-threads list.
- Additional card groups: Live Entertainment (Community Radio, Voice Rooms) and Team (Staff Directory with original five departments), styled as premium glowing cards.
- Prefer responsive grid collapse and dark/gold glow pattern for future cards; avoid cookie-cutter layouts per `.bolt/prompt` styling instructions.

## Decisions, constraints & rationale

- **Data preservation is top priority**: no destructive SQL, no table resets, no new Supabase project, no key regeneration without explicit permission.
- **Two Supabase projects in play:**
  - `zeezrgphnzabsqqvhypn` — real user accounts, profiles, chat history; app is hardcoded to this project (pinned to avoid repeated broken connections).
  - `fggoctfhzucmovpwjztp` — healthy with all 36 tables and RLS enabled but completely empty (0 users, 0 profiles, 0 messages).
- Kept app pointed at `zeez` project: switching to empty `fggo` would make login impossible and appear to wipe data.
- Original code recovered from GitHub repo `teamd889/teamd889` at commit `1398d2ba3e371f050f37fa5a2e2b91ab19ac7822`.
- Six forum sections seeded in DB (structure only, no fake threads/applications) so user builds all real content.
- Homepage redesign verified: clean build, DB check confirms sections exist with no invented content. Forum branding removed — it's the "Community homepage."

## Open questions & assumptions

- **Unresolved:** Whether user truly wants migration to `fggoctfhzucmovpwjztp` (requires data transfer approval) or stays on `zeezrgphnzabsqqvhypn`.
- User asked to visually verify the new homepage in browser; awaiting confirmation that no page still shows the old layout.
- Login previously could not be verified without real credentials; user requested sign-in testing on preview with failure reports.
- Assumption: `zeez` project URL/anon key in recovered code remain valid (live profile record and responding login service confirmed at recovery time).