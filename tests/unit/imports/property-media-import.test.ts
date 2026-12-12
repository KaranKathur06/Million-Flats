import { beforeEach, describe, expect, it, jest } from '@jest/globals'

jest.mock('@/lib/prisma', () => ({
  prisma: {
    $queryRaw: jest.fn(),
    $transaction: jest.fn(),
    manualProperty: {
      create: jest.fn(),
      findFirst: jest.fn(),
    },
    manualPropertyMedia: {
      createMany: jest.fn(),
    },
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

import { propertyImportAdapter } from '@/lib/imports/adapters/property/adapter'
import { prisma } from '@/lib/prisma'

const mockedPrisma = prisma as any

describe('property import adapter with media fields', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockedPrisma.manualProperty.findFirst.mockResolvedValue(null)
    mockedPrisma.manualProperty.create.mockResolvedValue({
      id: 'prop-123',
      title: 'Test Property',
    })
    mockedPrisma.manualPropertyMedia.createMany.mockResolvedValue({ count: 2 })
  })

  it('accepts imageUrl and other media fields without "Unsupported field" error', async () => {
    const rawPayload = {
      title: 'Luxury 2BHK Apartment',
      price: 15000000,
      currency: 'INR',
      city: 'Mumbai',
      community: 'Andheri',
      bedrooms: 2,
      bathrooms: 2,
      squareFeet: 1200,
      imageUrl: 'https://example.com/image1.jpg',
      image_url: 'https://example.com/image2.jpg',
      gallery: [
        'https://example.com/gallery1.jpg',
        'https://example.com/gallery2.jpg',
      ],
      thumbnail: 'https://example.com/thumb.jpg',
      coverImage: 'https://example.com/cover.jpg',
      sourceProvider: 'squareyards',
      sourceListingId: 'SY-12345',
    }

    const result = await propertyImportAdapter.normalize({ raw: rawPayload })

    // Should NOT have "Unsupported field" errors
    const unsupportedErrors = result.errors.filter(e => e.includes('Unsupported field'))
    expect(unsupportedErrors).toHaveLength(0)

    // Should extract media fields
    expect(result.normalized.media).toBeDefined()
    expect(Array.isArray(result.normalized.media)).toBe(true)
    expect(result.normalized.media!.length).toBeGreaterThan(0)
  })

  it('maps media fields to ManualPropertyMedia on commit', async () => {
    const canonical = {
      title: 'Test Property',
      agentId: 'agent-123',
      sourceProvider: 'squareyards',
      sourceListingId: 'SY-12345',
      price: 15000000,
      currency: 'INR',
      city: 'Mumbai',
      community: 'Andheri',
      bedrooms: 2,
      bathrooms: 2,
      squareFeet: 1200,
      media: [
        { url: 'https://example.com/image1.jpg', category: 'COVER', position: 0 },
        { url: 'https://example.com/image2.jpg', category: 'EXTERIOR', position: 1 },
        { url: 'https://example.com/gallery1.jpg', category: 'OTHER', position: 2 },
      ],
    }

    const mockDb = {
      manualProperty: {
        findFirst: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockResolvedValue({ id: 'prop-123', title: 'Test Property' }),
      },
      manualPropertyMedia: {
        createMany: jest.fn().mockResolvedValue({ count: 3 }),
      },
    }

    const result = await propertyImportAdapter.commit({
      db: mockDb,
      canonical,
      operation: 'CREATE',
      metadata: {},
      normalized: {},
      raw: {},
    })

    expect(result.status).toBe('created')
    expect(mockDb.manualPropertyMedia.createMany).toHaveBeenCalled()
    const mediaData = mockDb.manualPropertyMedia.createMany.mock.calls[0][0].data
    expect(mediaData).toHaveLength(3)
    expect(mediaData[0].category).toBe('COVER')
    expect(mediaData[1].category).toBe('EXTERIOR')
    expect(mediaData[2].category).toBe('OTHER')
  })

  it('handles invalid media URLs gracefully', async () => {
    const rawPayload = {
      title: 'Test Property',
      price: 15000000,
      currency: 'INR',
      city: 'Mumbai',
      bedrooms: 2,
      imageUrl: 'not-a-valid-url',
      sourceProvider: 'squareyards',
      sourceListingId: 'SY-12345',
    }

    const result = await propertyImportAdapter.normalize({ raw: rawPayload })

    // Invalid URL should be filtered out
    expect(result.normalized.media).toBeDefined()
    // The invalid URL should not be in media array
    const hasInvalidUrl = result.normalized.media?.some((m: any) => m.url === 'not-a-valid-url')
    expect(hasInvalidUrl).toBe(false)
  })

  it('validates agent with DRAFT authorization status (not just APPROVED)', async () => {
    mockedPrisma.agent.findUnique.mockResolvedValue({
      id: 'agent-123',
      approved: false,
      status: 'PROFILE_INCOMPLETE',
      verificationStatus: 'PENDING',
      profileStatus: 'DRAFT',
      archivedAt: null,
      user: { status: 'ACTIVE' },
    })

    mockedPrisma.agentServiceArea.findMany.mockResolvedValue([])
    mockedPrisma.agentSpecialization.findMany.mockResolvedValue([])

    const canonical = {
      title: 'Test Property',
      agentId: 'agent-123',
      price: 15000000,
      currency: 'INR',
      city: 'Mumbai',
      community: 'Andheri',
      bedrooms: 2,
      bathrooms: 2,
      squareFeet: 1200,
    }

    const result = await propertyImportAdapter.resolveRelations({
      canonical,
      raw: {},
      db: mockedPrisma,
    })

    // Should allow import with warning (DRAFT status)
    expect(result.ready).toBe(true)
    expect(result.warnings.some(w => w.includes('DRAFT') || w.includes('authorization'))).toBe(true)
    expect(result.metadata?.authorizationStatus).toBe('DRAFT')
  })

  it('allows import for PENDING_AUTH agent status', async () => {
    mockedPrisma.agent.findUnique.mockResolvedValue({
      id: 'agent-123',
      approved: false,
      status: 'PROFILE_INCOMPLETE',
      verificationStatus: 'SUBMITTED',
      profileStatus: 'DRAFT',
      archivedAt: null,
      user: { status: 'ACTIVE' },
    })

    const canonical = {
      title: 'Test Property',
      agentId: 'agent-123',
      price: 15000000,
      currency: 'INR',
      city: 'Mumbai',
      community: 'Andheri',
      bedrooms: 2,
      bathrooms: 2,
      squareFeet: 1200,
    }

    const result = await propertyImportAdapter.resolveRelations({
      canonical,
      raw: {},
      db: mockedPrisma,
    })

    expect(result.ready).toBe(true)
    expect(result.metadata?.authorizationStatus).toBe('PENDING_AUTH')
  })

  it('rejects import for REJECTED/SUSPENDED agent', async () => {
    mockedPrisma.agent.findUnique.mockResolvedValue({
      id: 'agent-123',
      approved: false,
      status: 'REJECTED',
      verificationStatus: 'REJECTED',
      profileStatus: 'SUSPENDED',
      archivedAt: null,
      user: { status: 'ACTIVE' },
    })

    const canonical = {
      title: 'Test Property',
      agentId: 'agent-123',
      price: 15000000,
      currency: 'INR',
      city: 'Mumbai',
      community: 'Andheri',
      bedrooms: 2,
      bathrooms: 2,
      squareFeet: 1200,
    }

    const result = await propertyImportAdapter.resolveRelations({
      canonical,
      raw: {},
      db: mockedPrisma,
    })

    expect(result.ready).toBe(false)
    expect(result.errors.length).toBeGreaterThan(0)
  })
})