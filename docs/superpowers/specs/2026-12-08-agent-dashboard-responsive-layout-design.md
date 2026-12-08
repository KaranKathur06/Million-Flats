# Agent Dashboard Responsive Layout

## Context

The agent dashboard at `/agent/dashboard` already uses responsive grid breakpoints, but some content can still exceed narrow card widths. In particular, its listing and lead tables are wrapped by `overflow-hidden`, which can hide columns on small screens. Long user-provided titles and locations can also widen grid items, while fixed card padding and header actions consume space on mobile.

## Goal

Make the signed-in agent dashboard fit common mobile and tablet viewports and keep its controls and data accessible, without changing its information architecture or desktop appearance.

## Approaches considered

1. **Targeted responsive adjustments (recommended):** Constrain dashboard grid children, use compact responsive spacing where needed, and allow table regions to scroll horizontally within their cards. This addresses clipping without changing desktop behavior.
2. **Dashboard redesign:** Reorganize sections and presentation across breakpoints. This is broader than needed and risks changing the established dashboard workflow.
3. **Global overflow or scaling changes:** Modify global layout behavior to contain this page. This can hide content or affect unrelated routes, so it is not appropriate for a route-specific issue.

## Design

Keep the current dashboard sections, navigation, and desktop grid. Apply scoped responsive layout fixes in the agent dashboard client:

- Allow grid and flex children to shrink below their content's intrinsic width; wrap or truncate long text where appropriate.
- Reduce card padding and stack header actions on narrow screens while retaining comfortable spacing at larger breakpoints.
- Keep listings and leads tables intact, but place each table in an `overflow-x-auto` region with a sensible minimum table width. This preserves all columns and provides an explicit way to reach them on small screens rather than clipping them.
- Avoid global CSS changes. Leave route behavior, displayed data, permissions, and interactions unchanged.

## Accessibility and behavior

Retain semantic tables and existing controls. The horizontally scrollable table wrapper must remain operable with touch and keyboard scrolling; no columns or actions may become inaccessible. Preserve existing labels and navigation. The page itself should not gain horizontal overflow as a side effect of the contained table regions.

## Validation

- Check the dashboard at narrow mobile (320px and 375px), tablet (768px), and desktop (1440px) widths.
- Confirm that the document does not horizontally overflow, cards remain within the viewport, and all table columns can be reached within their own scroll region.
- Confirm the desktop layout and dashboard actions are unchanged.
- Run the repository's focused lint/type validation for the changed component.

## Scope

Only the responsive presentation of `/agent/dashboard` is in scope. The profile page, public agent profiles, shared global styles, data fetching, and dashboard functionality are unchanged.
