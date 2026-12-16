import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Download, FilePenLine, MoreHorizontal, PencilLine, Save, Search, Trash2 } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import Modal from '../components/Modal'
import PageHeader from '../components/PageHeader'
import { downloadItrPdf } from '../lib/itrPdf'
import { toDateFilterValue } from '../lib/dateFilters'

const API_BASE_URL = 'https://api.madhuram.enterprises'

const ITR_FORMATS = [
  { id: 'lodha', title: 'Lodha', subtitle: 'Lodha ITR format', disabled: false },
  { id: 'hiranandani', title: 'Hiranandani', subtitle: 'ITR format coming soon', disabled: true },
  { id: 'rustomjee', title: 'Rustomjee', subtitle: 'Rustomjee ITR format', disabled: false },
]

const STATUS_VALUES = ['DRAFT', 'SUBMITTED', 'UNDER_INSPECTION', 'APPROVED', 'REJECTED', 'RESUBMITTED', 'CLOSED']

const INSPECTION_CODE_VALUES = ['CODE_1', 'CODE_2', 'CODE_3', 'CODE_4']

function formatDate(value) {
  if (!value) return '-'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return String(value)
  return parsed.toLocaleDateString('en-GB')
}

function getActorName(value) {
  if (!value) return '-'
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim() || '-'
  if (typeof value !== 'object') return String(value)
  const name = value.name || value.user_name || value.full_name || [value.first_name, value.last_name].filter(Boolean).join(' ') || value.username || value.email || value.id || value.user_id
  return name ? String(name) : '-'
}

function formatLocationParts(value) {
  if (!value) return []
  if (typeof value === 'string') return [value]
  if (typeof value !== 'object') return [String(value)]

  return [
    value?.tower_block_ref,
    value?.floor_level,
    value?.room_area_ref,
    value?.grid_reference,
    value?.tower,
    value?.block,
    value?.floor,
    value?.area,
    value?.location,
  ].filter(Boolean)
}

function formatLocation(value) {
  const parts = formatLocationParts(value)
  return parts.length ? parts.join(' | ') : '-'
}

function detectFormat(entry) {
  const rawFormat =
    entry?.format ||
    entry?.client_name ||
    entry?.client ||
    entry?.project_info?.client_employer ||
    entry?.template ||
    entry?.template_name ||
    'lodha'

  const normalized = String(rawFormat).toLowerCase()
  if (normalized.includes('rust')) return 'rustomjee'
  if (normalized.includes('hiran')) return 'hiranandani'
  return 'lodha'
}

function normalizeItr(entry, index) {
  const locationSource = entry?.location || entry?.site || entry?.area || entry?.project_info?.location || null
  const inspectionCode =
    entry?.part_b_lodha_pmc?.inspection_code ||
    entry?.inspection_code ||
    entry?.result_code ||
    entry?.approval_code ||
    '-'

  const status =
    entry?.status ||
    entry?.workflow_status ||
    entry?.itr_header?.workflow_status ||
    entry?.result_name ||
    'DRAFT'

  const comments =
    entry?.part_b_lodha_pmc?.comments ||
    entry?.pmc_comments ||
    entry?.comments ||
    ''

  const createdAt =
    entry?.inspection_datetime ||
    entry?.itr_header?.inspection_datetime ||
    entry?.inspection_date ||
    entry?.inspection_date_time ||
    entry?.created_at ||
    entry?.updated_at ||
    ''

  return {
    id: entry?.id || entry?.itr_id || `itr-${index + 1}`,
    itrNo: entry?.itr_no || entry?.itr_number || entry?.itr_ref_no || entry?.reference_no || `ITR-${entry?.id || entry?.itr_id || index + 1}`,
    projectName:
      entry?.project_name ||
      entry?.project_info?.project_name ||
      entry?.project?.project_name ||
      entry?.project?.name ||
      (typeof entry?.project === 'string' ? entry.project : '-') ||
      '-',
    location: formatLocation(locationSource),
    locationParts: formatLocationParts(locationSource),
    status,
    inspectionCode,
    code:
      entry?.material_code ||
      entry?.project_info?.material_code ||
      entry?.item_code ||
      entry?.project_code ||
      '-',
    createdAt,
    updatedAt: entry?.updated_at || '',
    createdBy: getActorName(entry?.created_by_name ?? entry?.created_by?.name ?? entry?.created_by ?? entry?.createdBy),
    updatedBy: getActorName(entry?.updated_by_name ?? entry?.updated_by?.name ?? entry?.updated_by ?? entry?.updatedBy),
    format: detectFormat(entry),
    pmcComments: comments,
    raw: entry,
  }
}

