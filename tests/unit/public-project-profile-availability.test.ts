const mockProjectFindFirst = jest.fn()
const mockProjectFindMany = jest.fn()
const mockProjectCount = jest.fn()
const mockBrochureFindUnique = jest.fn()

jest.mock('@/lib/prisma', () => ({
  prisma: {
    project: {
      findFirst: mockProjectFindFirst,
      findMany: mockProjectFindMany,
      count: mockProjectCount,
    },
    projectBrochure: { findUnique: mockBrochureFindUnique },
  },
}))

import { getPublicProjectBySlug } from '@/lib/projects/getPublicProjectBySlug'

describe('getPublicProjectBySlug database availability', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('propagates connection failures instead of returning a not-found result', async () => {
    const error = Object.assign(new Error('database unavailable'), { code: 'P1001' })
    mockProjectFindFirst.mockRejectedValue(error)

    await expect(getPublicProjectBySlug('project-one')).rejects.toBe(error)
    expect(mockProjectFindFirst).toHaveBeenCalledTimes(1)
  })

  it('continues to return null when a successful query finds no published project', async () => {
    mockProjectFindFirst.mockResolvedValue(null)

    await expect(getPublicProjectBySlug('missing-project')).resolves.toBeNull()
    expect(mockProjectFindFirst).toHaveBeenCalledTimes(2)
  })
})
