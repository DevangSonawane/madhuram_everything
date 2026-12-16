import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Plus, MoreHorizontal, Eye, Layers, Link2, Paperclip, Download, Copy, Trash2 } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import EmptyState from '../components/EmptyState'
import Modal from '../components/Modal'
import { downloadSamplePdf } from '../lib/samplePdf'
import { toDateFilterValue } from '../lib/dateFilters'

const API_BASE_URL = 'https://api.madhuram.enterprises'

function asLocationText(value) {
  if (!value) return ''
  if (typeof value === 'string') return value
  if (typeof value !== 'object') return String(value)

  return [
    value?.coordinates,
    value?.wing,
    value?.block,
    value?.floor,
    value?.flat_no,
  ]
    .filter(Boolean)
    .join(', ')
}

function asDisplayText(value, fallback = '-') {
  if (value == null) return fallback
  if (Array.isArray(value)) {
    const parts = value.map((entry) => asDisplayText(entry, '')).filter(Boolean)
    return parts.length ? parts.join(', ') : fallback
  }
  if (typeof value === 'object') {
    return asDisplayText(value.flat_no ?? value.flats ?? value.name ?? '', fallback)
  }
  const text = String(value).trim()
  return text || fallback
}

function getActorName(value) {
  if (!value) return '-'
  if (typeof value === 'string' || typeof value === 'number') {
    const text = String(value).trim()
    return text || '-'
  }
  if (typeof value !== 'object') return String(value)

  const name = value.name || value.user_name || value.full_name || [value.first_name, value.last_name].filter(Boolean).join(' ') || value.username || value.email || value.id || value.user_id
  return name ? String(name) : '-'
}

function normalizeSampleFilePayload(files) {
  if (!Array.isArray(files)) return []
  return files
    .map((entry) => {
      if (typeof entry === 'string') return entry
      return entry?.file_url || entry?.url || entry?.path || ''
    })
    .filter(Boolean)
}

