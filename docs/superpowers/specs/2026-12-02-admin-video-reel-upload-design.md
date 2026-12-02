# Admin Video Reel Upload

## 1. Objective and fixed decisions

Add a platform-owned video upload workflow for administrators without changing the existing campaign-management page's role as Phase 2. Administrators upload a reel first, then use the existing page to review it. The user approved a separate Phase 1 upload page.

Fixed decisions:

- The authenticated admin is the reel owner; the client cannot supply an owner ID.
- Admin uploads are verified and submitted to the existing `PENDING_REVIEW` queue. They do not bypass moderation.
- Approved admin-owned reels may enter the existing organic feed. They are not eligible for paid campaigns.
- Organic feed placement remains the existing automatic recency rotation. Manual ordering, pinning, and scheduling are out of scope.
- Admin upload and review remain available while `VIDEO_REELS_ENABLED` is false. The public homepage continues to obey the feature flag.
- No database schema or migration is needed.

## 2. Existing architecture and constraints

- `/admin/video-campaigns` already provides creative moderation, campaign management, and rotation settings. It currently has no admin upload action and states that creators upload from advertiser dashboards.
- `POST /api/video-reels/uploads/presign` is not reusable as-is because it requires a verified Agent, Agency, or Developer through `requireVideoAdvertiser`.
- Every `VideoReel` requires an owner. The admin session exposes a trusted `userId`; admin upload ownership must be derived from this value.
- The public feed selects only `APPROVED`, verified, non-deleted reels and orders organic items by creation time. Sponsored campaigns require an advertiser-owned reel and payment eligibility.
- `inspectVideoObject` verifies stored object metadata and bytes, and uses `ffprobe` to enforce a video stream and a 60-second maximum. The upload limit defaults to 100 MiB and is bounded at 500 MiB.
- The existing reel maintenance process deletes abandoned `DRAFT` media after 30 days. Admin moderation preview URLs are private and expire after five minutes.
- The shared `uploadToSignedUrl` helper reports upload progress, but currently logs the signed URL on failure. Signed URLs are temporary write credentials and must not be logged.

## 3. User experience

Add `/admin/video-campaigns/upload` with the same admin-only access boundary as the existing management surface. The existing page gains a prominent “Upload reel” link to Phase 1; campaign settings and moderation remain in Phase 2.

The upload form contains:

- Required title (maximum 120 characters).
- Optional caption (maximum 2,000 characters).
- One MP4 or WebM file, with client-side format and configured-size feedback.
- Upload progress, a clear stage indicator, and visible, actionable errors.

When an upload attempt starts, the client generates a UUID and retains it with the selected file and metadata until that attempt completes or is explicitly restarted. This UUID is the `VideoReel.id`, so no new idempotency column or table is needed. The client reuses it when retrying a request with an uncertain outcome; choosing a new file or changing metadata starts a new attempt with a new UUID.

After storage upload, the page calls the server finalization endpoint. On success it confirms that the reel is awaiting creative review and offers a prominent “Continue to review” link to `/admin/video-campaigns`. The existing page refreshes its queue when opened.

Prevent duplicate submission while an upload is active. If the storage transfer fails, keep the error visible and allow the administrator to restart the upload; the abandoned draft is removed by the existing maintenance policy. If finalization fails after storage succeeds, retain the reel ID and provide a safe retry rather than making the administrator upload the same file again.

## 4. API and data flow

### Prepare upload

Add `POST /api/admin/video-reels/uploads/presign`:

1. Require `requireAdminSession`; never accept an owner ID from request data.
2. Strictly validate a client-generated upload UUID, title, caption, exact MP4/WebM MIME type, and positive integer byte size.
3. Enforce the configured size limit and an admin-scoped upload rate limit.
4. Create a `DRAFT` `VideoReel` owned by the authenticated admin, persisting the title, caption, MIME type, and declared size.
5. On a retry with the same upload UUID (`VideoReel.id`), return a fresh signed URL for the existing key only if the owner, metadata, and draft state match exactly. A reused UUID with different metadata, a different owner, or a non-draft record returns a conflict. Handle concurrent first requests by loading the already-created row by its primary key after a unique-ID collision, then validating it before returning a URL.
6. Generate a unique key under `private/video-reels/{adminUserId}/{reelId}/`, create a private signed PUT URL with a 10-minute expiry, and return only the reel ID, URL, and expiry. The signed request binds the content type; object size is verified from stored metadata and bytes during finalization rather than trusted from the signed request.
7. If signing fails after a new draft is created, remove that empty draft before returning an explicit service error.

Do not gate these admin endpoints on `VIDEO_REELS_ENABLED`: administrators must be able to stage and review content before public rollout. Do not expose write URLs in logs, review responses, or public feed responses.

### Verify and submit

Add `POST /api/admin/video-reels/[id]/finalize`:

1. Require an admin session and load the reel by ID.
2. Verify that the reel belongs to the authenticated admin, is an unverified, non-deleted `DRAFT`, and its key is under that admin's private reel prefix.
3. Call `inspectVideoObject` with the saved MIME type and declared size. Map invalid media to a client error and storage/inspector unavailability to a retryable service error.
4. In one database transaction, conditionally update the row only when it is still an unverified, non-deleted `DRAFT`, setting measured duration, `mediaVerifiedAt`, and `moderationStatus: PENDING_REVIEW`. Write the audit event in that same transaction only when the conditional update affects exactly one row.
5. Make retries safe: after a conditional update affects zero rows, reread the reel. If the same admin's reel is already verified and pending review, return its existing state without writing another audit event. Other invalid lifecycle transitions return a conflict. Concurrent finalization attempts therefore produce at most one transition and one audit event.

