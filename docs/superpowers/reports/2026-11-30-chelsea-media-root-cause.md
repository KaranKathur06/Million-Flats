# Chelsea Residences Media Delivery Investigation

## Status

**Root cause identified at the public delivery layer; underlying origin/object condition remains unverified.** No remediation or production mutation was performed.

## User-reported symptoms

- Chelsea gallery entries render with broken-image icons.
- Project-cover images may appear briefly on refresh and then disappear.
- The supplied screenshots show a project hero image in one capture and broken gallery images in another.

## Confirmed evidence

### Browser and page behavior

- The live Chelsea project page was loaded and inspected before and after hydration.
- The project hero initially used a `cdn.millionflats.com/public/projects/.../HERO.PNG` URL. After the failed source was handled, the rendered image source changed to the local fallback through `/_next/image` and loaded at 891 × 594.
- The gallery source values remained direct `cdn.millionflats.com/public/projects/...` URLs. After scrolling an image into view, the browser reported the image element as complete with `naturalWidth: 0`.
- Browser diagnostics reported blocked cross-origin image responses for gallery assets. Signed query strings were not retained in this report.

### HTTP delivery

Direct, unsigned requests to both the Chelsea hero and `Fine Dining` gallery URL returned:

| Response field | Observed value |
|---|---|
| HTTP result | `403 Forbidden` |
| `Content-Type` | `application/xml` |
| `Server` | `AmazonS3` |
| `X-Cache` | `Error from cloudfront` |
| `Via` | CloudFront |

The local fallback at `/default%20Image.jpeg` returned image content (`image/jpeg`). The probe used a one-byte `Range` request, so the final `206 Partial Content` is expected and is not an asset failure.

### API and repository trace

- `GET /api/projects/chelsea-residences` returned `200` and included direct CDN URLs for the project hero and gallery groups. The payload is present; this does not establish that each returned object exists.
- The rendered page obtains project data server-side through `getPublicProjectBySlug`, not by fetching that public API route in the client.
- `getPublicProjectBySlug` runs project media through `resolveProjectMediaUrl`. Public keys are returned as direct asset URLs; non-public keys use signed delivery.
- `buildAssetUrl` constructs the configured CDN URL for relative public references. The client gallery passes those values through unchanged to native `<img>` elements.
- The hero has an `onError` handler that switches to `PROJECT_IMAGE_FALLBACK` (`/default%20Image.jpeg`). The gallery `<img>` elements do not have an equivalent error handler.

Relevant code:

- [getPublicProjectBySlug.ts](../../../lib/projects/getPublicProjectBySlug.ts)
- [resolveMediaServer.ts](../../../lib/media/resolveMediaServer.ts)
- [assetUrl.ts](../../../lib/assetUrl.ts)
- [ProjectDetailClient.tsx](../../../app/projects/%5Bslug%5D/ProjectDetailClient.tsx)
- [fallbacks.ts](../../../lib/media/fallbacks.ts)

## Root-cause conclusion

**Confirmed immediate failure:** the page emits unsigned public CDN URLs for Chelsea media, but those direct requests receive a 403 XML error from the CloudFront/Amazon S3 delivery path instead of image bytes. This makes the gallery images unreadable to the browser. The hero’s error handler replaces its failed source with the working generic fallback, explaining why an image can flash or appear briefly and then show a non-project image.

**Not yet confirmed:** why the CloudFront/Amazon S3 path returns 403. Available evidence does not distinguish among a viewer-signature requirement, an origin access/policy issue, a missing object in the configured origin, or an origin that has not been switched to the migrated GCS assets. The response headers show an Amazon S3-origin error via CloudFront, but they do not prove the CloudFront distribution’s configured origin or the state of the GCS objects.

## Reconciliation blockers

- The read-only Prisma query could not reach the configured database server. No raw production database value or media-row ID was captured.
- The loaded workspace environment does not contain `GCP_PROJECT_ID` or `GCP_STORAGE_BUCKET`, so the GCS object existence and metadata probes could not run.
- The repository contains no CloudFront/GCS infrastructure-as-code, and neither the AWS nor Google Cloud CLI is available in this workspace. No CloudFront distribution/origin configuration or IAM policy was available for read-only inspection or repair.
- Consequently, the expected GCS bucket, object existence, content type, size, checksums, and actual production database-to-object mapping remain `UNKNOWN` for these samples.

## Safety and scope

- No application code, database record, GCS object, IAM policy, CDN configuration, or deployment was changed.
- No signed URL query strings or credentials are included here.
- This report covers the Chelsea hero/gallery delivery path only. It is not a reconciliation of all 394 migrated objects or other media entities.

## Required next evidence

Using approved read-only production access, verify the Chelsea database references, candidate GCS object metadata, and the CloudFront distribution’s viewer/origin behavior. Then select a delivery repair that serves public objects through the approved path while preserving private/protected authorization. Do not make the entire bucket public or rewrite database references until object existence and origin behavior are independently verified.
