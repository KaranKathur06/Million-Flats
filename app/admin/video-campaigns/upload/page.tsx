import { requireAdminSession } from '@/lib/adminAuth'
import { parseBoundedPositiveInt } from '@/lib/videoReels/config'
import AdminVideoReelUploadClient from './AdminVideoReelUploadClient'

const DEFAULT_MAX_SIZE_BYTES = 100 * 1024 * 1024
const MAX_SIZE_BYTES = 500 * 1024 * 1024

export default async function AdminVideoReelUploadPage() {
  const auth = await requireAdminSession()
  if (!auth.ok) {
    return (
      <main className="flex min-h-full items-center justify-center p-6 text-white">
        <section className="max-w-md rounded-2xl border border-rose-400/20 bg-rose-500/10 p-6 text-center">
          <h1 className="text-xl font-semibold">Access denied</h1>
          <p className="mt-2 text-sm text-rose-100/80">{auth.message}</p>
        </section>
      </main>
    )
  }

  const maxUploadSizeBytes = parseBoundedPositiveInt(
    process.env.VIDEO_REEL_MAX_SIZE_BYTES,
    DEFAULT_MAX_SIZE_BYTES,
    MAX_SIZE_BYTES,
  )

  return <AdminVideoReelUploadClient maxUploadSizeBytes={maxUploadSizeBytes} />
}