Use the audit action `REEL_ADMIN_UPLOAD_SUBMITTED`, entity type `REEL`, authenticated admin as actor, and the reel ID as entity ID. Record the moderation status in before/after state and the verified MIME type, byte size, duration, and verification timestamp in after state; do not record a signed URL or object key.

The existing admin queue then supplies a five-minute signed preview and the existing approve/reject endpoints perform moderation. No creator upload, submit, or advertiser API authorization is weakened.

Return stable errors: 400 for malformed upload input or invalid media, 401/403 for authentication/authorization failures, 404 for an unknown reel, 409 for conflicting idempotency metadata or lifecycle state, 410 for expired/deleted media, and 503 for signing, storage, database, or inspector unavailability. Provider internals and signed URLs are not returned.

Before reusing `uploadToSignedUrl`, remove the signed URL from its failure diagnostics; log only safe context such as upload stage and HTTP status. Keep progress callbacks and surface the helper's failure to the form.

## 5. Lifecycle, visibility, and failure handling

Expected state progression:

`DRAFT` (presign) → `PENDING_REVIEW` (verified finalize) → `APPROVED` or `REJECTED` (existing moderation).

- A reel is never submitted based only on browser MIME type or declared size; stored metadata, bytes, and duration are inspected server-side.
- Invalid video bytes, unsupported media, oversize files, and over-duration videos do not reach the review queue.
- A failed transfer leaves an unverified draft for existing 30-day cleanup. The same upload UUID can obtain a fresh signed URL for a retry without creating another draft. A failed storage inspection leaves the verified transition incomplete and may be retried while the object remains available.
- A repeated finalize request after a lost response returns the existing pending-review state.
- Private storage remains private. The public feed can serve the reel only after approval and only when its existing feature gate allows the feed.
- Approved reels become organic inventory through the current recency-based rotation. No ordering fields or campaign records are created.
- Admin-owned reels cannot be submitted for paid campaigns through the advertiser API because that API requires an authenticated verified advertiser and ownership of the reel.
- If `ffprobe`, storage, or the database is unavailable, the UI shows a clear retryable error and does not report a successful upload or moderation submission.

## 6. Security and audit

- Apply admin RBAC on both upload endpoints; keep ownership, key-prefix, and lifecycle checks server-side.
- Store media only in the existing private reels namespace; use short-lived PUT and review GET URLs.
- Enforce type, size, bytes, and duration on the server. Client checks are feedback only.
- Do not log signed URLs or return object keys unnecessarily.
- Audit the admin upload/finalize transition and rely on existing audit events for approval/rejection.
- Do not allow this workflow to create paid campaign state or bypass existing campaign payment and rotation controls.

## 7. Testing and acceptance

### API and lifecycle

1. Unauthenticated and non-admin callers cannot prepare or finalize uploads.
2. Presign rejects malformed payloads, unsupported MIME types, invalid sizes, and sizes beyond the configured cap; the client cannot choose the owner or storage namespace.
3. Retrying presign with the same UUID and metadata reuses one draft and key; mismatched metadata, owner, or non-draft state returns a conflict. Concurrent same-UUID requests do not create duplicate drafts.
4. A valid admin upload creates an admin-owned private draft and a bounded signed URL, including while the public feature flag is disabled.
5. Finalization rejects missing/wrong-owner reels, invalid lifecycle states, deleted media, wrong stored metadata/bytes, missing video streams, and videos over 60 seconds.
6. Successful finalization measures duration, submits exactly once for review, and records the acting admin. Retrying a completed finalize is safe and does not duplicate the audit event.
7. Storage/inspector failures return explicit retryable errors and never produce `PENDING_REVIEW`; status codes are stable and do not disclose provider details or signed URLs.
8. Concurrent finalization attempts produce one `PENDING_REVIEW` transition and exactly one audit event; retries after a lost response return the already-submitted state.
9. If signing fails after draft creation, the empty `DRAFT` is removed; cleanup failure is logged and the existing 30-day maintenance remains the fallback.
10. Admin-owned reels cannot be turned into advertiser campaigns; approved ones are visible only through the existing organic feed rules.

### UI

1. The existing page links to the dedicated Phase 1 upload route and remains the Phase 2 management surface.
2. The form enforces required fields and file feedback, displays progress, prevents duplicate submission, and exposes transfer/finalization errors.
3. Successful finalization clearly reports “awaiting review” and links back to the existing review queue.
4. The shared upload helper no longer logs signed URLs.

Run focused Jest route/helper tests and the repository's existing lint/type/build checks appropriate to touched files. No schema generation or migration should be required.

## 8. Explicitly deferred

- Manual feed ordering, pinning, scheduling, and inventory placement controls.
- Directly approving a reel at upload time or bypassing creative review.
- Advertiser attribution, project association, or paid campaign creation for admin-owned content.
- Video transcoding, thumbnails, and multi-rendition playback.
