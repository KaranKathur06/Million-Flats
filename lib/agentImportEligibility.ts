import type { Prisma } from '@prisma/client'

export type AgentImportApprovalState = {
  approved?: boolean | null
  status?: string | null
  verificationStatus?: string | null
  profileStatus?: string | null
  archivedAt?: Date | string | null
  user?: { status?: string | null } | null
}

export const approvedImportAgentWhere: Prisma.AgentWhereInput = {
  approved: true,
  status: 'APPROVED',
  verificationStatus: 'APPROVED',
  profileStatus: { in: ['VERIFIED', 'LIVE'] },
  archivedAt: null,
  user: { status: 'ACTIVE' },
}

export const pendingImportAgentWhere: Prisma.AgentWhereInput = {
  approved: false,
  status: { notIn: ['REJECTED', 'SUSPENDED'] },
  verificationStatus: { in: ['PENDING', 'SUBMITTED', 'UNDER_REVIEW'] },
  OR: [{ profileStatus: null }, { profileStatus: { not: 'SUSPENDED' } }],
  archivedAt: null,
  user: { status: 'ACTIVE' },
}

export const importOwnerAgentWhere: Prisma.AgentWhereInput = {
  OR: [approvedImportAgentWhere, pendingImportAgentWhere],
}

export function isAgentImportApproved(agent: AgentImportApprovalState | null | undefined): boolean {
  return Boolean(
    agent?.approved === true &&
    agent.status === 'APPROVED' &&
    agent.verificationStatus === 'APPROVED' &&
    (agent.profileStatus === 'VERIFIED' || agent.profileStatus === 'LIVE') &&
    agent.archivedAt == null &&
    agent.user?.status === 'ACTIVE',
  )
}
