import { normalizeBoolean } from '@/lib/imports/normalization'
import { resolveLocationCountry } from '@/lib/locationResolver'
import type {
  CanonicalPayloadResult,
  CommitPreparation,
  DuplicateSignalDefinition,
  ImportAdapter,
  ImportFieldDefinition,
  MappingSuggestion,
  NormalizationInput,
  NormalizationResult,
  RelationInput,
  RelationResolution,
  ValidationInput,
  ValidationResult,
} from '@/lib/imports/core/types'

interface CanonicalDeveloper {
  name: string
  slug?: string | null
  countryCode?: 'UAE' | 'INDIA'
  countryIso2?: string | null
  city?: string | null
  headquarters?: string | null
  description?: string | null
  shortDescription?: string | null
  website?: string | null
  foundedYear?: number | null
  email?: string | null
  phone?: string | null
  address?: string | null
  metaTitle?: string | null
  metaDescription?: string | null
  metaKeywords?: string | null
  isFeatured?: boolean
  featuredRank?: number | null
  status?: 'ACTIVE' | 'INACTIVE'
  sourceState?: string | null
  sourceDuplicateCheck?: string | null
}

const fields: ImportFieldDefinition[] = [
  { field: 'name', label: 'Name', type: 'string', requiredness: 'required', aliases: ['developer_name', 'company_name'] },
  { field: 'slug', label: 'Slug', type: 'string', requiredness: 'optional', aliases: ['developer_slug'] },
  { field: 'countryIso2', label: 'Country', type: 'string', requiredness: 'recommended', aliases: ['country', 'country_code'] },
  { field: 'city', label: 'City', type: 'string', requiredness: 'optional', aliases: ['location.city'] },
  { field: 'sourceState', label: 'State (used in headquarters)', type: 'string', requiredness: 'optional', aliases: ['state', 'province', 'region'] },
  { field: 'headquarters', label: 'Headquarters', type: 'string', requiredness: 'optional', aliases: ['hq'] },
  { field: 'address', label: 'Address', type: 'string', requiredness: 'optional', aliases: ['office_address', 'headquarters_address'] },
  { field: 'website', label: 'Website', type: 'string', requiredness: 'optional', aliases: ['website_url', 'url'] },
  { field: 'shortDescription', label: 'Short description', type: 'string', requiredness: 'recommended', aliases: ['short_description', 'tagline'] },
  { field: 'description', label: 'Full description', type: 'string', requiredness: 'optional', aliases: ['full_description', 'about'] },
  { field: 'foundedYear', label: 'Founded year', type: 'number', requiredness: 'optional', aliases: ['founded_year', 'year_founded'] },
  { field: 'email', label: 'Email', type: 'string', requiredness: 'optional', aliases: ['email_address', 'contact_email'] },
  { field: 'phone', label: 'Phone', type: 'string', requiredness: 'optional', aliases: ['phone_number', 'contact_phone'] },
  { field: 'metaTitle', label: 'Meta title', type: 'string', requiredness: 'optional', aliases: ['meta_title', 'seo_title'] },
  { field: 'metaDescription', label: 'Meta description', type: 'string', requiredness: 'optional', aliases: ['meta_description', 'seo_description'] },
  { field: 'metaKeywords', label: 'Meta keywords', type: 'string', requiredness: 'optional', aliases: ['meta_keywords', 'seo_keywords'] },
  { field: 'isFeatured', label: 'Featured', type: 'boolean', requiredness: 'optional', aliases: ['is_featured', 'featured'] },
  { field: 'featuredRank', label: 'Featured rank', type: 'number', requiredness: 'optional', aliases: ['featured_rank'] },
  { field: 'status', label: 'Status', type: 'enum', requiredness: 'optional', aliases: [], options: ['ACTIVE', 'INACTIVE'] },
  { field: 'sourceDuplicateCheck', label: 'Source duplicate check (retained for review)', type: 'string', requiredness: 'optional', aliases: ['duplicate_check'] },
]

const text = (value: unknown) => value == null ? null : String(value).trim() || null
const slugify = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120)
const normalizeKey = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '')

const read = (raw: Record<string, unknown>, aliases: string[]) => {
  const keys = new Map(Object.keys(raw).map((key) => [normalizeKey(key), key]))
  return aliases
    .map((key) => raw[key] ?? raw[keys.get(normalizeKey(key)) || ''])
    .find((value) => value != null && String(value).trim() !== '')
}

