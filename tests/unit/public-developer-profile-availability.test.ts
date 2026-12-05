const mockDeveloperFindFirst = jest.fn()

jest.mock('@/lib/prisma', () => ({
  prisma: {
    developer: { findFirst: mockDeveloperFindFirst },
  },
}))

import { getPublicDeveloperProfile } from '@/lib/developers/getPublicDeveloperProfile'

describe('getPublicDeveloperProfile database availability', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('propagates connection failures without retrying compatibility queries', async () => {
    const error = Object.assign(new Error('database unavailable'), { code: 'P1001' })
    mockDeveloperFindFirst.mockRejectedValue(error)

    await expect(getPublicDeveloperProfile('acme')).rejects.toBe(error)
    expect(mockDeveloperFindFirst).toHaveBeenCalledTimes(1)
  })

  it('continues the schema fallback for non-availability query errors', async () => {
    mockDeveloperFindFirst
      .mockRejectedValueOnce(Object.assign(new Error('unknown field'), { code: 'P2022' }))
      .mockResolvedValueOnce({
        name: 'Acme',
        slug: 'acme',
        status: 'ACTIVE',
        isDeleted: false,
        projects: [],
      })

    await expect(getPublicDeveloperProfile('acme')).resolves.toMatchObject({ name: 'Acme' })
    expect(mockDeveloperFindFirst).toHaveBeenCalledTimes(2)
  })
})
