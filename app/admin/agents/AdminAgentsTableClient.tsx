'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import Link from 'next/link'
import GlobalPermanentDeleteDialog from '@/components/admin/GlobalPermanentDeleteDialog'

type AgentRow = {
  userId: string
  agentId: string
  name: string
  email: string
  phone: string
  verified: boolean
  role: string
  status: string
  createdAt: string
  company: string
  license: string
  whatsapp: string
  approved: boolean
  isArchived: boolean
  profileStatus: string
  profileCompletion: number
  verificationStatus: string
  riskScore: number
  totalDocs: number
  approvedDocs: number
  completionPercentage: number
  subscriptionPlan: string
  subscriptionStatus: string
  subscriptionEndDate: string | null
  subscriptionDaysRemaining: number | null
  referralSource: string | null
  referralDetails: string | null
}

function safeString(v: unknown) {
  return typeof v === 'string' ? v : ''
}

function getRiskBadge(score: number) {
  if (score >= 70) return { label: 'HIGH', cls: 'border-red-500/30 bg-red-500/10 text-red-300' }
  if (score >= 30) return { label: 'MEDIUM', cls: 'border-amber-500/30 bg-amber-500/10 text-amber-300' }
  return { label: 'LOW', cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300' }
}

function getStatusBadge(status: string) {
  const s = status.toUpperCase()
  switch (s) {
    case 'APPROVED':
      return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
    case 'REJECTED':
      return 'border-red-500/30 bg-red-500/10 text-red-300'
    case 'UNDER_REVIEW':
      return 'border-blue-500/30 bg-blue-500/10 text-blue-300'
    case 'SUBMITTED':
      return 'border-amber-500/30 bg-amber-500/10 text-amber-300'
    case 'FLAGGED':
      return 'border-orange-500/30 bg-orange-500/10 text-orange-300'
    default:
      return 'border-white/10 bg-black/20 text-white/70'
  }
}

function handleTableScrollKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
  const { currentTarget, key } = event
  const scrollDistance = key === 'ArrowLeft'
    ? -40
    : key === 'ArrowRight'
      ? 40
      : key === 'PageUp'
        ? -currentTarget.clientWidth * 0.8
        : key === 'PageDown'
          ? currentTarget.clientWidth * 0.8
          : 0

  if (!scrollDistance) return

  const nextScrollLeft = Math.max(
    0,
    Math.min(currentTarget.scrollLeft + scrollDistance, currentTarget.scrollWidth - currentTarget.clientWidth)
  )

  if (nextScrollLeft === currentTarget.scrollLeft) return

  event.preventDefault()
  currentTarget.scrollTo({ left: nextScrollLeft, behavior: 'auto' })
}

async function requestAction(url: string, method: 'POST' | 'DELETE', body?: unknown) {
  const res = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = (await res.json().catch(() => null)) as any
  if (!res.ok || !json?.success) {
    throw new Error(safeString(json?.message) || 'Request failed')
  }
  return json
}

