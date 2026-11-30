# MillionFlats Media Root-Cause Investigation Design

## Status

Approved for the first investigation subproject.

## Goal

Establish an evidence-backed cause for the visible Chelsea Residences media failure before changing application code, production database references, storage objects, IAM, or delivery configuration.

The user reports that project-cover images sometimes appear briefly during refresh and then disappear, while the Chelsea gallery shows broken images. The supplied screenshots show a project hero image in one capture and broken gallery thumbnails in another. These observations are symptoms, not a confirmed root cause.

## Scope

Trace Chelsea Residences from the live project page through:

1. Initial server-rendered page and client hydration.
2. Project API response and media fields consumed by the page.
3. Prisma query/serialization and the stored media references, when approved read-only production access is available.
4. Existing asset URL resolver and storage provider behavior.
5. Candidate bucket/key existence and object metadata, when approved read-only GCS access is available.
6. Browser image request URL, status, response headers, and request timing.

The first sample set is the project cover/hero and gallery images. This phase will not claim the broader database-to-bucket inventory is complete.

## Investigation method

- Capture the live page’s initial and hydrated media sources and the corresponding API payload.
- Record image request status and relevant response headers, including content type and cache behavior when observable.
- Follow the exact reference values through the current project route/query and URL-building code; do not infer keys from filenames or rewrite database values.
- For a reference whose production record can be queried safely, capture its original value and derived key. Use read-only queries only.
- For an identified GCS key, check metadata/existence only if approved production credentials and permissions are available. Do not list or expose credentials.
- Compare the browser URL with the selected storage/CDN URL and identify the earliest layer at which the value or request fails.
- Treat hydration-time source changes, fallback changes, and request timing as evidence to correlate; do not label them causal without matching request/response evidence.
- Record unavailable access as `BLOCKED` or `UNKNOWN`, never as a successful verification.

## Evidence report

For each sampled asset, report:

| Field | Evidence |
|---|---|
| Entity and role | Chelsea project hero or gallery entry |
| Database reference | Exact stored value, only if read-only production access is available |
| API payload reference | Value returned to the page |
| Normalized key | Only when derivable through a recognized resolver format |
| Expected bucket/prefix | From verified runtime configuration and key classification |
| Object existence/metadata | Read-only GCS evidence, or explicit blocked/unknown status |
| Initial and hydrated source | Browser-observed values and timing |
| Final request | URL host/path, HTTP status, content type, cache headers, and failure reason if established |
| Root-cause status | Confirmed, suspected, blocked, or unknown, with supporting evidence |

Do not include credentials, full signed URLs, or other sensitive access material in reports or logs.

## Safety boundaries

- No production database updates or migrations.
- No object upload, overwrite, rename, or deletion.
- No IAM, public access prevention, bucket policy, CDN, DNS, or deployment changes.
- No broad bucket listing unless a separately approved inventory operation is designed.
- No private/protected document access unless authorization is explicitly established for the test.
- No root-cause claim based only on screenshots, SDK success, static code, or a mocked test.

If needed production read access is unavailable, report the exact missing evidence and continue only with evidence available from the public page and repository.

## Deliverables

1. Chelsea project hero/gallery trace with an evidence table.
2. A root-cause conclusion only if supported by correlated request, API, resolver, and storage evidence; otherwise a ranked set of unresolved hypotheses with blockers.
3. A list of next bounded investigation steps for expanding to properties, developers, PDFs, private assets, and the complete asset inventory.

The next subsystem or any remediation implementation requires a separately approved scope/design. This specification does not authorize production mutation.
