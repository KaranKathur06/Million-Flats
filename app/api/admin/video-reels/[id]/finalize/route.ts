import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { requireAdminSession } from '@/lib/adminAuth'
import { writeVideoAudit } from '@/lib/videoReels/audit'
import { inspectVideoObject, VideoMediaError } from '@/lib/videoReels/media'

export const runtime = 'nodejs'

type VideoMimeType = 'video/mp4' | 'video/webm'

function isVideoMimeType(value: string): value is VideoMimeType {
  return value === 'video/mp4' || value === 'video/webm'
}

export async function POST(_request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdminSession()
  if (!auth.ok) {
    return NextResponse.json({ error: auth.message }, { status: auth.status, headers: { 'Cache-Control': 'no-store' } })
  }

  try {
    const reel = await prisma.videoReel.findUnique({
      where: { id: params.id },
      select: {
        id: true,
        ownerUserId: true,
        mediaObjectKey: true,
        mediaMimeType: true,
        mediaSizeBytes: true,
        mediaVerifiedAt: true,
        mediaDeletedAt: true,
        moderationStatus: true,
        durationMs: true,
      },
    })
    if (!reel || reel.ownerUserId !== auth.userId) {
      return NextResponse.json({ error: 'Video reel not found' }, { status: 404, headers: { 'Cache-Control': 'no-store' } })
    }
    if (reel.mediaDeletedAt) {
      return NextResponse.json({ error: 'The uploaded video has expired and cannot be finalized' }, { status: 410, headers: { 'Cache-Control': 'no-store' } })
    }
    if (reel.moderationStatus === 'PENDING_REVIEW' && reel.mediaVerifiedAt) {
      return NextResponse.json({ success: true, status: 'PENDING_REVIEW', durationMs: reel.durationMs }, { headers: { 'Cache-Control': 'no-store' } })
    }
    if (reel.moderationStatus !== 'DRAFT' || reel.mediaVerifiedAt) {
      return NextResponse.json({ error: 'This video reel cannot be finalized' }, { status: 409, headers: { 'Cache-Control': 'no-store' } })
    }
    if (!reel.mediaObjectKey.startsWith(`private/video-reels/${auth.userId}/`)) {
      return NextResponse.json({ error: 'Upload ownership could not be verified' }, { status: 403, headers: { 'Cache-Control': 'no-store' } })
    }
    if (!isVideoMimeType(reel.mediaMimeType)) {
      return NextResponse.json({ error: 'Unsupported video format' }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
    }

    const inspected = await inspectVideoObject({
      key: reel.mediaObjectKey,
      expectedContentType: reel.mediaMimeType,
      expectedSizeBytes: reel.mediaSizeBytes,
    })
    const mediaVerifiedAt = new Date()
    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.videoReel.updateMany({
        where: {
          id: reel.id,
          ownerUserId: auth.userId,
          moderationStatus: 'DRAFT',
          mediaVerifiedAt: null,
          mediaDeletedAt: null,
        },
        data: {
          durationMs: inspected.durationMs,
          mediaVerifiedAt,
          moderationStatus: 'PENDING_REVIEW',
        },
      })

      if (updated.count === 1) {
        await writeVideoAudit(tx, {
          actorUserId: auth.userId,
          entityType: 'REEL',
          entityId: reel.id,
          action: 'REEL_ADMIN_UPLOAD_SUBMITTED',
          beforeState: { moderationStatus: 'DRAFT' },
          afterState: {
            moderationStatus: 'PENDING_REVIEW',
            mediaMimeType: reel.mediaMimeType,
            mediaSizeBytes: reel.mediaSizeBytes,
            durationMs: inspected.durationMs,
            mediaVerifiedAt: mediaVerifiedAt.toISOString(),
          },
        })
        return { status: 'PENDING_REVIEW' as const, durationMs: inspected.durationMs }
      }

      const current = await tx.videoReel.findUnique({
        where: { id: reel.id },
        select: {
          ownerUserId: true,
          moderationStatus: true,
          mediaVerifiedAt: true,
          mediaDeletedAt: true,
          durationMs: true,
        },
      })
      if (current?.ownerUserId === auth.userId
        && current.moderationStatus === 'PENDING_REVIEW'
        && current.mediaVerifiedAt
        && !current.mediaDeletedAt) {
        return { status: 'PENDING_REVIEW' as const, durationMs: current.durationMs }
      }
      return null
    })

    if (!result) {
      return NextResponse.json({ error: 'This video reel cannot be finalized' }, { status: 409, headers: { 'Cache-Control': 'no-store' } })
    }
    return NextResponse.json({ success: true, ...result }, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    if (error instanceof VideoMediaError) {
      const status = error.code === 'INVALID_MEDIA' ? 400 : 503
      if (error.code !== 'INVALID_MEDIA') console.error('Admin video reel media verification is unavailable', error.code)
      return NextResponse.json({ error: error.message }, { status, headers: { 'Cache-Control': 'no-store' } })
    }
    console.error('Admin video reel media verification failed', error)
    return NextResponse.json({ error: 'Unable to verify uploaded media' }, { status: 503, headers: { 'Cache-Control': 'no-store' } })
  }
}
