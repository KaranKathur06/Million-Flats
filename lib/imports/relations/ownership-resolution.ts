/**
 * Ownership resolution: Map scraped/imported properties to MillionFlats Agents.
 * Uses multiple signal strategies: explicit agentId, city matching, locality matching,
 * and property-agent type compatibility.
 */

import { prisma } from '@/lib/prisma'
import { isPrismaInfrastructureError } from '@/lib/imports/core/retry-pool-timeout'
import { approvedImportAgentWhere, isAgentImportApproved, pendingImportAgentWhere, importOwnerAgentWhere } from '@/lib/agentImportEligibility'

export interface OwnershipSignal {
  type: 'explicit_id' | 'city_match' | 'locality_match' | 'geo_proximity' | 'agent_specialization'
  confidence: number
  agentId: string
  reason: string
}

export interface OwnershipResolution {
  resolved: boolean
  agentId: string | null
  confidence: number
  signals: OwnershipSignal[]
  warnings: string[]
  requiresManualReview: boolean
  reason: string
  // Authorization status - whether the resolved agent is approved for publication
  // DRAFT = agent exists but not fully approved (import allowed as DRAFT)
  // AUTHORIZED = agent fully approved (import can be LIVE)
  // PENDING_AUTH = agent in verification pipeline (import allowed, needs review before publish)
  authorizationStatus?: 'AUTHORIZED' | 'DRAFT' | 'PENDING_AUTH'
}

export interface OwnershipResolutionInput {
  agentId?: string | null
  city?: string | null
  locality?: string | null
  latitude?: number | null
  longitude?: number | null
  propertyType?: string | null
  price?: number | null
  sourceProvider?: string | null
  countryCode?: string | null
}

const SUPPORTED_SOURCES = ['squareyards', '99acres', 'reelly']

/**
 * Calculate distance between two lat/lon coordinates (in km)
 * Uses Haversine formula for great-circle distance
 */
function geoDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371 // Earth radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLon = ((lon2 - lon1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2)
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

/**
 * Calculate geo proximity confidence based on distance
 * 0-5km: 0.95
 * 5-10km: 0.85
 * 10-25km: 0.70
 * 25-50km: 0.50
 */
function geoProximityConfidence(distanceKm: number): number {
  if (distanceKm <= 5) return 0.95
  if (distanceKm <= 10) return 0.85
  if (distanceKm <= 25) return 0.7
  if (distanceKm <= 50) return 0.5
  return 0
}

/**
 * Check if source provider is authorized for this import
 */
function isSourceAuthorized(source: string | undefined | null): boolean {
  if (!source) return false
  return SUPPORTED_SOURCES.includes(source.toLowerCase())
}

/**
 * Determine agent authorization status for import
 * AUTHORIZED - fully approved, can publish LIVE
 * PENDING_AUTH - in verification pipeline, import allowed as DRAFT, needs review before publish
 * DRAFT - registered but not yet in verification, import allowed as DRAFT
 */
function getAgentAuthorizationStatus(agent: any): 'AUTHORIZED' | 'PENDING_AUTH' | 'DRAFT' {
  if (isAgentImportApproved(agent)) {
    return 'AUTHORIZED'
  }
  // Check if agent is in pending verification state
  if (agent.approved === false &&
      ['PENDING', 'SUBMITTED', 'UNDER_REVIEW'].includes(agent.verificationStatus) &&
      agent.status !== 'REJECTED' &&
      agent.status !== 'SUSPENDED' &&
      agent.archivedAt === null &&
      agent.user?.status === 'ACTIVE') {
    return 'PENDING_AUTH'
  }
  // Agent exists but not approved - allow import as DRAFT
  return 'DRAFT'
}

