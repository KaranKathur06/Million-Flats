import { requireAdminSession } from '@/lib/adminAuth'
import AdminLayout from '@/components/admin/layout'
import ProjectListingManagementClient from './client'
import { getMarketConfiguration, getCityConfiguration } from '@/lib/services/ProjectListingService'

export const metadata = {
  title: 'Project Listing Management | Admin',
  description: 'Manage project listing order and priorities',
}

export default async function ProjectListingManagementPage() {
  // Verify admin session server-side
  const auth = await requireAdminSession()
  if (!auth.ok) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-white mb-2">Access Denied</h1>
          <p className="text-white/60">{auth.message}</p>
        </div>
      </div>
    )
  }

  if (!['ADMIN', 'SUPERADMIN'].includes(auth.role)) {
    return (
      <div className="flex items-center justify-center min-h-screen">
        <div className="text-center">
          <h1 className="text-2xl font-bold text-white mb-2">Forbidden</h1>
          <p className="text-white/60">You do not have permission to access this page</p>
        </div>
      </div>
    )
  }

  // Fetch configuration directly from service (avoids HTTP round-trip and auth issues)
  let config: { markets: any[]; cities: Record<string, any[]> } | null = null
  try {
    const markets = await getMarketConfiguration()
    const citiesData: Record<string, any[]> = {}
    for (const market of markets) {
      citiesData[market.countryIso2] = await getCityConfiguration(market.countryIso2)
    }
    config = { markets, cities: citiesData }
  } catch (error: any) {
    console.error('[/admin/projects/listing-management] Failed to load configuration:', error)
  }

  if (!config) {
    return (
      <AdminLayout title="Project Listing Management">
        <div className="flex items-center justify-center py-12">
          <div className="text-center">
            <h2 className="text-lg font-semibold text-white mb-2">Failed to load configuration</h2>
            <p className="text-white/60">Please refresh the page or contact support</p>
          </div>
        </div>
      </AdminLayout>
    )
  }

  return (
    <AdminLayout title="Project Listing Management">
      <ProjectListingManagementClient
        markets={config.markets}
        cities={config.cities}
      />
    </AdminLayout>
  )
}
