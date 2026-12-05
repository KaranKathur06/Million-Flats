import { prisma } from '@/lib/prisma'
import { buildAssetUrl } from '@/lib/assetUrl'
import { getPrismaErrorCode, isPrismaAvailabilityError } from '@/lib/prisma/errors'
import { resolveDeveloperLogo, resolveProjectImage } from '@/lib/media/resolveMedia'
import { resolveProjectMediaUrl } from '@/lib/media/resolveMediaServer'
import { calculateProjectPricingSummary } from '@/lib/projectPricing'

/** Shared select shape — matches GET /api/projects/[slug] (production-verified). */
export const publicProjectDetailSelect = {
  id: true,
  name: true,
  slug: true,
  city: true,
  community: true,
  countryIso2: true,
  description: true,
  highlights: true,
  completionYear: true,
  startingPrice: true,
  startingPriceCurrency: true,
  paymentPlan: true,
  goldenVisa: true,
  coverImage: true,
  brochureUrl: true,
  status: true,
  createdAt: true,
  developer: {
    select: {
      id: true,
      name: true,
      slug: true,
      logo: true,
    },
  },
  media: {
    orderBy: { sortOrder: 'asc' as const },
    select: {
      id: true,
      mediaUrl: true,
      mediaType: true,
      category: true,
      label: true,
      sortOrder: true,
    },
  },
  unitTypes: {
    orderBy: { sortOrder: 'asc' as const },
    select: {
      id: true,
      unitType: true,
      bedrooms: true,
      bathrooms: true,
      sizeFrom: true,
      sizeTo: true,
      priceFrom: true,
      variants: {
        orderBy: { sortOrder: 'asc' as const },
        select: {
          id: true,
          title: true,
          size: true,
          price: true,
          pricePerSqft: true,
          availabilityStatus: true,
          availableUnitsCount: true,
          priceOnRequest: true,
          floorPlans: {
            orderBy: { createdAt: 'asc' as const },
            select: {
              id: true,
              unitType: true,
              bedrooms: true,
              bathrooms: true,
              size: true,
              price: true,
              imageUrl: true,
              fileName: true,
              mimeType: true,
              fileSize: true,
            },
          },
          media: {
            orderBy: { sortOrder: 'asc' as const },
            select: { id: true, type: true, url: true, title: true, sortOrder: true },
          },
        },
      },
    },
  },
  amenities: {
    select: { id: true, name: true, icon: true, category: true },
  },
  paymentPlans: {
    orderBy: { sortOrder: 'asc' as const },
    select: { id: true, itemType: true, label: true, amount: true, currency: true, milestone: true, sortOrder: true },
  },
  floorPlans: {
    select: {
      id: true,
      unitTypeId: true,
      unitType: true,
      bedrooms: true,
      bathrooms: true,
      size: true,
      price: true,
      imageUrl: true,
      fileName: true,
      mimeType: true,
      fileSize: true,
    },
  },
  videos: {
    orderBy: { sortOrder: 'asc' as const },
    select: { id: true, videoUrl: true, title: true, thumbnail: true, sortOrder: true },
  },
  location: {
    select: { id: true, latitude: true, longitude: true, address: true, mapUrl: true },
  },
  nearbyPlaces: {
    orderBy: { sortOrder: 'asc' as const },
    select: { id: true, name: true, category: true, distance: true, sortOrder: true },
  },
} as const