export default function SampleManagement() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { projects, authToken, user, hasFunctionAccess } = useApp()
  const canCreateSample = hasFunctionAccess('sample_add', 'add_sample', 'samples_add', 'sample_create', 'create_sample', 'samples_create')
  const canEditSample = hasFunctionAccess('sample_edit', 'edit_sample', 'samples_edit')
  const canDeleteSample = hasFunctionAccess('sample_delete', 'delete_sample', 'samples_delete')
  const canAttachSampleDocuments = hasFunctionAccess('sample_edit', 'edit_sample', 'samples_edit', 'sample_attach_documents')
  const project = projects.find((p) => p.id === id)
  const name = project?.name || 'Project'
  const [samples, setSamples] = useState([])
  const [openMenu, setOpenMenu] = useState(null)
  const [menuPosition, setMenuPosition] = useState(null)
  const [menuAnchorRect, setMenuAnchorRect] = useState(null)
  const [samplesLoading, setSamplesLoading] = useState(false)
  const [samplesError, setSamplesError] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [sampleToDelete, setSampleToDelete] = useState(null)
  const [selectedSampleIds, setSelectedSampleIds] = useState([])
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false)
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [actionLoadingKey, setActionLoadingKey] = useState(null)
  const [showAttachDocumentsModal, setShowAttachDocumentsModal] = useState(false)
  const [sampleForDocuments, setSampleForDocuments] = useState(null)
  const [documentFiles, setDocumentFiles] = useState([])
  const [existingDocumentFiles, setExistingDocumentFiles] = useState([])
  const [documentSaving, setDocumentSaving] = useState(false)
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

  useLayoutEffect(() => {
    if (openMenu === null || !menuPosition || !menuRef.current || !menuAnchorRect) return

    const viewportPadding = 16
    const menuRect = menuRef.current.getBoundingClientRect()
    const spaceBelow = window.innerHeight - menuAnchorRect.bottom - viewportPadding
    const spaceAbove = menuAnchorRect.top - viewportPadding
    const shouldOpenUp = menuRect.height > spaceBelow && spaceAbove > spaceBelow
    const nextTop = shouldOpenUp
      ? Math.max(viewportPadding, menuAnchorRect.top - menuRect.height - 8)
      : Math.min(menuAnchorRect.bottom + 8, window.innerHeight - menuRect.height - viewportPadding)
    const nextLeft = Math.min(
      window.innerWidth - menuRect.width - viewportPadding,
      Math.max(viewportPadding, menuAnchorRect.right - menuRect.width + menuAnchorRect.width)
    )

    if (nextTop !== menuPosition.top || nextLeft !== menuPosition.left) {
      setMenuPosition({ top: nextTop, left: nextLeft })
    }
  }, [openMenu, menuAnchorRect, menuPosition])

  const normalizeSample = (sample, index) => ({
    id: sample?.sample_id || sample?.id || sample?.uuid || `sample-${index + 1}`,
    deleteKey: sample?.sample_id || sample?.id || sample?.uuid || `sample-${index + 1}`,
    recordId: sample?.id || sample?.uuid || sample?.sample_id || `sample-${index + 1}`,
    sampleName:
      sample?.sample_name ||
      sample?.sample_id ||
      sample?.name ||
      sample?.title ||
      sample?.building_name ||
      `Sample ${index + 1}`,
    building: sample?.building || sample?.project_name || sample?.building_name || name,
    site: sample?.site || sample?.site_name || asLocationText(sample?.location) || '',
    floors: sample?.location?.floor ?? sample?.floor ?? sample?.floors ?? '',
    flats: asDisplayText(sample?.flats ?? sample?.flat_count ?? sample?.location?.flat_no, '-'),
    createdAt: sample?.date || sample?.created_at || sample?.updated_at || '',
    updatedAt: sample?.updated_at || '',
    createdBy: getActorName(sample?.created_by_name ?? sample?.created_by?.name ?? sample?.created_by ?? sample?.createdBy),
    updatedBy: getActorName(sample?.updated_by_name ?? sample?.updated_by?.name ?? sample?.updated_by ?? sample?.updatedBy),
    raw: sample,
  })

  const normalizeSampleFiles = (source) => {
    const sampleFiles = Array.isArray(source?.sample_files)
      ? source.sample_files
      : Array.isArray(source?.sample_file)
        ? source.sample_file
        : Array.isArray(source?.documents)
          ? source.documents
          : []

    return sampleFiles
      .map((entry) => {
        if (typeof entry === 'string') {
          return { file_name: entry.split('/').pop() || entry, file_url: entry }
        }
        return {
          file_name: entry?.file_name || entry?.name || entry?.file_url?.split('/').pop() || 'Document',
          file_url: entry?.file_url || entry?.url || entry?.path || '',
        }
      })
      .filter((entry) => entry.file_url)
  }

  const buildSampleUpdatePayload = (source, sampleFileList) => {
    const location = source?.location && typeof source.location === 'object' ? source.location : {}
    return {
      sample_id: source?.sample_id || source?.id || sampleForDocuments?.id,
      project_id: Number(source?.project_id || id),
      flats: String(source?.flats ?? location?.flat_no ?? ''),
      building_name: source?.building_name || source?.project_name || name,
      site_name: source?.site_name || source?.location_name || '',
      location: {
        floor: location?.floor ?? source?.floor ?? source?.floors ?? '',
        flat_no: location?.flat_no ?? source?.flats ?? '',
        block: location?.block || '',
        wing: location?.wing || '',
        coordinates: location?.coordinates || '',
      },
      work_done: source?.work_done || '',
      item_description: Array.isArray(source?.item_description)
        ? source.item_description
        : Array.isArray(source?.items)
          ? source.items
          : [],
      sample_file: normalizeSampleFilePayload(sampleFileList),
      add_fields: Array.isArray(source?.add_fields) ? source.add_fields : [],
      user_id: user?.id ? String(user.id) : '',
      user_name: user?.name || '',
      project_name: source?.project_name || name,
    }
  }

  const filteredSamples = useMemo(
    () => samples.filter((sample) => !dateFilter || toDateFilterValue(sample.createdAt) === dateFilter),
    [dateFilter, samples]
  )
  const allFilteredSamplesSelected = filteredSamples.length > 0 && filteredSamples.every((sample) => selectedSampleIds.includes(sample.deleteKey))

  const loadSamples = async () => {
    if (!id) return

    setSamplesLoading(true)
    setSamplesError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/sample/project/${id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (response.status === 404) {
        setSamples([])
        return
      }
      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load samples (${response.status}).`)
      }

      const sourceSamples = Array.isArray(data)
        ? data
        : data?.samples || data?.data?.samples || data?.data || data?.items || data?.results || []

      setSamples((Array.isArray(sourceSamples) ? sourceSamples : []).map(normalizeSample))
      setSelectedSampleIds([])
    } catch (error) {
      setSamplesError(error.message || 'Unable to load samples.')
      setSamples([])
    } finally {
      setSamplesLoading(false)
    }
  }

  useEffect(() => {
    loadSamples()
  }, [id, authToken])

  const toggleActionMenu = (index, event) => {
    if (openMenu === index) {
      setOpenMenu(null)
      setMenuPosition(null)
      setMenuAnchorRect(null)
      return
    }

    const rect = event.currentTarget.getBoundingClientRect()
    const menuWidth = 270
    const viewportPadding = 16
    setMenuAnchorRect(rect)
    setOpenMenu(index)
    setMenuPosition({
      top: rect.bottom + 8,
      left: Math.min(
        window.innerWidth - menuWidth - viewportPadding,
        Math.max(viewportPadding, rect.right - menuWidth + rect.width)
      ),
    })
  }

  const closeActionMenu = () => {
    setOpenMenu(null)
    setMenuPosition(null)
    setMenuAnchorRect(null)
  }

  const openDeleteConfirm = () => {
    if (!canDeleteSample) return
    const sample = filteredSamples[openMenu]
    if (!sample) return
    setSampleToDelete(sample)
    closeActionMenu()
  }

  const handlePreviewSample = async () => {
    const sample = filteredSamples[openMenu]
    if (!sample?.id) return

    closeActionMenu()
    navigate(`/projects/${id}/samples/${sample.id}`)
  }

  const handleDownloadSamplePdf = async () => {
    const sample = filteredSamples[openMenu]
    if (!sample?.id) return

    setActionLoadingKey(sample.id)
    setSamplesError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/sample/${sample.id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load sample (${response.status}).`)
      }

      downloadSamplePdf(data)
      closeActionMenu()
    } catch (error) {
      setSamplesError(error.message || 'Unable to download sample PDF.')
    } finally {
      setActionLoadingKey(null)
    }
  }

  const handleDeleteSample = async () => {
    if (!sampleToDelete?.deleteKey) return

    setDeleteLoading(true)
    setSamplesError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/sample/${sampleToDelete.deleteKey}`, {
        method: 'DELETE',
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to delete sample (${response.status}).`)
      }

      setSelectedSampleIds((current) => current.filter((entry) => entry !== sampleToDelete.deleteKey))
      setSampleToDelete(null)
      await loadSamples()
    } catch (error) {
      setSamplesError(error.message || 'Unable to delete sample.')
    } finally {
      setDeleteLoading(false)
    }
  }

  const toggleSampleSelection = (sampleId) => {
    setSelectedSampleIds((current) =>
      current.includes(sampleId) ? current.filter((entry) => entry !== sampleId) : [...current, sampleId]
    )
  }

  const toggleSelectAllFilteredSamples = (checked) => {
    setSelectedSampleIds((current) =>
      checked
        ? Array.from(new Set([...current, ...filteredSamples.map((sample) => sample.deleteKey)]))
        : current.filter((entry) => !filteredSamples.some((sample) => sample.deleteKey === entry))
    )
  }

  const handleBulkDeleteSamples = async () => {
    if (!selectedSampleIds.length) return

    setDeleteLoading(true)
    setSamplesError('')

    try {
      const targets = filteredSamples.filter((sample) => selectedSampleIds.includes(sample.deleteKey))

      for (const sample of targets) {
        const response = await fetch(`${API_BASE_URL}/api/sample/${sample.deleteKey}`, {
          method: 'DELETE',
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })

        const text = await response.text()
        const data = text ? JSON.parse(text) : null

        if (!response.ok) {
          throw new Error(data?.message || data?.detail || `Failed to delete sample (${response.status}).`)
        }
      }

      setShowBulkDeleteModal(false)
      setSelectedSampleIds([])
      await loadSamples()
    } catch (error) {
      setSamplesError(error.message || 'Unable to delete selected samples.')
    } finally {
      setDeleteLoading(false)
    }
  }

  const handleDuplicateSample = async () => {
    if (!canCreateSample) return
    const sample = filteredSamples[openMenu]
    if (!sample?.id) return

    setActionLoadingKey(`duplicate-${sample.id}`)
    setSamplesError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/sample/${sample.id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load sample (${response.status}).`)
      }

      const source = data?.sample || data?.data?.sample || data?.data || data || {}
      const duplicatePayload = {
        sample_id: `${String(source?.sample_id || source?.id || sample.id).trim()} (copy)`,
        project_id: Number(source?.project_id || id),
        flats: String(source?.flats ?? source?.location?.flat_no ?? ''),
        building_name: source?.building_name || source?.project_name || name,
        site_name: source?.site_name || source?.location_name || '',
        location: source?.location && typeof source.location === 'object' ? source.location : {
          floor: source?.floor || source?.floors || '',
          flat_no: source?.flats || '',
          block: '',
          wing: '',
          coordinates: '',
        },
        work_done: source?.work_done || '',
        item_description: Array.isArray(source?.item_description)
          ? source.item_description
          : Array.isArray(source?.items)
            ? source.items
            : [],
        sample_file: normalizeSampleFilePayload(normalizeSampleFiles(source)),
        add_fields: Array.isArray(source?.add_fields) ? source.add_fields : [],
        user_id: user?.id ? String(user.id) : '',
        user_name: user?.name || '',
        project_name: source?.project_name || name,
      }

      const createResponse = await fetch(`${API_BASE_URL}/api/sample/create-sample`, {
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
        throw new Error(createData?.message || createData?.detail || `Failed to duplicate sample (${createResponse.status}).`)
      }

      closeActionMenu()
      await loadSamples()
    } catch (error) {
      setSamplesError(error.message || 'Unable to duplicate sample.')
    } finally {
      setActionLoadingKey(null)
    }
  }

  const openAttachDocumentsModal = () => {
    if (!canAttachSampleDocuments) return
    const sample = filteredSamples[openMenu]
    if (!sample) return
    setSampleForDocuments(sample)
    setDocumentFiles([])
    setExistingDocumentFiles(normalizeSampleFiles(sample.raw))
    setShowAttachDocumentsModal(true)
    closeActionMenu()
  }

  const handleRemovePendingDocument = (targetIndex) => {
    setDocumentFiles((current) => current.filter((_, index) => index !== targetIndex))
  }

  const handleRemoveExistingDocument = (targetIndex) => {
    setExistingDocumentFiles((current) => current.filter((_, index) => index !== targetIndex))
  }

  const handleAttachDocuments = async (files = documentFiles, existingFiles = existingDocumentFiles) => {
    if (!sampleForDocuments?.id) return
    if (!files.length && !existingFiles.length) {
      setSamplesError('Select one or more documents first.')
      return
    }

    setDocumentSaving(true)
    setSamplesError('')

    try {
      const returnedPaths = []
      for (const file of files) {
        const body = new FormData()
        body.append('file', file)

        const uploadResponse = await fetch(`${API_BASE_URL}/api/sample/upload`, {
          method: 'POST',
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body,
        })

        const uploadText = await uploadResponse.text()
        const uploadData = uploadText ? JSON.parse(uploadText) : null
        if (!uploadResponse.ok) {
          throw new Error(uploadData?.message || uploadData?.detail || `Failed to upload sample document (${uploadResponse.status}).`)
        }

        const filePaths = Array.isArray(uploadData?.filePaths)
          ? uploadData.filePaths
          : Array.isArray(uploadData?.data?.filePaths)
            ? uploadData.data.filePaths
            : []

        if (!filePaths.length) {
          throw new Error('Sample upload succeeded, but no filePaths were returned.')
        }

        returnedPaths.push(filePaths[0])
      }

      const uploadedFiles = returnedPaths.map((filePath, index) => ({
        file_name: files[index]?.name || filePath.split('/').pop() || `Document ${index + 1}`,
        file_url: filePath,
      }))

      const source = sampleForDocuments?.raw || {}
      const updatePayload = buildSampleUpdatePayload(source, [...existingFiles, ...uploadedFiles])

      const updateResponse = await fetch(`${API_BASE_URL}/api/sample/${sampleForDocuments.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(updatePayload),
      })

      const updateText = await updateResponse.text()
      const updateData = updateText ? JSON.parse(updateText) : null
      if (!updateResponse.ok) {
        throw new Error(updateData?.message || updateData?.detail || `Failed to update sample (${updateResponse.status}).`)
      }

      setShowAttachDocumentsModal(false)
      setSampleForDocuments(null)
      setDocumentFiles([])
      setExistingDocumentFiles([])
      await loadSamples()
    } catch (error) {
      setSamplesError(error.message || 'Unable to attach sample documents.')
    } finally {
      setDocumentSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: name, to: `/projects/${id}` },
          { label: 'Samples' },
        ]}
        title="Samples"
        description="Manage project samples from the list below."
        actions={
          canCreateSample ? (
            <button onClick={() => navigate(`/projects/${id}/samples/new`)} className="btn-primary">
              <Plus size={15} />
              Create Sample
            </button>
          ) : null
        }
      />

      <div className="card">
        <div className="flex flex-col gap-3 border-b border-canvas-200 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-lg font-bold text-ink-950">Sample List</h3>
            <p className="text-sm text-ink-500">Loaded records (Project {samples.length + 56})</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            {canDeleteSample && (
              <button
                type="button"
                onClick={() => setShowBulkDeleteModal(true)}
                className="btn-danger"
                disabled={!selectedSampleIds.length || deleteLoading}
              >
                <Trash2 size={15} />
                Delete Selected ({selectedSampleIds.length})
              </button>
            )}
            <input
              type="date"
              className="input sm:w-[220px]"
              value={dateFilter}
              onChange={(event) => setDateFilter(event.target.value)}
            />
          </div>
        </div>

        {samplesError && (
          <div className="border-b border-canvas-200 bg-rose-50 px-5 py-3 text-sm text-rose-700">
            {samplesError}
          </div>
        )}

        {samplesLoading ? (
          <div className="px-6 py-10 text-sm text-ink-500">Loading samples...</div>
        ) : filteredSamples.length === 0 ? (
          <EmptyState
            icon={Layers}
            title="No samples yet"
            description={dateFilter ? 'No samples match the selected date.' : 'There is no sample for this project yet.'}
            action={
              canCreateSample ? (
                <button onClick={() => navigate(`/projects/${id}/samples/new`)} className="btn-primary mt-2">
                  <Plus size={15} />
                  Create Sample
                </button>
              ) : null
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
                      checked={allFilteredSamplesSelected}
                      onChange={(event) => toggleSelectAllFilteredSamples(event.target.checked)}
                    />
                  </th>
                  <th>ID</th>
                  <th>Building</th>
                  <th>Site</th>
                  <th>Floors</th>
                  <th>Flats</th>
                  <th>Created</th>
                  <th>Created By</th>
                  <th>Updated</th>
                  <th>Updated By</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredSamples.map((s, i) => (
                  <tr key={s.deleteKey + i}>
                    <td className="text-center">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-canvas-200 text-brand-500"
                        checked={selectedSampleIds.includes(s.deleteKey)}
                        onChange={() => toggleSampleSelection(s.deleteKey)}
                      />
                    </td>
                    <td className="num font-medium text-ink-900">{s.id}</td>
                    <td>{s.building}</td>
                    <td>{s.site}</td>
                    <td>{s.floors || '—'}</td>
                    <td className="num">{s.flats}</td>
                    <td className="num">{s.createdAt ? new Date(s.createdAt).toLocaleDateString('en-GB') : '-'}</td>
                    <td>{s.createdBy}</td>
                    <td className="num">{s.updatedAt ? new Date(s.updatedAt).toLocaleDateString('en-GB') : '-'}</td>
                    <td>{s.updatedBy}</td>
                    <td>
                      <div className="relative flex justify-end">
                        <button
                          onClick={(event) => toggleActionMenu(i, event)}
                          className="flex h-8 w-8 items-center justify-center rounded-md text-ink-500 hover:bg-canvas-100"
                        >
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
          {canEditSample && canAttachSampleDocuments && (
            <button
              type="button"
              onClick={openAttachDocumentsModal}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100"
            >
              <Paperclip size={17} />
              Attach other documents/diagrams
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadSamplePdf}
            disabled={actionLoadingKey === filteredSamples[openMenu]?.id}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100 disabled:opacity-60"
          >
            <Download size={17} />
            {actionLoadingKey === filteredSamples[openMenu]?.id ? 'Downloading PDF...' : 'Download PDF'}
          </button>
          {canCreateSample && (
            <button
              type="button"
              onClick={handleDuplicateSample}
              disabled={actionLoadingKey === `duplicate-${filteredSamples[openMenu]?.id}`}
              className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100 disabled:opacity-60"
            >
              <Copy size={17} />
              {actionLoadingKey === `duplicate-${filteredSamples[openMenu]?.id}` ? 'Duplicating Sample...' : 'Duplicate Sample'}
            </button>
          )}
          <button
            type="button"
            onClick={handlePreviewSample}
            disabled={actionLoadingKey === filteredSamples[openMenu]?.id}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100 disabled:opacity-60"
          >
            <Eye size={17} />
            Preview
          </button>
          {canDeleteSample && (
            <button
              type="button"
              onClick={openDeleteConfirm}
              className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-2.5 text-left text-[14px] text-rose-600 transition hover:bg-rose-50"
            >
              <Trash2 size={17} />
              Delete
            </button>
          )}
        </div>
      ) : null}

      <Modal
        open={Boolean(sampleToDelete)}
        onClose={() => !deleteLoading && setSampleToDelete(null)}
        title="Delete Sample"
        description="This action will permanently remove the sample from this project."
        width="max-w-md"
      >
        <div className="space-y-5">
          <p className="text-sm text-ink-600">
            Delete sample <span className="font-semibold text-ink-950">{sampleToDelete?.sampleName}</span>?
          </p>
          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => setSampleToDelete(null)}
              className="btn-secondary px-5 py-2"
              disabled={deleteLoading}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDeleteSample}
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
        title="Delete Selected Samples"
        description="This action will permanently remove the selected samples from this project."
        width="max-w-md"
      >
        <div className="space-y-5">
          <p className="text-sm text-ink-600">Delete {selectedSampleIds.length} selected sample(s)?</p>
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" onClick={() => setShowBulkDeleteModal(false)} className="btn-secondary px-5 py-2" disabled={deleteLoading}>
              Cancel
            </button>
            <button
              type="button"
              onClick={handleBulkDeleteSamples}
              className="rounded-xl bg-rose-600 px-5 py-2 text-sm font-semibold text-white transition hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
              disabled={deleteLoading || !selectedSampleIds.length}
            >
              {deleteLoading ? 'Deleting…' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={showAttachDocumentsModal}
        onClose={() => {
          if (!documentSaving) {
            setShowAttachDocumentsModal(false)
            setSampleForDocuments(null)
            setDocumentFiles([])
            setExistingDocumentFiles([])
          }
        }}
        title="Attach Documents"
        description="Upload one or more documents for this sample."
        width="max-w-xl"
      >
        <div className="space-y-5">
          <label className="flex min-h-[76px] cursor-pointer items-center justify-between rounded-[18px] border border-dashed border-canvas-200 bg-canvas-50 px-4 py-3 transition-colors hover:bg-canvas-100">
            <div className="text-[14px] text-ink-500">
              {documentFiles.length ? `${documentFiles.length} file(s) selected` : 'Select multiple documents'}
            </div>
            <span className="btn-secondary">Select Files</span>
            <input
              type="file"
              multiple
              className="hidden"
              onChange={(event) => {
                const nextFiles = Array.from(event.target.files || [])
                setDocumentFiles(nextFiles)
              }}
            />
          </label>
          {existingDocumentFiles.length > 0 ? (
            <div>
              <p className="mb-2 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink-500">Uploaded documents</p>
              <div className="flex flex-wrap gap-2">
                {existingDocumentFiles.map((document, index) => (
                  <div key={`${document.file_url}-${index}`} className="flex items-center gap-2 rounded-full border border-canvas-200 bg-white px-3 py-1.5 text-[13px] text-ink-700">
                    <span>{document.file_name}</span>
                    <button
                      type="button"
                      onClick={() => handleRemoveExistingDocument(index)}
                      className="flex h-6 w-6 items-center justify-center rounded-full text-ink-500 transition-colors hover:bg-canvas-100 hover:text-rose-600"
                      aria-label={`Remove ${document.file_name}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          {documentFiles.length > 0 ? (
            <div>
              <p className="mb-2 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink-500">Selected for upload</p>
              <div className="flex flex-wrap gap-2">
                {documentFiles.map((document, index) => (
                  <div key={`${document.name}-${document.size}-${index}`} className="flex items-center gap-2 rounded-full border border-canvas-200 bg-canvas-50 px-3 py-1.5 text-[13px] text-ink-700">
                    <span>{document.name}</span>
                    <button
                      type="button"
                      onClick={() => handleRemovePendingDocument(index)}
                      className="flex h-6 w-6 items-center justify-center rounded-full text-ink-500 transition-colors hover:bg-canvas-200 hover:text-rose-600"
                      aria-label={`Remove ${document.name}`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setShowAttachDocumentsModal(false)
                setSampleForDocuments(null)
                setDocumentFiles([])
                setExistingDocumentFiles([])
              }}
              className="btn-secondary px-5 py-2"
              disabled={documentSaving}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleAttachDocuments()}
              className="btn-primary"
              disabled={documentSaving || (!documentFiles.length && !existingDocumentFiles.length)}
            >
              {documentSaving ? 'Saving...' : 'Save Documents'}
            </button>
          </div>
        </div>
      </Modal>

    </div>
  )
}
