#!/usr/bin/env npx tsx
/**
 * Cleanup Orphaned GCS Objects
 *
 * Scans for agent documents that reference GCS objects that may have been
 * orphaned due to failed transactions. This script:
 * 1. Finds all agentDocuments with s3Key
 * 2. Checks if the corresponding GCS object exists
 * 3. Reports orphans (objects in GCS without DB reference)
 * 4. Optionally cleans them up
 *
 * Run: npx tsx scripts/cleanup-orphaned-gcs.ts --dry-run  (default)
 * Run: npx tsx scripts/cleanup-orphaned-gcs.ts --execute   (actually delete)
 */

import { PrismaClient } from '@prisma/client'
import { s3ObjectExists, s3DeleteObject, s3ListObjects } from '@/lib/s3'

const prisma = new PrismaClient()

interface Args {
  dryRun: boolean
  prefix?: string
  olderThanDays?: number
}

function parseArgs(): Args {
  const args = process.argv.slice(2)
  return {
    dryRun: !args.includes('--execute'),
    prefix: args.find(a => a.startsWith('--prefix='))?.split('=')[1],
    olderThanDays: args.find(a => a.startsWith('--older-than='))?.split('=')[1]
      ? Number(args.find(a => a.startsWith('--older-than='))!.split('=')[1])
      : 7, // Default: objects older than 7 days
  }
}

async function cleanupOrphanedGcs(args: Args) {
  console.log('🧹 GCS Orphaned Object Cleanup')
  console.log('=' .repeat(60))
  console.log(`Mode: ${args.dryRun ? 'DRY RUN (no deletions)' : 'EXECUTE (will delete)'}`)
  console.log(`Prefix filter: ${args.prefix || 'agents/* (all agent uploads)'}`)
  console.log(`Age threshold: ${args.olderThanDays} days`)
  console.log('')

  const cutoffDate = new Date()
  const olderThanDays = args.olderThanDays ?? 7
  cutoffDate.setDate(cutoffDate.getDate() - olderThanDays)

  // 1. Get all agent documents with s3Key
  console.log('📋 Fetching agent documents from database...')
  const agentDocuments = await prisma.agentDocument.findMany({
    where: {
      s3Key: { not: null },
      createdAt: { lt: cutoffDate }, // Only check older documents
    },
    select: {
      id: true,
      agentId: true,
      type: true,
      s3Key: true,
      fileUrl: true,
      createdAt: true,
    },
  })

  console.log(`Found ${agentDocuments.length} agent documents with s3Key (older than ${olderThanDays} days)`)
  console.log('')

  // 2. Check which GCS objects exist
  console.log('🔍 Verifying GCS objects...')
  const dbS3Keys = new Set(agentDocuments.map(d => d.s3Key!).filter(Boolean))
  const orphans: { key: string; dbRecord: any }[] = []

  for (const doc of agentDocuments) {
    if (!doc.s3Key) continue
    const exists = await s3ObjectExists({ key: doc.s3Key })
    if (!exists) {
      orphans.push({ key: doc.s3Key, dbRecord: doc })
    }
  }

  console.log(`Missing GCS objects (referenced in DB but not in storage): ${orphans.length}`)
  console.log('')

  if (orphans.length > 0) {
    console.log('⚠️  Missing GCS objects (DB has reference but storage is missing):')
    for (const o of orphans) {
      console.log(`  - ${o.key} (doc: ${o.dbRecord.id}, agent: ${o.dbRecord.agentId}, type: ${o.dbRecord.type})`)
    }
    console.log('')
  }

  // 3. Also scan GCS for objects without DB reference (true orphans)
  console.log('🔍 Scanning GCS for orphaned objects (in storage but not in DB)...')
  const gcsPrefix = args.prefix || 'agents/'
  const gcsObjects = await s3ListObjects({ prefix: gcsPrefix })

  // Filter to only agent document uploads (exclude other folders)
  const agentGcsObjects = gcsObjects.filter(obj =>
    obj.key.startsWith('agents/') && !obj.key.endsWith('/')
  )

  const gcsKeys = new Set(agentGcsObjects.map(o => o.key))
  const trueOrphans = agentGcsObjects.filter(obj => !dbS3Keys.has(obj.key))

  console.log(`Total GCS objects under ${gcsPrefix}: ${agentGcsObjects.length}`)
  console.log(`True orphans (in GCS but not in DB): ${trueOrphans.length}`)
  console.log('')

  if (trueOrphans.length > 0) {
    console.log('🗑️  True orphaned objects:')
    for (const o of trueOrphans.slice(0, 50)) {
      const age = Math.floor((Date.now() - o.lastModified.getTime()) / (1000 * 60 * 60 * 24))
      console.log(`  - ${o.key} (${o.sizeBytes} bytes, ${age} days old)`)
    }
    if (trueOrphans.length > 50) {
      console.log(`  ... and ${trueOrphans.length - 50} more`)
    }
    console.log('')

    if (!args.dryRun) {
      console.log('🗑️  Deleting orphaned objects...')
      let deleted = 0
      let failed = 0
      for (const o of trueOrphans) {
        try {
          await s3DeleteObject(o.key)
          console.log(`  ✅ Deleted: ${o.key}`)
          deleted++
        } catch (err) {
          console.error(`  ❌ Failed to delete ${o.key}:`, err)
          failed++
        }
      }
      console.log('')
      console.log(`Deleted: ${deleted}, Failed: ${failed}`)
    } else {
      console.log('💡 Run with --execute to delete these orphaned objects')
    }
  } else {
    console.log('✅ No orphaned GCS objects found')
  }

  console.log('')
  console.log('=' .repeat(60))
  console.log('SUMMARY')
  console.log('=' .repeat(60))
  console.log(`DB records checked: ${agentDocuments.length}`)
  console.log(`Missing from GCS (DB has ref): ${orphans.length}`)
  console.log(`True orphans (GCS only): ${trueOrphans.length}`)
  console.log(`Mode: ${args.dryRun ? 'DRY RUN' : 'EXECUTE'}`)
}

async function main() {
  try {
    const args = parseArgs()
    await cleanupOrphanedGcs(args)
  } catch (error) {
    console.error('❌ Error:', error)
    process.exit(1)
  } finally {
    await prisma.$disconnect()
  }
}

main()