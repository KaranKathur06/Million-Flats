import crypto from 'node:crypto'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/prisma'
import { createSignedPutUrlForKey } from '@/lib/s3'
import { requireAdminSession } from '@/lib/adminAuth'
import { consumeVideoRateLimit } from '@/lib/videoReels/rateLimit'
import { parseBoundedPositiveInt } from '@/lib/videoReels/config'

export const runtime = 'nodejs'

const BodySchema = z.object({
  uploadId: z.string().uuid(),
  title: z.string().trim().min(1).max(120),
  caption: z.string().trim().max(2000).optional(),
  contentType: z.enum(['video/mp4', 'video/webm']),
  sizeBytes: z.number().int().positive(),
}).strict()

const EXTENSIONS = { 'video/mp4': 'mp4', 'video/webm': 'webm' } as const
const DEFAULT_MAX_SIZE_BYTES = 100 * 1024 * 1024
const MAX_SIZE_BYTES = 500 * 1024 * 1024

type PresignData = z.infer<typeof BodySchema>

function isUniqueConstraintError(error: unknown) {
  return typeof error === 'object'
    && error !== null
    && 'code' in error
    && error.code === 'P2002'
}

function isMatchingDraft(
  reel: {
    ownerUserId: string
    title: string
    caption: string | null
    mediaMimeType: string
    mediaSizeBytes: number
    moderationStatus: string
    mediaVerifiedAt: Date | null
    mediaDeletedAt: Date | null
  },
  ownerUserId: string,
  body: PresignData,
) {
  return reel.ownerUserId === ownerUserId
    && reel.title === body.title
    && reel.caption === (body.caption || null)
    && reel.mediaMimeType === body.contentType
    && reel.mediaSizeBytes === body.sizeBytes
    && reel.moderationStatus === 'DRAFT'
    && reel.mediaVerifiedAt === null
    && reel.mediaDeletedAt === null
}

export async function POST(request: Request) {
  const auth = await requireAdminSession()
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status, headers: { 'Cache-Control': 'no-store' } })
  }

  const parsed = BodySchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json({ error: 'Invalid upload details' }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }

  const maxSizeBytes = parseBoundedPositiveInt(
    process.env.VIDEO_REEL_MAX_SIZE_BYTES,
    DEFAULT_MAX_SIZE_BYTES,
    MAX_SIZE_BYTES,
  )
  if (parsed.data.sizeBytes > maxSizeBytes) {
    return NextResponse.json({
      error: `Video exceeds the ${Math.floor(maxSizeBytes / 1024 / 1024)} MiB limit`,
    }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }

  try {
    const rate = await consumeVideoRateLimit(`admin-upload:${auth.userId}`, 10, 60 * 60)
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Upload limit reached. Try again later.' }, { status: 429, headers: { 'Cache-Control': 'no-store' } })
    }

    const body = { ...parsed.data, caption: parsed.data.caption || undefined }
    let reel = await prisma.videoReel.findUnique({
      where: { id: body.uploadId },
      select: {
        id: true,
        ownerUserId: true,
        title: true,
        caption: true,
        mediaObjectKey: true,
        mediaMimeType: true,
        mediaSizeBytes: true,
        mediaVerifiedAt: true,
        mediaDeletedAt: true,
        moderationStatus: true,
      },
    })
    let createdDraft = false

    if (!reel) {
      const key = `private/video-reels/${auth.userId}/${body.uploadId}/${crypto.randomUUID()}.${EXTENSIONS[body.contentType]}`
      try {
        reel = await prisma.videoReel.create({
          data: {
            id: body.uploadId,
            ownerUserId: auth.userId,
            title: body.title,
            caption: body.caption || null,
            mediaObjectKey: key,
            mediaMimeType: body.contentType,
            mediaSizeBytes: body.sizeBytes,
            durationMs: 1,
          },
          select: {
            id: true,
            ownerUserId: true,
            title: true,
            caption: true,
            mediaObjectKey: true,
            mediaMimeType: true,
            mediaSizeBytes: true,
            mediaVerifiedAt: true,
            mediaDeletedAt: true,
            moderationStatus: true,
          },
        })
        createdDraft = true
      } catch (error) {
        if (!isUniqueConstraintError(error)) throw error
        reel = await prisma.videoReel.findUnique({
          where: { id: body.uploadId },
          select: {
            id: true,
            ownerUserId: true,
            title: true,
            caption: true,
            mediaObjectKey: true,
            mediaMimeType: true,
            mediaSizeBytes: true,
            mediaVerifiedAt: true,
            mediaDeletedAt: true,
            moderationStatus: true,
          },
        })
        if (!reel) throw error
      }
    }

    if (!isMatchingDraft(reel, auth.userId, body)) {
      return NextResponse.json({ error: 'Upload ID conflicts with an existing reel' }, { status: 409, headers: { 'Cache-Control': 'no-store' } })
    }

    try {
      const signed = await createSignedPutUrlForKey({
        key: reel.mediaObjectKey,
        contentType: body.contentType,
        cacheControl: 'private, no-store',
        expiresInSeconds: 600,
      })
      return NextResponse.json({
        reelId: reel.id,
        uploadUrl: signed.uploadUrl,
        expiresInSeconds: signed.expiresIn,
      }, { headers: { 'Cache-Control': 'no-store' } })
    } catch (error) {
      if (createdDraft) {
        try {
          await prisma.videoReel.deleteMany({
            where: {
              id: reel.id,
              ownerUserId: auth.userId,
              moderationStatus: 'DRAFT',
              mediaVerifiedAt: null,
            },
          })
        } catch (cleanupError) {
          console.error('Admin video reel draft cleanup after presign failure failed', cleanupError)
        }
      }
      console.error('Admin video reel upload preparation failed', error)
      return NextResponse.json({ error: 'Unable to prepare the video upload' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
    }
  } catch (error) {
    console.error('Admin video reel upload preparation failed', error)
    return NextResponse.json({ error: 'Unable to prepare the video upload' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