const mappings = (input: { fields: string[] }): MappingSuggestion[] => fields.flatMap((definition) => {
  const match = input.fields.find((field) =>
    [definition.field, ...definition.aliases].some((alias) => normalizeKey(alias) === normalizeKey(field)),
  )
  return match
    ? [{ sourcePath: match, canonicalField: definition.field, confidence: 99, reason: 'Exact field or known alias', status: 'accepted' }]
    : []
})

function parseOptionalInteger(value: unknown, label: string, errors: string[], min?: number, max?: number): number | null {
  if (value == null || String(value).trim() === '') return null

  const parsed = Number(String(value).replace(/,/g, '').trim())
  if (!Number.isInteger(parsed)) {
    errors.push(`${label} must be a whole number.`)
    return null
  }
  if (min != null && parsed < min) {
    errors.push(`${label} must be ${min} or greater.`)
    return null
  }
  if (max != null && parsed > max) {
    errors.push(`${label} must be ${max} or less.`)
    return null
  }
  return parsed
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value)
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname)
  } catch {
    return false
  }
}

export const developerImportAdapter: ImportAdapter<CanonicalDeveloper> = {
  key: 'developer',
  displayName: 'Developers',
  adapterVersion: 2,
  supportedFormats: ['csv', 'json', 'xlsx'],
  supportedOperations: ['CREATE', 'UPDATE', 'UPSERT'],
  getFieldDefinitions: () => fields,
  suggestMappings: mappings,
  normalize(input: NormalizationInput): NormalizationResult {
    const raw = (input.raw && typeof input.raw === 'object' ? input.raw : {}) as Record<string, unknown>
    const errors: string[] = []
    const name = text(read(raw, ['name', 'developer_name', 'company_name']))
    const city = text(read(raw, ['city', 'location.city']))
    const state = text(read(raw, ['state', 'province', 'region']))
    const sourceCountry = text(read(raw, ['countryIso2', 'country_iso2', 'country_code', 'country']))
    const countryResolution = resolveLocationCountry({
      country: sourceCountry,
      city,
      community: read(raw, ['community', 'locality', 'neighborhood']),
      currency: read(raw, ['currency', 'priceCurrency', 'price_currency']),
      address: read(raw, ['address', 'office_address', 'headquarters_address']),
    })
    const countryIso2 = sourceCountry && countryResolution.confidence !== 'EXPLICIT'
      ? null
      : countryResolution.countryIso2

    if (sourceCountry && countryResolution.confidence !== 'EXPLICIT') {
      errors.push(`Country "${sourceCountry}" is not supported. Use India (IN) or United Arab Emirates (AE).`)
    }

    const foundedYear = parseOptionalInteger(
      read(raw, ['foundedYear', 'founded_year', 'year_founded']),
      'Founded year',
      errors,
      1800,
      2100,
    )
    const featuredRank = parseOptionalInteger(
      read(raw, ['featuredRank', 'featured_rank']),
      'Featured rank',
      errors,
      0,
      2147483647,
    )
    const featuredInput = read(raw, ['isFeatured', 'is_featured', 'featured'])
    const featured = normalizeBoolean(featuredInput)
    if (featuredInput != null && String(featuredInput).trim() && featured == null) {
      errors.push('Featured must be true/false, yes/no, or 1/0.')
    }

    const statusInput = text(read(raw, ['status']))
    const status = statusInput ? statusInput.toUpperCase() : 'ACTIVE'
    if (status !== 'ACTIVE' && status !== 'INACTIVE') {
      errors.push('Status must be ACTIVE or INACTIVE.')
    }

    const countryLabel = sourceCountry || (countryIso2 === 'IN' ? 'India' : countryIso2 === 'AE' ? 'United Arab Emirates' : null)
    const headquarters = text(read(raw, ['headquarters', 'hq'])) ||
      [city, state, countryLabel].filter(Boolean).join(', ') || null
    const sourceSlug = text(read(raw, ['slug', 'developer_slug']))
    const normalized = {
      ...raw,
      name,
      slug: (sourceSlug ? slugify(sourceSlug) : '') || (name ? slugify(name) || null : null),
      countryIso2,
      countryCode: countryIso2 === 'IN' ? 'INDIA' : countryIso2 === 'AE' ? 'UAE' : undefined,
      city,
      headquarters,
      website: text(read(raw, ['website', 'website_url', 'url'])),
      shortDescription: text(read(raw, ['shortDescription', 'short_description', 'tagline'])),
      description: text(read(raw, ['description', 'full_description', 'about'])),
      foundedYear,
      email: text(read(raw, ['email', 'email_address', 'contact_email']))?.toLowerCase(),
      phone: text(read(raw, ['phone', 'phone_number', 'contact_phone'])),
      address: text(read(raw, ['address', 'office_address', 'headquarters_address'])),
      metaTitle: text(read(raw, ['metaTitle', 'meta_title', 'seo_title'])),
      metaDescription: text(read(raw, ['metaDescription', 'meta_description', 'seo_description'])),
      metaKeywords: text(read(raw, ['metaKeywords', 'meta_keywords', 'seo_keywords'])),
      isFeatured: featured ?? false,
      featuredRank,
      status,
      sourceState: state,
      sourceDuplicateCheck: text(read(raw, ['duplicateCheck', 'duplicate_check'])),
    }

    return {
      normalized,
      warnings: countryResolution.needsReview && !sourceCountry ? [countryResolution.reason] : [],
      errors,
    }
  },
  mapCanonical(input: { raw: unknown; normalized: unknown; mappings: MappingSuggestion[] }): CanonicalPayloadResult<CanonicalDeveloper> {
    const value = (input.normalized || {}) as Record<string, unknown>
    const countryIso2 = text(value.countryIso2)?.toUpperCase() || null
    const countryCode = value.countryCode === 'INDIA' || value.countryCode === 'UAE'
      ? value.countryCode
      : countryIso2 === 'IN'
        ? 'INDIA'
        : countryIso2 === 'AE'
          ? 'UAE'
          : undefined
    const canonical: CanonicalDeveloper = {
      name: text(value.name) || '',
      slug: text(value.slug),
      countryCode,
      countryIso2,
      city: text(value.city),
      headquarters: text(value.headquarters),
      website: text(value.website),
      shortDescription: text(value.shortDescription),
      description: text(value.description),
      foundedYear: typeof value.foundedYear === 'number' ? value.foundedYear : null,
      email: text(value.email),
      phone: text(value.phone),
      address: text(value.address),
      metaTitle: text(value.metaTitle),
      metaDescription: text(value.metaDescription),
      metaKeywords: text(value.metaKeywords),
      isFeatured: value.isFeatured === true,
      featuredRank: typeof value.featuredRank === 'number' ? value.featuredRank : null,
      status: value.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      sourceState: text(value.sourceState),
      sourceDuplicateCheck: text(value.sourceDuplicateCheck),
    }

    return {
      ok: Boolean(canonical.name),
      canonical,
      warnings: [],
      errors: canonical.name ? [] : ['Developer name is required.'],
      fieldConfidence: Object.fromEntries(
        input.mappings
          .filter((mapping) => mapping.canonicalField)
          .map((mapping) => [mapping.canonicalField, mapping.confidence]),
      ),
    }
  },
  validate(input: ValidationInput<CanonicalDeveloper>): ValidationResult {
    const value = input.canonical
    const errors: string[] = []
    const warnings: string[] = []

    if (!value.name) errors.push('Developer name is required.')
    if (value.name.length > 300) errors.push('Developer name must be 300 characters or fewer.')
    if (value.slug && value.slug.length > 200) errors.push('Slug must be 200 characters or fewer.')
    if (value.city && value.city.length > 200) errors.push('City must be 200 characters or fewer.')
    if (value.headquarters && value.headquarters.length > 300) errors.push('Headquarters must be 300 characters or fewer.')
    if (value.shortDescription && value.shortDescription.length > 500) errors.push('Short description must be 500 characters or fewer.')
    if (value.email && (value.email.length > 300 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.email))) {
      errors.push('Email must be a valid address of 300 characters or fewer.')
    }
    if (value.phone && value.phone.length > 50) errors.push('Phone must be 50 characters or fewer.')
    if (value.website && !isHttpUrl(value.website)) errors.push('Website must be a valid http or https URL.')
    if (value.metaTitle && value.metaTitle.length > 300) errors.push('Meta title must be 300 characters or fewer.')
    if (value.metaKeywords && value.metaKeywords.length > 500) errors.push('Meta keywords must be 500 characters or fewer.')
    if (value.foundedYear != null && (!Number.isInteger(value.foundedYear) || value.foundedYear < 1800 || value.foundedYear > 2100)) {
      errors.push('Founded year must be a whole number between 1800 and 2100.')
    }
    if (value.featuredRank != null && (!Number.isInteger(value.featuredRank) || value.featuredRank < 0 || value.featuredRank > 2147483647)) {
      errors.push('Featured rank must be a non-negative whole number.')
    }
    if (value.countryIso2 && !/^[A-Z]{2}$/.test(value.countryIso2)) {
      errors.push('Country must resolve to a valid two-letter country code.')
    }
    return { ready: errors.length === 0, errors, warnings }
  },
  getDuplicateSignals: (): DuplicateSignalDefinition[] => [
    { key: 'name', strength: 'deterministic' },
    { key: 'slug', strength: 'strong' },
    { key: 'website', strength: 'potential' },
  ],
  async resolveRelations(input: RelationInput<CanonicalDeveloper>): Promise<RelationResolution> {
    const countryIso2 = text(input.canonical.countryIso2)?.toUpperCase()
    const errors: string[] = []
    const db = input.db as any
    const countryModel = db?.country
    if (countryIso2 && countryModel?.findUnique) {
      const country = await countryModel.findUnique({
        where: { iso2: countryIso2 },
        select: { iso2: true, isActive: true },
      })
      if (!country) {
        errors.push(`Country code "${countryIso2}" is missing from country master data. Apply the supported-country migration before committing.`)
      } else if (!country.isActive) {
        errors.push(`Country code "${countryIso2}" is inactive in country master data.`)
      }
    }

    const developerModel = db?.developer
    const slug = text(input.canonical.slug)
    if (developerModel?.findMany) {
      const candidates = await developerModel.findMany({
        where: {
          OR: [
            { name: input.canonical.name },
            ...(slug ? [{ slug }] : []),
          ],
        },
        select: { id: true, name: true, slug: true },
        take: 3,
      })
      const nameMatch = candidates.find((candidate: any) => candidate.name === input.canonical.name)
      const slugMatch = slug ? candidates.find((candidate: any) => candidate.slug === slug) : null
      if (slugMatch && slugMatch.name !== input.canonical.name) {
        errors.push(`Slug "${slug}" already belongs to developer "${slugMatch.name}".`)
      } else if (nameMatch && slugMatch && nameMatch.id !== slugMatch.id) {
        errors.push('Developer name and slug resolve to different existing records.')
      }
    }

    return {
      ready: errors.length === 0,
      warnings: [],
      errors,
      metadata: { ...(countryIso2 ? { countryIso2 } : {}), ...(slug ? { slug } : {}) },
    }
  },
  prepareCommit: (_input): CommitPreparation => ({ identity: { sourceRecordId: null, sourceUrl: null, provider: null } }),
  async commit(input) {
    const db = input.db as any
    const value = input.canonical
    const slug = value.slug || slugify(value.name) || null
    const existing = await db.developer.findFirst({
      where: { OR: [{ name: value.name }, ...(slug ? [{ slug }] : [])] },
      select: { id: true, slug: true },
    })
    if (existing && input.operation === 'CREATE') {
      return { status: 'skipped', entityId: existing.id, affectedPaths: [], reason: 'Matching developer already exists.' }
    }

    const data = {
      name: value.name,
      slug,
      ...(value.countryCode ? { countryCode: value.countryCode } : {}),
      countryIso2: value.countryIso2 || null,
      city: value.city || null,
      headquarters: value.headquarters || null,
      description: value.description || null,
      shortDescription: value.shortDescription || null,
      website: value.website || null,
      foundedYear: value.foundedYear ?? null,
      email: value.email || null,
      phone: value.phone || null,
      address: value.address || null,
      metaTitle: value.metaTitle || null,
      metaDescription: value.metaDescription || null,
      metaKeywords: value.metaKeywords || null,
      isFeatured: Boolean(value.isFeatured),
      featuredRank: value.featuredRank ?? null,
      status: value.status || 'ACTIVE',
    }
    const developer = existing
      ? await db.developer.update({ where: { id: existing.id }, data })
      : await db.developer.create({ data })
    return {
      status: existing ? 'updated' : 'created',
      entityId: developer.id,
      affectedPaths: ['/developers', '/admin/developers', `/developers/${developer.slug || slug}`],
    }
  },
}