function StatusPill({ status }) {
  const normalized = String(status || 'DRAFT').toUpperCase()
  const lower = normalized.toLowerCase()
  const palette = lower.includes('approve')
    ? 'border-emerald-200 bg-emerald-100 text-emerald-800'
    : lower.includes('reject')
      ? 'border-rose-200 bg-rose-100 text-rose-700'
      : 'border-sky-200 bg-sky-100 text-sky-800'

  return <span className={`inline-flex items-center rounded-full border px-3 py-1 text-sm font-semibold ${palette}`}>{normalized}</span>
}

export default function ITR() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { projects, authToken } = useApp()
  const project = projects.find((entry) => String(entry.id) === String(id))
  const projectName = project?.name || 'Project'

  const [query, setQuery] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [showFormatModal, setShowFormatModal] = useState(false)
  const [itrs, setItrs] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [actionMessage, setActionMessage] = useState('')
  const [openMenu, setOpenMenu] = useState(null)
  const [menuPosition, setMenuPosition] = useState(null)
  const [statusDrafts, setStatusDrafts] = useState({})
  const [pendingDelete, setPendingDelete] = useState(null)
  const [actionLoadingId, setActionLoadingId] = useState('')
  const [deleteLoadingId, setDeleteLoadingId] = useState('')
  const menuRef = useRef(null)

  const loadItrs = async () => {
    if (!id) return

    setLoading(true)
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/itr/project/${id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (response.status === 404) {
        setItrs([])
        return
      }

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load ITRs (${response.status}).`)
      }

      const source = Array.isArray(data)
        ? data
        : data?.itrs || data?.itr || data?.data?.itrs || data?.data || data?.items || []

      const normalized = (Array.isArray(source) ? source : []).map(normalizeItr)
      setItrs(normalized)
      setStatusDrafts(
        normalized.reduce((acc, entry) => {
          acc[entry.id] = {
            status: entry.status || 'DRAFT',
            inspectionCode: entry.inspectionCode === '-' ? '' : entry.inspectionCode,
            pmcComments: entry.pmcComments || '',
          }
          return acc
        }, {})
      )
    } catch (nextError) {
      setError(nextError.message || 'Unable to load ITRs.')
      setItrs([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadItrs()
  }, [id, authToken])

  useEffect(() => {
    if (openMenu === null) return undefined

    const handlePointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setOpenMenu(null)
        setMenuPosition(null)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [openMenu])

  const filteredItems = useMemo(() => {
    const term = query.trim().toLowerCase()
    return itrs
      .filter((entry) => {
        const matchesQuery =
          !term ||
          [entry?.itrNo, entry?.projectName, entry?.location, entry?.status, entry?.inspectionCode, entry?.code]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(term))
        const matchesDate = !dateFilter || toDateFilterValue(entry.createdAt) === dateFilter
        return matchesQuery && matchesDate
      })
      .sort((a, b) => {
        const aDate = new Date(a.createdAt || a.updatedAt).getTime()
        const bDate = new Date(b.createdAt || b.updatedAt).getTime()
        return (Number.isNaN(bDate) ? 0 : bDate) - (Number.isNaN(aDate) ? 0 : aDate)
      })
  }, [query, itrs, dateFilter])

  const handleSelectFormat = (formatId, disabled) => {
    if (disabled) return
    setShowFormatModal(false)
    navigate(`/projects/${id}/itr/new?format=${formatId}`)
  }

  const toggleActionMenu = (index, event) => {
    if (openMenu === index) {
      setOpenMenu(null)
      setMenuPosition(null)
      return
    }

    const rect = event.currentTarget.getBoundingClientRect()
    const menuWidth = 200
    const menuHeight = 170
    const viewportPadding = 16
    const showAbove = rect.bottom + menuHeight > window.innerHeight - viewportPadding

    setOpenMenu(index)
    setMenuPosition({
      top: showAbove ? rect.top - menuHeight - 8 : rect.bottom + 8,
      left: Math.min(window.innerWidth - menuWidth - viewportPadding, Math.max(viewportPadding, rect.right - menuWidth + rect.width)),
    })
  }

  const closeActionMenu = () => {
    setOpenMenu(null)
    setMenuPosition(null)
  }

  const updateStatusDraft = (itrId, key, value) => {
    setStatusDrafts((current) => ({
      ...current,
      [itrId]: {
        ...(current[itrId] || {}),
        [key]: value,
      },
    }))
  }

  const handleSaveStatusUpdate = (itr) => {
    const draft = statusDrafts[itr.id]
    setItrs((current) =>
      current.map((entry) =>
        entry.id === itr.id
          ? {
              ...entry,
              status: draft?.status || entry.status,
              inspectionCode: draft?.inspectionCode || entry.inspectionCode,
              pmcComments: draft?.pmcComments ?? entry.pmcComments,
            }
          : entry
      )
    )
    setActionMessage(`Status preview updated for ${itr.itrNo}. Backend save is not connected yet.`)
  }

  const handleEditItr = (itr) => {
    if (!itr?.id) return
    closeActionMenu()
    navigate(`/projects/${id}/itr/new?format=${itr.format || 'lodha'}&itrId=${itr.id}&mode=edit`)
  }

  const handleDownloadItr = (itr) => {
    if (!itr?.id) return

    const run = async () => {
      setActionLoadingId(String(itr.id))
      setError('')
      setActionMessage('')

      try {
        const response = await fetch(`${API_BASE_URL}/api/itr/${itr.id}`, {
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })

        const text = await response.text()
        const data = text ? JSON.parse(text) : null

        if (!response.ok) {
          throw new Error(data?.message || data?.detail || `Failed to load ITR (${response.status}).`)
        }

        const detail = data?.itr || data?.data?.itr || data?.data || data
        await downloadItrPdf(detail, {
          itrId: itr.id,
          fileName: `ITR -${String(detail?.id || itr.id).trim()}.pdf`,
        })
      } catch (nextError) {
        setError(nextError.message || 'Unable to download ITR PDF.')
      } finally {
        setActionLoadingId('')
      }
    }

    closeActionMenu()
    run()
  }

  const openDeleteConfirm = (itr) => {
    setPendingDelete(itr)
    closeActionMenu()
  }

  const handleDeleteItr = async (itrId) => {
    if (!itrId) return

    setDeleteLoadingId(String(itrId))
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/itr/${itrId}`, {
        method: 'DELETE',
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to delete ITR (${response.status}).`)
      }

      setItrs((current) => current.filter((entry) => String(entry.id) !== String(itrId)))
      setStatusDrafts((current) => {
        const next = { ...current }
        delete next[itrId]
        return next
      })
      setActionMessage('ITR deleted successfully.')
      setPendingDelete(null)
    } catch (nextError) {
      setError(nextError.message || 'Unable to delete ITR.')
    } finally {
      setDeleteLoadingId('')
    }
  }

  return (
    <div className="mx-auto max-w-[1480px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: projectName, to: `/projects/${id}` },
          { label: 'Itr' },
        ]}
        title="Installation Test Reports (ITR)"
        description="View, edit, and manage work inspection requests."
        actions={
          <button type="button" onClick={() => setShowFormatModal(true)} className="btn-primary">
            <FilePenLine size={15} />
            Create ITR
          </button>
        }
      />

      <section className="card mt-6 overflow-hidden">
        <div className="border-b border-canvas-200 p-7">
          <h2 className="text-[20px] font-bold text-ink-950">Recent ITRs</h2>
        </div>

        <div className="p-7">
          <div className="flex flex-col gap-3 md:flex-row">
            <div className="relative w-full">
              <Search size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                className="input h-12 pl-11 text-[14px]"
                placeholder="Search by ITR no, project, location, status, or code"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <input type="date" className="input h-12 text-[14px] md:w-[220px]" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} />
          </div>

          {error ? <div className="mt-5 rounded-[16px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div> : null}
          {actionMessage ? <div className="mt-5 rounded-[16px] border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-800">{actionMessage}</div> : null}

          <div className="mt-5 overflow-hidden rounded-[18px] border border-canvas-200">
            <div className="overflow-auto">
              <table className="min-w-[1540px] border-collapse">
                <thead>
                  <tr className="bg-canvas-50">
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">ITR No</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Date</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Created By</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Project</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Location</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Status</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Updated</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Updated By</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Inspection Code</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Status Update</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={11} className="px-5 py-12 text-center text-[15px] text-ink-500">
                        Loading ITRs...
                      </td>
                    </tr>
                  ) : filteredItems.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="px-5 py-12 text-center text-[15px] text-ink-500">
                        No ITRs yet.
                      </td>
                    </tr>
                  ) : (
                    filteredItems.map((entry, index) => {
                      const draft = statusDrafts[entry.id] || {}

                      return (
                        <tr key={entry.id}>
                          <td className="border-b border-canvas-200 px-5 py-4 text-[14px] font-semibold text-ink-950">{entry.itrNo}</td>
                          <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{formatDate(entry.createdAt)}</td>
                          <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{entry.createdBy}</td>
                          <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{entry.projectName}</td>
                          <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{entry.location}</td>
                          <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">
                            <StatusPill status={entry.status} />
                          </td>
                          <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{formatDate(entry.updatedAt)}</td>
                          <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{entry.updatedBy}</td>
                          <td className="border-b border-canvas-200 px-5 py-4 text-[14px] font-medium text-ink-900">{entry.inspectionCode}</td>
                          <td className="border-b border-canvas-200 px-5 py-4">
                            <div className="flex min-w-[520px] items-center gap-3">
                              <select
                                className="input h-12 min-w-[180px] text-[14px]"
                                value={draft.status || ''}
                                onChange={(event) => updateStatusDraft(entry.id, 'status', event.target.value)}
                              >
                                {STATUS_VALUES.map((statusOption) => (
                                  <option key={statusOption} value={statusOption}>
                                    {statusOption}
                                  </option>
                                ))}
                              </select>

                              <select
                                className="input h-12 min-w-[170px] text-[14px]"
                                value={draft.inspectionCode || ''}
                                onChange={(event) => updateStatusDraft(entry.id, 'inspectionCode', event.target.value)}
                              >
                                <option value="">Select code</option>
                                {INSPECTION_CODE_VALUES.map((codeOption) => (
                                  <option key={codeOption} value={codeOption}>
                                    {codeOption}
                                  </option>
                                ))}
                              </select>

                              <input
                                className="input h-12 min-w-[220px] text-[14px]"
                                placeholder="PMC comments"
                                value={draft.pmcComments || ''}
                                onChange={(event) => updateStatusDraft(entry.id, 'pmcComments', event.target.value)}
                              />

                              <button
                                type="button"
                                onClick={() => handleSaveStatusUpdate(entry)}
                                className="inline-flex h-12 items-center gap-2 rounded-[14px] bg-brand-500 px-4 text-[14px] font-semibold text-white shadow-[0_10px_24px_rgba(59,130,246,0.16)] transition hover:bg-brand-600"
                              >
                                <Save size={15} />
                                Save
                              </button>
                            </div>
                          </td>
                          <td className="border-b border-canvas-200 px-5 py-4">
                            <button
                              type="button"
                              onClick={(event) => toggleActionMenu(index, event)}
                              className="inline-flex h-11 w-11 items-center justify-center rounded-[14px] border border-canvas-200 bg-white text-ink-700 shadow-[0_4px_16px_rgba(15,23,42,0.06)] transition hover:border-brand-300 hover:text-brand-600"
                            >
                              <MoreHorizontal size={18} />
                            </button>
                          </td>
                        </tr>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </section>

      {openMenu !== null && menuPosition ? (
        <div
          ref={menuRef}
          className="fixed z-50 w-[200px] overflow-hidden rounded-[18px] border border-canvas-200 bg-white shadow-[0_22px_60px_rgba(15,23,42,0.18)]"
          style={{ top: menuPosition.top, left: menuPosition.left }}
        >
          <button
            type="button"
            onClick={() => handleEditItr(filteredItems[openMenu])}
            className="flex w-full items-center gap-3 px-4 py-3 text-left text-[14px] font-medium text-ink-800 transition hover:bg-canvas-50"
          >
            <PencilLine size={16} />
            Edit
          </button>
          <button
            type="button"
            onClick={() => handleDownloadItr(filteredItems[openMenu])}
            disabled={actionLoadingId === String(filteredItems[openMenu]?.id)}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-3 text-left text-[14px] font-medium text-ink-800 transition hover:bg-canvas-50 disabled:cursor-wait disabled:opacity-70"
          >
            <Download size={16} />
            {actionLoadingId === String(filteredItems[openMenu]?.id) ? 'Preparing...' : 'Download'}
          </button>
          <button
            type="button"
            onClick={() => openDeleteConfirm(filteredItems[openMenu])}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-3 text-left text-[14px] font-medium text-rose-600 transition hover:bg-rose-50"
          >
            <Trash2 size={16} />
            Delete
          </button>
        </div>
      ) : null}

      <Modal
        open={showFormatModal}
        onClose={() => setShowFormatModal(false)}
        title="Select ITR Format"
        description="Choose the client format before creating the ITR."
        width="max-w-3xl"
      >
        <div className="grid gap-4 md:grid-cols-3">
          {ITR_FORMATS.map((format) => (
            <button
              key={format.id}
              type="button"
              onClick={() => handleSelectFormat(format.id, format.disabled)}
              disabled={format.disabled}
              className={`rounded-[18px] border px-5 py-6 text-left transition ${
                format.disabled
                  ? 'cursor-not-allowed border-canvas-200 bg-canvas-50 text-ink-400 opacity-70'
                  : 'border-canvas-200 bg-white hover:border-brand-400 hover:shadow-[0_10px_24px_rgba(59,130,246,0.12)]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-[18px] font-bold text-ink-950">{format.title}</h3>
                  <p className="mt-3 text-[14px] text-ink-500">{format.subtitle}</p>
                </div>
                {format.disabled ? (
                  <span className="rounded-full border border-canvas-200 bg-white px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-400">
                    Disabled
                  </span>
                ) : null}
              </div>
            </button>
          ))}
        </div>
      </Modal>

      <Modal
        open={Boolean(pendingDelete)}
        onClose={() => (deleteLoadingId ? null : setPendingDelete(null))}
        title="Delete ITR"
        description="This will remove the selected ITR from the project."
        width="max-w-md"
        headerActions={
          <>
            <button type="button" onClick={() => setPendingDelete(null)} className="btn-secondary" disabled={Boolean(deleteLoadingId)}>
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleDeleteItr(pendingDelete?.id)}
              className="inline-flex h-11 items-center justify-center rounded-[14px] bg-rose-600 px-4 text-[14px] font-semibold text-white transition hover:bg-rose-700 disabled:cursor-wait disabled:opacity-70"
              disabled={deleteLoadingId === String(pendingDelete?.id)}
            >
              {deleteLoadingId === String(pendingDelete?.id) ? 'Deleting...' : 'Confirm'}
            </button>
          </>
        }
      >
        <p className="text-sm text-ink-600">
          {pendingDelete?.itrNo ? `Are you sure you want to delete ${pendingDelete.itrNo}?` : 'Are you sure you want to delete this ITR?'}
        </p>
      </Modal>
    </div>
  )
}
