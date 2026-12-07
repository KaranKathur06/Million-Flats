import { isAgentImportApproved } from '@/lib/agentImportEligibility'

const approvedAgent = {
  approved: true,
  status: 'APPROVED',
  verificationStatus: 'APPROVED',
  profileStatus: 'VERIFIED',
  archivedAt: null,
  user: { status: 'ACTIVE' },
}

describe('agent import eligibility', () => {
  it('accepts a fully approved, active agent', () => {
    expect(isAgentImportApproved(approvedAgent)).toBe(true)
    expect(isAgentImportApproved({ ...approvedAgent, profileStatus: 'LIVE' })).toBe(true)
  })

  it.each([
    ['approval flag is false', { approved: false }],
    ['agent lifecycle is still onboarding', { status: 'EMAIL_VERIFIED' }],
    ['verification is pending', { verificationStatus: 'PENDING' }],
    ['profile is suspended', { profileStatus: 'SUSPENDED' }],
    ['agent is archived', { archivedAt: new Date() }],
    ['user is inactive', { user: { status: 'SUSPENDED' } }],
    ['agent lifecycle is rejected', { status: 'REJECTED' }],
  ])('rejects an agent when %s', (_reason, override) => {
    expect(isAgentImportApproved({ ...approvedAgent, ...override })).toBe(false)
  })
})
