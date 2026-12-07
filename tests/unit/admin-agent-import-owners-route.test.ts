jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
}))

jest.mock('@/lib/adminAuth', () => ({
  requireAdminSession: jest.fn(),
}))

jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: { findMany: jest.fn() },
  },
}))

import { GET } from '@/app/api/admin/agents/route'
import { requireAdminSession } from '@/lib/adminAuth'
import { prisma } from '@/lib/prisma'

const requireAdminSessionMock = requireAdminSession as jest.Mock
const findManyMock = (prisma as any).user.findMany as jest.Mock

describe('admin agent import-owner list', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    requireAdminSessionMock.mockResolvedValue({ ok: true, userId: 'admin-1' })
    findManyMock.mockResolvedValue([])
  })

  it('lists approved and review-pending active agents for import', async () => {
    const response = await GET(new Request('http://localhost/api/admin/agents?includePending=1'))

    expect(response.status).toBe(200)
    expect(findManyMock).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({
        role: 'AGENT',
        status: 'ACTIVE',
        agent: {
          is: expect.objectContaining({
            OR: expect.arrayContaining([
              expect.objectContaining({
                approved: true,
                status: 'APPROVED',
                verificationStatus: 'APPROVED',
                profileStatus: { in: ['VERIFIED', 'LIVE'] },
                archivedAt: null,
              }),
              expect.objectContaining({
                approved: false,
                verificationStatus: { in: ['PENDING', 'SUBMITTED', 'UNDER_REVIEW'] },
                status: { notIn: ['REJECTED', 'SUSPENDED'] },
                OR: [{ profileStatus: null }, { profileStatus: { not: 'SUSPENDED' } }],
                archivedAt: null,
              }),
            ]),
          }),
        },
      }),
      orderBy: { createdAt: 'desc' },
      take: 500,
    }))
    expect(findManyMock.mock.calls[0][0].select.agent.select).toEqual(expect.objectContaining({
      approved: true,
      status: true,
      verificationStatus: true,
    }))
  })

  it('rejects conflicting approved-only and pending-inclusive filters', async () => {
    const response = await GET(new Request('http://localhost/api/admin/agents?approved=true&includePending=true'))

    expect(response.status).toBe(400)
    expect(findManyMock).not.toHaveBeenCalled()
  })

  it('preserves the approved-only query for existing callers', async () => {
    await GET(new Request('http://localhost/api/admin/agents?approved=1'))

    expect(findManyMock).toHaveBeenCalledWith(expect.objectContaining({
      where: {
        role: 'AGENT',
        agent: { is: { approved: true, archivedAt: null } },
      },
    }))
  })
})
