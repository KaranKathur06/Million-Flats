import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAgentProfileSession } from '@/lib/agentAuth'
import { buildApiErrorEnvelope, buildApiSuccessEnvelope } from '@/lib/api-response'
import { s3ObjectExists, s3DeleteObject } from '@/lib/s3'

/**
 * GET  /api/agent/documents — list all documents for the authenticated agent
 * POST /api/agent/documents — submit a document after presigned upload
 * 
 * Body for POST: { documentType, fileUrl, s3Key?, fileName?, mimeType?, sizeBytes? }
 */

const VALID_DOC_TYPES = [
  'GOVERNMENT_ID',
  'REAL_ESTATE_LICENSE',
  'SELFIE_VERIFICATION',
  'ADDRESS_PROOF',
  'AGENCY_CERTIFICATE',
] as const

const REQUIRED_DOC_TYPES = ['GOVERNMENT_ID']

export async function GET() {
  const auth = await requireAgentProfileSession()
  if (!auth.ok) {
    return NextResponse.json(buildApiErrorEnvelope(auth.message, 'UNAUTHORIZED'), { status: auth.status })
  }

  const agentId = auth.agentId

  // Fetch from both AgentDocument (new) and AgentVerification (legacy) for backward compatibility
  const [newDocs, legacyDocs] = await Promise.all([
    (prisma as any).agentDocument.findMany({
      where: { agentId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        type: true,
        fileUrl: true,
        s3Key: true,
        fileName: true,
        mimeType: true,
        sizeBytes: true,
        status: true,
        rejectionReason: true,
        reviewedAt: true,
        createdAt: true,
        updatedAt: true,
      },
    }),
    (prisma as any).agentVerification.findMany({
      where: { agentId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        documentType: true,
        documentUrl: true,
        status: true,
        reviewedAt: true,
        createdAt: true,
      },
    }),
  ])

  // Normalize legacy docs to match new format
  const normalizedLegacy = (legacyDocs as any[]).map((d: any) => ({
    id: d.id,
    type: d.documentType,
    fileUrl: d.documentUrl,
    s3Key: null,
    fileName: null,
    mimeType: null,
    sizeBytes: null,
    status: d.status,
    rejectionReason: null,
    reviewedAt: d.reviewedAt,
    createdAt: d.createdAt,
    updatedAt: null,
    source: 'legacy',
  }))

  // Mark new docs source
  const normalizedNew = (newDocs as any[]).map((d: any) => ({
    ...d,
    type: d.type,
    source: 'agent_documents',
  }))

  // Merge, preferring new docs over legacy for same type
  const typeMap = new Map<string, any>()
  for (const doc of [...normalizedLegacy, ...normalizedNew]) {
    const existing = typeMap.get(doc.type)
    if (!existing || doc.source === 'agent_documents') {
      typeMap.set(doc.type, doc)
    }
  }

  const documents = Array.from(typeMap.values()).sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  )

  return NextResponse.json(buildApiSuccessEnvelope({ documents }))
}

