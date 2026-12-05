jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number; headers?: HeadersInit }) => ({
      status: init?.status ?? 200,
      headers: new Headers(init?.headers),
      json: async () => body,
    }),
  },
}))

import { getPrismaErrorCode, isPrismaAvailabilityError } from '@/lib/prisma/errors'
import { respondToPrismaAvailabilityError } from '@/lib/api/prismaUnavailable'

describe('Prisma availability errors', () => {
  it('classifies connection and pool acquisition failures without treating schema errors as outages', () => {
    expect(isPrismaAvailabilityError(Object.assign(new Error('unreachable'), { code: 'P1001' }))).toBe(true)
    expect(isPrismaAvailabilityError(Object.assign(new Error('pool timeout'), { code: 'P2024' }))).toBe(true)
    expect(isPrismaAvailabilityError(Object.assign(new Error('missing column'), { code: 'P2022' }))).toBe(false)
  })

  it('returns a sanitized, non-cacheable 503 with a stable error code', async () => {
    const error = Object.assign(
      new Error('Can\'t reach database server at private-db.example:5432'),
      { code: 'P1001' },
    )
    const log = jest.spyOn(console, 'error').mockImplementation(() => {})

    try {
      const response = respondToPrismaAvailabilityError(error, 'project search', 'Projects are unavailable.')
      expect(response).not.toBeNull()
      expect(response?.status).toBe(503)
      expect(response?.headers.get('Retry-After')).toBe('60')
      expect(response?.headers.get('Cache-Control')).toBe('no-store')

      const body = await response?.json()
      expect(body.error.code).toBe('DATABASE_UNAVAILABLE')
      expect(body.error.message).toBe('Projects are unavailable.')
      expect(JSON.stringify(body)).not.toContain('private-db.example')
      expect(log).toHaveBeenCalledWith('[project search] database unavailable', { code: 'P1001' })
    } finally {
      log.mockRestore()
    }
  })

  it('returns no response for unrelated Prisma errors', () => {
    const error = Object.assign(new Error('Missing column'), { code: 'P2022' })
    expect(getPrismaErrorCode(error)).toBe('P2022')
    expect(respondToPrismaAvailabilityError(error, 'project search', 'Projects are unavailable.')).toBeNull()
  })
})
