import React, { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Activity, BarChart3, RefreshCw, ShoppingBag, Truck } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'

const API_BASE_URL = 'https://api.madhuram.enterprises'
const STAT_CONFIG = [
  { key: 'vendors', aliases: ['vendors', 'vendor'], label: 'Vendors', icon: ShoppingBag },
  { key: 'purchase_orders', aliases: ['purchase_orders', 'purchase_order', 'purchaseorders', 'po', 'pos'], label: 'Purchase Orders', icon: BarChart3 },
  { key: 'samples', aliases: ['samples', 'sample'], label: 'Samples', icon: Activity },
  { key: 'mirs', aliases: ['mirs', 'mir'], label: 'MIRs', icon: Truck },
  { key: 'itrs', aliases: ['itrs', 'itr'], label: 'ITRs', icon: Activity },
]
const PREFERRED_VALUE_KEYS = ['value', 'total', 'count', 'last_30_days', 'last30days', 'last_30_day', 'last30day']

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function getStatsSource(response) {
  if (!response) return {}
  if (isPlainObject(response.data)) return response.data
  if (isPlainObject(response.stats)) return response.stats
  return response
}

function normalizeKey(value) {
  return String(value).replace(/[\s_]/g, '').toLowerCase()
}

function resolveStatValue(entry) {
  if (typeof entry === 'number' || typeof entry === 'string' || typeof entry === 'boolean') return entry
  if (!isPlainObject(entry)) return 0

  for (const key of PREFERRED_VALUE_KEYS) {
    if (key in entry) {
      const value = entry[key]
      if (typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean') return value
    }
  }

  const nestedNumeric = Object.values(entry).find((value) => typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean')
  return nestedNumeric ?? 0
}

function normalizeStatEntries(source) {
  const normalizedSource = Object.entries(source).reduce((acc, [key, value]) => {
    acc[normalizeKey(key)] = value
    return acc
  }, {})

  return STAT_CONFIG.map((config) => {
    const matchedKey = config.aliases.find((alias) => normalizeKey(alias) in normalizedSource)
    const rawValue = matchedKey ? normalizedSource[normalizeKey(matchedKey)] : undefined
    return {
      key: config.key,
      label: config.label,
      icon: config.icon,
      value: resolveStatValue(rawValue),
    }
  })
}

function startCase(value) {
  return String(value)
    .replace(/_/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (match) => match.toUpperCase())
}

function flattenStats(value, prefix = '') {
  if (!isPlainObject(value)) return []

  return Object.entries(value).flatMap(([key, entry]) => {
    const label = prefix ? `${prefix} ${startCase(key)}` : startCase(key)

    if (typeof entry === 'number' || typeof entry === 'string' || typeof entry === 'boolean') {
      return [{ key: `${prefix}.${key}`, label, value: entry }]
    }

    if (isPlainObject(entry)) {
      if ('value' in entry && (typeof entry.value === 'number' || typeof entry.value === 'string')) {
        return [{ key: `${prefix}.${key}`, label, value: entry.value }]
      }
      return flattenStats(entry, label)
    }

    if (Array.isArray(entry)) return [{ key: `${prefix}.${key}`, label, value: entry.length }]
    return []
  })
}

function formatValue(value) {
  if (typeof value === 'number') return new Intl.NumberFormat('en-IN').format(value)
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  if (value === null || value === undefined || value === '') return '—'
  return String(value)
}

function formatCompactValue(value) {
  if (typeof value !== 'number') return formatValue(value)
  return new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(value)
}

async function fetchDashboardStats({ projectId, token }) {
  const query = new URLSearchParams({ project_id: String(projectId) })
  const response = await fetch(`${API_BASE_URL}/api/dashboard/stats?${query.toString()}`, {
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  })

  const text = await response.text()
  const data = text ? JSON.parse(text) : null
  if (!response.ok) throw new Error(data?.message || data?.detail || `Request failed with status ${response.status}`)
  return data
}

export default function Dashboard() {
  const { id } = useParams()
  const { projects, authToken } = useApp()
  const project = projects.find((p) => String(p.id) === String(id))
  const name = project?.name || 'Project'

  const [statsResponse, setStatsResponse] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const loadStats = async () => {
    if (!id) return
    setLoading(true)
    setError('')
    try {
      const response = await fetchDashboardStats({ projectId: id, token: authToken })
      setStatsResponse(response)
    } catch (nextError) {
      setError(nextError.message || 'Unable to load dashboard stats.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadStats()
  }, [id, authToken])

  const statsSource = useMemo(() => getStatsSource(statsResponse), [statsResponse])
  const statEntries = useMemo(() => normalizeStatEntries(statsSource), [statsSource])
  const payloadEntries = useMemo(() => flattenStats(statsSource).filter((entry) => entry.value !== '' && entry.value !== null && entry.value !== undefined), [statsSource])
  const numericStats = useMemo(() => statEntries.map((entry) => ({ ...entry, numericValue: Number(entry.value) || 0 })), [statEntries])
  const totalTracked = numericStats.reduce((sum, entry) => sum + entry.numericValue, 0)
  const topMetric = [...numericStats].sort((a, b) => b.numericValue - a.numericValue)[0] || null
  const activeModules = numericStats.filter((entry) => entry.numericValue > 0).length

  return (
    <div className="mx-auto max-w-[1440px]">
      <PageHeader
        crumbs={[{ label: 'Dashboard', to: `/projects/${id}` }, { label: name }]}
        title="Dashboard"
        description={`Operational overview for ${name}.`}
        actions={
          <button onClick={loadStats} className="btn-secondary" disabled={loading}>
            <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        }
      />

      {error ? (
        <div className="card mb-5 border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">{error}</div>
      ) : null}

      {loading ? (
        <div className="card mb-5 p-6 text-sm text-ink-500">Loading dashboard stats...</div>
      ) : null}

      {!loading ? (
        <div className="space-y-5">
          <section className="card min-w-0 p-4 sm:p-6">
            <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
              <div>
                <h2 className="text-[24px] font-bold text-ink-950">Project Overview</h2>
                <p className="mt-1 text-[14px] text-ink-500">Simple summary of the current project activity.</p>
              </div>
              <div className="grid grid-cols-2 gap-3 md:shrink-0">
                <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                  <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Tracked Total</p>
                  <p className="num mt-2 break-words text-[24px] font-bold text-ink-950">{formatCompactValue(totalTracked)}</p>
                </div>
                <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                  <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Active Modules</p>
                  <p className="num mt-2 break-words text-[24px] font-bold text-ink-950">{formatValue(activeModules)}</p>
                </div>
              </div>
            </div>
            {topMetric ? (
              <div className="mt-4 rounded-[18px] border border-brand-100 bg-brand-50 px-4 py-3 text-[14px] text-brand-800">
                Highest activity currently in <span className="font-semibold">{topMetric.label}</span> with <span className="font-semibold">{formatValue(topMetric.value)}</span>.
              </div>
            ) : null}
          </section>

          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
            {statEntries.map((entry) => {
              const Icon = entry.icon
              return (
                <div key={entry.key} className="card min-w-0 p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 break-words">
                      <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-ink-400">{entry.label}</p>
                      <p className="num mt-3 break-words text-[28px] sm:text-[32px] font-bold text-ink-950">{formatValue(entry.value)}</p>
                    </div>
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] bg-brand-50 text-brand-600">
                      <Icon size={18} />
                    </div>
                  </div>
                  <p className="mt-3 text-[13px] text-ink-500">
                    {entry.numericValue > 0 ? `Current ${entry.label.toLowerCase()} count in this project.` : `No ${entry.label.toLowerCase()} recorded yet.`}
                  </p>
                </div>
              )
            })}
          </section>

          <section className="card min-w-0 p-4 sm:p-6">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[16px] bg-brand-50 text-brand-600">
                <BarChart3 size={18} />
              </div>
              <div>
                <h3 className="text-[20px] font-bold text-ink-950">Detailed Payload</h3>
                <p className="mt-1 text-[14px] text-ink-500">Every stat returned by the current dashboard API.</p>
              </div>
            </div>
            {payloadEntries.length ? (
              <div className="mt-6 overflow-hidden rounded-[18px] border border-canvas-200">
                <div className="overflow-auto">
                  <table className="min-w-full border-collapse">
                    <thead>
                      <tr className="bg-canvas-50">
                        <th className="border-b border-canvas-200 px-4 py-3 text-left text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Metric</th>
                        <th className="border-b border-canvas-200 px-4 py-3 text-right text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-500">Value</th>
                      </tr>
                    </thead>
                    <tbody>
                      {payloadEntries.map((entry) => (
                        <tr key={entry.key}>
                          <td className="border-b border-canvas-200 px-4 py-3 text-[14px] text-ink-700">{entry.label}</td>
                          <td className="num border-b border-canvas-200 px-4 py-3 text-right text-[14px] font-semibold text-ink-950">{formatValue(entry.value)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : (
              <div className="mt-8 py-8 text-center text-sm text-ink-500">No stats were returned for this project.</div>
            )}
          </section>
        </div>
      ) : null}
    </div>
  )
}
