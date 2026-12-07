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

jest.mock('@/lib/imports/core', () => ({
  analyzeImportBatch: jest.fn(),
  ImportAnalysisConflictError: class ImportAnalysisConflictError extends Error {},
}))

import { POST } from '@/app/api/admin/bulk-import/[batchId]/analyze/route'
import { requireAdminSession } from '@/lib/adminAuth'
import { analyzeImportBatch } from '@/lib/imports/core'

const requireAdminSessionMock = requireAdminSession as jest.Mock
const analyzeImportBatchMock = analyzeImportBatch as jest.Mock

describe('bulk import analysis API', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    requireAdminSessionMock.mockResolvedValue({ ok: true, userId: 'admin-1' })
    analyzeImportBatchMock.mockResolvedValue({
      batchId: 'batch-1',
      status: 'ANALYZING',
      total: 0,
      ready: 0,
      warnings: 0,
      errors: 0,
    })
  })

  it.each(['', '   '])('accepts a blank optional owner ID (%j) and treats it as absent', async (ownerAgentId) => {
    const response = await POST(
      new Request('http://localhost/api/admin/bulk-import/batch-1/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ownerAgentId }),
      }),
      { params: { batchId: 'batch-1' } },
    )

    expect(response.status).toBe(200)
    expect(analyzeImportBatchMock).toHaveBeenCalledWith({
      batchId: 'batch-1',
      ownerAgentId: undefined,
      requestMode: undefined,
    })
  })

  it('continues to reject invalid non-string owner IDs', async () => {
    const response = await POST(
      new Request('http://localhost/api/admin/bulk-import/batch-1/analyze', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ownerAgentId: 123 }),
      }),
      { params: { batchId: 'batch-1' } },
    )

    expect(response.status).toBe(400)
    expect(analyzeImportBatchMock).not.toHaveBeenCalled()
  })
})