export async function POST(req: Request) {
  const auth = await requireAgentProfileSession()
  if (!auth.ok) {
    return NextResponse.json(buildApiErrorEnvelope(auth.message, 'UNAUTHORIZED'), { status: auth.status })
  }

  const body = await req.json()
  const { documentType, fileUrl, s3Key, fileName, mimeType, sizeBytes } = body

  if (!documentType || !VALID_DOC_TYPES.includes(documentType)) {
    return NextResponse.json(buildApiErrorEnvelope(`Invalid documentType. Must be one of: ${VALID_DOC_TYPES.join(', ')}`, 'INVALID_DOCUMENT_TYPE'), { status: 400 })
  }

  if (!fileUrl || typeof fileUrl !== 'string') {
    return NextResponse.json(buildApiErrorEnvelope('fileUrl is required', 'MISSING_FILE_URL'), { status: 400 })
  }

  const agentId = auth.agentId

  // Track if we need to clean up GCS object on failure
  let createdDocument: any = null
  let gcsKeyToCleanup: string | null = s3Key || null

  try {
    if (!s3Key) {
      return NextResponse.json(buildApiErrorEnvelope('s3Key is required for storage verification', 'MISSING_S3_KEY'), { status: 400 })
    }

    const objectExists = await s3ObjectExists({ key: s3Key })
    if (!objectExists) {
      return NextResponse.json(buildApiErrorEnvelope('Uploaded object not found in storage', 'STORAGE_OBJECT_NOT_FOUND'), { status: 500 })
    }

    // Verify MIME type matches allowed types (re-verify even though presign validated)
    const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
    if (mimeType && !allowedMimeTypes.includes(mimeType)) {
      // Attempt cleanup
      await cleanupGcsObject(s3Key)
      return NextResponse.json(buildApiErrorEnvelope('Invalid file type', 'INVALID_MIME_TYPE'), { status: 400 })
    }

    // Verify size limit (re-verify)
    if (sizeBytes && sizeBytes > 15 * 1024 * 1024) {
      await cleanupGcsObject(s3Key)
      return NextResponse.json(buildApiErrorEnvelope('File size exceeds 15MB limit', 'FILE_TOO_LARGE'), { status: 400 })
    }

    const existing = await (prisma as any).agentDocument.findFirst({
      where: { agentId, type: documentType },
      select: { id: true },
    })

    const result = await prisma.$transaction(async (tx: any) => {
      if (existing) {
        createdDocument = await tx.agentDocument.update({
          where: { id: existing.id },
          data: {
            fileUrl,
            s3Key: s3Key || null,
            fileName: fileName || null,
            mimeType: mimeType || null,
            sizeBytes: sizeBytes || null,
            status: 'PENDING',
            reviewedBy: null,
            reviewedAt: null,
            rejectionReason: null,
          },
        })
      } else {
        createdDocument = await tx.agentDocument.create({
          data: {
            agentId,
            type: documentType,
            fileUrl,
            s3Key: s3Key || null,
            fileName: fileName || null,
            mimeType: mimeType || null,
            sizeBytes: sizeBytes || null,
            status: 'PENDING',
          },
        })
      }

      const requiredDocs = await tx.agentDocument.findMany({
        where: { agentId, type: { in: REQUIRED_DOC_TYPES } },
        select: { type: true },
      })

      const hasAllRequired = REQUIRED_DOC_TYPES.every((t) =>
        (requiredDocs as any[]).some((d: any) => d.type === t)
      )

      if (hasAllRequired) {
        await tx.agent.update({
          where: { id: agentId },
          data: { status: 'DOCUMENTS_UPLOADED' as any },
        })
      }

      return createdDocument
    })

    // Success - no cleanup needed
    gcsKeyToCleanup = null
    return NextResponse.json(buildApiSuccessEnvelope({ document: result }), { status: 201 })
  } catch (err) {
    console.error('Failed to save agent document:', err)

    // Cleanup GCS object if DB transaction failed
    if (gcsKeyToCleanup) {
      await cleanupGcsObject(gcsKeyToCleanup)
    }

    return NextResponse.json(buildApiErrorEnvelope('Failed to save document', 'DOCUMENT_SAVE_FAILED'), { status: 500 })
  }
}

/**
 * Cleanup orphaned GCS object on transaction failure
 * Best-effort - logs error but doesn't fail the request
 */
async function cleanupGcsObject(key: string): Promise<void> {
  try {
    await s3DeleteObject({ key })
    console.log(`[DOCUMENT_CLEANUP] Deleted orphaned GCS object: ${key}`)
  } catch (err) {
    console.error(`[DOCUMENT_CLEANUP] Failed to delete orphaned GCS object ${key}:`, err)
    // Don't throw - this is best-effort cleanup
  }
}
