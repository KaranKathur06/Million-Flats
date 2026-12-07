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

Keep the current `/api/admin/agents?approved=1` behavior for existing callers. Add an explicit import-owner query mode that returns only active, unarchived agent accounts and includes:

- Agents currently accepted by the existing import approval validator.
- Non-rejected, non-flagged onboarding agents whose verification state is `PENDING`, `SUBMITTED`, or `UNDER_REVIEW`.

The response includes the agent's approval and verification status so the client can label each option. The query remains admin-authenticated and reads from the existing Prisma datasource.

### Bulk-import client and state flow

The Import Center uses the import-owner query mode and labels pending entries distinctly from approved entries. Selecting an eligible pending owner allows the source file to be staged. It does not change validation rules or mark the owner approved.

During analysis, the existing property adapter validates the owner against persisted agent state. A pending owner leaves affected records in an error state with an actionable reason; no record becomes commit-ready. Once an administrator approves the agent, the admin uses the existing reset/re-analyze flow. The selected owner is already persisted with the batch and is retained when analysis is reset. Commit repeats relation validation, protecting against an approval being revoked after analysis.

### Registration feedback

When agent registration finds an existing related Agent record, keep returning a conflict response and do not mutate the existing account. Replace the misleading instruction to use a different email with guidance to sign in to the existing agent account or use password reset. This addresses the expected duplicate-email result without weakening unique-email enforcement.

### CRM/public visibility

Do not broaden the public `/agents` directory to include pending agents. The screenshot is from the admin verification queue and already displays a pending agent. Keep archived visibility controlled by the existing active/archived toggle. This work does not change those visibility rules.

## Error handling and security

- API authorization remains unchanged; only authenticated admins can retrieve import owners or stage imports.
- The client submits an agent ID, not an asserted status. Analysis and commit must derive approval from the database, never from client-provided status.
- Rejected, flagged, suspended, archived, and inactive agents are excluded from pending owner options.
- Existing import validation errors remain visible in batch review; failed ownership checks cannot be converted into a success response.
- A duplicate registration response must not expose account details beyond confirming that the email is already registered as an agent.

## Testing

- API tests verify import-owner mode includes active pending and eligible approved agents, excludes archived/inactive/rejected/flagged agents, and leaves the existing `approved=1` response behavior unchanged.
- Import tests verify pending owners can be staged/selected but remain blocked by persisted ownership validation during analysis and commit; approval followed by re-analysis uses the batch's persisted owner.
- Registration tests verify the existing related-agent case returns sign-in/password-reset guidance and does not create or update an account.
- Run the focused Jest tests and the repository TypeScript check.

## Acceptance criteria

1. The pending agent shown in the verification queue can be selected as a property-import owner and the source can be staged.
2. Pending ownership remains blocked from commit/publication until the agent is approved.
3. After approval, re-analysis of the staged batch retains the chosen owner and allows normal validation and review to continue.
4. Archived, inactive, rejected, flagged, and suspended agents are not offered as pending owners.
5. The public agent directory continues to exclude pending agents.
6. Attempting to register the same existing agent email explains how to access the existing account and does not create a duplicate.
7. All account, queue, and import operations continue using the same Prisma datasource; no migration is required.
