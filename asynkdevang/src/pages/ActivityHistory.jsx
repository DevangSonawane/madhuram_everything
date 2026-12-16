import React, { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { History, RefreshCw, Search } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import { fetchActivityHistory, formatAuditDateTime } from '../lib/activityHistory'

const ENTITY_TYPES = [
  { value: '', label: 'All entity types' },
  { value: 'vendor', label: 'Vendor' },
  { value: 'po', label: 'PO' },
  { value: 'sample', label: 'Sample' },
  { value: 'mir', label: 'MIR' },
  { value: 'itr', label: 'ITR' },
  { value: 'project', label: 'Project' },
  { value: 'user', label: 'User' },
]

const ACTION_OPTIONS = [
  { value: '', label: 'All actions' },
  { value: 'created', label: 'Created' },
  { value: 'updated', label: 'Updated' },
  { value: 'deleted', label: 'Deleted' },
]

function normalizeHistoryRow(entry, index) {
  return {
    id: entry?.id || `${entry?.action || 'history'}-${index + 1}`,
    action: entry?.action || '-',
    performedByName: entry?.performed_by_name || '-',
    createdAt: entry?.created_at || '',
    raw: entry,
  }
}

export default function ActivityHistory() {
  const { id } = useParams()
  const { authToken, userId, projects, activeProject } = useApp()
  const initialProjectId = id || activeProject?.id || ''

  const [filters, setFilters] = useState({
    userId: userId || '',
    projectId: initialProjectId,
    entityType: '',
    entityId: '',
    action: '',
    limit: 20,
    offset: 0,
  })
  const [historyRows, setHistoryRows] = useState([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    setFilters((current) => ({
      ...current,
      userId: current.userId || userId || '',
      projectId: id || current.projectId || activeProject?.id || '',
    }))
  }, [activeProject?.id, id, userId])

  const currentProject = useMemo(
    () => projects.find((project) => String(project.id) === String(filters.projectId)) || null,
    [filters.projectId, projects]
  )

  const loadHistory = async (nextFilters = filters) => {
    setLoading(true)
    setError('')

    try {
      const result = await fetchActivityHistory({
        authToken,
        userId: nextFilters.userId,
        projectId: nextFilters.projectId,
        entityType: nextFilters.entityType,
        entityId: nextFilters.entityId,
        action: nextFilters.action,
        limit: nextFilters.limit,
        offset: nextFilters.offset,
      })

      setHistoryRows(result.history.map(normalizeHistoryRow))
      setTotal(result.total)
    } catch (nextError) {
      setError(nextError.message || 'Unable to load activity history.')
      setHistoryRows([])
      setTotal(0)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadHistory()
  }, [])

  const handleChange = (key, value) => {
    setFilters((current) => ({
      ...current,
      [key]: value,
      ...(key !== 'offset' ? { offset: 0 } : {}),
    }))
  }

  const handleSearch = () => {
    loadHistory(filters)
  }

  const handlePageChange = (direction) => {
    const nextOffset = direction === 'next'
      ? filters.offset + Number(filters.limit || 20)
      : Math.max(0, filters.offset - Number(filters.limit || 20))

    const nextFilters = {
      ...filters,
      offset: nextOffset,
    }

    setFilters(nextFilters)
    loadHistory(nextFilters)
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        crumbs={[
          ...(id
            ? [
                { label: 'Dashboard', to: `/projects/${id}` },
                { label: currentProject?.name || 'Project', to: `/projects/${id}` },
              ]
            : [{ label: 'Projects', to: '/projects' }]),
          { label: 'Activity History' },
        ]}
        title="Activity History"
        description="Search created, updated, and deleted records through the generic dashboard activity API."
        actions={
          <button type="button" onClick={() => loadHistory(filters)} className="btn-secondary" disabled={loading}>
            <RefreshCw size={15} />
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        }
      />

      <section className="card overflow-hidden">
        <div className="border-b border-canvas-200 p-6">
          <h2 className="text-[20px] font-bold text-ink-950">Filters</h2>
          <p className="mt-1 text-[14px] text-ink-500">Use the API query parameters directly to inspect activity across records.</p>
        </div>

        <div className="grid gap-4 p-6 md:grid-cols-2 xl:grid-cols-4">
          <label className="space-y-2">
            <span className="text-sm font-medium text-ink-700">User ID</span>
            <input className="input" value={filters.userId} onChange={(event) => handleChange('userId', event.target.value)} placeholder="User id" />
          </label>
          <label className="space-y-2">
            <span className="text-sm font-medium text-ink-700">Project ID</span>
            <input className="input" value={filters.projectId} onChange={(event) => handleChange('projectId', event.target.value)} placeholder="Project id" />
          </label>
          <label className="space-y-2">
            <span className="text-sm font-medium text-ink-700">Entity Type</span>
            <select className="input" value={filters.entityType} onChange={(event) => handleChange('entityType', event.target.value)}>
              {ENTITY_TYPES.map((option) => (
                <option key={option.value || 'all'} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-2">
            <span className="text-sm font-medium text-ink-700">Entity ID</span>
            <input className="input" value={filters.entityId} onChange={(event) => handleChange('entityId', event.target.value)} placeholder="Record id" />
          </label>
          <label className="space-y-2">
            <span className="text-sm font-medium text-ink-700">Action</span>
            <select className="input" value={filters.action} onChange={(event) => handleChange('action', event.target.value)}>
              {ACTION_OPTIONS.map((option) => (
                <option key={option.value || 'all'} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label className="space-y-2">
            <span className="text-sm font-medium text-ink-700">Limit</span>
            <input
              type="number"
              min="1"
              className="input"
              value={filters.limit}
              onChange={(event) => handleChange('limit', Math.max(1, Number(event.target.value) || 20))}
            />
          </label>
          <label className="space-y-2">
            <span className="text-sm font-medium text-ink-700">Offset</span>
            <input
              type="number"
              min="0"
              className="input"
              value={filters.offset}
              onChange={(event) => handleChange('offset', Math.max(0, Number(event.target.value) || 0))}
            />
          </label>
          <div className="flex items-end">
            <button type="button" onClick={handleSearch} className="btn-primary w-full" disabled={loading}>
              <Search size={15} />
              {loading ? 'Loading...' : 'Load History'}
            </button>
          </div>
        </div>
      </section>

      <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Total Records</p>
          <p className="mt-2 text-3xl font-bold text-ink-950">{total}</p>
        </div>
        <div className="card p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Showing</p>
          <p className="mt-2 text-3xl font-bold text-ink-950">{historyRows.length}</p>
        </div>
        <div className="card p-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">Current Offset</p>
          <p className="mt-2 text-3xl font-bold text-ink-950">{filters.offset}</p>
        </div>
      </div>

      <section className="card mt-6 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between border-b border-canvas-200 p-6">
          <div>
            <h2 className="text-[20px] font-bold text-ink-950">History Results</h2>
            <p className="mt-1 text-[14px] text-ink-500">Activity rows returned from `GET /api/dashboard/activity`.</p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-full border border-canvas-200 bg-canvas-50 px-4 py-2 text-sm font-semibold text-ink-700">
            <History size={15} />
            {historyRows.length} rows
          </div>
        </div>

        {error ? <div className="border-b border-canvas-200 bg-rose-50 px-6 py-3 text-sm text-rose-700">{error}</div> : null}

        <div className="overflow-auto">
          <table className="min-w-full border-collapse">
            <thead>
              <tr className="bg-canvas-50">
                <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Action</th>
                <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Performed By</th>
                <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Created At</th>
                <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Entity Type</th>
                <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Entity ID</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-[15px] text-ink-500">
                    Loading history...
                  </td>
                </tr>
              ) : historyRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-5 py-10 text-center text-[15px] text-ink-500">
                    No history records found for the current filters.
                  </td>
                </tr>
              ) : (
                historyRows.map((row) => (
                  <tr key={row.id}>
                    <td className="border-b border-canvas-200 px-5 py-4 text-[14px] font-semibold capitalize text-ink-950">{row.action}</td>
                    <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{row.performedByName}</td>
                    <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{formatAuditDateTime(row.createdAt)}</td>
                    <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{row.raw?.entity_type || filters.entityType || '-'}</td>
                    <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{row.raw?.entity_id || filters.entityId || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between border-t border-canvas-200 px-6 py-4">
          <p className="text-sm text-ink-500">
            Showing {historyRows.length ? filters.offset + 1 : 0} to {filters.offset + historyRows.length} of {total}
          </p>
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => handlePageChange('prev')} className="btn-secondary" disabled={loading || filters.offset === 0}>
              Previous
            </button>
            <button
              type="button"
              onClick={() => handlePageChange('next')}
              className="btn-secondary"
              disabled={loading || filters.offset + historyRows.length >= total}
            >
              Next
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}
