import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Plus, MoreHorizontal, Eye, Layers, Link2, Paperclip, Download, Copy, Trash2, FileSpreadsheet, Upload } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import EmptyState from '../components/EmptyState'
import Modal from '../components/Modal'
import { downloadInstallationPdf } from '../lib/installationPdf'
import { toDateFilterValue } from '../lib/dateFilters'
import { INSTALLATION_EXCEL_ACCEPT, isSupportedInstallationExcel, setPendingInstallationExcel } from '../lib/installationExcel'

const API_BASE_URL = 'https://api.madhuram.enterprises'

function asLocationText(value) {
  if (!value) return ''
  if (typeof value === 'string') return value
  if (typeof value !== 'object') return String(value)

  return [value?.coordinates, value?.wing, value?.block, value?.floor, value?.flat_no].filter(Boolean).join(', ')
}

export default function InstallationManagement() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { projects, authToken } = useApp()
  const project = projects.find((p) => p.id === id)
  const name = project?.name || 'Project'
  const [installations, setInstallations] = useState([])
  const [openMenu, setOpenMenu] = useState(null)
  const [menuPosition, setMenuPosition] = useState(null)
  const [installationsLoading, setInstallationsLoading] = useState(false)
  const [installationsError, setInstallationsError] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [installationToDelete, setInstallationToDelete] = useState(null)
  const [selectedInstallationIds, setSelectedInstallationIds] = useState([])
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false)
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [actionLoadingKey, setActionLoadingKey] = useState(null)
  const [showFormatModal, setShowFormatModal] = useState(false)
  const [excelDragActive, setExcelDragActive] = useState(false)
  const [excelUploadError, setExcelUploadError] = useState('')
  const excelInputRef = useRef(null)
  const menuRef = useRef(null)

  useEffect(() => {
    const handlePointerDown = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setOpenMenu(null)
        setMenuPosition(null)
      }
    }

    const handleViewportChange = () => {
      setOpenMenu(null)
      setMenuPosition(null)
    }

    document.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('resize', handleViewportChange)
    window.addEventListener('scroll', handleViewportChange, true)

    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('resize', handleViewportChange)
      window.removeEventListener('scroll', handleViewportChange, true)
    }
  }, [])

  const normalizeInstallation = (installation, index) => ({
    id: installation?.id || installation?.uuid || installation?.installation_id || `installation-${index + 1}`,
    deleteKey: installation?.installation_id || installation?.id || installation?.uuid || `installation-${index + 1}`,
    installationId: installation?.installation_id || '',
    installationCode: installation?.installation_id || installation?.id || installation?.uuid || `installation-${index + 1}`,
    installationName:
      installation?.installation_name ||
      installation?.installation_id ||
      installation?.name ||
      installation?.title ||
      installation?.building_name ||
      `Installation ${index + 1}`,
    building: installation?.building || installation?.project_name || installation?.building_name || name,
    site: installation?.site || installation?.site_name || asLocationText(installation?.location) || '',
    floors: installation?.location?.floor ?? installation?.floor ?? installation?.floors ?? '',
    flats: Number(installation?.flats ?? installation?.flat_count ?? 0) || 0,
    createdAt: installation?.date || installation?.created_at || installation?.updated_at || '',
    updatedAt: installation?.updated_at || '',
  })

  const filteredInstallations = useMemo(
    () => installations.filter((installation) => !dateFilter || toDateFilterValue(installation.createdAt) === dateFilter),
    [dateFilter, installations]
  )
  const allFilteredInstallationsSelected =
    filteredInstallations.length > 0 && filteredInstallations.every((installation) => selectedInstallationIds.includes(installation.deleteKey))

  const loadInstallations = async () => {
    if (!id) return

    setInstallationsLoading(true)
    setInstallationsError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/installation/project/${id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (response.status === 404) {
        setInstallations([])
        return
      }
      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load installations (${response.status}).`)
      }

      const sourceInstallations = Array.isArray(data)
        ? data
        : data?.installations || data?.data?.installations || data?.data || data?.items || data?.results || []

      setInstallations((Array.isArray(sourceInstallations) ? sourceInstallations : []).map(normalizeInstallation))
      setSelectedInstallationIds([])
    } catch (error) {
      setInstallationsError(error.message || 'Unable to load installations.')
      setInstallations([])
    } finally {
      setInstallationsLoading(false)
    }
  }

  useEffect(() => {
    loadInstallations()
  }, [id, authToken])

  const toggleActionMenu = (index, event) => {
    if (openMenu === index) {
      setOpenMenu(null)
      setMenuPosition(null)
      return
    }

    const rect = event.currentTarget.getBoundingClientRect()
    const menuWidth = 270
    const viewportPadding = 16
    setOpenMenu(index)
    setMenuPosition({
      top: rect.bottom + 8,
      left: Math.min(window.innerWidth - menuWidth - viewportPadding, Math.max(viewportPadding, rect.right - menuWidth + rect.width)),
    })
  }

  const closeActionMenu = () => {
    setOpenMenu(null)
    setMenuPosition(null)
  }

  const handleSelectFormat = (format) => {
    setShowFormatModal(false)
    navigate(`/projects/${id}/installations/new?format=${format}`)
  }

  const openCreateModal = () => {
    setExcelUploadError('')
    setExcelDragActive(false)
    setShowFormatModal(true)
  }

  const handleExcelSelected = (file) => {
    if (!file) return
    if (!isSupportedInstallationExcel(file)) {
      setExcelUploadError('Please upload an Excel file (.xlsx, .xls) or a .csv file.')
      return
    }

    setPendingInstallationExcel(file)
    handleSelectFormat('excel')
  }

  const handleStartBlankSheet = () => {
    setPendingInstallationExcel(null)
    handleSelectFormat('excel')
  }

  const openDeleteConfirm = () => {
    const installation = filteredInstallations[openMenu]
    if (!installation) return
    setInstallationToDelete(installation)
    closeActionMenu()
  }

  const handlePreviewInstallation = async () => {
    const installation = filteredInstallations[openMenu]
    if (!installation?.installationId) return

    closeActionMenu()
    navigate(`/projects/${id}/installations/${installation.installationId}`)
  }

  const handleDownloadInstallationPdf = async () => {
    const installation = filteredInstallations[openMenu]
    if (!installation?.id) return

    setActionLoadingKey(installation.id)
    setInstallationsError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/installation/${installation.id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load installation (${response.status}).`)
      }

      downloadInstallationPdf(data)
      closeActionMenu()
    } catch (error) {
      setInstallationsError(error.message || 'Unable to download installation PDF.')
    } finally {
      setActionLoadingKey(null)
    }
  }

  const handleDeleteInstallation = async () => {
    if (!installationToDelete?.deleteKey) return

    setDeleteLoading(true)
    setInstallationsError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/installation/${installationToDelete.deleteKey}`, {
        method: 'DELETE',
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to delete installation (${response.status}).`)
      }

      setSelectedInstallationIds((current) => current.filter((entry) => entry !== installationToDelete.deleteKey))
      setInstallationToDelete(null)
      await loadInstallations()
    } catch (error) {
      setInstallationsError(error.message || 'Unable to delete installation.')
    } finally {
      setDeleteLoading(false)
    }
  }

  const toggleInstallationSelection = (installationId) => {
    setSelectedInstallationIds((current) =>
      current.includes(installationId) ? current.filter((entry) => entry !== installationId) : [...current, installationId]
    )
  }

  const toggleSelectAllFilteredInstallations = (checked) => {
    setSelectedInstallationIds((current) =>
      checked
        ? Array.from(new Set([...current, ...filteredInstallations.map((installation) => installation.deleteKey)]))
        : current.filter((entry) => !filteredInstallations.some((installation) => installation.deleteKey === entry))
    )
  }

  const handleBulkDeleteInstallations = async () => {
    if (!selectedInstallationIds.length) return

    setDeleteLoading(true)
    setInstallationsError('')

    try {
      const targets = filteredInstallations.filter((installation) => selectedInstallationIds.includes(installation.deleteKey))

      for (const installation of targets) {
        const response = await fetch(`${API_BASE_URL}/api/installation/${installation.deleteKey}`, {
          method: 'DELETE',
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })

        const text = await response.text()
        const data = text ? JSON.parse(text) : null
        if (!response.ok) {
          throw new Error(data?.message || data?.detail || `Failed to delete installation (${response.status}).`)
        }
      }

      setShowBulkDeleteModal(false)
      setSelectedInstallationIds([])
      await loadInstallations()
    } catch (error) {
      setInstallationsError(error.message || 'Unable to delete selected installations.')
    } finally {
      setDeleteLoading(false)
    }
  }

  const handleDuplicateInstallation = async () => {
    const installation = filteredInstallations[openMenu]
    if (!installation?.id) return

    setActionLoadingKey(`duplicate-${installation.id}`)
    setInstallationsError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/installation/${installation.id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load installation (${response.status}).`)
      }

      const source = data?.installation || data?.data?.installation || data?.data || data || {}
      const duplicatePayload = {
        installation_id: `${String(source?.installation_id || source?.id || installation.id).trim()} (copy)`,
        project_id: Number(source?.project_id || id),
        flats: String(source?.flats ?? source?.location?.flat_no ?? ''),
        building_name: source?.building_name || source?.project_name || name,
        site_name: source?.site_name || source?.location_name || '',
        location:
          source?.location && typeof source.location === 'object'
            ? source.location
            : {
                floor: source?.floor || source?.floors || '',
                flat_no: source?.flats || '',
                block: '',
                wing: '',
                coordinates: '',
              },
        work_done: source?.work_done || '',
        item_description: Array.isArray(source?.item_description) ? source.item_description : Array.isArray(source?.items) ? source.items : [],
        add_fields: Array.isArray(source?.add_fields) ? source.add_fields : [],
        user_id: source?.user_id || '',
        user_name: source?.user_name || '',
        project_name: source?.project_name || name,
      }

      const createResponse = await fetch(`${API_BASE_URL}/api/installation/create-installation`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(duplicatePayload),
      })

      const createText = await createResponse.text()
      const createData = createText ? JSON.parse(createText) : null

      if (!createResponse.ok) {
        throw new Error(createData?.message || createData?.detail || `Failed to duplicate installation (${createResponse.status}).`)
      }

      closeActionMenu()
      await loadInstallations()
    } catch (error) {
      setInstallationsError(error.message || 'Unable to duplicate installation.')
    } finally {
      setActionLoadingKey(null)
    }
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: name, to: `/projects/${id}` },
          { label: 'Installations' },
        ]}
        title="Installations"
        description="Manage project installations from the list below."
        actions={
          <button onClick={openCreateModal} className="btn-primary">
            <Plus size={15} />
            Create Installation
          </button>
        }
      />

      <div className="card">
        <div className="flex flex-col gap-3 border-b border-canvas-200 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-lg font-bold text-ink-950">Installation List</h3>
            <p className="text-sm text-ink-500">Loaded records (Project {installations.length + 56})</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={() => setShowBulkDeleteModal(true)}
              className="btn-danger"
              disabled={!selectedInstallationIds.length || deleteLoading}
            >
              <Trash2 size={15} />
              Delete Selected ({selectedInstallationIds.length})
            </button>
            <input type="date" className="input sm:w-[220px]" value={dateFilter} onChange={(event) => setDateFilter(event.target.value)} />
          </div>
        </div>

        {installationsError ? <div className="border-b border-canvas-200 bg-rose-50 px-5 py-3 text-sm text-rose-700">{installationsError}</div> : null}

        {installationsLoading ? (
          <div className="px-6 py-10 text-sm text-ink-500">Loading installations...</div>
        ) : filteredInstallations.length === 0 ? (
          <EmptyState
            icon={Layers}
            title="No installations yet"
            description={dateFilter ? 'No installations match the selected date.' : 'There is no installation for this project yet.'}
            action={
              <button onClick={openCreateModal} className="btn-primary mt-2">
                <Plus size={15} />
                Create Installation
              </button>
            }
          />
        ) : (
          <div className="table-wrap rounded-none border-0">
            <table>
              <thead>
                <tr>
                  <th className="w-10 text-center">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-canvas-200 text-brand-500"
                      checked={allFilteredInstallationsSelected}
                      onChange={(event) => toggleSelectAllFilteredInstallations(event.target.checked)}
                    />
                  </th>
                  <th>ID</th>
                  <th>Building</th>
                  <th>Site</th>
                  <th>Floors</th>
                  <th>Flats</th>
                  <th>Created</th>
                  <th>Updated</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredInstallations.map((installation, i) => (
                  <tr key={installation.deleteKey + i}>
                    <td className="text-center">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-canvas-200 text-brand-500"
                        checked={selectedInstallationIds.includes(installation.deleteKey)}
                        onChange={() => toggleInstallationSelection(installation.deleteKey)}
                      />
                    </td>
                    <td className="num font-medium text-ink-900">{installation.installationCode}</td>
                    <td>{installation.building}</td>
                    <td>{installation.site}</td>
                    <td>{installation.floors || '—'}</td>
                    <td className="num">{installation.flats}</td>
                    <td className="num">{installation.createdAt ? new Date(installation.createdAt).toLocaleDateString('en-GB') : '-'}</td>
                    <td className="num">{installation.updatedAt ? new Date(installation.updatedAt).toLocaleDateString('en-GB') : '-'}</td>
                    <td>
                      <div className="relative flex justify-end">
                        <button onClick={(event) => toggleActionMenu(i, event)} className="flex h-8 w-8 items-center justify-center rounded-md text-ink-500 hover:bg-canvas-100">
                          <MoreHorizontal size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {openMenu !== null && menuPosition ? (
        <div
          ref={menuRef}
          className="fixed z-[80] w-[270px] overflow-hidden rounded-[18px] border border-canvas-200 bg-white py-1.5 shadow-popover"
          style={{ top: `${menuPosition.top}px`, left: `${menuPosition.left}px` }}
        >
          <button
            type="button"
            onClick={() => {
              closeActionMenu()
              navigate('/inventory')
            }}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100"
          >
            <Link2 size={17} />
            Link to Inventory
          </button>
          <button type="button" disabled className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] text-ink-400">
            <Paperclip size={17} />
            Attach other documents/diagrams
          </button>
          <button
            type="button"
            onClick={handleDownloadInstallationPdf}
            disabled={actionLoadingKey === filteredInstallations[openMenu]?.id}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100 disabled:opacity-60"
          >
            <Download size={17} />
            {actionLoadingKey === filteredInstallations[openMenu]?.id ? 'Downloading PDF...' : 'Download PDF'}
          </button>
          <button
            type="button"
            onClick={handleDuplicateInstallation}
            disabled={actionLoadingKey === `duplicate-${filteredInstallations[openMenu]?.id}`}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100 disabled:opacity-60"
          >
            <Copy size={17} />
            {actionLoadingKey === `duplicate-${filteredInstallations[openMenu]?.id}` ? 'Duplicating Installation...' : 'Duplicate Installation'}
          </button>
          <button
            type="button"
            onClick={handlePreviewInstallation}
            disabled={actionLoadingKey === filteredInstallations[openMenu]?.id}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100 disabled:opacity-60"
          >
            <Eye size={17} />
            Preview
          </button>
          <button type="button" onClick={openDeleteConfirm} className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-2.5 text-left text-[14px] text-rose-600 transition hover:bg-rose-50">
            <Trash2 size={17} />
            Delete
          </button>
        </div>
      ) : null}

      <Modal
        open={showFormatModal}
        onClose={() => setShowFormatModal(false)}
        title="Create Installation"
        description="Upload your installation Excel to open and edit it right here in the software."
        width="max-w-3xl"
      >
        <div className="space-y-5">
          <div
            role="button"
            tabIndex={0}
            onClick={() => excelInputRef.current?.click()}
            onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && excelInputRef.current?.click()}
            onDragOver={(event) => {
              event.preventDefault()
              setExcelDragActive(true)
            }}
            onDragLeave={() => setExcelDragActive(false)}
            onDrop={(event) => {
              event.preventDefault()
              setExcelDragActive(false)
              handleExcelSelected(event.dataTransfer.files?.[0])
            }}
            className={`flex cursor-pointer flex-col items-center justify-center gap-3 rounded-[18px] border-2 border-dashed px-6 py-10 text-center transition ${
              excelDragActive ? 'border-brand-400 bg-brand-50' : 'border-canvas-200 bg-canvas-50 hover:border-brand-400 hover:bg-brand-50/50'
            }`}
          >
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-600">
              <FileSpreadsheet size={24} />
            </div>
            <div>
              <p className="text-[16px] font-bold text-ink-950">Drag and drop your Excel file here</p>
              <p className="mt-1 text-[14px] text-ink-500">or click to browse — .xlsx, .xls or .csv</p>
            </div>
            <span className="btn-primary">
              <Upload size={15} />
              Upload Excel
            </span>
            <input
              ref={excelInputRef}
              type="file"
              accept={INSTALLATION_EXCEL_ACCEPT}
              className="hidden"
              onClick={(event) => event.stopPropagation()}
              onChange={(event) => {
                handleExcelSelected(event.target.files?.[0])
                event.target.value = ''
              }}
            />
          </div>

          {excelUploadError ? <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{excelUploadError}</div> : null}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-canvas-200 px-5 py-4">
            <div>
              <p className="text-[15px] font-semibold text-ink-950">No Excel file yet?</p>
              <p className="text-[13px] text-ink-500">Start from a blank sheet with the item columns ready.</p>
            </div>
            <button type="button" onClick={handleStartBlankSheet} className="btn-secondary">
              Start with blank sheet
            </button>
          </div>

          <div>
            <p className="label">Or create without Excel</p>
            <div className="grid gap-3 md:grid-cols-3">
              {[
                { id: 'hiranandani', title: 'Hiranandani', description: 'Load installation items from the project BOQ.' },
                { id: 'lodha', title: 'Lodha', description: 'Select a sample to load installation details and items.' },
                { id: 'rustomjee', title: 'Rustomjee', description: 'Select a sample to load installation details and items.' },
              ].map((format) => (
                <button
                  key={format.id}
                  type="button"
                  onClick={() => handleSelectFormat(format.id)}
                  className="rounded-[14px] border border-canvas-200 bg-white px-4 py-3 text-left transition hover:border-brand-400 hover:shadow-[0_10px_24px_rgba(59,130,246,0.12)]"
                >
                  <h3 className="text-[15px] font-bold text-ink-950">{format.title}</h3>
                  <p className="mt-1 text-[13px] leading-5 text-ink-500">{format.description}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(installationToDelete)}
        onClose={() => !deleteLoading && setInstallationToDelete(null)}
        title="Delete Installation"
        description="This action will permanently remove the installation from this project."
        width="max-w-md"
      >
        <div className="space-y-5">
          <p className="text-sm text-ink-600">
            Delete installation <span className="font-semibold text-ink-950">{installationToDelete?.installationName}</span>?
          </p>
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" onClick={() => setInstallationToDelete(null)} className="btn-secondary px-5 py-2" disabled={deleteLoading}>
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDeleteInstallation}
              className="rounded-xl bg-rose-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={deleteLoading}
            >
              {deleteLoading ? 'Deleting…' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={showBulkDeleteModal}
        onClose={() => !deleteLoading && setShowBulkDeleteModal(false)}
        title="Delete Selected Installations"
        description="This action will permanently remove the selected installations from this project."
        width="max-w-md"
      >
        <div className="space-y-5">
          <p className="text-sm text-ink-600">Delete {selectedInstallationIds.length} selected installation(s)?</p>
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" onClick={() => setShowBulkDeleteModal(false)} className="btn-secondary px-5 py-2" disabled={deleteLoading}>
              Cancel
            </button>
            <button
              type="button"
              onClick={handleBulkDeleteInstallations}
              className="rounded-xl bg-rose-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={deleteLoading || !selectedInstallationIds.length}
            >
              {deleteLoading ? 'Deleting…' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
