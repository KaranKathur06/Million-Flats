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

- Add `min-w-0` to dashboard grid/flex children that contain dynamic content. Preserve full listing titles and locations by allowing them to wrap, including long unbroken strings; existing card-view truncation behavior remains unchanged.
- Below Tailwind's `sm` breakpoint (640px), use `p-4` for dashboard cards currently using `p-6`, and stack the dashboard header action buttons full-width. Keep the existing spacing and action arrangement at `sm` and above.
- Keep listings and leads tables intact, but put each in a named, keyboard-focusable `overflow-x-auto` region with a visible focus indicator. Set a 36rem minimum width for the listings table and a 32rem minimum width for the leads table; at smaller viewport widths, users can scroll the table region without widening the page.
- Avoid global CSS changes. Leave route behavior, displayed data, permissions, and interactions unchanged.

## Accessibility and behavior

Retain semantic tables and existing controls. Give the scroll regions accessible names ("My listings table" and "Recent leads table"), `tabIndex={0}`, and a visible `focus-visible` outline. Verify keyboard users can focus and horizontally scroll both regions and touch users can scroll them. No columns or actions may become inaccessible. Preserve existing labels and navigation. The page itself should not gain horizontal overflow as a side effect of the contained table regions.

## Validation

- Check the dashboard at narrow mobile (320px and 375px), tablet (768px), and desktop (1440px) widths. Confirm the actions stack below 640px and card padding returns to the existing size at/above 640px.
- Confirm that the document does not horizontally overflow, cards remain within the viewport, and all table columns can be reached within their own scroll region.
- Confirm each table region has an accessible name, is keyboard focusable, displays a focus indicator, and can be horizontally scrolled with the keyboard.
- Confirm the desktop layout and dashboard actions are unchanged.
- Run the repository's focused lint/type validation for the changed component.

## Scope

Only the responsive presentation of `/agent/dashboard` is in scope. The profile page, public agent profiles, shared global styles, data fetching, and dashboard functionality are unchanged.
