import { NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { MEDIA_FALLBACKS, resolveDeveloperLogo, resolveProjectImage } from '@/lib/media/resolveMedia'
import { getProjectListing } from '@/lib/services/ProjectListingService'
import { buildProjectCityFilter, resolveCitySearchScope } from '@/lib/citySearch'
import { respondToPrismaAvailabilityError } from '@/lib/api/prismaUnavailable'

export const dynamic = 'force-dynamic'

const FALLBACK_IMAGE = MEDIA_FALLBACKS.project

/**
 * GET /api/search/projects
 *
 * Unified search endpoint with weighted ranking, fuzzy matching, and filters.
 */

const COUNTRY_ISO_MAP: Record<string, string> = {
    uae: 'AE',
    india: 'IN',
    dubai: 'AE',
}

export async function GET(req: Request) {
    try {
        const { searchParams } = new URL(req.url)
        const q = (searchParams.get('q') || '').trim()
        const city = (searchParams.get('city') || '').trim()
        const developer = (searchParams.get('developer') || '').trim()
        const budgetMin = parseFloat(searchParams.get('budget_min') || '') || undefined
        const budgetMax = parseFloat(searchParams.get('budget_max') || '') || undefined
        const bhk = parseInt(searchParams.get('bhk') || '', 10) || undefined
        const country = (searchParams.get('country') || '').trim().toLowerCase()
        const goldenVisa = searchParams.get('goldenVisa') === 'true'
        const featured = searchParams.get('featured') === 'true'
        const sortBy = (searchParams.get('sortBy') || 'recommended').trim() as 'recommended' | 'newest' | 'price-asc' | 'price-desc'
        const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10) || 1)
        const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '24', 10) || 24))

        const db = prisma as any
        const searchCountryCode = country === 'uae' || country === 'ae'
            ? 'UAE'
            : country === 'india' || country === 'in'
                ? 'INDIA'
                : null
        const cityScope = city
            ? await resolveCitySearchScope(city, searchCountryCode === 'UAE' ? 'AE' : searchCountryCode === 'INDIA' ? 'IN' : null)
            : null

        // ── Build WHERE clause using AND array for safe composition ─────────
        const conditions: any[] = [
            { status: 'PUBLISHED' },
            { isDeleted: false },
        ]

        // Free-text search
        let textSearchCondition: any
        if (q) {
            textSearchCondition = {
                OR: [
                    { name: { contains: q, mode: 'insensitive' } },
                    { city: { contains: q, mode: 'insensitive' } },
                    { community: { contains: q, mode: 'insensitive' } },
                    { description: { contains: q, mode: 'insensitive' } },
                    { developer: { name: { contains: q, mode: 'insensitive' } } },
                ],
            }
            conditions.push(textSearchCondition)
        }

        // City filter
        if (city && cityScope) {
            conditions.push(buildProjectCityFilter(cityScope) || { id: { in: [] } })
        }

        // Developer filter (separate AND condition to avoid conflict with OR)
        if (developer) {
            conditions.push({
                developer: { name: { contains: developer, mode: 'insensitive' } },
            })
        }

        // Country filter
        if (country && COUNTRY_ISO_MAP[country]) {
            conditions.push({ countryIso2: COUNTRY_ISO_MAP[country] })
        }

        // Budget range
        if (budgetMin !== undefined) {
            conditions.push({ startingPrice: { gte: budgetMin } })
        }
        if (budgetMax !== undefined) {
            conditions.push({ startingPrice: { lte: budgetMax } })
        }

        // Golden Visa
        if (goldenVisa) conditions.push({ goldenVisa: true })

        // Featured
        if (featured) conditions.push({ isFeatured: true })

        // BHK filter
        if (bhk) {
            conditions.push({ unitTypes: { some: { bedrooms: bhk } } })
        }

        const where = { AND: conditions }

        // ── Determine if using recommended (market-aware) or other sorting ──
        // For 'recommended' sort without query or featured filter, use market hierarchy
        // Otherwise fall back to existing search ranking
        const useProjectListingService = sortBy === 'recommended' && !q && !featured

        let items: any[]
        let total: number

        if (useProjectListingService) {
            // Use ProjectListingService for market-aware ordering
            items = await getProjectListing({
                where,
                sortBy: 'recommended',
                take: limit,
                skip: (page - 1) * limit,
                include: {
                    developer: { select: { id: true, name: true, slug: true, logo: true } },
                    media: {
                        orderBy: { sortOrder: 'asc' },
                        take: 1,
                        select: { mediaUrl: true, mediaType: true, category: true },
                    },
                    unitTypes: {
                        select: {
                            id: true,
                            unitType: true,
                            bedrooms: true,
                            sizeFrom: true,
                            sizeTo: true,
                            priceFrom: true,
                        },
                    },
                },
            })
            total = await prisma.project.count({ where })
        } else {
            // Use existing search-based ranking with weighted scores
            // ── Order by featured first, then search ranking ─────────────────
            const orderBy = featured
                ? [{ featuredOrder: 'asc' as const }, { createdAt: 'desc' as const }]
                : [{ createdAt: 'desc' as const }]

            // Query with existing pagination
            const [queryItems, count] = await Promise.all([
                (prisma as any).project.findMany({
                    where,
                    orderBy,
                    skip: (page - 1) * limit,
                    take: limit,
                    select: {
                        id: true,
                        name: true,
                        slug: true,
                        countryIso2: true,
                        city: true,
                        community: true,
                        description: true,
                        completionYear: true,
                        startingPrice: true,
                        startingPriceCurrency: true,
                        goldenVisa: true,
                        coverImage: true,
                        isFeatured: true,
                        featuredOrder: true,
                        status: true,
                        createdAt: true,
                        developer: { select: { id: true, name: true, slug: true, logo: true } },
                        media: {
                            orderBy: { sortOrder: 'asc' },
                            take: 1,
                            select: { mediaUrl: true, mediaType: true, category: true },
                        },
                        unitTypes: {
                            select: {
                                id: true,
                                unitType: true,
                                bedrooms: true,
                                sizeFrom: true,
                                sizeTo: true,
                                priceFrom: true,
                            },
                        },
                    },
                }),
                (prisma as any).project.count({ where }),
            ])
            items = queryItems
            total = count
        }

        // ── Normalize + Rank ───────────────────────────────────────────────
        const qLower = q.toLowerCase()

        const results = items.map((item: any) => {
            // Resolve cover image
            const heroImage = resolveProjectImage(
                { coverImage: item.coverImage, isFeatured: item.isFeatured, media: item.media },
                FALLBACK_IMAGE
            )

            // Extract BHK options
            const bhkOptions = [...new Set(
                (item.unitTypes || [])
                    .map((ut: any) => ut.bedrooms)
                    .filter((b: any) => typeof b === 'number' && b > 0)
            )].sort((a: any, b: any) => a - b)

            // ── Weighted relevance score ──────────────────────────────────
            let score = 0
            if (q) {
                const name = String(item.name || '').toLowerCase()
                const devName = String(item.developer?.name || '').toLowerCase()
                const cityName = String(item.city || '').toLowerCase()
                const communityName = String(item.community || '').toLowerCase()

                if (name === qLower) score += 50
                else if (name.startsWith(qLower)) score += 30
                else if (name.includes(qLower)) score += 15

                if (devName === qLower) score += 40
                else if (devName.startsWith(qLower)) score += 25
                else if (devName.includes(qLower)) score += 10

                if (cityName === qLower) score += 30
                else if (cityName.includes(qLower)) score += 10
                if (communityName.includes(qLower)) score += 8
            }

            if (item.isFeatured) score += 20

            const ageMs = Date.now() - new Date(item.createdAt).getTime()
            const ageDays = ageMs / (1000 * 60 * 60 * 24)
            if (ageDays < 30) score += 10
            else if (ageDays < 90) score += 5

            return {
                id: item.id,
                name: item.name,
                slug: item.slug,
                countryIso2: item.countryIso2,
                city: item.city,
                community: item.community,
                description: item.description,
                completionYear: item.completionYear,
                startingPrice: item.startingPrice,
                startingPriceCurrency: item.startingPriceCurrency,
                goldenVisa: item.goldenVisa,
                coverImage: heroImage,
                isFeatured: item.isFeatured,
                status: item.status,
                createdAt: item.createdAt,
                developer: item.developer
                    ? {
                          ...item.developer,
                          logo: item.developer.logo ? resolveDeveloperLogo(item.developer.logo) : null,
                      }
                    : item.developer,
                bhkOptions,
                _score: score,
            }
        })

        // Sort by relevance if query present
        if (q) {
            results.sort((a: any, b: any) => b._score - a._score)
        }

        // ── Suggestions for no-result cases ────────────────────────────────
        let suggestions: string[] = []
        if (total === 0 && q) {
            const similar = await db.project.findMany({
                where: { AND: conditions.filter((condition) => condition !== textSearchCondition) },
                orderBy: [{ createdAt: 'desc' }],
                take: 4,
                select: { name: true },
            })
            suggestions = similar.map((s: any) => s.name)
        }

        return NextResponse.json({
            success: true,
            results,
            total,
            totalPages: Math.ceil(total / limit),
            page,
            limit,
            filters_applied: {
                q: q || undefined,
                city: city || undefined,
                developer: developer || undefined,
                budget_min: budgetMin,
                budget_max: budgetMax,
                bhk: bhk,
                country: country || undefined,
                goldenVisa: goldenVisa || undefined,
                featured: featured || undefined,
                sortBy: sortBy || 'recommended',
            },
            suggestions,
        })
    } catch (err: any) {
        const unavailable = respondToPrismaAvailabilityError(
            err,
            'GET /api/search/projects',
            'Project results are temporarily unavailable. Please try again shortly.',
        )
        if (unavailable) return unavailable

        console.error('[GET /api/search/projects]', err?.message || err)
        return NextResponse.json(
            { success: false, message: 'Internal error' },
            { status: 500 }
        )
    }
}
