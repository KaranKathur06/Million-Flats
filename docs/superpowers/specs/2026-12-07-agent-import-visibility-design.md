# Agent Registration and Bulk Import Visibility

## Context

Agent registration and the admin agent queue use the same Prisma client and PostgreSQL datasource configured by `DATABASE_URL`. Registration looks up a normalized email in `User` and includes its related `Agent`; the admin verification queue reads users with an agent relation. The supplied screenshot shows a pending agent in that queue, so the duplicate-email response is consistent with an existing agent account rather than evidence of a separate database.

The bulk-import setup fetches `/api/admin/agents?approved=1`. The admin agents API therefore omits the pending agent. Property source staging also requires an owner selection, so an import cannot proceed when there are no approved agents. Existing property ownership validation rejects an unapproved agent during analysis and checks it again at commit.

The public `/agents` directory applies separate eligibility rules: the agent profile must be `LIVE`, the user must be `ACTIVE`, and the account must be email-verified. Pending agents should remain hidden there. The admin agent queue hides archived agents by default and has a separate archived view.

## Goals

- Allow an admin to select an eligible pending agent as the owner when staging property imports.
- Make the pending state visible in the owner selector and in the analysis issue when a pending owner blocks the import.
- Preserve server-side verification checks so pending or subsequently unapproved agents cannot own committed properties.
- After an agent is approved, let the admin re-analyze the staged batch using its persisted owner and continue through the existing review/commit workflow.
- Make duplicate agent registration feedback direct returning agents to sign in or reset their password, without creating a duplicate account.

## Non-goals

- Do not allow pending, rejected, flagged, suspended, archived, or inactive agents to publish imported properties.
- Do not change public agent-directory eligibility or create a second database/client.
- Do not add a schema migration or alter existing import formats, batch semantics, or multi-file behavior.
- Do not change existing registration duplicate prevention.

## Design

### Agent owner API

Keep the current `/api/admin/agents?approved=1` behavior unchanged. Add `/api/admin/agents?includePending=1` for the Import Center. It returns the existing `items` array and row fields plus `agent.status` and `agent.verificationStatus`; `agent.approved` remains included. Preserve the existing `createdAt` descending order and 500-row limit.

The new mode is restricted to users with `role: AGENT` and `status: ACTIVE`, with a related agent where `archivedAt` is null and `profileStatus` is not `SUSPENDED`. Include either:

- Fully approved agents: `approved: true`, `status: APPROVED`, `verificationStatus: APPROVED`, and `profileStatus` is `VERIFIED` or `LIVE`.
- Not-approved agents whose `verificationStatus` is `PENDING`, `SUBMITTED`, or `UNDER_REVIEW`, whose `status` is neither `REJECTED` nor `SUSPENDED`.

This excludes flagged and rejected verification records, suspended agents, archived agents, and inactive users. `includePending` recognizes `1` and `true`; it does not change the default or `approved=1` queries. If both `includePending=1` (or `true`) and `approved=1` (or `true`) are provided, return HTTP 400 with a clear mutually-exclusive-filter message. Other query combinations retain their existing behavior. The route remains admin-authenticated and reads the existing Prisma datasource. An authorization failure keeps the existing `requireAdminSession` response and status. Query failures remain visible as server errors; they must not be converted to an empty successful list.

Use the same canonical approved-agent predicate for owner-list filtering, ownership auto-resolution, and explicit owner validation. This tightens the legacy predicate, which currently treats several onboarding statuses as approved and does not check the `approved`, `verificationStatus`, `profileStatus`, archive, or user-active fields. Admin suspension updates `profileStatus` independently; that state must also be rejected even if older approval fields remain set.

Preserve the ownership resolver's strategy order and matching behavior: validate an explicit source owner first; otherwise evaluate city/locality, geographic proximity, and specialization candidates using the same canonical predicate; then retain the current confidence/manual-review decision. An explicit but invalid source owner remains an error rather than silently falling back to another agent. If no eligible candidate exists, retain the current unresolved/manual-assignment error. The Import Center's configured owner continues to be written to the canonical property payload before relation validation, so it remains authoritative for rows without a source owner.

