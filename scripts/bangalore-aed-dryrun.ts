#!/usr/bin/env npx tsx
/**
 * Bangalore AED Currency Dry-Run Report
 *
 * Identifies projects in Bangalore (India) that incorrectly have AED currency
 * instead of INR. This addresses the historical data issue from projectImportV2.ts
 * which defaulted city to 'Bangalore' but could have received AED from source data.
 *
 * Run: npx tsx scripts/bangalore-aed-dryrun.ts
 */

import { PrismaClient } from '@prisma/client'

const prisma = new PrismaClient()

interface ProjectCurrencyIssue {
  id: string
  name: string
  slug: string
  city: string | null
  countryIso2: string | null
  startingPrice: number | null
  startingPriceCurrency: string | null
  developerName: string | null
  createdAt: Date
  sourceProvider: string | null
}

async function generateDryRunReport() {
  console.log('🔍 Bangalore AED Currency Dry-Run Report')
  console.log('=' .repeat(60))
  console.log('')

  // Query projects in Bangalore with AED currency
  const bangaloreAEDProjects = await prisma.project.findMany({
    where: {
      city: { equals: 'Bangalore', mode: 'insensitive' },
      startingPriceCurrency: 'AED',
    },
    select: {
      id: true,
      name: true,
      slug: true,
      city: true,
      countryIso2: true,
      startingPrice: true,
      startingPriceCurrency: true,
      developer: { select: { name: true } },
      createdAt: true,
      sourceProvider: true,
    },
    orderBy: { createdAt: 'desc' },
  })

  console.log(`📊 Found ${bangaloreAEDProjects.length} projects in Bangalore with AED currency`)
  console.log('')

  if (bangaloreAEDProjects.length === 0) {
    console.log('✅ No issues found. All Bangalore projects have correct INR currency.')
    return
  }

  // Also check for other Indian cities with AED
  const indianCities = [
    'Mumbai', 'Navi Mumbai', 'Delhi', 'Bengaluru', 'Hyderabad', 'Ahmedabad',
    'Chennai', 'Kolkata', 'Pune', 'Jaipur', 'Surat', 'Lucknow', 'Kanpur',
    'Nagpur', 'Indore', 'Thane', 'Bhopal', 'Visakhapatnam', 'Patna', 'Vadodara',
    'Ghaziabad', 'Ludhiana', 'Agra', 'Nashik', 'Faridabad', 'Meerut', 'Rajkot',
    'Varanasi', 'Srinagar', 'Aurangabad', 'Dhanbad', 'Amritsar', 'Prayagraj',
    'Ranchi', 'Howrah', 'Coimbatore', 'Jabalpur', 'Gwalior', 'Vijayawada',
    'Jodhpur', 'Madurai', 'Raipur', 'Kota', 'Gurugram', 'Noida', 'Greater Noida',
    'Chandigarh', 'Kochi', 'Goa', 'Alibag', 'Alibaug'
  ]

  const otherIndianCitiesAED = await prisma.project.findMany({
    where: {
      city: { in: indianCities.filter(c => c.toLowerCase() !== 'bangalore') },
      startingPriceCurrency: 'AED',
    },
    select: {
      id: true,
      name: true,
      slug: true,
      city: true,
      countryIso2: true,
      startingPrice: true,
      startingPriceCurrency: true,
      developer: { select: { name: true } },
      createdAt: true,
      sourceProvider: true,
    },
    orderBy: { createdAt: 'desc' },
  })

  if (otherIndianCitiesAED.length > 0) {
    console.log(`⚠️  Also found ${otherIndianCitiesAED.length} projects in OTHER Indian cities with AED currency:`)
    console.log('')
    for (const p of otherIndianCitiesAED.slice(0, 20)) {
      console.log(`  - ${p.name} (${p.city}) - ${p.startingPriceCurrency} ${p.startingPrice?.toLocaleString()}`)
    }
    if (otherIndianCitiesAED.length > 20) {
      console.log(`  ... and ${otherIndianCitiesAED.length - 20} more`)
    }
    console.log('')
  }

  // Group by source provider for root cause analysis
  const bySource: Record<string, ProjectCurrencyIssue[]> = {}
  for (const p of bangaloreAEDProjects) {
    const source = p.sourceProvider || 'UNKNOWN'
    if (!bySource[source]) bySource[source] = []
    bySource[source].push(p as ProjectCurrencyIssue)
  }

  console.log('📈 Breakdown by source provider:')
  console.log('')
  for (const [source, projects] of Object.entries(bySource).sort((a, b) => b[1].length - a[1].length)) {
    console.log(`  ${source}: ${projects.length} projects`)
  }
  console.log('')

  // Detailed listing
  console.log('📋 Detailed project listing:')
  console.log('')
  for (const p of bangaloreAEDProjects) {
    const priceStr = p.startingPrice ? `${p.startingPriceCurrency} ${p.startingPrice.toLocaleString()}` : 'N/A'
    const devName = p.developer?.name || 'N/A'
    console.log(`  • ${p.name}`)
    console.log(`    ID: ${p.id} | Slug: ${p.slug}`)
    console.log(`    City: ${p.city} | Country: ${p.countryIso2 || 'NULL'}`)
    console.log(`    Price: ${priceStr} | Developer: ${devName}`)
    console.log(`    Created: ${p.createdAt.toISOString().split('T')[0]} | Source: ${p.sourceProvider || 'N/A'}`)
    console.log('')
  }

  // Estimated INR values (using INR_PER_AED = 22.5)
  const INR_PER_AED = 22.5
  console.log('💱 Estimated INR conversion (at 1 AED = 22.5 INR):')
  console.log('')
  for (const p of bangaloreAEDProjects) {
    if (p.startingPrice) {
      const inrEstimate = Math.round(p.startingPrice * INR_PER_AED)
      console.log(`  ${p.name}: AED ${p.startingPrice.toLocaleString()} ≈ INR ${inrEstimate.toLocaleString()}`)
    }
  }
  console.log('')

  // Summary for migration
  console.log('=' .repeat(60))
  console.log('📝 MIGRATION PLAN SUMMARY')
  console.log('=' .repeat(60))
  console.log('')
  console.log('Affected records:', bangaloreAEDProjects.length)
  console.log('Recommended action: Update startingPriceCurrency from AED to INR')
  console.log('')
  console.log('SQL for migration:')
  console.log('```sql')
  console.log(`UPDATE "Project"`)
  console.log(`SET "startingPriceCurrency" = 'INR',`)
  console.log(`    "countryIso2" = 'IN',`)
  console.log(`    "updatedAt" = NOW()`)
  console.log(`WHERE "city" ILIKE 'Bangalore'`)
  console.log(`  AND "startingPriceCurrency" = 'AED';`)
  console.log('```')
  console.log('')
  console.log('⚠️  IMPORTANT: Run this in a transaction. Verify with a SELECT first.')
  console.log('⚠️  Also consider updating countryIso2 to IN for consistency.')
}

async function main() {
  try {
    await generateDryRunReport()
  } catch (error) {
    console.error('❌ Error:', error)
    process.exit(1)
  } finally {
    await prisma.$disconnect()
  }
}

main()