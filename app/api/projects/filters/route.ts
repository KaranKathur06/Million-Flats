import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { buildProjectCityFilter, resolveCitySearchScope } from '@/lib/citySearch'
import { respondToPrismaAvailabilityError } from '@/lib/api/prismaUnavailable'

export const dynamic = 'force-dynamic'

export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url)
        const city = (searchParams.get('city') || '').trim()
        const country = (searchParams.get('country') || '').trim()
        const cityScope = city ? await resolveCitySearchScope(city, country || null) : null
        const cityFilter = cityScope ? buildProjectCityFilter(cityScope) || { id: { in: [] } } : null
        const scopedWhere = {
            status: 'PUBLISHED',
            isDeleted: false,
            ...(cityFilter ? { AND: [cityFilter] } : {}),
        }
        const [cityRows, developerRows] = await Promise.all([
            (prisma as any).project.findMany({
                where: {
                    ...scopedWhere,
                    city: { not: null },
                },
                select: { city: true },
                distinct: ['city'],
                orderBy: [{ city: 'asc' }],
            }),
            (prisma as any).project.findMany({
                where: {
                    ...scopedWhere,
                    developer: {
                        status: 'ACTIVE',
                        isDeleted: { not: true },
                    },
                },
                select: {
                    developer: {
                        select: { name: true },
                    },
                },
                distinct: ['developerId'],
            }),
        ])

        const cities = (Array.isArray(cityRows) ? cityRows : [])
            .map((r: any) => String(r?.city || '').trim())
            .filter(Boolean)

        const developers = (Array.isArray(developerRows) ? developerRows : [])
            .map((r: any) => String(r?.developer?.name || '').trim())
            .filter(Boolean)
            .sort((a, b) => a.localeCompare(b))

        return NextResponse.json(
            { success: true, cities, developers },
            { headers: { 'Cache-Control': 'no-store, max-age=0' } }
        )
    } catch (err) {
        const unavailable = respondToPrismaAvailabilityError(
            err,
            'GET /api/projects/filters',
            'Project filters are temporarily unavailable. Please try again shortly.',
        )
        if (unavailable) return unavailable

        console.error('[GET /api/projects/filters]', err)
        return NextResponse.json({ success: false, message: 'Unable to load project filters' }, { status: 500 })
    }
}