### Bulk-import client and state flow

The Import Center uses the import-owner query mode and labels pending entries distinctly from approved entries. The owner control is labelled “Property owner,” not “Approved owner,” and its empty-state and custom-name errors refer to an eligible agent. Selecting an eligible pending owner allows the source file to be staged. It does not change validation rules or mark the owner approved.

During analysis, the property adapter validates the owner against persisted agent state using the canonical approved-agent predicate. A pending owner leaves each affected property record with a clear analysis error identifying that the owner is not approved; the batch reaches `READY_FOR_REVIEW`, not `READY_TO_COMMIT`, and no affected record is commit-ready. The detailed batch page offers its existing “Reset analysis” action in `READY_FOR_REVIEW`; that action invalidates and reruns analysis. The batch's persisted `analysisOwnerAgentId` is retained across this reset. Once an administrator approves the agent, resetting and re-running analysis validates the same owner against current database state. Commit repeats the same predicate, protecting against approval being revoked, the account becoming inactive, or the agent being suspended after analysis. If the owner remains pending, the record stays in error and cannot commit.

### Registration feedback

When agent registration finds an existing related Agent record, keep returning a conflict response and do not mutate the existing account. Replace the misleading instruction to use a different email with guidance to sign in to the existing agent account or use password reset. This addresses the expected duplicate-email result without weakening unique-email enforcement.

### CRM/public visibility

Do not broaden the public `/agents` directory to include pending agents. The screenshot is from the admin verification queue and already displays a pending agent. Keep archived visibility controlled by the existing active/archived toggle. This work does not change those visibility rules.

## Error handling and security

- API authorization remains unchanged; only authenticated admins can retrieve import owners or stage imports.
- The client submits an agent ID, not an asserted status. Analysis and commit derive approval from the database, never from client-provided status. If the selected agent becomes archived, inactive, suspended, rejected, flagged, or otherwise unapproved between selection and analysis, the ownership validation fails closed with a per-record analysis issue. If eligibility changes after analysis, commit's relation validation fails closed and reports the affected record as a commit failure.
- Rejected, flagged, suspended, archived, and inactive agents are excluded from pending owner options.
- Existing import validation errors remain visible in batch review; failed ownership checks cannot be converted into a success response. The API does not disguise a database query failure as an empty owner list.
- A duplicate registration response must not expose account details beyond confirming that the email is already registered as an agent.

## Testing

- API tests verify import-owner mode includes active pending and eligible approved agents, excludes archived/inactive/suspended/rejected/flagged agents, preserves response shape/order, rejects conflicting filters with HTTP 400, and leaves the existing `approved=1` response behavior unchanged.
- Import tests verify the shared approval predicate rejects onboarding, suspended, archived, inactive, rejected, and flagged agent states, and accepts a fully approved active agent. Verify explicit, city/locality, proximity, and specialization ownership paths do not select an unapproved agent while preserving their existing confidence/manual-review behavior. Verify pending owners can be staged/selected but remain blocked during analysis and commit; approval followed by reset/re-analysis uses the batch's persisted owner. Include the per-record error and `READY_FOR_REVIEW` state.
- Registration tests verify the existing related-agent case returns sign-in/password-reset guidance and does not create or update an account.
- No public-directory code is changed; preserve its existing `LIVE` profile, `ACTIVE` user, and email-verified filters. Verify those filters remain untouched in the change review rather than adding a test for unchanged code.
- Run the focused Jest tests and the repository TypeScript check.

## Acceptance criteria

1. The pending agent shown in the verification queue can be selected as a property-import owner and the source can be staged.
2. Pending ownership remains blocked from commit/publication until the agent is approved.
3. After approval, re-analysis of the staged batch retains the chosen owner and allows normal validation and review to continue.
4. Archived, inactive, rejected, flagged, and suspended agents are not offered as pending owners.
5. The public agent directory continues to exclude pending agents.
6. Attempting to register the same existing agent email explains how to access the existing account and does not create a duplicate.
7. All account, queue, and import operations continue using the same Prisma datasource; no migration is required.