function parseHighlights(raw: unknown): string[] {
  if (!raw || typeof raw !== 'string') return []
  try {
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

async function loadBrochure(projectId: string, brochureUrl: string | null | undefined) {
  if (brochureUrl) {
    return { file: brochureUrl }
  }

  try {
    const row = await (prisma as any).projectBrochure.findUnique({
      where: { projectId },
      select: { fileUrl: true, fileName: true, fileSize: true },
    })
    if (row?.fileUrl) {
      return {
        file: row.fileUrl,
        fileName: row.fileName,
        fileSize: row.fileSize,
      }
    }
  } catch (err) {
    if (isPrismaAvailabilityError(err)) throw err
    console.error('[getPublicProjectBySlug] brochure lookup failed', {
      projectId,
      code: getPrismaErrorCode(err),
    })
  }

  return null
}

async function loadDeveloperProjectCount(developerId: string | undefined) {
  if (!developerId) return 0
  try {
    return await (prisma as any).project.count({
      where: { developerId, status: 'PUBLISHED', isDeleted: false },
    })
  } catch (err) {
    if (isPrismaAvailabilityError(err)) throw err
    return 0
  }
}

export async function getPublicProjectBySlug(rawSlug: string) {
  const slug = decodeURIComponent(String(rawSlug || '')).trim()
  if (!slug) return null

  try {
    // Primary lookup: exact match
    let project = await (prisma as any).project.findFirst({
      where: { slug, status: 'PUBLISHED', isDeleted: false },
      select: publicProjectDetailSelect,
    })

    // Fallbacks: some DBs or legacy slugs may differ in case/encoding.
    // Try a case-insensitive match where supported, otherwise try a contains match.
    if (!project) {
      try {
        project = await (prisma as any).project.findFirst({
          where: { slug: { equals: slug, mode: 'insensitive' }, status: 'PUBLISHED', isDeleted: false },
          select: publicProjectDetailSelect,
        })
      } catch (err) {
        if (isPrismaAvailabilityError(err)) throw err

        // Prisma provider may not support `mode` on older versions; fall back to a broader contains lookup
        try {
          const candidates = await (prisma as any).project.findMany({
            where: { status: 'PUBLISHED', isDeleted: false },
            select: { id: true, slug: true },
            take: 20,
          })
          const match = candidates.find((c: any) => String(c.slug || '').toLowerCase() === slug.toLowerCase())
          if (match) {
            project = await (prisma as any).project.findUnique({ where: { id: match.id }, select: publicProjectDetailSelect })
          }
        } catch (fallbackError) {
          if (isPrismaAvailabilityError(fallbackError)) throw fallbackError
        }
      }
    }

    if (!project) {
      console.warn('[getPublicProjectBySlug] project not found for slug:', slug)
      return null
    }

    const [brochure, publishedProjectCount, similarProjects] = await Promise.all([
      loadBrochure(project.id, project.brochureUrl),
      loadDeveloperProjectCount(project.developer?.id),
      (prisma as any).project
        .findMany({
          where: {
            status: 'PUBLISHED',
            isDeleted: false,
            id: { not: project.id },
            OR: [{ developerId: project.developer?.id }, { city: project.city }],
          },
          take: 4,
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            name: true,
            slug: true,
            city: true,
            community: true,
            startingPrice: true,
            goldenVisa: true,
            coverImage: true,
            developer: { select: { name: true } },
          },
        })
        .catch((err: unknown) => {
          if (isPrismaAvailabilityError(err)) throw err
          return []
        }),
    ])

    const developer = project.developer
      ? {
          ...project.developer,
          logo: resolveDeveloperLogo(project.developer.logo),
          _count: { projects: publishedProjectCount },
        }
      : null

    const coverReference = resolveProjectImage({
      coverImage: project.coverImage,
      media: project.media,
    })
    const heroMediaReference = project.media?.find((media: any) => {
      const mediaType = String(media.mediaType || '').toLowerCase()
      const category = String(media.category || '').toLowerCase()
      return mediaType === 'hero' || category === 'hero'
    })?.mediaUrl
    const socialImages = [heroMediaReference, project.coverImage, coverReference]
    const [resolvedCover, resolvedMedia] = await Promise.all([
      resolveProjectMediaUrl(coverReference),
      Promise.all((project.media || []).map(async (media: any) => ({
        ...media,
        mediaUrl: await resolveProjectMediaUrl(media.mediaUrl) || media.mediaUrl,
      }))),
    ])
    const resolvedFloorPlans = await Promise.all((project.floorPlans || []).map(async (floorPlan: any) => ({
      ...floorPlan,
      imageUrl: floorPlan.imageUrl
        ? await resolveProjectMediaUrl(floorPlan.imageUrl) || buildAssetUrl(floorPlan.imageUrl) || floorPlan.imageUrl
        : null,
    })))

    return {
      ...project,
      pricing: calculateProjectPricingSummary({
        basePrice: project.startingPrice,
        paymentPlans: project.paymentPlans,
        paymentPlan: project.paymentPlan,
        additionalCharges: [],
      }),
      coverImage: resolvedCover || coverReference,
      socialImages,
      media: resolvedMedia,
      floorPlans: resolvedFloorPlans,
      highlights: parseHighlights(project.highlights),
      mediaStructured: null,
      brochure,
      developer,
      similarProjects: (similarProjects as any[]).map((sp) => ({
        ...sp,
        coverImage: sp.coverImage ? buildAssetUrl(sp.coverImage) || sp.coverImage : sp.coverImage,
      })),
    }
  } catch (err) {
    if (isPrismaAvailabilityError(err)) throw err
    console.error('[getPublicProjectBySlug]', { slug, code: getPrismaErrorCode(err) })
    return null
  }
}