export async function resolveOwnership(input: OwnershipResolutionInput): Promise<OwnershipResolution> {
  const signals: OwnershipSignal[] = []
  const warnings: string[] = []

  // Validate source authorization
  if (input.sourceProvider && !isSourceAuthorized(input.sourceProvider)) {
    return {
      resolved: false,
      agentId: null,
      confidence: 0,
      signals: [],
      warnings: [`Source '${input.sourceProvider}' is not authorized for bulk imports`],
      requiresManualReview: true,
      reason: 'Unauthorized source provider',
    }
  }

  // Strategy 1: Explicit agentId in source data
  if (input.agentId && typeof input.agentId === 'string' && input.agentId.trim()) {
    try {
      const agent = await prisma.agent.findUnique({
        where: { id: input.agentId },
        select: {
          id: true,
          approved: true,
          status: true,
          verificationStatus: true,
          profileStatus: true,
          archivedAt: true,
          user: { select: { status: true } },
        },
      })

      if (!agent) {
        warnings.push(`Explicit agentId '${input.agentId}' not found in system`)
        return {
          resolved: false,
          agentId: null,
          confidence: 0,
          signals,
          warnings,
          requiresManualReview: true,
          reason: 'Explicit agentId was not found',
        }
      }

      // Agent exists - determine authorization status
      const authStatus = getAgentAuthorizationStatus(agent)
      signals.push({
        type: 'explicit_id',
        confidence: 0.99,
        agentId: input.agentId,
        reason: 'Explicit agentId provided in source data',
      })

      // Allow import but track authorization status
      // AUTHORIZED = can go LIVE, DRAFT/PENDING_AUTH = import as DRAFT, requires review before publish
      const requiresReview = authStatus !== 'AUTHORIZED'
      if (requiresReview) {
        warnings.push(`Agent '${input.agentId}' has authorization status '${authStatus}' - import will be DRAFT, requires review before publishing`)
      }

      return {
        resolved: true,
        agentId: input.agentId,
        confidence: 0.99,
        signals,
        warnings,
        requiresManualReview: requiresReview,
        reason: `Explicit agentId resolved (authorization: ${authStatus})`,
        authorizationStatus: authStatus,
      }
    } catch (error) {
      if (isPrismaInfrastructureError(error)) throw error
      warnings.push(`Error validating explicit agentId: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }

  // Strategy 2: City + Locality matching via AgentServiceArea
  if (input.city) {
    const city = input.city.trim()

    try {
      // Use importOwnerAgentWhere to include both approved and pending agents
      const serviceAreaQuery = await prisma.agentServiceArea.findMany({
        where: {
          city: {
            equals: city,
            mode: 'insensitive',
          },
          agent: importOwnerAgentWhere,
          ...(input.locality && {
            OR: [
              { locality: null }, // Agents serving entire city
              { locality: { equals: input.locality, mode: 'insensitive' } }, // Specific locality
            ],
          }),
        },
        select: {
          agentId: true,
          locality: true,
          latitude: true,
          longitude: true,
          agent: {
            select: {
              id: true,
              approved: true,
              status: true,
              verificationStatus: true,
              profileStatus: true,
              archivedAt: true,
              user: { select: { status: true } },
            },
          },
        },
        take: 50, // Limit to avoid huge result sets
      })

      if (serviceAreaQuery.length > 0) {
        // Categorize agents by authorization status
        const authorizedAreas = serviceAreaQuery.filter((area) => isAgentImportApproved(area.agent))
        const pendingAreas = serviceAreaQuery.filter((area) => !isAgentImportApproved(area.agent))

        // Prefer authorized agents, fall back to pending
        const candidateAreas = authorizedAreas.length > 0 ? authorizedAreas : pendingAreas
        const usingPending = authorizedAreas.length === 0

        if (candidateAreas.length > 0) {
          // Prefer exact locality match if available
          const localityMatch = candidateAreas.find(
            (area) => area.locality && input.locality && area.locality.toLowerCase() === input.locality.toLowerCase(),
          )

          if (localityMatch) {
            const authStatus = getAgentAuthorizationStatus(localityMatch.agent)
            signals.push({
              type: 'locality_match',
              confidence: usingPending ? 0.85 : 0.92, // Slightly lower confidence for pending
              agentId: localityMatch.agentId,
              reason: `Agent serves '${input.locality}' in '${city}'${usingPending ? ' (pending authorization)' : ''}`,
            })
            return {
              resolved: true,
              agentId: localityMatch.agentId,
              confidence: usingPending ? 0.85 : 0.92,
              signals,
              warnings: [...warnings, ...(usingPending ? [`Resolved agent has pending authorization status`] : [])],
              requiresManualReview: usingPending,
              reason: usingPending ? 'City + Locality match via AgentServiceArea (pending authorization)' : 'City + Locality match via AgentServiceArea',
              authorizationStatus: authStatus,
            }
          }

          // Fall back to city-wide match
          const cityWideMatch = candidateAreas.find((area) => !area.locality)
          if (cityWideMatch) {
            const authStatus = getAgentAuthorizationStatus(cityWideMatch.agent)
            signals.push({
              type: 'city_match',
              confidence: usingPending ? 0.70 : 0.80,
              agentId: cityWideMatch.agentId,
              reason: `Agent serves entire city of '${city}'${usingPending ? ' (pending authorization)' : ''}`,
            })
            return {
              resolved: true,
              agentId: cityWideMatch.agentId,
              confidence: usingPending ? 0.70 : 0.80,
              signals,
              warnings: [...warnings, ...(usingPending ? [`Resolved agent has pending authorization status`] : [])],
              requiresManualReview: usingPending,
              reason: usingPending ? 'City-wide match via AgentServiceArea (pending authorization)' : 'City-wide match via AgentServiceArea',
              authorizationStatus: authStatus,
            }
          }

          // Multiple agents in this area - gather signals
          for (const area of candidateAreas.slice(0, 5)) {
            const authStatus = getAgentAuthorizationStatus(area.agent)
            signals.push({
              type: 'city_match',
              confidence: usingPending ? 0.65 : 0.75,
              agentId: area.agentId,
              reason: `Agent operates in '${city}' area${usingPending ? ' (pending authorization)' : ''}`,
            })
          }
        } else if (serviceAreaQuery.length > 0) {
          warnings.push(`Found ${serviceAreaQuery.length} agents in '${city}' but none are import-eligible`)
        }
      } else {
        warnings.push(`No agents found with service area in '${city}'`)
      }
    } catch (error) {
      if (isPrismaInfrastructureError(error)) throw error
      warnings.push(`Error querying service areas: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }

  // Strategy 3: Geo-proximity matching (if coordinates available)
  if (input.latitude !== null && input.latitude !== undefined && input.longitude !== null && input.longitude !== undefined) {
    try {
      const nearbyAreas = await prisma.agentServiceArea.findMany({
        where: {
          latitude: { not: null },
          longitude: { not: null },
          agent: importOwnerAgentWhere,
        },
        select: {
          agentId: true,
          latitude: true,
          longitude: true,
          city: true,
          locality: true,
          agent: {
            select: {
              id: true,
              approved: true,
              status: true,
              verificationStatus: true,
              profileStatus: true,
              archivedAt: true,
              user: { select: { status: true } },
            },
          },
        },
        take: 100,
      })

      const authorizedAreas = nearbyAreas.filter((area) => isAgentImportApproved(area.agent))
      const pendingAreas = nearbyAreas.filter((area) => !isAgentImportApproved(area.agent))
      const candidateAreas = authorizedAreas.length > 0 ? authorizedAreas : pendingAreas
      const usingPending = authorizedAreas.length === 0

      const proximityMatches = candidateAreas
        .map((area) => {
          if (area.latitude === null || area.longitude === null) return null
          const distance = geoDistance(input.latitude!, input.longitude!, area.latitude, area.longitude)
          const confidence = geoProximityConfidence(distance)
          return { agentId: area.agentId, distance, confidence, area, authStatus: getAgentAuthorizationStatus(area.agent) }
        })
        .filter((m) => m !== null && m.confidence > 0.3)
        .sort((a, b) => (b?.confidence ?? 0) - (a?.confidence ?? 0))
        .slice(0, 5)

      for (const match of proximityMatches) {
        if (match) {
          signals.push({
            type: 'geo_proximity',
            confidence: usingPending ? match.confidence * 0.9 : match.confidence,
            agentId: match.agentId,
            reason: `Agent operates ${Math.round(match.distance)}km away (${match.area.city}/${match.area.locality || 'city-wide'})${usingPending ? ' (pending authorization)' : ''}`,
          })
        }
      }
    } catch (error) {
      if (isPrismaInfrastructureError(error)) throw error
      warnings.push(`Error querying geo-proximity: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }

  // Strategy 4: Agent specialization matching (if available)
  if (input.propertyType && input.price) {
    try {
      const specializations = await prisma.agentSpecialization.findMany({
        where: {
          agent: importOwnerAgentWhere,
        },
        select: {
          agentId: true,
          propertyType: true,
          agent: {
            select: {
              id: true,
              approved: true,
              status: true,
              verificationStatus: true,
              profileStatus: true,
              archivedAt: true,
              user: { select: { status: true } },
            },
          },
        },
      })

      const propertyType = input.propertyType.toLowerCase()
      const authorizedSpecs = specializations.filter((spec) =>
        isAgentImportApproved(spec.agent) && spec.propertyType.toLowerCase().includes(propertyType),
      )
      const pendingSpecs = specializations.filter((spec) =>
        !isAgentImportApproved(spec.agent) && spec.propertyType.toLowerCase().includes(propertyType),
      )
      const candidateSpecs = authorizedSpecs.length > 0 ? authorizedSpecs : pendingSpecs
      const usingPending = authorizedSpecs.length === 0

      for (const spec of candidateSpecs.slice(0, 3)) {
        signals.push({
          type: 'agent_specialization',
          confidence: usingPending ? 0.55 : 0.65,
          agentId: spec.agentId,
          reason: `Agent specializes in '${input.propertyType}' properties${usingPending ? ' (pending authorization)' : ''}`,
        })
      }
    } catch (error) {
      if (isPrismaInfrastructureError(error)) throw error
      warnings.push(`Error querying specializations: ${error instanceof Error ? error.message : 'Unknown error'}`)
    }
  }

  // Resolution logic: Pick best signal or flag for manual review
  if (signals.length === 0) {
    return {
      resolved: false,
      agentId: null,
      confidence: 0,
      signals: [],
      warnings,
      requiresManualReview: true,
      reason: 'No matching agents found via any discovery signal',
    }
  }

  // Sort signals by confidence descending
  const sortedSignals = [...signals].sort((a, b) => b.confidence - a.confidence)
  const bestSignal = sortedSignals[0]

  // Helper to fetch agent auth status for best signal
  const getAuthStatusForSignal = async (signal: OwnershipSignal) => {
    try {
      const agent = await prisma.agent.findUnique({
        where: { id: signal.agentId },
        select: {
          id: true,
          approved: true,
          status: true,
          verificationStatus: true,
          profileStatus: true,
          archivedAt: true,
          user: { select: { status: true } },
        },
      })
      return agent ? getAgentAuthorizationStatus(agent) : 'DRAFT'
    } catch {
      return 'DRAFT'
    }
  }

  // If best signal is high confidence and type is strong (explicit/locality), resolve directly
  if (bestSignal.confidence >= 0.90 && ['explicit_id', 'locality_match'].includes(bestSignal.type)) {
    const authStatus = await getAuthStatusForSignal(bestSignal)
    return {
      resolved: true,
      agentId: bestSignal.agentId,
      confidence: bestSignal.confidence,
      signals: sortedSignals,
      warnings,
      requiresManualReview: authStatus !== 'AUTHORIZED',
      reason: `High-confidence match: ${bestSignal.reason}`,
      authorizationStatus: authStatus,
    }
  }

  // If best signal is city-level match with acceptable confidence
  if (bestSignal.confidence >= 0.80 && bestSignal.type === 'city_match') {
    const authStatus = await getAuthStatusForSignal(bestSignal)
    return {
      resolved: true,
      agentId: bestSignal.agentId,
      confidence: bestSignal.confidence,
      signals: sortedSignals,
      warnings,
      requiresManualReview: authStatus !== 'AUTHORIZED',
      reason: `City-level match: ${bestSignal.reason}`,
      authorizationStatus: authStatus,
    }
  }

  // If we have a geo-proximity match within 25km with multiple candidates
  const geoMatches = sortedSignals.filter((s) => s.type === 'geo_proximity' && s.confidence >= 0.5)
  if (geoMatches.length > 0) {
    const authStatus = await getAuthStatusForSignal(geoMatches[0])
    return {
      resolved: true,
      agentId: geoMatches[0].agentId,
      confidence: geoMatches[0].confidence,
      signals: sortedSignals,
      warnings,
      requiresManualReview: geoMatches.length > 1 || authStatus !== 'AUTHORIZED', // Flag for review if multiple candidates or not authorized
      reason: `Geo-proximity match: ${geoMatches[0].reason}`,
      authorizationStatus: authStatus,
    }
  }

  // Multiple weak signals - require manual review
  if (signals.length > 1) {
    const authStatus = await getAuthStatusForSignal(bestSignal)
    return {
      resolved: false,
      agentId: null,
      confidence: sortedSignals[0].confidence,
      signals: sortedSignals,
      warnings: [...warnings, 'Multiple agents found but no clear best match'],
      requiresManualReview: true,
      reason: 'Multiple candidate agents with similar confidence',
      authorizationStatus: authStatus,
    }
  }

  // Single weak signal - could resolve with warning
  if (bestSignal.confidence >= 0.65) {
    const authStatus = await getAuthStatusForSignal(bestSignal)
    return {
      resolved: true,
      agentId: bestSignal.agentId,
      confidence: bestSignal.confidence,
      signals: sortedSignals,
      warnings: [...warnings, `Using low-confidence signal (${Math.round(bestSignal.confidence * 100)}%): ${bestSignal.reason}`],
      requiresManualReview: true,
      reason: 'Low-confidence match - recommend manual verification',
      authorizationStatus: authStatus,
    }
  }

  return {
    resolved: false,
    agentId: null,
    confidence: bestSignal.confidence,
    signals: sortedSignals,
    warnings: [...warnings, 'Best signal below confidence threshold'],
    requiresManualReview: true,
    reason: 'No high-confidence agent match available',
  }
}

/**
 * Validate agent authorization status for import (for use during commit phase)
 * Returns authorization status instead of just pass/fail
 */
export async function validateAgentAuthorization(agentId: string): Promise<{
  authorizationStatus: 'AUTHORIZED' | 'PENDING_AUTH' | 'DRAFT' | 'NOT_FOUND';
  reason: string;
  canImport: boolean;
}> {
  try {
    const agent = await prisma.agent.findUnique({
      where: { id: agentId },
      select: {
        id: true,
        approved: true,
        status: true,
        verificationStatus: true,
        profileStatus: true,
        archivedAt: true,
        user: { select: { status: true } },
      },
    })

    if (!agent) {
      return { authorizationStatus: 'NOT_FOUND', reason: `Agent '${agentId}' not found`, canImport: false }
    }

    const authStatus = getAgentAuthorizationStatus(agent)

    // All statuses from getAgentAuthorizationStatus can import (as DRAFT)
    // Only AUTHORIZED can publish LIVE
    // NOT_FOUND is handled separately (agent not found)
    return {
      authorizationStatus: authStatus,
      reason: `Agent authorization status: ${authStatus}`,
      canImport: true,
    }
  } catch (error) {
    if (isPrismaInfrastructureError(error)) throw error
    return { authorizationStatus: 'NOT_FOUND', reason: `Error validating agent: ${error instanceof Error ? error.message : 'Unknown error'}`, canImport: false }
  }
}

// Backward compatibility
export async function validateAgentIsApproved(agentId: string): Promise<{ valid: boolean; reason: string }> {
  const result = await validateAgentAuthorization(agentId)
  return {
    valid: result.authorizationStatus === 'AUTHORIZED',
    reason: result.reason,
  }
}
