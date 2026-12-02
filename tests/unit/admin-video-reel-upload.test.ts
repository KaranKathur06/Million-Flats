import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals'

const mockRequireAdminSession = jest.fn<(...args: any[]) => Promise<any>>()
const mockPrisma = {
  videoReel: {
    findUnique: jest.fn<(...args: any[]) => Promise<any>>(),
    create: jest.fn<(...args: any[]) => Promise<any>>(),
    deleteMany: jest.fn<(...args: any[]) => Promise<any>>(),
    updateMany: jest.fn<(...args: any[]) => Promise<any>>(),
  },
  $transaction: jest.fn<(...args: any[]) => Promise<any>>(),
}
const mockConsumeVideoRateLimit = jest.fn<(...args: any[]) => Promise<any>>()
const mockCreateSignedPutUrlForKey = jest.fn<(...args: any[]) => Promise<any>>()
const mockInspectVideoObject = jest.fn<(...args: any[]) => Promise<any>>()
const mockWriteVideoAudit = jest.fn<(...args: any[]) => Promise<any>>()

jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number; headers?: Record<string, string> }) => ({
      status: init?.status ?? 200,
      headers: new Headers(init?.headers),
      json: async () => body,
    }),
  },
}))

jest.mock('@/lib/adminAuth', () => ({
  requireAdminSession: (...args: unknown[]) => mockRequireAdminSession(...args),
}))
jest.mock('@/lib/prisma', () => ({ prisma: mockPrisma }))
jest.mock('@/lib/s3', () => ({ createSignedPutUrlForKey: (...args: unknown[]) => mockCreateSignedPutUrlForKey(...args) }))
jest.mock('@/lib/videoReels/rateLimit', () => ({
  consumeVideoRateLimit: (...args: unknown[]) => mockConsumeVideoRateLimit(...args),
}))
jest.mock('@/lib/videoReels/media', () => ({
  inspectVideoObject: (...args: unknown[]) => mockInspectVideoObject(...args),
  VideoMediaError: class extends Error {
    constructor(
      message: string,
      readonly code: 'INVALID_MEDIA' | 'MEDIA_INSPECTOR_UNAVAILABLE' | 'MEDIA_STORAGE_UNAVAILABLE',
    ) {
      super(message)
    }
  },
}))
jest.mock('@/lib/videoReels/audit', () => ({
  writeVideoAudit: (...args: unknown[]) => mockWriteVideoAudit(...args),
}))

import { POST as presign } from '@/app/api/admin/video-reels/uploads/presign/route'
import { POST as finalize } from '@/app/api/admin/video-reels/[id]/finalize/route'
import { VideoMediaError } from '@/lib/videoReels/media'

const uploadId = '11111111-1111-4111-8111-111111111111'
const originalMaxUploadSize = process.env.VIDEO_REEL_MAX_SIZE_BYTES
const originalReelsEnabled = process.env.VIDEO_REELS_ENABLED
const requestBody = {
  uploadId,
  title: 'Platform reel',
  caption: 'A project walkthrough',
  contentType: 'video/mp4',
  sizeBytes: 1024,
}

