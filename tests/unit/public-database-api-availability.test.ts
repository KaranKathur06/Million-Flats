const mockDeveloperFindFirst = jest.fn()
const mockProjectFindFirst = jest.fn()

jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number; headers?: HeadersInit }) => ({
      status: init?.status ?? 200,
      headers: new Headers(init?.headers),
      json: async () => body,
    }),
  },
}))

jest.mock('@/lib/prisma', () => ({
  prisma: {
    developer: { findFirst: mockDeveloperFindFirst },
    project: { findFirst: mockProjectFindFirst },
  },
}))

import { GET as getDeveloper } from '@/app/api/developers/[slug]/route'
import { GET as getProject } from '@/app/api/projects/[slug]/route'

describe('public detail APIs during database outages', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    jest.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    jest.restoreAllMocks()
  })

  it('does not retry the developer compatibility query after a connection failure', async () => {
    mockDeveloperFindFirst.mockRejectedValue(
      Object.assign(new Error('database unavailable'), { code: 'P1001' }),
    )

    const response = await getDeveloper(new Request('http://localhost/api/developers/acme'), {
      params: { slug: 'acme' },
    })
    const body = await response.json()

    expect(response.status).toBe(503)
    expect(body.error.code).toBe('DATABASE_UNAVAILABLE')
    expect(mockDeveloperFindFirst).toHaveBeenCalledTimes(1)
  })

  it('returns temporary unavailability instead of project not found', async () => {
    mockProjectFindFirst.mockRejectedValue(
      Object.assign(new Error('database unavailable'), { code: 'P1001' }),
    )

    const response = await getProject(new Request('http://localhost/api/projects/one'), {
      params: { slug: 'one' },
    })
    const body = await response.json()

    expect(response.status).toBe(503)
    expect(body.error.code).toBe('DATABASE_UNAVAILABLE')
    expect(body.message).not.toBe('Project not found')
    expect(mockProjectFindFirst).toHaveBeenCalledTimes(1)
  })
})
