'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import toast, { Toaster } from 'react-hot-toast'
import GlobalDropdown from '@/components/ui/GlobalDropdown'

type Step = 'setup' | 'upload' | 'discovery' | 'review' | 'result'
type ImportOwnerOption = {
    id: string
    name: string
    email: string
    company: string | null
    approved: boolean
    verificationStatus: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const steps: Array<{ id: Step; label: string; number: string }> = [
    { id: 'setup', label: 'Configure', number: '01' },
    { id: 'upload', label: 'Upload source', number: '02' },
    { id: 'discovery', label: 'Discover fields', number: '03' },
    { id: 'review', label: 'Review batch', number: '04' },
    { id: 'result', label: 'Complete', number: '05' },
]

const DEMO_JSON = JSON.stringify({
    schemaVersion: 'property-import-v1',
    properties: [{
        title: 'Harbour View Residence', propertyType: 'Apartment', intent: 'SALE', price: 2850000, currency: 'AED',
        bedrooms: 3, bathrooms: 2, squareFeet: 1840, countryCode: 'UAE', countryIso2: 'AE', city: 'Dubai', community: 'Dubai Marina',
        sourceProvider: 'DEMO_PORTAL', sourceListingId: 'demo-001', sourceUrl: 'https://example.com/demo-001',
    }],
}, null, 2)

const statusTone: Record<string, string> = {
    READY_FOR_REVIEW: 'text-amber-300 bg-amber-300/10 border-amber-300/20',
    READY_TO_COMMIT: 'text-emerald-300 bg-emerald-300/10 border-emerald-300/20',
    COMMITTED: 'text-sky-300 bg-sky-300/10 border-sky-300/20',
    FAILED: 'text-red-300 bg-red-300/10 border-red-300/20',
    CANCELLED: 'text-white/50 bg-white/[0.06] border-white/10',
}

const fallbackEntityOptions = [{ value: 'PROPERTY', label: 'Properties' }, { value: 'PROJECT', label: 'Projects' }, { value: 'DEVELOPER', label: 'Developers' }]
const fallbackEcosystemCategoryOptions = [
    { value: 'home-loans-finance', label: 'Home Loans & Finance' },
    { value: 'legal-documentation', label: 'Legal & Documentation' },
    { value: 'property-insurance', label: 'Property Insurance' },
    { value: 'interior-design-renovation', label: 'Interior Design & Renovation' },
    { value: 'packers-movers', label: 'Packers & Movers' },
    { value: 'property-management', label: 'Property Management' },
    { value: 'vastu-feng-shui', label: 'Vastu / Feng Shui Consultants' },
    { value: 'tiles-surface-finishing', label: 'Tiles & Surface Finishing' },
    { value: 'hardware-architectural-fittings', label: 'Hardware & Architectural Fittings' },
    { value: 'cement-structural', label: 'Cement & Structural' },
    { value: 'smart-home-automation', label: 'Smart Home & Automation' },
    { value: 'technology-partners', label: 'Technology Partners' },
]
const operationOptions = [
    { value: 'CREATE', label: 'Create' },
    { value: 'UPSERT', label: 'Upsert' },
    { value: 'UPDATE', label: 'Update' },
]
const modeOptions = [
    { value: 'PARTIAL', label: 'Partial · commit valid records' },
    { value: 'STRICT', label: 'Strict · resolve every issue' },
]
const propertyIntentOptions = [
    { value: 'SALE', label: 'Sale' },
    { value: 'RENT', label: 'Rent' },
]

async function parseJsonResponse(response: Response) {
    const contentType = response.headers.get('content-type') || ''
    const isJson = contentType.includes('application/json') || contentType.includes('+json')

    if (!isJson) {
        const rawText = await response.text()
        const trimmed = rawText.trim()
        if (response.redirected) {
            throw new Error('Session expired or the request was redirected. Please refresh and try again.')
        }
        if (trimmed) {
            throw new Error(trimmed.slice(0, 500))
        }
        throw new Error('The server returned an unexpected response. Please refresh and try again.')
    }

    return response.json()
}

export default function ImportCenterPage() {
    const [step, setStep] = useState<Step>('setup')
    const [entity, setEntity] = useState('PROPERTY')
    const [operation, setOperation] = useState('CREATE')
    const [mode, setMode] = useState('PARTIAL')
    const [propertyIntent, setPropertyIntent] = useState<'SALE' | 'RENT'>('SALE')
    const [category, setCategory] = useState('')
    const [importOwners, setImportOwners] = useState<ImportOwnerOption[]>([])
    const [ownersLoading, setOwnersLoading] = useState(true)
    const [ownerLoadError, setOwnerLoadError] = useState('')
    const [ownerMode, setOwnerMode] = useState<'select' | 'other'>('select')
    const [ownerSelection, setOwnerSelection] = useState('')
    const [customOwnerName, setCustomOwnerName] = useState('')
    const [file, setFile] = useState<File | null>(null)
    const [batchId, setBatchId] = useState('')
    const [discovery, setDiscovery] = useState<any>(null)
    const [batch, setBatch] = useState<any>(null)
    const [busy, setBusy] = useState(false)
    const [error, setError] = useState('')
    const [entityOptions, setEntityOptions] = useState(fallbackEntityOptions)
    const [ecosystemCategoryOptions, setEcosystemCategoryOptions] = useState(fallbackEcosystemCategoryOptions)
    const [dragActive, setDragActive] = useState(false)

    useEffect(() => {
        fetch('/api/admin/bulk-import/registry', { cache: 'no-store' }).then((response) => response.json()).then((payload) => {
            if (Array.isArray(payload.adapters) && payload.adapters.length) setEntityOptions(payload.adapters.map((adapter: any) => ({ value: adapter.key, label: adapter.displayName })))
        }).catch(() => undefined)
    }, [])

    const loadImportOwners = useCallback(async () => {
        setOwnersLoading(true)
        setOwnerLoadError('')
        try {
            const response = await fetch('/api/admin/agents?includePending=1', { cache: 'no-store' })
            const payload = await parseJsonResponse(response)
            if (!response.ok || !payload?.success || !Array.isArray(payload.items)) {
                throw new Error(payload?.message || 'Unable to load eligible property owners.')
            }

            const list: ImportOwnerOption[] = payload.items.flatMap((rawItem: unknown): ImportOwnerOption[] => {
                    if (!isRecord(rawItem) || !isRecord(rawItem.agent)) return []
                    const item = rawItem
                    const agent = rawItem.agent
                    if (typeof agent.id !== 'string' || typeof item.email !== 'string') return []
                    return [{
                        id: agent.id,
                        name: typeof item.name === 'string' && item.name.trim() ? item.name.trim() : 'Unnamed agent',
                        email: item.email,
                        company: typeof agent.company === 'string' ? agent.company : null,
                        approved: agent.approved === true,
                        verificationStatus: typeof agent.verificationStatus === 'string' ? agent.verificationStatus : 'PENDING',
                    }]
                })

            setImportOwners(list)
            setOwnerSelection((current) => list.some((agent) => agent.id === current) ? current : list[0]?.id || '')
        } catch (value) {
            setImportOwners([])
            setOwnerSelection('')
            setOwnerLoadError(value instanceof Error ? value.message : 'Unable to load eligible property owners.')
        } finally {
            setOwnersLoading(false)
        }
    }, [])

    useEffect(() => {
        void loadImportOwners()
    }, [loadImportOwners])

    useEffect(() => {
        if (entity !== 'ECOSYSTEM_PARTNER') return
        fetch('/api/admin/ecosystem-partners/categories', { cache: 'no-store' }).then((response) => response.json()).then((payload) => {
            const options = Array.isArray(payload.data) && payload.data.length ? payload.data.map((item: any) => ({ value: item.slug, label: item.title })) : fallbackEcosystemCategoryOptions
            setEcosystemCategoryOptions(options)
        }).catch(() => setEcosystemCategoryOptions(fallbackEcosystemCategoryOptions))
    }, [entity])

    const currentIndex = steps.findIndex((item) => item.id === step)
    const sourcePreview = useMemo(() => file ? `${(file.size / 1024).toFixed(1)} KB` : 'No source selected', [file])
    const selectedOwnerAgent = useMemo(() => importOwners.find((agent) => agent.id === ownerSelection) || null, [importOwners, ownerSelection])
    const resolveOwnerId = useCallback(() => {
        if (ownerMode === 'select') return ownerSelection
        if (!customOwnerName.trim()) return ''
        const matched = importOwners.find((agent) => {
            const values = [agent.name, agent.company, agent.email].filter(Boolean).map((value) => String(value).trim().toLowerCase())
            const input = customOwnerName.trim().toLowerCase()
            return values.some((value) => value === input || value.includes(input))
        })
        return matched?.id || ''
    }, [importOwners, customOwnerName, ownerMode, ownerSelection])
    const agentId = useMemo(() => resolveOwnerId(), [resolveOwnerId])
    const ownershipSummary = useMemo(() => {
        if (entity !== 'PROPERTY') return 'Adapter-managed'
        if (selectedOwnerAgent) return `${selectedOwnerAgent.approved ? 'Approved' : 'Pending approval'}: ${selectedOwnerAgent.name}`
        if (customOwnerName.trim()) return `Custom owner: ${customOwnerName.trim()}`
        return 'Needs eligible owner'
    }, [customOwnerName, entity, selectedOwnerAgent])
    const contractRows = useMemo(() => [
        ['Destination', entity === 'PROPERTY' ? 'Property catalog' : entity],
        ['Ownership', ownershipSummary],
        ['Mode', mode === 'STRICT' ? 'All issues block' : 'Valid records proceed'],
        ['Source', file?.name || 'Waiting for file'],
    ], [entity, file?.name, mode, ownershipSummary])
    const ownerOptions = useMemo(() => importOwners.map((agent) => ({
        value: agent.id,
        label: `${agent.name}${agent.company ? ` · ${agent.company}` : ''} · ${agent.approved ? 'Approved' : agent.verificationStatus.replaceAll('_', ' ')}`,
    })).concat({ value: '__other__', label: 'Other' }), [importOwners])

    const loadDemo = useCallback(() => {
        const demo = new File([DEMO_JSON], 'demo-properties.json', { type: 'application/json' })
        setFile(demo)
        setError('')
        setStep('upload')
    }, [])

    const selectSourceFile = (selectedFile?: File) => {
        if (!selectedFile) return
        const fileName = selectedFile.name.toLowerCase()
        const supported = fileName.endsWith('.csv') || fileName.endsWith('.xlsx') || fileName.endsWith('.json')
        if (!supported) {
            setError('Choose a CSV, XLSX, or JSON source file.')
            return
        }
        if (selectedFile.size > 10 * 1024 * 1024) {
            setError('Source files must be 10 MB or smaller.')
            return
        }
        setFile(selectedFile)
        setError('')
    }

    const uploadSource = async () => {
        if (!file) return setError('Choose a CSV, XLSX, or JSON source file first.')
        if (entity === 'PROPERTY') {
            if (ownerMode === 'other') {
                const customName = customOwnerName.trim()
                if (!customName) return setError('Type the owner name or choose a listed eligible agent.')
                const matched = importOwners.find((agent) => {
                    const values = [agent.name, agent.company, agent.email].filter(Boolean).map((value) => String(value).trim().toLowerCase())
                    const input = customName.toLowerCase()
                    return values.some((value) => value === input || value.includes(input))
                })
                if (!matched) return setError('No eligible agent matches that name. Select a listed agent instead.')
                setOwnerSelection(matched.id)
            } else if (!ownerSelection.trim()) {
                return setError('Choose an eligible agent for this property import.')
            }
        }
        setBusy(true); setError('')
        try {
            const form = new FormData()
            form.append('file', file)
            form.append('entity', entity)
            form.append('operation', operation)
            form.append('mode', mode)
            form.append('sourceProvider', 'ADMIN_IMPORT')
            if (entity === 'PROPERTY') form.append('propertyIntent', propertyIntent)
            if (category) form.append('category', category)
            const response = await fetch('/api/admin/bulk-import', { method: 'POST', body: form })
            const payload = await parseJsonResponse(response)
            if (!response.ok || !payload.success) throw new Error(payload.message || 'Upload failed.')
            setBatchId(payload.batchId)
            setDiscovery(payload.discovery)
            setStep('discovery')
            toast.success('Source uploaded and staged.')
        } catch (value: any) { setError(value.message || 'Upload failed.') }
        finally { setBusy(false) }
    }

    const analyze = async () => {
        const resolvedOwnerId = resolveOwnerId()
        if (entity === 'PROPERTY' && !resolvedOwnerId) {
            setError(ownerMode === 'other'
                ? 'No eligible agent matches the custom owner name. Select a listed agent instead.'
                : 'Choose an eligible agent before analyzing this property import.')
            return
        }
        setBusy(true); setError('')
        try {
            const analysisRequest = entity === 'PROPERTY' ? { ownerAgentId: resolvedOwnerId } : {}
            const response = await fetch(`/api/admin/bulk-import/${batchId}/analyze`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(analysisRequest),
            })
            const payload = await parseJsonResponse(response)
            if (!response.ok || !payload.success) throw new Error(payload.message || 'Analysis failed.')
            await loadBatch()
            setStep('review')
        } catch (value: any) { setError(value.message || 'Analysis failed.') }
        finally { setBusy(false) }
    }

    const loadBatch = async () => {
        const response = await fetch(`/api/admin/bulk-import/${batchId}`, { cache: 'no-store' })
        const payload = await parseJsonResponse(response)
        if (!response.ok || !payload.success) throw new Error(payload.message || 'Unable to load batch.')
        setBatch(payload.batch)
    }

    const commit = async () => {
        setBusy(true); setError('')
        try {
            const response = await fetch(`/api/admin/bulk-import/${batchId}/commit`, { method: 'POST', headers: { 'Idempotency-Key': `admin-${Date.now()}` } })
            const payload = await parseJsonResponse(response)
            if (!response.ok || !payload.success) throw new Error(payload.message || 'Commit failed.')
            setBatch(payload); setStep('result'); toast.success('Import committed.')
        } catch (value: any) { setError(value.message || 'Commit failed.') }
        finally { setBusy(false) }
    }

    const goBack = () => {
        if (step === 'upload') setStep('setup')
        if (step === 'discovery') setStep('upload')
        if (step === 'review') setStep('discovery')
    }

    return (
        <div className="min-h-full bg-[#080e1a] text-white">
            <Toaster position="top-right" toastOptions={{ style: { background: '#111a2a', color: '#fff', border: '1px solid rgba(255,255,255,.1)' } }} />
            <div className="mx-auto max-w-[1180px] px-6 py-8 lg:px-10">
                <header className="flex flex-col justify-between gap-5 border-b border-white/[0.07] pb-7 md:flex-row md:items-end">
                    <div>
                        <p className="mb-3 text-[10px] font-semibold uppercase tracking-[0.28em] text-amber-300/80">Operations / Data intake</p>
                        <h1 className="text-3xl font-semibold tracking-tight text-white">Import Center</h1>
                        <p className="mt-2 max-w-xl text-sm leading-6 text-white/45">Bring property data into the MillionFlats catalog with a visible, reviewable path from source file to live record.</p>
                    </div>
                    <div className="flex gap-2">
                        <Link href="/admin/bulk-import/history" className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 hover:bg-white/[0.06]">History</Link>
                        <Link href="/admin/bulk-import/templates" className="rounded-lg border border-white/10 px-3 py-2 text-xs text-white/60 hover:bg-white/[0.06]">Templates</Link>
                    </div>
                </header>

                <nav className="my-8 grid grid-cols-5 gap-2" aria-label="Import progress">
                    {steps.map((item, index) => {
                        const active = index === currentIndex
                        const done = index < currentIndex
                        return <div key={item.id} className={`relative border-t-2 pt-3 ${active ? 'border-amber-300' : done ? 'border-emerald-400/60' : 'border-white/10'}`}>
                            <span className={`text-[10px] font-semibold tracking-[0.2em] ${active ? 'text-amber-300' : done ? 'text-emerald-300' : 'text-white/25'}`}>{item.number}</span>
                            <p className={`mt-1 text-xs ${active ? 'text-white' : 'text-white/40'}`}>{item.label}</p>
                        </div>
                    })}
                </nav>

                {error && <div className="mb-6 flex items-center justify-between rounded-lg border border-red-400/20 bg-red-400/[0.08] px-4 py-3 text-sm text-red-200"><span>{error}</span><button type="button" onClick={() => setError('')} className="text-red-200/60">Dismiss</button></div>}

                <main className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
                    <section className="min-h-[470px] rounded-2xl border border-white/[0.08] bg-[#0d1625] p-6 shadow-2xl shadow-black/20 lg:p-8">
                        {step === 'setup' && <>
                            <div className="mb-8"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">Step 01</p><h2 className="mt-2 text-xl font-semibold">Configure this import</h2><p className="mt-2 text-sm text-white/45">Choose the destination and ownership policy before selecting a source.</p></div>
                            <div className="grid gap-5 md:grid-cols-2">
                                <GlobalDropdown label="Entity" value={entity} onChange={value => setEntity(value as string)} options={entityOptions} appearance="admin-dark" />
                                <GlobalDropdown label="Operation" value={operation} onChange={value => setOperation(value as string)} options={operationOptions} appearance="admin-dark" />
                                <GlobalDropdown label="Import mode" value={mode} onChange={value => setMode(value as string)} options={modeOptions} appearance="admin-dark" />
                                {entity === 'PROPERTY' && <GlobalDropdown label="Property section" value={propertyIntent} onChange={(value) => setPropertyIntent(value as 'SALE' | 'RENT')} options={propertyIntentOptions} appearance="admin-dark" />}
                                {entity === 'ECOSYSTEM_PARTNER' && <GlobalDropdown label="Partner category" value={category} onChange={value => setCategory(value as string)} options={ecosystemCategoryOptions} appearance="admin-dark" />}
                                {entity === 'PROPERTY' && (
                                    <div className="space-y-3">
                                        <GlobalDropdown
                                            label="Property owner"
                                            value={ownerMode === 'other' ? '__other__' : ownerSelection}
                                            onChange={(value) => {
                                                const nextValue = Array.isArray(value) ? value[0] : value
                                                if (nextValue === '__other__') {
                                                    setOwnerMode('other')
                                                    setOwnerSelection('')
                                                } else {
                                                    setOwnerMode('select')
                                                    setOwnerSelection(nextValue)
                                                }
                                            }}
                                            options={ownerOptions}
                                            appearance="admin-dark"
                                        />
                                        {ownersLoading && <p className="text-xs text-white/45">Loading eligible agents…</p>}
                                        {ownerLoadError && (
                                            <div role="alert" className="rounded-lg border border-red-400/20 bg-red-400/[0.06] p-3 text-xs text-red-200">
                                                <p>{ownerLoadError}</p>
                                                <button type="button" onClick={() => void loadImportOwners()} className="mt-2 font-semibold underline underline-offset-2">Retry loading agents</button>
                                            </div>
                                        )}
                                        {!ownersLoading && !ownerLoadError && importOwners.length === 0 && (
                                            <p className="text-xs leading-5 text-white/45">No active approved or review-pending agents are available. An eligible agent is required to stage a property import.</p>
                                        )}
                                        {ownerMode === 'other' && (
                                            <label className="block">
                                                <span className="label">Custom owner name</span>
                                                <input
                                                    value={customOwnerName}
                                                    onChange={(e) => setCustomOwnerName(e.target.value)}
                                                    className="field"
                                                    placeholder="Type the matching agent name"
                                                />
                                                <span className="mt-2 block text-[11px] leading-5 text-white/45">Use this only when the owner matches an existing listed agent record. If there is no match, choose one from the list instead.</span>
                                            </label>
                                        )}
                                    </div>
                                )}
                            </div>
                            <div className="mt-8 flex justify-end"><button type="button" onClick={() => { setError(''); setStep('upload') }} disabled={entity === 'PROPERTY' && (ownersLoading || Boolean(ownerLoadError) || importOwners.length === 0)} className="button-primary disabled:opacity-40">Continue to upload <span>→</span></button></div>
                        </>}

                        {step === 'upload' && <>
                            <div className="mb-8 flex items-start justify-between"><div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">Step 02</p><h2 className="mt-2 text-xl font-semibold">Upload source file</h2><p className="mt-2 text-sm text-white/45">CSV, XLSX, and JSON are parsed server-side. Nothing is committed at upload.</p></div><button type="button" onClick={loadDemo} className="button-quiet">Load demo</button></div>
                            <label
                                onDragEnter={(event) => { event.preventDefault(); setDragActive(true) }}
                                onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = 'copy'; setDragActive(true) }}
                                onDragLeave={(event) => { if (event.currentTarget === event.target) setDragActive(false) }}
                                onDrop={(event) => { event.preventDefault(); setDragActive(false); selectSourceFile(event.dataTransfer.files?.[0]) }}
                                className={`flex min-h-[230px] cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-6 text-center transition-colors ${dragActive ? 'border-amber-300 bg-amber-300/[0.12]' : 'border-amber-300/30 bg-amber-300/[0.035] hover:bg-amber-300/[0.06]'}`}
                            >
                                <span className="flex h-12 w-12 items-center justify-center rounded-full border border-amber-300/20 bg-amber-300/10 text-2xl text-amber-300">↑</span>
                                <span className="mt-4 text-sm font-medium text-white/80">{file ? file.name : 'Drop a source file here'}</span>
                                <span className="mt-2 text-xs text-white/35">{file ? sourcePreview : 'CSV, XLSX, or JSON · up to 10 MB'}</span>
                                <input type="file" accept=".csv,.xlsx,.json,text/csv,application/json,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" className="hidden" onChange={e => selectSourceFile(e.target.files?.[0])} />
                            </label>
                            <div className="mt-8 flex justify-between"><button type="button" onClick={goBack} className="button-quiet">Back</button><button type="button" onClick={() => void uploadSource()} disabled={busy || !file} className="button-primary disabled:opacity-40">{busy ? 'Staging…' : 'Stage source'} <span>→</span></button></div>
                        </>}

                        {step === 'discovery' && <>
                            <div className="mb-8"><p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">Step 03</p><h2 className="mt-2 text-xl font-semibold">Discovery complete</h2><p className="mt-2 text-sm text-white/45">Review what the parser found before canonical mapping begins.</p></div>
                            <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{[['Format', discovery?.format?.toUpperCase() || 'FILE'], ['Records', discovery?.recordCount ?? '—'], ['Fields', discovery?.fields?.length ?? '—'], ['Encoding', discovery?.encoding || 'UTF-8']].map(([label, value]) => <div key={label} className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-4"><p className="text-[10px] uppercase tracking-[0.15em] text-white/35">{label}</p><p className="mt-2 text-lg font-semibold text-white">{value}</p></div>)}</div>
                            <div className="mt-6 rounded-xl border border-white/[0.07] bg-[#101b2c] p-5"><p className="text-xs font-semibold text-white/70">Detected fields</p><div className="mt-4 flex flex-wrap gap-2">{(discovery?.fields || []).map((field: string) => <span key={field} className="rounded-md border border-white/10 px-2.5 py-1.5 font-mono text-[11px] text-white/55">{field}</span>)}</div></div>
                            <div className="mt-8 flex justify-between"><button type="button" onClick={goBack} className="button-quiet">Back</button><button type="button" onClick={() => void analyze()} disabled={busy} className="button-primary disabled:opacity-40">{busy ? 'Analyzing…' : 'Analyze & review'} <span>→</span></button></div>
                        </>}

                        {step === 'review' && <>
                            <div className="mb-8 flex items-start justify-between"><div><p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">Step 04</p><h2 className="mt-2 text-xl font-semibold">Review batch</h2><p className="mt-2 text-sm text-white/45">Confirm the staged records and resolve issues before commit.</p></div><span className={`rounded-full border px-3 py-1.5 text-[10px] font-semibold uppercase ${statusTone[batch?.status] || statusTone.READY_FOR_REVIEW}`}>{batch?.status?.replaceAll('_', ' ')}</span></div>
                            <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{[['Total', batch?.totalRecords], ['Ready', batch?.readyCount], ['Warnings', batch?.warningCount], ['Errors', batch?.errorCount], ['Mapping', batch?.mappingVersion]].map(([label, value]) => <div key={label} className="rounded-xl border border-white/[0.07] bg-white/[0.025] p-3"><p className="text-[10px] uppercase tracking-[0.12em] text-white/35">{label}</p><p className="mt-2 text-xl font-semibold">{value ?? '—'}</p></div>)}</div>
                            {entity === 'PROPERTY' && <div className="mt-6 rounded-xl border border-amber-300/15 bg-amber-300/[0.04] p-5 text-sm text-white/60"><span className="font-medium text-amber-200">Ownership locked:</span> {selectedOwnerAgent ? `records will be created under ${selectedOwnerAgent.name}${selectedOwnerAgent.company ? ` (${selectedOwnerAgent.company})` : ''}.` : 'records will be created under the selected approved owner.'}</div>}
                            <div className="mt-8 flex justify-between"><Link href={`/admin/bulk-import/${batchId}`} className="button-quiet">Open detailed review</Link><button type="button" onClick={() => void commit()} disabled={busy || batch?.status !== 'READY_TO_COMMIT'} className="button-primary disabled:opacity-40">{busy ? 'Committing…' : 'Commit ready records'} <span>→</span></button></div>
                        </>}

                        {step === 'result' && <>
                            <div className="flex min-h-[390px] flex-col items-center justify-center text-center"><div className="flex h-16 w-16 items-center justify-center rounded-full border border-emerald-300/25 bg-emerald-300/10 text-3xl text-emerald-300">✓</div><p className="mt-6 text-xs font-semibold uppercase tracking-[0.2em] text-emerald-300">Import complete</p><h2 className="mt-2 text-2xl font-semibold">Your records are processed</h2><p className="mt-3 max-w-md text-sm leading-6 text-white/45">The result is persisted and linked to the existing {entity.toLowerCase()} workflows.</p><div className="mt-8 flex gap-3"><Link href={entity === 'PROJECT' ? '/admin/projects' : entity === 'DEVELOPER' ? '/admin/developers' : '/admin/properties'} className="button-primary">View {entity.toLowerCase()}s</Link><Link href="/admin/bulk-import/history" className="button-quiet">View history</Link></div></div>
                        </>}
                    </section>

                    <aside className="space-y-4">
                        <div className="rounded-2xl border border-white/[0.08] bg-[#0d1625] p-5">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/35">Import contract</p>
                            <div className="mt-5 space-y-4">
                                {contractRows.map(([label, value]) => (
                                    <div key={label} className="flex items-start justify-between gap-4 border-b border-white/[0.06] pb-3 last:border-0 last:pb-0">
                                        <span className="text-xs text-white/35">{label}</span>
                                        <span className="text-right text-xs text-white/70">{value}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                        <div className="rounded-2xl border border-amber-300/15 bg-amber-300/[0.04] p-5"><p className="text-xs font-semibold text-amber-200">Safe by design</p><p className="mt-2 text-xs leading-5 text-white/45">Files are staged first. Canonical validation, ownership checks, and duplicate detection happen before a record is created.</p></div>
                    </aside>
                </main>
            </div>
            <style jsx global>{`.label{display:block;margin-bottom:.5rem;font-size:.75rem;font-weight:500;color:rgba(255,255,255,.55)}.field{width:100%;border:1px solid rgba(255,255,255,.1);border-radius:.65rem;background:#111c2d;padding:.7rem .8rem;font-size:.8rem;color:rgba(255,255,255,.8);outline:0}.field:focus{border-color:rgba(252,211,77,.55);box-shadow:0 0 0 3px rgba(252,211,77,.08)}.button-primary{display:inline-flex;align-items:center;gap:.7rem;border-radius:.65rem;background:#f6c945;padding:.72rem 1rem;font-size:.75rem;font-weight:700;color:#10151d;transition:background .2s}.button-primary:hover{background:#f8d66b}.button-quiet{display:inline-flex;align-items:center;border-radius:.65rem;border:1px solid rgba(255,255,255,.1);padding:.7rem .9rem;font-size:.75rem;color:rgba(255,255,255,.58);transition:background .2s}.button-quiet:hover{background:rgba(255,255,255,.06)}`}</style>
        </div>
    )
}