function request(body: unknown) {
  return new Request('https://millionflats.test/api/admin/video-reels/uploads/presign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

const draft = {
  id: uploadId,
  ownerUserId: 'admin-1',
  title: requestBody.title,
  caption: requestBody.caption,
  mediaObjectKey: `private/video-reels/admin-1/${uploadId}/media.mp4`,
  mediaMimeType: 'video/mp4',
  mediaSizeBytes: requestBody.sizeBytes,
  mediaVerifiedAt: null,
  mediaDeletedAt: null,
  moderationStatus: 'DRAFT',
  durationMs: 1,
}

describe('admin video reel upload', () => {
  afterEach(() => {
    jest.restoreAllMocks()
    if (originalMaxUploadSize === undefined) delete process.env.VIDEO_REEL_MAX_SIZE_BYTES
    else process.env.VIDEO_REEL_MAX_SIZE_BYTES = originalMaxUploadSize
    if (originalReelsEnabled === undefined) delete process.env.VIDEO_REELS_ENABLED
    else process.env.VIDEO_REELS_ENABLED = originalReelsEnabled
  })

  beforeEach(() => {
    jest.clearAllMocks()
    process.env.VIDEO_REEL_MAX_SIZE_BYTES = '104857600'
    process.env.VIDEO_REELS_ENABLED = 'false'
    mockRequireAdminSession.mockResolvedValue({ ok: true, userId: 'admin-1' })
    mockConsumeVideoRateLimit.mockResolvedValue({ allowed: true })
    mockCreateSignedPutUrlForKey.mockResolvedValue({
      uploadUrl: 'https://storage.test/upload?signature=temporary',
      expiresIn: 600,
    })
    mockInspectVideoObject.mockResolvedValue({ durationMs: 15_000 })
    mockWriteVideoAudit.mockResolvedValue(undefined)
  })

  it('creates a private admin-owned draft while public reels are disabled', async () => {
    mockPrisma.videoReel.findUnique.mockResolvedValue(null)
    mockPrisma.videoReel.create.mockResolvedValue(draft)

    const response = await presign(request(requestBody))

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ reelId: uploadId, expiresInSeconds: 600 })
    expect(mockPrisma.videoReel.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({
        id: uploadId,
        ownerUserId: 'admin-1',
        mediaObjectKey: expect.stringMatching(/^private\/video-reels\/admin-1\//),
      }),
    }))
    expect(mockCreateSignedPutUrlForKey).toHaveBeenCalledWith(expect.objectContaining({
      key: draft.mediaObjectKey,
      contentType: 'video/mp4',
      cacheControl: 'private, no-store',
      expiresInSeconds: 600,
    }))
    expect(mockConsumeVideoRateLimit).toHaveBeenCalledWith('admin-upload:admin-1', 10, 3600)
  })

  it('denies non-admin callers before accessing upload records', async () => {
    mockRequireAdminSession.mockResolvedValue({ ok: false, status: 403, message: 'Forbidden' })

    const response = await presign(request(requestBody))

    expect(response.status).toBe(403)
    expect(mockPrisma.videoReel.findUnique).not.toHaveBeenCalled()
    expect(mockPrisma.videoReel.create).not.toHaveBeenCalled()
  })

  it('reuses a matching draft on presign retry and rejects conflicting metadata', async () => {
    mockPrisma.videoReel.findUnique.mockResolvedValue(draft)

    const retry = await presign(request(requestBody))
    expect(retry.status).toBe(200)
    expect(mockPrisma.videoReel.create).not.toHaveBeenCalled()

    const conflict = await presign(request({ ...requestBody, title: 'Different title' }))
    expect(conflict.status).toBe(409)
    expect(mockCreateSignedPutUrlForKey).toHaveBeenCalledTimes(1)
  })

  it('resolves concurrent first presign requests through the upload ID', async () => {
    mockPrisma.videoReel.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(draft)
    mockPrisma.videoReel.create.mockRejectedValue({ code: 'P2002' })

    const response = await presign(request(requestBody))

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ reelId: uploadId })
    expect(mockPrisma.videoReel.findUnique).toHaveBeenCalledTimes(2)
    expect(mockCreateSignedPutUrlForKey).toHaveBeenCalledTimes(1)
  })

  it('rejects oversized videos before creating a draft', async () => {
    process.env.VIDEO_REEL_MAX_SIZE_BYTES = '512'

    const response = await presign(request({ ...requestBody, sizeBytes: 1024 }))

    expect(response.status).toBe(400)
    expect(mockPrisma.videoReel.create).not.toHaveBeenCalled()
  })

  it('removes a newly created empty draft when presigning fails', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {})
    mockPrisma.videoReel.findUnique.mockResolvedValue(null)
    mockPrisma.videoReel.create.mockResolvedValue(draft)
    mockCreateSignedPutUrlForKey.mockRejectedValue(new Error('storage unavailable'))
    mockPrisma.videoReel.deleteMany.mockResolvedValue({ count: 1 })

    const response = await presign(request(requestBody))

    expect(response.status).toBe(503)
    expect(mockPrisma.videoReel.deleteMany).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ id: uploadId, ownerUserId: 'admin-1' }),
    }))
  })

  it('submits a verified reel once and records the admin transition atomically', async () => {
    mockPrisma.videoReel.findUnique.mockResolvedValue(draft)
    mockPrisma.$transaction.mockImplementation(async (operation: (tx: unknown) => Promise<unknown>) => operation({
      videoReel: { updateMany: jest.fn<(...args: any[]) => Promise<any>>().mockResolvedValue({ count: 1 }) },
    }))

    const response = await finalize(new Request('https://millionflats.test'), { params: { id: uploadId } })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ success: true, status: 'PENDING_REVIEW', durationMs: 15_000 })
    expect(mockInspectVideoObject).toHaveBeenCalledWith({
      key: draft.mediaObjectKey,
      expectedContentType: 'video/mp4',
      expectedSizeBytes: requestBody.sizeBytes,
    })
    expect(mockWriteVideoAudit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      actorUserId: 'admin-1',
      entityType: 'REEL',
      entityId: uploadId,
      action: 'REEL_ADMIN_UPLOAD_SUBMITTED',
    }))
  })

  it('returns an existing pending state without inspecting or auditing again', async () => {
    mockPrisma.videoReel.findUnique.mockResolvedValue({
      ...draft,
      moderationStatus: 'PENDING_REVIEW',
      mediaVerifiedAt: new Date(),
      durationMs: 15_000,
    })

    const response = await finalize(new Request('https://millionflats.test'), { params: { id: uploadId } })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ status: 'PENDING_REVIEW', durationMs: 15_000 })
    expect(mockInspectVideoObject).not.toHaveBeenCalled()
    expect(mockPrisma.$transaction).not.toHaveBeenCalled()
    expect(mockWriteVideoAudit).not.toHaveBeenCalled()
  })

  it('handles a concurrent finalize retry without a duplicate audit event', async () => {
    mockPrisma.videoReel.findUnique.mockResolvedValue(draft)
    const updateMany = jest.fn<(...args: any[]) => Promise<any>>().mockResolvedValue({ count: 0 })
    mockPrisma.$transaction.mockImplementation(async (operation: (tx: unknown) => Promise<unknown>) => operation({
      videoReel: {
        updateMany,
        findUnique: jest.fn<(...args: any[]) => Promise<any>>().mockResolvedValue({
          ownerUserId: 'admin-1',
          moderationStatus: 'PENDING_REVIEW',
          mediaVerifiedAt: new Date(),
          mediaDeletedAt: null,
          durationMs: 15_000,
        }),
      },
    }))

    const response = await finalize(new Request('https://millionflats.test'), { params: { id: uploadId } })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ status: 'PENDING_REVIEW', durationMs: 15_000 })
    expect(updateMany).toHaveBeenCalledTimes(1)
    expect(mockWriteVideoAudit).not.toHaveBeenCalled()
  })

  it('keeps invalid media out of the review queue', async () => {
    mockPrisma.videoReel.findUnique.mockResolvedValue(draft)
    mockInspectVideoObject.mockRejectedValue(new VideoMediaError('Video duration is invalid', 'INVALID_MEDIA'))

    const response = await finalize(new Request('https://millionflats.test'), { params: { id: uploadId } })

    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({ error: 'Video duration is invalid' })
    expect(mockPrisma.$transaction).not.toHaveBeenCalled()
  })
})
