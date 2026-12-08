# Agent Verification Table Layout

## Root cause and boundaries

The admin shell already allocates remaining width correctly: its sidebar is a fixed-width flex sibling, while the content `main` uses `flex-1 min-w-0` and clips document-level horizontal overflow. The page content is nested inside `.admin-main-inner`.

The verification table is the source of the inaccessible right edge. `AdminAgentsTableClient` switches to a desktop table at `md`, sets a 1450px minimum width, leaves table layout to intrinsic content sizing, does not bound dynamic identity/referral text, and keeps Actions as a normal last column. A horizontal overflow wrapper exists, but at tablet and smaller desktop widths the rightmost actions require scrolling and have no persistent access point. The current mobile cards omit the submitted date.

Relevant existing files:

- `app/admin/AdminShellLayoutClient.tsx` — parent sidebar/content sizing; keep unchanged.
- `app/admin/agents/page.tsx` — verification queue, status counts/filters, and table card.
- `app/admin/agents/AdminAgentsTableClient.tsx` — mobile cards, desktop table, and archive/restore/delete handlers.
- `app/admin/agents/[agentId]/AgentReviewClient.tsx` — document review, start-review, approve, and reject workflows.
- Existing `/api/admin/agents/[id]/*` and `/api/admin/documents/[id]/*` routes — server-side admin authorization and audited workflows; keep unchanged.

## Design

Keep the data model, filters, counts, detail route, and existing action handlers. Do not change the global admin shell or APIs.

- Use the existing card representation through tablet widths; show the desktop table at 1024px and wider so the sticky identity and Actions columns have enough room.
- Give the table a fixed layout and explicit column widths. Keep all existing columns and data.
- Make Agent sticky on the left and Actions sticky on the right, with opaque theme-matched backgrounds, borders, and clear stacking order.
- Keep horizontal scrolling isolated to a named, keyboard-focusable table region; provide a visible scroll cue and focus treatment.
- Wrap full names, emails, companies, and referral details instead of clipping them. Add Submitted date to the existing cards.
- Preserve existing row actions, confirmations, busy states, errors, route links, and review workflows. Do not add a flag action: the current implementation has a Flagged filter but no flagging operation.

## Validation

- Check responsive layouts at 1920, 1600, 1366, 1280, 1024, 768, and 390 CSS pixels.
- Verify document-level horizontal overflow is absent; only the desktop table region may scroll horizontally.
- Verify sticky columns do not overlap at the desktop breakpoint and that Actions remain reachable.
- Verify mobile/tablet cards retain identity, company, status, documents, progress, risk, subscription, referral, submitted date, and existing actions.
- Run targeted lint, relevant tests, TypeScript validation, and production build. Preserve existing authentication, RBAC, API contracts, audit logging, and UI mutation behavior.

## Scope

Only the Agent Verification queue layout and responsive representation are in scope. Shared shell behavior, endpoints, permissions, filters, status semantics, and business actions remain unchanged.