export default function AdminAgentsTableClient({
  items,
  currentRole,
}: {
  items: AgentRow[]
  currentRole: unknown
}) {
  const router = useRouter()
  const [busyId, setBusyId] = useState('')
  const [error, setError] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<AgentRow | null>(null)
  const [deleteError, setDeleteError] = useState('')

  const role = safeString(currentRole).toUpperCase()
  const isSuperadmin = role === 'SUPERADMIN'

  const doAction = async (id: string, fn: () => Promise<void>) => {
    if (busyId) return
    setBusyId(id)
    setError('')
    try {
      await fn()
      router.refresh()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Action failed')
    } finally {
      setBusyId('')
    }
  }

  const runAgentAction = (it: AgentRow, action: 'archive' | 'restore' | 'delete') => {
    if (!it.agentId) return

    if (action === 'archive') {
      if (!window.confirm('Archive this agent? Sign-in and public visibility will be disabled.')) return
      void doAction(it.agentId, async () => {
        await requestAction(`/api/admin/agents/${it.agentId}/archive`, 'POST')
      })
      return
    }

    if (action === 'restore') {
      if (!window.confirm('Restore this agent and only the listings archived by this operation?')) return
      void doAction(it.agentId, async () => {
        await requestAction(`/api/admin/agents/${it.agentId}/restore`, 'POST')
      })
      return
    }

    setDeleteError('')
    setDeleteTarget(it)
  }

  return (
    <div className="w-full min-w-0">
      {error ? <p className="mb-4 text-sm font-semibold text-red-300">{error}</p> : null}
      <GlobalPermanentDeleteDialog
        open={Boolean(deleteTarget)}
        title="Permanently delete agent?"
        description="This action cannot be undone. Deletion is blocked when the agent has protected records."
        details={deleteTarget ? (
          <div className="rounded-xl border border-red-400/15 bg-red-400/[0.04] px-4 py-3 text-sm text-white/75">
            <p className="font-semibold text-white">{deleteTarget.name}</p>
            <p className="mt-1 break-all text-xs text-white/45">{deleteTarget.email}</p>
          </div>
        ) : null}
        error={deleteError}
        loading={Boolean(deleteTarget && busyId === deleteTarget.agentId)}
        onCancel={() => { setDeleteTarget(null); setDeleteError('') }}
        onConfirm={() => {
          if (!deleteTarget || busyId) return
          const target = deleteTarget
          void (async () => {
            setBusyId(target.agentId)
            setDeleteError('')
            try {
              await requestAction(`/api/admin/agents/${target.agentId}`, 'DELETE', {
                confirmation: 'PERMANENTLY_DELETE_AGENT',
              })
              setDeleteTarget(null)
              router.refresh()
            } catch (e) {
              setDeleteError(e instanceof Error ? e.message : 'Permanent deletion failed.')
            } finally {
              setBusyId('')
            }
          })()
        }}
      />

      {/* Mobile cards */}
      <div className="min-w-0 space-y-3 lg:hidden">
        {items.map((it) => {
          const isBusy = busyId === it.agentId
          const vs = it.verificationStatus.toUpperCase() || 'PENDING'
          const risk = getRiskBadge(it.riskScore)

          return (
            <div key={it.agentId || it.userId} className="min-w-0 rounded-2xl border border-white/10 bg-[#0f1a2e] p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="break-words font-semibold text-white [overflow-wrap:anywhere]">{it.name}</div>
                  <div className="break-all text-xs text-white/70">{it.email}</div>
                  {it.phone && <div className="mt-1 text-xs text-white/45">{it.phone}</div>}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-2">
                  <span className={`rounded-full border px-3 py-1 text-center text-[10px] font-bold uppercase ${getStatusBadge(vs)}`}>
                    {vs.replace('_', ' ')}
                  </span>
                  <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${risk.cls}`}>
                    {risk.label}
                  </span>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-3 text-xs text-white/80">
                <div className="min-w-0">
                  <div className="text-white/50">Company</div>
                  <div className="break-words font-semibold text-white/90 [overflow-wrap:anywhere]">{it.company || '—'}</div>
                </div>
                <div>
                  <div className="text-white/50">Documents</div>
                  <div className="font-semibold text-white/90">{it.approvedDocs}/{it.totalDocs}</div>
                </div>
                <div>
                  <div className="text-white/50">Progress</div>
                  <div className="font-semibold text-white/90">{it.completionPercentage}%</div>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-3 rounded-xl border border-white/[0.06] bg-black/10 p-3 text-xs">
                <div>
                  <div className="text-white/45">Risk score</div>
                  <div className={`mt-1 font-semibold ${it.riskScore >= 70 ? 'text-red-300' : it.riskScore >= 30 ? 'text-amber-300' : 'text-emerald-300'}`}>
                    {risk.label} · {it.riskScore}
                  </div>
                </div>
                <div>
                  <div className="text-white/45">Subscription</div>
                  <div className="mt-1 font-semibold text-white/85">{it.subscriptionPlan || 'No plan'}</div>
                  <div className="mt-0.5 text-white/50">{it.subscriptionStatus || 'No subscription'}</div>
                </div>
                <div>
                  <div className="text-white/45">Days remaining</div>
                  <div className="mt-1 font-semibold text-white/85">
                    {it.subscriptionDaysRemaining === null ? '—' : it.subscriptionDaysRemaining === 0 ? 'Expired' : it.subscriptionDaysRemaining}
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="text-white/45">Submitted</div>
                  <div className="mt-1 break-words font-medium text-white/80 [overflow-wrap:anywhere]">{it.createdAt || '—'}</div>
                </div>
                <div>
                  <div className="text-white/45">Referral</div>
                  <div className="mt-1 break-words font-medium text-white/80">{it.referralDetails || it.referralSource || '—'}</div>
                </div>
              </div>

              {/* Progress bar */}
              <div className="mt-3 h-1.5 w-full rounded-full bg-white/[0.06] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-amber-400 to-amber-500 transition-all duration-500"
                  style={{ width: `${Math.min(100, it.completionPercentage)}%` }}
                />
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                {it.agentId && (
                  <Link
                    href={`/admin/agents/${it.agentId}`}
                    className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-400/90 to-amber-500/90 px-4 text-xs font-bold text-[#0b1220] shadow-md shadow-amber-500/20 transition-all duration-200 hover:shadow-lg hover:from-amber-300 hover:to-amber-400 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                    </svg>
                    Review
                  </Link>
                )}
                {it.agentId && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => runAgentAction(it, it.isArchived ? 'restore' : 'archive')}
                    className="inline-flex h-9 items-center rounded-lg border border-white/10 px-3 text-xs font-semibold text-white/80 hover:bg-white/[0.05] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {it.isArchived ? 'Restore' : 'Archive'}
                  </button>
                )}
                {it.agentId && isSuperadmin && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => runAgentAction(it, 'delete')}
                    className="inline-flex h-9 items-center rounded-lg border border-red-400/20 px-3 text-xs font-semibold text-red-300 hover:bg-red-400/[0.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Permanently delete
                  </button>
                )}
              </div>
            </div>
          )
        })}
        {items.length === 0 ? <div className="py-10 text-center text-white/60">No agents found.</div> : null}
      </div>

      {/* Desktop table */}
      <p id="agent-table-scroll-help" className="mb-2 hidden text-xs text-white/45 lg:block">
        Scroll horizontally when needed to reach all columns and actions. Focus the table region and use the arrow or Page keys to scroll.
      </p>
      <div
        role="region"
        aria-label="Agent verification table"
        aria-describedby="agent-table-scroll-help"
        tabIndex={0}
        onKeyDown={handleTableScrollKeyDown}
        className="hidden w-full min-w-0 overscroll-x-contain overflow-x-auto rounded-xl border border-white/[0.07] scrollbar-thin focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 lg:block"
      >
        <table className="w-full min-w-[1585px] table-fixed text-sm">
          <colgroup>
            <col className="w-[240px]" />
            <col className="w-[140px]" />
            <col className="w-[130px]" />
            <col className="w-[90px]" />
            <col className="w-[120px]" />
            <col className="w-[85px]" />
            <col className="w-[150px]" />
            <col className="w-[90px]" />
            <col className="w-[130px]" />
            <col className="w-[90px]" />
            <col className="w-[160px]" />
            <col className="w-[160px]" />
          </colgroup>
          <thead>
            <tr className="text-left text-[11px] font-bold uppercase tracking-wider text-white/40 border-b border-white/[0.08]">
              <th scope="col" className="sticky left-0 z-30 border-r border-white/[0.08] bg-[#080e1a] px-4 py-3">Agent</th>
              <th scope="col" className="px-4 py-3">Company</th>
              <th scope="col" className="px-4 py-3">Referred By</th>
              <th scope="col" className="px-4 py-3">Documents</th>
              <th scope="col" className="px-4 py-3">Progress</th>
              <th scope="col" className="px-4 py-3">Risk</th>
              <th scope="col" className="px-4 py-3">Verification</th>
              <th scope="col" className="px-4 py-3">Plan</th>
              <th scope="col" className="px-4 py-3">Subscription</th>
              <th scope="col" className="px-4 py-3">Days Left</th>
              <th scope="col" className="px-4 py-3">Submitted</th>
              <th scope="col" className="sticky right-0 z-30 border-l border-white/[0.08] bg-[#080e1a] px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody>
            {items.map((it) => {
              const vs = it.verificationStatus.toUpperCase() || 'PENDING'
              const risk = getRiskBadge(it.riskScore)

              return (
                <tr key={it.agentId || it.userId} className="group border-b border-white/[0.04] transition-colors hover:bg-white/[0.025]">
                  <td className="sticky left-0 z-20 border-r border-white/[0.06] bg-[#0f1a2e] px-4 py-4 align-top group-hover:bg-[#122037]">
                    <div className="break-words font-semibold text-white [overflow-wrap:anywhere]">{it.name}</div>
                    <div className="mt-0.5 break-all text-xs leading-5 text-white/60">{it.email}</div>
                  </td>
                  <td className="px-4 py-4 align-top text-white/80 [overflow-wrap:anywhere]">{it.company || '—'}</td>
                  <td className="px-4 py-4 align-top">
                    {it.referralDetails ? (
                      <div className="flex flex-col gap-1">
                        <span className="inline-flex w-fit max-w-full items-center break-words rounded-lg border border-purple-400/20 bg-purple-500/10 px-2 py-1 text-[10px] font-semibold text-purple-300 [overflow-wrap:anywhere]">
                          {it.referralDetails}
                        </span>
                        {it.referralSource && <span className="break-words text-xs text-white/40 [overflow-wrap:anywhere]">via {it.referralSource}</span>}
                      </div>
                    ) : (
                      <span className="text-xs text-white/40">—</span>
                    )}
                  </td>
                  <td className="px-4 py-4 align-top">
                    <div className="flex items-center gap-2 whitespace-nowrap">
                      <span className="text-white/90 font-semibold">{it.approvedDocs}</span>
                      <span className="text-white/30">/</span>
                      <span className="text-white/60">{it.totalDocs}</span>
                      <span className="text-[10px] text-white/40">docs</span>
                    </div>
                  </td>
                  <td className="px-4 py-4 align-top">
                    <div className="flex items-center gap-2 whitespace-nowrap">
                      <div className="h-1.5 w-20 rounded-full bg-white/[0.06] overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-amber-400 to-amber-500 transition-all duration-500"
                          style={{ width: `${Math.min(100, it.completionPercentage)}%` }}
                        />
                      </div>
                      <span className="text-xs text-white/60 font-medium">{it.completionPercentage}%</span>
                    </div>
                  </td>
                  <td className="px-4 py-4 align-top">
                    <span className={`inline-flex rounded-full border px-2.5 py-0.5 text-[10px] font-bold ${risk.cls}`}>
                      {risk.label}
                    </span>
                  </td>
                  <td className="px-4 py-4 align-top">
                    <span className={`inline-flex max-w-full whitespace-normal rounded-full border px-3 py-1 text-center text-[10px] font-bold uppercase ${getStatusBadge(vs)}`}>
                      {vs.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="px-4 py-4 align-top">
                    {it.subscriptionPlan ? (
                      <span className="inline-flex max-w-full items-center break-words rounded-lg border border-white/[0.08] bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-white/80 [overflow-wrap:anywhere]">
                        {it.subscriptionPlan}
                      </span>
                    ) : (
                      <span className="text-xs text-white/40">—</span>
                    )}
                  </td>
                  <td className="px-4 py-4 align-top">
                    {it.subscriptionStatus ? (
                      <span
                        className={`inline-flex max-w-full items-center break-words rounded-lg border px-2.5 py-1 text-[10px] font-semibold [overflow-wrap:anywhere] ${
                          it.subscriptionStatus === 'ACTIVE' || it.subscriptionStatus === 'TRIAL'
                            ? 'bg-emerald-500/10 border-emerald-400/20 text-emerald-400'
                            : it.subscriptionStatus === 'EXPIRED'
                            ? 'bg-red-500/10 border-red-400/20 text-red-400'
                            : 'bg-gray-500/10 border-gray-400/20 text-gray-400'
                        }`}
                      >
                        {it.subscriptionStatus}
                      </span>
                    ) : (
                      <span className="text-xs text-white/40">—</span>
                    )}
                  </td>
                  <td className="px-4 py-4 align-top">
                    {it.subscriptionDaysRemaining !== null ? (
                      <span
                        className={`whitespace-nowrap text-xs font-semibold ${
                          it.subscriptionDaysRemaining === 0
                            ? 'text-red-400'
                            : it.subscriptionDaysRemaining <= 7
                            ? 'text-amber-400'
                            : 'text-emerald-400'
                        }`}
                      >
                        {it.subscriptionDaysRemaining}
                      </span>
                    ) : (
                      <span className="text-xs text-white/40">—</span>
                    )}
                  </td>
                  <td className="px-4 py-4 align-top text-xs text-white/50 [overflow-wrap:anywhere]">{it.createdAt || '—'}</td>
                  <td className="sticky right-0 z-20 border-l border-white/[0.06] bg-[#0f1a2e] px-3 py-4 align-top group-hover:bg-[#122037]">
                    <div className="flex min-w-[136px] flex-col items-stretch gap-2">
                      {it.agentId && (
                        <Link
                          href={`/admin/agents/${it.agentId}`}
                          className="inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg bg-gradient-to-r from-amber-400/90 to-amber-500/90 px-2 text-center text-[11px] font-bold leading-tight text-[#0b1220] shadow-sm shadow-amber-500/20 transition-all duration-200 hover:from-amber-300 hover:to-amber-400 hover:shadow-md focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400"
                        >
                          <svg className="h-3 w-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M15 12a3 3 0 11-6 0 3 3 0 016 0z" />
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z" />
                          </svg>
                          Review
                        </Link>
                      )}
                      {it.agentId && (
                        <button
                          type="button"
                          disabled={busyId === it.agentId}
                          onClick={() => runAgentAction(it, it.isArchived ? 'restore' : 'archive')}
                          className="min-h-8 rounded-lg border border-white/10 px-2 text-[11px] font-semibold text-white/80 hover:bg-white/[0.05] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-400 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {it.isArchived ? 'Restore' : 'Archive'}
                        </button>
                      )}
                      {it.agentId && isSuperadmin && (
                        <button
                          type="button"
                          disabled={busyId === it.agentId}
                          onClick={() => runAgentAction(it, 'delete')}
                          className="min-h-8 rounded-lg border border-red-400/20 px-2 text-[11px] font-semibold leading-tight text-red-300 hover:bg-red-400/[0.08] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-400 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Permanently delete
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              )
            })}

            {items.length === 0 ? (
              <tr>
                <td colSpan={12} className="py-16 text-center">
                  <div className="text-white/30">
                    <svg className="mx-auto h-12 w-12 mb-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                    </svg>
                    <p className="text-sm font-medium">No agents in this queue</p>
                  </div>
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>
    </div>
  )
}
