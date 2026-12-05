import { NextResponse } from 'next/server'
import { buildApiErrorEnvelope } from '@/lib/api-response'
import { getPrismaErrorCode, isPrismaAvailabilityError } from '@/lib/prisma/errors'

export function respondToPrismaAvailabilityError(
  error: unknown,
  context: string,
  message: string,
): NextResponse | null {
  if (!isPrismaAvailabilityError(error)) return null

  console.error(`[${context}] database unavailable`, {
    code: getPrismaErrorCode(error),
  })

  return NextResponse.json(buildApiErrorEnvelope(message, 'DATABASE_UNAVAILABLE'), {
    status: 503,
    headers: {
      'Cache-Control': 'no-store',
      'Retry-After': '60',
    },
  })
}
