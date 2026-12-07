import { beforeEach, describe, expect, it, jest } from '@jest/globals'

jest.mock('@/lib/prisma', () => ({
  prisma: {
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
    agent: { 
      findUnique: jest.fn(),
    },
    agentServiceArea: {
      findMany: jest.fn(),
    },
    agentSpecialization: {
      findMany: jest.fn(),
    },
    importBatch: { findUnique: jest.fn(), update: jest.fn(), updateMany: jest.fn() },
    importRecord: { findMany: jest.fn(), update: jest.fn() },
    importIssue: { deleteMany: jest.fn(), create: jest.fn(), createMany: jest.fn() },
  },
}))

import { analyzeImportBatch } from '@/lib/imports/core/analyze-import'
import { propertyImportAdapter } from '@/lib/imports/adapters/property/adapter'
import { prisma } from '@/lib/prisma'

const mockedPrisma = prisma as any
const analysisCheckpointCalls: Array<{ query: string; values: unknown[] }> = []

describe('property import with ownership resolution', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    analysisCheckpointCalls.length = 0
    mockedPrisma.$queryRaw.mockImplementation((strings: TemplateStringsArray, ...values: unknown[]) => {
      const query = strings.join('')
      if (query.includes('import_analysis_record_checkpoint')) {
        analysisCheckpointCalls.push({ query, values })
        return Promise.resolve([{ ownershipMatched: true, recordMatched: true, progressUpdated: true }])
      }
      return Promise.resolve([{ id: 'batch-1' }])
    })
    mockedPrisma.importBatch.updateMany.mockResolvedValue({ count: 1 })
    mockedPrisma.importIssue.create.mockResolvedValue({ id: 'issue-1' })
  })

  it('resolves property ownership during analysis using city/locality matching', async () => {
    const agentId = 'agent-123'
    
    // Mock agent exists and is approved
    mockedPrisma.agent.findUnique.mockResolvedValue({
      id: agentId,
      approved: true,
      status: 'APPROVED',
      verificationStatus: 'APPROVED',
      profileStatus: 'VERIFIED',
      archivedAt: null,
      user: { status: 'ACTIVE' },
    })

    // Mock service area - agent covers Mumbai/Andheri
    mockedPrisma.agentServiceArea.findMany.mockResolvedValue([
      {
        id: 'area-1',
        agentId,
        city: 'Mumbai',
        locality: 'Andheri',
        createdAt: new Date(),
        agent: {
          id: agentId,
          approved: true,
          status: 'APPROVED',
          verificationStatus: 'APPROVED',
          profileStatus: 'VERIFIED',
          archivedAt: null,
          user: { status: 'ACTIVE' },
        },
      },
    ])

    mockedPrisma.agentSpecialization.findMany.mockResolvedValue([])

    // Setup import batch
    mockedPrisma.importBatch.findUnique.mockResolvedValue({
      id: 'batch-1',
      entityType: 'PROPERTY',
      status: 'UPLOADED',
      category: null,
      totalRecords: 1,
    })

    mockedPrisma.importBatch.update.mockResolvedValue({})
    mockedPrisma.importIssue.deleteMany.mockResolvedValue({ count: 0 })

    // Setup import record with SquareYards data (no agentId)
    mockedPrisma.importRecord.findMany.mockResolvedValue([
      {
        id: 'record-1',
        batchId: 'batch-1',
        sourceRow: 1,
        sourcePath: 'properties[0]',
        rawPayload: {
          listingId: 'SY-12345',
          title: 'Luxury 2BHK Apartment',
          price_text: '₹1.5 Cr',
          area_sqft: '1200',
          city_name: 'Mumbai',
          locality_name: 'Andheri',
          bedrooms: 2,
          bathrooms: 2,
        },
      },
    ])

    // Execute analysis in synchronous mode for direct validation
    const result = await analyzeImportBatch({ batchId: 'batch-1', waitForCompletion: true })

    expect(result.total).toBe(1)
    expect(analysisCheckpointCalls).toHaveLength(1)
    expect(analysisCheckpointCalls[0].query).toContain('"canonical_payload"')
  })

  it('flags ownership resolution for manual review when confidence is low', async () => {
    mockedPrisma.agent.findUnique.mockResolvedValue(null)

    // Mock multiple agents at different distances (geo-proximity match)
    mockedPrisma.agentServiceArea.findMany.mockResolvedValue([])
    mockedPrisma.agentSpecialization.findMany.mockResolvedValue([])

    mockedPrisma.importBatch.findUnique.mockResolvedValue({
      id: 'batch-1',
      entityType: 'PROPERTY',
      status: 'UPLOADED',
      category: null,
      totalRecords: 1,
    })

    mockedPrisma.importBatch.update.mockResolvedValue({})
    mockedPrisma.importIssue.deleteMany.mockResolvedValue({ count: 0 })

    mockedPrisma.importRecord.findMany.mockResolvedValue([
      {
        id: 'record-1',
        batchId: 'batch-1',
        sourceRow: 1,
        sourcePath: 'properties[0]',
        rawPayload: {
          listingId: 'SY-99999',
          title: 'Plot in Tier-2 City',
          price_text: '₹50 Lakh',
          area_sqft: '5000',
          city_name: 'Indore',
          latitude: 22.7196,
          longitude: 75.8577,
        },
      },
    ])

    const result = await analyzeImportBatch({ batchId: 'batch-1', waitForCompletion: true })

    expect(result.status).toBe('READY_FOR_REVIEW')
    expect(result.errors).toBeGreaterThan(0)
    expect(analysisCheckpointCalls).toHaveLength(1)
    expect(analysisCheckpointCalls[0].values).toContain('ERROR')
  })

  it('fails analysis when agent is not approved and no auto-resolution available', async () => {
    mockedPrisma.agent.findUnique.mockResolvedValue({
      id: 'agent-456',
      approved: false,
      status: 'REGISTERED',
      verificationStatus: 'PENDING',
      profileStatus: 'DRAFT',
      archivedAt: null,
      user: { status: 'ACTIVE' },
    })

    mockedPrisma.agentServiceArea.findMany.mockResolvedValue([])
    mockedPrisma.agentSpecialization.findMany.mockResolvedValue([])

    mockedPrisma.importBatch.findUnique.mockResolvedValue({
      id: 'batch-1',
      entityType: 'PROPERTY',
      status: 'UPLOADED',
      category: null,
      totalRecords: 1,
    })

    mockedPrisma.importBatch.update.mockResolvedValue({})
    mockedPrisma.importIssue.deleteMany.mockResolvedValue({ count: 0 })

    mockedPrisma.importRecord.findMany.mockResolvedValue([
      {
        id: 'record-1',
        batchId: 'batch-1',
        sourceRow: 1,
        sourcePath: 'properties[0]',
        rawPayload: {
          listingId: 'SY-11111',
          title: 'Property with invalid agent',
          agentId: 'agent-456',
          price_text: '₹2 Cr',
          city_name: 'Delhi',
          bedrooms: 3,
        },
      },
    ])

    const result = await analyzeImportBatch({ batchId: 'batch-1', waitForCompletion: true })

    expect(result).toMatchObject({ status: 'READY_FOR_REVIEW', errors: 1 })
    expect(analysisCheckpointCalls).toHaveLength(1)
    expect(analysisCheckpointCalls[0].values).toContain('ERROR')
  })
})
