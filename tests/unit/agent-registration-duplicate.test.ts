jest.mock('next/server', () => ({
  NextResponse: {
    json: (body: unknown, init?: { status?: number }) => ({
      status: init?.status ?? 200,
      json: async () => body,
    }),
  },
}))

jest.mock('@/lib/prisma', () => ({
  prisma: {
    user: {
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
    },
    country: { findUnique: jest.fn() },
  },
}))

jest.mock('bcryptjs', () => ({
  __esModule: true,
  default: { hash: jest.fn() },
}))

jest.mock('@/lib/auth/verification-service', () => ({
  VerificationService: { sendRegistrationOtp: jest.fn() },
}))

jest.mock('@/lib/email/adminNotifications', () => ({
  notifyAdminRegistration: jest.fn(),
}))

jest.mock('@/lib/auth/registrationPhone', () => ({
  normalizeRegistrationPhone: jest.fn(),
}))

import { POST } from '@/app/api/auth/register/route'
import { prisma } from '@/lib/prisma'
import { normalizeRegistrationPhone } from '@/lib/auth/registrationPhone'

const userMock = (prisma as any).user
const countryFindUniqueMock = (prisma as any).country.findUnique as jest.Mock
const normalizePhoneMock = normalizeRegistrationPhone as jest.Mock

describe('agent registration with an existing agent account', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    countryFindUniqueMock.mockResolvedValue(null)
    normalizePhoneMock.mockReturnValue({
      ok: true,
      phoneE164: '+919876543210',
      phoneCountryIso2: 'IN',
      phoneCountryIso2ForFk: null,
      phoneNationalNumber: '9876543210',
    })
    userMock.findUnique.mockResolvedValue({
      id: 'user-1',
      role: 'AGENT',
      name: 'Existing Agent',
      email: 'agent@example.com',
      agent: { id: 'agent-1' },
    })
  })

  it('guides returning agents to sign in or reset their password without mutating the account', async () => {
    const response = await POST(new Request('http://localhost/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name: 'Agent',
        email: 'Agent@Example.com',
        password: 'StrongPass123',
        phone: '+919876543210',
        phoneCountryIso2: 'IN',
        phoneNationalNumber: '9876543210',
        type: 'agent',
        acceptedTerms: true,
      }),
    }))

    expect(response.status).toBe(400)
    await expect(response.json()).resolves.toMatchObject({
      success: false,
      message: 'This email already has an agent account. Please sign in or use Forgot Password to access it.',
    })
    expect(userMock.findUnique).toHaveBeenCalledWith({
      where: { email: 'agent@example.com' },
      include: { agent: true },
    })
    expect(userMock.create).not.toHaveBeenCalled()
    expect(userMock.update).not.toHaveBeenCalled()
  })
})
