import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, Copy, Download, Eye, MoreHorizontal, PencilLine, Plus, Search, Trash2 } from 'lucide-react'
import { useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import Modal from '../components/Modal'
import PageHeader from '../components/PageHeader'
import RecordHistoryPanel from '../components/RecordHistoryPanel'
import { downloadMirPdf } from '../lib/mirPdf'
import { toDateFilterValue } from '../lib/dateFilters'

const API_BASE_URL = 'https://api.madhuram.enterprises'

const MIR_FORMATS = [
  { id: 'lodha', title: 'Lodha', subtitle: 'Lodha MIR format' },
  { id: 'hiranandani', title: 'Hiranandani', subtitle: 'Hiranandani MIR format' },
  { id: 'rustomjee', title: 'Rustomjee', subtitle: 'Rustomjee MIR format' },
]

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

function normalizeMir(entry, index) {
  const items = Array.isArray(entry?.items)
    ? entry.items
    : Array.isArray(entry?.mir_items)
      ? entry.mir_items
      : []

  const rawFormat =
    entry?.format ||
    entry?.client_name ||
    entry?.client ||
    entry?.template ||
    entry?.template_name ||
    'lodha'

  const format =
    String(rawFormat).toLowerCase().includes('hiran')
      ? 'hiranandani'
      : String(rawFormat).toLowerCase().includes('rust')
        ? 'rustomjee'
        : 'lodha'

  return {
    id: entry?.id || entry?.mir_id || `mir-${index + 1}`,
    mirNo:
      entry?.mir_reference_no ||
      entry?.mir_refrence_no ||
      entry?.mir_no ||
      entry?.reference_no ||
      `MIR-${entry?.id || entry?.mir_id || index + 1}`,
    projectName: entry?.project_name || entry?.project || '-',
    material:
      entry?.material_code ||
      entry?.material_to_inspect ||
      items[0]?.description ||
      items[0]?.name ||
      '-',
    inspectionDate:
      entry?.inspection_date_time ||
      entry?.inspection_date ||
      entry?.client_submission_date ||
      entry?.created_at ||
      '',
    status: entry?.status || entry?.result_name || entry?.approval_code || 'Draft',
    updatedAt: entry?.updated_at || '',
    createdBy: getActorName(entry?.created_by_name ?? entry?.created_by?.name ?? entry?.created_by ?? entry?.createdBy),
    updatedBy: getActorName(entry?.updated_by_name ?? entry?.updated_by?.name ?? entry?.updated_by ?? entry?.updatedBy),
    format,
    itemCount: items.length,
    raw: entry,
  }
}

function StatusPill({ status }) {
  const normalized = String(status || 'Draft')
  const lower = normalized.toLowerCase()
  const approved = lower.includes('approve') || lower.includes('accepted') || lower.includes('clear')

  return (
    <span
      className={`inline-flex items-center rounded-full border px-3 py-1 text-sm font-semibold ${
        approved ? 'border-emerald-200 bg-emerald-100 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-700'
      }`}
    >
      {normalized}
    </span>
  )
}

export default function MIR() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { projects, authToken } = useApp()
  const project = projects.find((entry) => String(entry.id) === String(id))
  const projectName = project?.name || 'Project'

  const [query, setQuery] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [showFormatModal, setShowFormatModal] = useState(false)
  const [mirs, setMirs] = useState([])
  const [openMenu, setOpenMenu] = useState(null)
  const [menuPosition, setMenuPosition] = useState(null)
  const [selectedMir, setSelectedMir] = useState(null)
  const [mirPendingDelete, setMirPendingDelete] = useState(null)
  const [deleteLoadingId, setDeleteLoadingId] = useState('')
  const [actionLoadingId, setActionLoadingId] = useState('')
  const menuRef = useRef(null)

  const loadMirs = async () => {
    if (!id) return

    setLoading(true)
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/mir/project/${id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (response.status === 404) {
        setMirs([])
        return
      }

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load MIRs (${response.status}).`)
      }

      const source = Array.isArray(data)
        ? data
        : data?.mirs || data?.mir || data?.data?.mirs || data?.data || data?.items || []

      setMirs((Array.isArray(source) ? source : []).map(normalizeMir))
    } catch (nextError) {
      setError(nextError.message || 'Unable to load MIR records.')
      setMirs([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadMirs()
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

  const filteredList = useMemo(() => {
    const term = query.trim().toLowerCase()
    return mirs
      .filter((entry) => {
        const matchesQuery =
          !term ||
          [entry?.mirNo, entry?.projectName, entry?.material, entry?.status, entry?.format]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(term))
        const matchesDate = !dateFilter || toDateFilterValue(entry.inspectionDate) === dateFilter
        return matchesQuery && matchesDate
      })
      .sort((a, b) => {
        const aDate = new Date(a.inspectionDate || a.updatedAt).getTime()
        const bDate = new Date(b.inspectionDate || b.updatedAt).getTime()
        return (Number.isNaN(bDate) ? 0 : bDate) - (Number.isNaN(aDate) ? 0 : aDate)
      })
  }, [query, mirs, dateFilter])

  const handleSelectFormat = (formatId) => {
    setShowFormatModal(false)
    navigate(`/projects/${id}/mir/new?format=${formatId}`)
  }

  const toggleActionMenu = (index, event) => {
    if (openMenu === index) {
      setOpenMenu(null)
      setMenuPosition(null)
      return
    }

    const rect = event.currentTarget.getBoundingClientRect()
    const menuWidth = 220
    const menuHeight = 214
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

  const handleViewMir = (mir) => {
    setSelectedMir(mir)
    closeActionMenu()
  }

  const handleEditMir = (mir) => {
    if (!mir?.id) return
    closeActionMenu()
    navigate(`/projects/${id}/mir/new?format=${mir.format || 'lodha'}&mirId=${mir.id}&mode=edit`)
  }

  const handleDuplicateMir = (mir) => {
    if (!mir?.id) return
    closeActionMenu()
    navigate(`/projects/${id}/mir/new?format=${mir.format || 'lodha'}&mirId=${mir.id}&mode=duplicate`)
  }

  const handleDownloadMir = async (mir) => {
    if (!mir?.id) return

    setActionLoadingId(String(mir.id))
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/mir/${mir.id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load MIR (${response.status}).`)
      }

      const detail = data?.mir || data?.data?.mir || data?.data || data
      await downloadMirPdf(detail, {
        fileName: `MIR-${String(
          detail?.mir_refrence_no || detail?.mir_reference_no || detail?.mir_no || mir.id,
        ).trim()}.pdf`,
      })
    } catch (nextError) {
      setError(nextError.message || 'Unable to download MIR PDF.')
    } finally {
      setActionLoadingId('')
      closeActionMenu()
    }
  }

  const openDeleteConfirm = (mir) => {
    setMirPendingDelete(mir)
    closeActionMenu()
  }

  const handleDeleteMir = async (mirId) => {
    if (!mirId) return

    setDeleteLoadingId(String(mirId))
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/mir/${mirId}`, {
        method: 'DELETE',
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to delete MIR (${response.status}).`)
      }

      setMirPendingDelete(null)
      await loadMirs()
    } catch (nextError) {
      setError(nextError.message || 'Unable to delete MIR.')
    } finally {
      setDeleteLoadingId('')
    }
  }

  return (
    <div className="mx-auto max-w-[1320px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: projectName, to: `/projects/${id}` },
          { label: 'Mir' },
        ]}
        title="Create MIR"
        description="Create and manage material inspection reports."
        actions={
          <button type="button" onClick={() => setShowFormatModal(true)} className="btn-primary">
            <Plus size={15} />
            Create MIR
          </button>
        }
      />

      <section className="card border border-amber-200 bg-amber-50/40 p-6">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle size={18} className="mt-1 text-amber-500" />
            <div>
              <h2 className="text-[18px] font-bold text-ink-950">MIR Pending Notification</h2>
              <p className="mt-1 text-[14px] text-ink-500">These delivery challans are still waiting for an MIR.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                <span className="rounded-full border border-canvas-200 bg-white px-3 py-1 text-[13px] font-medium text-ink-500">
                  Pending challans load in Create MIR
                </span>
              </div>
            </div>
          </div>
          <div className="inline-flex items-center rounded-full bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-800">
            Create flow only
          </div>
        </div>
      </section>

      <section className="card mt-7 overflow-hidden">
        <div className="border-b border-canvas-200 p-6">
          <h2 className="text-[20px] font-bold text-ink-950">MIR List</h2>
          <p className="mt-1 text-[14px] text-ink-500">All MIR entries for the selected scope.</p>
        </div>

        <div className="border-b border-canvas-200 px-6 py-5">
          <div className="flex flex-col gap-3 md:flex-row">
            <div className="relative w-full">
              <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                className="input h-11 pl-10 text-[14px]"
                placeholder="Search by MIR no, project, material, contractor..."
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </div>
            <input type="date" className="input h-11 text-[14px] md:w-[220px]" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} />
          </div>
        </div>

        {error ? <div className="border-b border-canvas-200 bg-rose-50 px-6 py-3 text-sm text-rose-700">{error}</div> : null}

        <div className="p-6 pt-5">
          <div className="overflow-hidden rounded-[18px] border border-canvas-200">
            <div className="overflow-auto">
              <table className="min-w-full border-collapse">
                <thead>
                  <tr className="bg-canvas-50">
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">MIR No</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Project</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Material</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Inspection Date</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Created By</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Status</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Updated</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Updated By</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-right text-[13px] font-semibold text-ink-500">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={9} className="px-5 py-6 text-[15px] text-ink-500">
                        Loading MIR records...
                      </td>
                    </tr>
                  ) : filteredList.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="px-5 py-12 text-center text-[15px] text-ink-500">
                        {dateFilter || query ? 'No MIR records match the current filters.' : 'No MIR records found.'}
                      </td>
                    </tr>
                  ) : (
                    filteredList.map((entry) => (
                      <tr key={entry.id}>
                        <td className="border-b border-canvas-200 px-5 py-4 text-[14px] font-semibold text-ink-950">{entry.mirNo}</td>
                        <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{entry.projectName}</td>
                        <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{entry.material}</td>
                        <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{formatDate(entry.inspectionDate)}</td>
                        <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{entry.createdBy}</td>
                        <td className="border-b border-canvas-200 px-5 py-4">
                          <StatusPill status={entry.status} />
                        </td>
                        <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{formatDate(entry.updatedAt)}</td>
                        <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{entry.updatedBy}</td>
                        <td className="border-b border-canvas-200 px-5 py-4 text-right">
                          <button
                            type="button"
                            onClick={(event) => toggleActionMenu(filteredList.findIndex((item) => item.id === entry.id), event)}
                            className="inline-flex h-11 w-11 items-center justify-center rounded-[14px] border border-canvas-200 bg-white text-ink-700 shadow-[0_6px_16px_rgba(15,23,42,0.06)] transition hover:border-brand-200 hover:text-brand-700"
                          >
                            <MoreHorizontal size={18} />
                          </button>
                        </td>
                      </tr>
                    ))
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
          className="fixed z-50 min-w-[220px] overflow-hidden rounded-[18px] border border-canvas-200 bg-white shadow-[0_20px_45px_rgba(15,23,42,0.16)]"
          style={{ top: menuPosition.top, left: menuPosition.left }}
        >
          <button
            type="button"
            onClick={() => handleViewMir(filteredList[openMenu])}
            className="flex w-full items-center gap-3 px-5 py-3 text-left text-[15px] font-medium text-ink-800 transition hover:bg-canvas-50"
          >
            <Eye size={18} />
            View
          </button>
          <button
            type="button"
            onClick={() => handleEditMir(filteredList[openMenu])}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-5 py-3 text-left text-[15px] font-medium text-ink-800 transition hover:bg-canvas-50"
          >
            <PencilLine size={18} />
            Edit
          </button>
          <button
            type="button"
            onClick={() => handleDuplicateMir(filteredList[openMenu])}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-5 py-3 text-left text-[15px] font-medium text-ink-800 transition hover:bg-canvas-50"
          >
            <Copy size={18} />
            Duplicate
          </button>
          <button
            type="button"
            onClick={() => handleDownloadMir(filteredList[openMenu])}
            disabled={actionLoadingId === String(filteredList[openMenu]?.id)}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-5 py-3 text-left text-[15px] font-medium text-ink-800 transition hover:bg-canvas-50 disabled:opacity-60"
          >
            <Download size={18} />
            {actionLoadingId === String(filteredList[openMenu]?.id) ? 'Downloading PDF...' : 'Download PDF'}
          </button>
          <button
            type="button"
            onClick={() => openDeleteConfirm(filteredList[openMenu])}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-5 py-3 text-left text-[15px] font-medium text-rose-600 transition hover:bg-rose-50"
          >
            <Trash2 size={18} />
            Delete
          </button>
        </div>
      ) : null}

      <Modal
        open={Boolean(selectedMir)}
        onClose={() => setSelectedMir(null)}
        title={selectedMir?.mirNo || 'MIR'}
        description="MIR details from the current project record."
        width="max-w-4xl"
      >
        {selectedMir ? (
          <div className="space-y-6">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">MIR No</p>
                <p className="mt-2 text-[16px] font-semibold text-ink-950">{selectedMir.mirNo || '-'}</p>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Project</p>
                <p className="mt-2 text-[16px] font-semibold text-ink-950">{selectedMir.projectName || '-'}</p>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Material</p>
                <p className="mt-2 text-[16px] font-semibold text-ink-950">{selectedMir.material || '-'}</p>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Inspection Date</p>
                <p className="mt-2 text-[16px] font-semibold text-ink-950">{formatDate(selectedMir.inspectionDate)}</p>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Created By</p>
                <p className="mt-2 text-[16px] font-semibold text-ink-950">{selectedMir.createdBy}</p>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Updated By</p>
                <p className="mt-2 text-[16px] font-semibold text-ink-950">{selectedMir.updatedBy}</p>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Format</p>
                <p className="mt-2 text-[16px] font-semibold capitalize text-ink-950">{selectedMir.format || '-'}</p>
              </div>
              <div className="rounded-[16px] border border-canvas-200 bg-canvas-50 px-4 py-3">
                <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-400">Status</p>
                <div className="mt-2">
                  <StatusPill status={selectedMir.status} />
                </div>
              </div>
            </div>

            <div className="rounded-[18px] border border-canvas-200">
              <div className="border-b border-canvas-200 px-5 py-4">
                <h3 className="text-[16px] font-bold text-ink-950">Items ({selectedMir.itemCount || 0})</h3>
              </div>
              <div className="overflow-auto">
                <table className="min-w-full border-collapse">
                  <thead>
                    <tr className="bg-canvas-50">
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Item No</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Description</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Specification</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Brand Name</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Qty</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">UOM</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(Array.isArray(selectedMir.raw?.items) ? selectedMir.raw.items : Array.isArray(selectedMir.raw?.mir_items) ? selectedMir.raw.mir_items : []).length ? (
                      (Array.isArray(selectedMir.raw?.items) ? selectedMir.raw.items : selectedMir.raw.mir_items).map((item, index) => (
                        <tr key={`${selectedMir.id}-${index}`}>
                          <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-900">{item?.item_no || item?.item_code || '-'}</td>
                          <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{item?.description || item?.name || '-'}</td>
                          <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{item?.specification || item?.specifications || item?.spec || '-'}</td>
                          <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{item?.brand_name || item?.make || item?.brand || '-'}</td>
                          <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{item?.qty ?? '-'}</td>
                          <td className="border-b border-canvas-200 px-5 py-4 text-[14px] text-ink-800">{item?.uom || item?.unit || '-'}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={6} className="px-5 py-6 text-[14px] text-ink-500">
                          No MIR items found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            <RecordHistoryPanel
              authToken={authToken}
              section="mir"
              entityType="mir"
              recordId={selectedMir.id}
              source={selectedMir.raw}
            />
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(mirPendingDelete)}
        onClose={() => {
          if (!deleteLoadingId) setMirPendingDelete(null)
        }}
        title="Delete MIR"
        description="This action will permanently remove the MIR from this project."
        width="max-w-md"
      >
        <div className="space-y-5">
          <p className="text-sm text-ink-600">
            Delete MIR <span className="font-semibold text-ink-950">{mirPendingDelete?.mirNo}</span>?
          </p>
          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => setMirPendingDelete(null)}
              className="btn-secondary px-5 py-2"
              disabled={Boolean(deleteLoadingId)}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleDeleteMir(mirPendingDelete?.id)}
              className="rounded-xl bg-rose-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={deleteLoadingId === String(mirPendingDelete?.id)}
            >
              {deleteLoadingId === String(mirPendingDelete?.id) ? 'Deleting…' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal open={showFormatModal} onClose={() => setShowFormatModal(false)} title="Select MIR Format" description="Choose the client format before creating the MIR." width="max-w-3xl">
        <div className="grid gap-4 md:grid-cols-3">
          {MIR_FORMATS.map((format) => (
            <button
              key={format.id}
              type="button"
              onClick={() => handleSelectFormat(format.id)}
              className="rounded-[18px] border border-canvas-200 bg-white px-5 py-6 text-left transition hover:border-brand-400 hover:shadow-[0_10px_24px_rgba(59,130,246,0.12)]"
            >
              <h3 className="text-[18px] font-bold text-ink-950">{format.title}</h3>
              <p className="mt-3 text-[14px] text-ink-500">{format.subtitle}</p>
            </button>
          ))}
        </div>
      </Modal>
    </div>
  )
}
