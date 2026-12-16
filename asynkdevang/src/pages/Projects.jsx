import React, { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, MapPin, Calendar, FileCheck2, Pencil, Trash2, Search, Upload, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import StatusBadge from '../components/StatusBadge'
import Modal from '../components/Modal'
import ProjectLocationPicker from '../components/ProjectLocationPicker'
import { projectLocationFields, validateProjectLocation, locationPoint } from '../lib/projectLocation'
import { localDateKey } from '../lib/dates'

const API_BASE_URL = 'https://api.madhuram.enterprises'
const CURRENT_PROJECT_DATE = '2026-08-06'

function formatDate(d) {
  return new Date(d).toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: '2-digit' })
}

function formatDateInput(value) {
  return localDateKey(value)
}

function getInitialFormState() {
  return {
    project_name: '',
    project_startdate: '',
    client_name: '',
    location: '',
    floor: '',
    estimate_value: '',
    wo_number: '',
    flats: '',
    refuge_flat: '',
    toilets: '',
    location_name: '',
    location_latitude: '',
    location_longitude: '',
    location_radius: '',
    pr_po_tracking: '',
    samples: '',
    ml_management: '',
    work_order_file: null,
    mas_file: null,
  }
}

function parseStringList(value) {
  return String(value || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
}

function normalizeProjectDetails(project = {}) {
  return {
    project_name: project?.project_name || project?.name || '',
    project_startdate: formatDateInput(project?.project_startdate || project?.start_date || project?.started || ''),
    client_name: project?.client_name || project?.client || '',
    location: project?.location || '',
    floor: project?.floor || '',
    estimate_value: project?.estimate_value || '',
    wo_number: project?.wo_number || '',
    flats: project?.flats ?? '',
    refuge_flat: project?.refuge_flat ?? '',
    toilets: project?.toilets ?? '',
    ...projectLocationFields(project),
    pr_po_tracking: Array.isArray(project?.pr_po_tracking) ? project.pr_po_tracking.join(', ') : project?.pr_po_tracking || '',
    samples: Array.isArray(project?.samples) ? project.samples.join(', ') : project?.samples || '',
    ml_management: Array.isArray(project?.ml_management) ? project.ml_management.join(', ') : project?.ml_management || '',
    work_order_file: null,
    mas_file: null,
  }
}

export default function Projects() {
  const {
    projects,
    projectsLoading,
    user,
    authToken,
    refreshWorkspace,
    setActiveProjectId,
  } = useApp()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [showProjectModal, setShowProjectModal] = useState(false)
  const [projectModalMode, setProjectModalMode] = useState('create')
  const [editingProjectId, setEditingProjectId] = useState(null)
  const [projectSubmitLoading, setProjectSubmitLoading] = useState(false)
  const [projectFormLoading, setProjectFormLoading] = useState(false)
  const [projectFormError, setProjectFormError] = useState('')
  const [deleteLoadingId, setDeleteLoadingId] = useState(null)
  const [deleteError, setDeleteError] = useState('')
  const [projectPendingDelete, setProjectPendingDelete] = useState(null)
  const [form, setForm] = useState(getInitialFormState())
  const workOrderInputRef = useRef(null)
  const masFileInputRef = useRef(null)

  const filtered = projects.filter((p) =>
    `${p.name} ${p.client}`.toLowerCase().includes(query.toLowerCase())
  )

  const openProject = (id) => {
    setActiveProjectId(id)
    navigate(`/projects/${id}`)
  }

  const handleDeleteProject = async (projectId) => {
    setDeleteLoadingId(projectId)
    setDeleteError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/projects/${projectId}`, {
        method: 'DELETE',
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to delete project (${response.status}).`)
      }

      await refreshWorkspace()
      setProjectPendingDelete(null)
    } catch (error) {
      setDeleteError(error.message || 'Unable to delete project.')
    } finally {
      setDeleteLoadingId(null)
    }
  }

  const resetForm = () => {
    setForm(getInitialFormState())
  }

  const closeProjectModal = () => {
    if (projectSubmitLoading || projectFormLoading) return
    setShowProjectModal(false)
    setProjectModalMode('create')
    setEditingProjectId(null)
    setProjectFormError('')
    resetForm()
  }

  const buildProjectFormData = () => {
    const body = new FormData()
    body.append('project_name', form.project_name || '')
    body.append('project_startdate', form.project_startdate || CURRENT_PROJECT_DATE)
    body.append('client_name', form.client_name || '')
    body.append('location', form.location || '')
    body.append('floor', form.floor || '')
    body.append('estimate_value', form.estimate_value || '')
    body.append('wo_number', form.wo_number || '')
    body.append('flats', form.flats || '')
    body.append('refuge_flat', form.refuge_flat || '')
    body.append('toilets', form.toilets || '')
    body.append('user_id', user?.id || '')
    body.append('location_latitude', form.location_latitude ?? '')
    body.append('location_longitude', form.location_longitude ?? '')
    body.append('location_radius', form.location_radius === '' && locationPoint(form.location_latitude, form.location_longitude) ? '300' : form.location_radius ?? '')
    body.append('location_name', form.location_name || '')
    parseStringList(form.pr_po_tracking).forEach((item) => body.append('pr_po_tracking', item))
    parseStringList(form.samples).forEach((item) => body.append('samples', item))
    parseStringList(form.ml_management).forEach((item) => body.append('ml_management', item))
    if (form.work_order_file) body.append('work_order_file', form.work_order_file)
    if (form.mas_file) body.append('mas_file', form.mas_file)
    return body
  }

  const openCreateModal = () => {
    resetForm()
    setProjectFormError('')
    setEditingProjectId(null)
    setProjectModalMode('create')
    setShowProjectModal(true)
  }

  const openEditModal = async (projectId) => {
    setProjectFormLoading(true)
    setProjectFormError('')
    setEditingProjectId(projectId)
    setProjectModalMode('edit')
    setShowProjectModal(true)

    try {
      const response = await fetch(`${API_BASE_URL}/api/projects/${projectId}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load project (${response.status}).`)
      }

      const projectData =
        data?.project ||
        data?.data?.project ||
        data?.data ||
        data

      setForm(normalizeProjectDetails(projectData))
    } catch (error) {
      setProjectFormError(error.message || 'Unable to load project details.')
    } finally {
      setProjectFormLoading(false)
    }
  }

  const handleProjectSubmit = async (e) => {
    e.preventDefault()
    if (projectSubmitLoading || !form.project_name.trim()) return
    const locationError = validateProjectLocation(form)
    if (locationError) { setProjectFormError(locationError); return }

    setProjectSubmitLoading(true)
    setProjectFormError('')

    try {
      const response = await fetch(
        projectModalMode === 'edit' ? `${API_BASE_URL}/api/projects/${editingProjectId}` : `${API_BASE_URL}/api/projects`,
        {
          method: projectModalMode === 'edit' ? 'PUT' : 'POST',
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: buildProjectFormData(),
        }
      )

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(
          data?.message ||
            data?.detail ||
            `Failed to ${projectModalMode === 'edit' ? 'update' : 'create'} project (${response.status}).`
        )
      }

      await refreshWorkspace()
      closeProjectModal()
    } catch (error) {
      setProjectFormError(error.message || `Unable to ${projectModalMode === 'edit' ? 'update' : 'create'} project.`)
    } finally {
      setProjectSubmitLoading(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <div className="mb-8 flex flex-col gap-4 xl:flex-row xl:items-end xl:justify-between animate-fade-up">
        <div>
          <h1 className="break-words text-2xl sm:text-[32px] font-bold text-ink-950">Welcome, {user?.name || 'User'}</h1>
          <p className="mt-1 text-[15px] text-ink-500">Select a project to continue to the dashboard.</p>
          <div className="mt-3 inline-flex items-center rounded-full border border-brand-200 bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-800">
            Projects Delivered: 50+
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-auto">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-500/70" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search projects…"
              className="input w-full sm:w-64 pl-10"
            />
          </div>
          <button onClick={openCreateModal} className="btn-primary">
            <Plus size={16} />
            New Project
          </button>
        </div>
      </div>

      {projectsLoading && (
        <div className="card mb-5 p-6 text-sm text-ink-500">
          Loading projects...
        </div>
      )}

      {deleteError && (
        <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {deleteError}
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
        {filtered.map((p, i) => (
          <div
            key={p.id}
            className="group card flex flex-col border-t-2 border-t-brand-400 p-5 animate-fade-up"
            style={{ animationDelay: `${i * 40}ms` }}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="truncate text-lg font-bold text-ink-950">{p.name}</h3>
                {p.client && <p className="text-sm font-medium text-ink-500">{p.client}</p>}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <StatusBadge status={p.status} />
                <button
                  onClick={() => openEditModal(p.id)}
                  className="hidden h-7 w-7 items-center justify-center rounded-md text-ink-500 hover:bg-canvas-100 group-hover:flex"
                >
                  <Pencil size={14} />
                </button>
                <button
                  onClick={() => setProjectPendingDelete(p)}
                  disabled={deleteLoadingId === p.id}
                  className="hidden h-7 w-7 items-center justify-center rounded-md text-rose-500 hover:bg-rose-50 group-hover:flex"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>

            <div className="mt-4 flex-1 space-y-2.5 text-sm text-ink-600">
              <div className="flex items-start gap-2">
                <MapPin size={15} className="mt-0.5 shrink-0 text-ink-500/70" />
                <span className="line-clamp-2">{p.location}</span>
              </div>
              <div className="flex items-center gap-2">
                <Calendar size={15} className="shrink-0 text-ink-500/70" />
                <span>
                  Started: <span className="num">{formatDate(p.started)}</span>
                </span>
              </div>
              {p.hasWorkOrder && (
                <div className="flex items-center gap-2 text-brand-600">
                  <FileCheck2 size={15} className="shrink-0" />
                  <span className="font-medium">Work order attached</span>
                </div>
              )}
            </div>

            <button onClick={() => openProject(p.id)} className="btn-primary mt-5 w-full">
              Select Project
            </button>
          </div>
        ))}

        {!projectsLoading && filtered.length === 0 && (
          <div className="col-span-full card p-16 text-center text-ink-500">
            No projects match "{query}".
          </div>
        )}
      </div>

      <Modal
        open={showProjectModal}
        onClose={closeProjectModal}
        title={projectModalMode === 'edit' ? 'Edit Project' : 'Create New Project'}
        width="max-w-4xl"
      >
        {projectFormLoading ? (
          <div className="py-12 text-center text-sm text-ink-500">Loading project details...</div>
        ) : (
        <form onSubmit={handleProjectSubmit} className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="label">Project Name</label>
              <input
                className="input"
                value={form.project_name}
                onChange={(e) => setForm({ ...form, project_name: e.target.value })}
                placeholder="e.g. Lodha Park"
                required
                autoFocus
              />
            </div>
            <div>
              <label className="label">Client Name</label>
              <input
                className="input"
                value={form.client_name}
                onChange={(e) => setForm({ ...form, client_name: e.target.value })}
                placeholder="e.g. Lodha Group"
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="label">No. of Floors</label>
              <input
                className="input"
                value={form.floor}
                onChange={(e) => setForm({ ...form, floor: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Est. Value</label>
              <input
                className="input"
                value={form.estimate_value}
                onChange={(e) => setForm({ ...form, estimate_value: e.target.value })}
                placeholder="₹"
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="label">Number of Flats</label>
              <input
                type="number"
                className="input"
                value={form.flats}
                onChange={(e) => setForm({ ...form, flats: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Refuse per Flat</label>
              <input
                type="number"
                className="input"
                value={form.refuge_flat}
                onChange={(e) => setForm({ ...form, refuge_flat: e.target.value })}
              />
            </div>
            <div>
              <label className="label">Toilets per Flat</label>
              <input
                type="number"
                className="input"
                value={form.toilets}
                onChange={(e) => setForm({ ...form, toilets: e.target.value })}
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="label">Start Date</label>
              <input
                type="date"
                className="input"
                value={formatDateInput(form.project_startdate)}
                onChange={(e) => setForm({ ...form, project_startdate: e.target.value })}
              />
            </div>
            <div>
              <label className="label">WO Number</label>
              <input
                className="input"
                value={form.wo_number}
                onChange={(e) => setForm({ ...form, wo_number: e.target.value })}
                placeholder="Optional"
              />
            </div>
          </div>

          <ProjectLocationPicker
            form={form}
            onChange={setForm}
            disabled={projectSubmitLoading}
          />

          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="label">PR / PO Tracking</label>
              <textarea
                className="input min-h-[110px] py-3"
                value={form.pr_po_tracking}
                onChange={(e) => setForm({ ...form, pr_po_tracking: e.target.value })}
                placeholder="Comma-separated values"
              />
            </div>
            <div>
              <label className="label">Samples</label>
              <textarea
                className="input min-h-[110px] py-3"
                value={form.samples}
                onChange={(e) => setForm({ ...form, samples: e.target.value })}
                placeholder="Comma-separated values"
              />
            </div>
            <div>
              <label className="label">ML Management</label>
              <textarea
                className="input min-h-[110px] py-3"
                value={form.ml_management}
                onChange={(e) => setForm({ ...form, ml_management: e.target.value })}
                placeholder="Comma-separated values"
              />
            </div>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="label">Upload Work Order</label>
              <input
                ref={workOrderInputRef}
                type="file"
                className="hidden"
                onChange={(e) => setForm({ ...form, work_order_file: e.target.files?.[0] || null })}
              />
              <button
                type="button"
                onClick={() => workOrderInputRef.current?.click()}
                className="flex min-h-[120px] w-full flex-col items-center justify-center rounded-2xl border border-dashed border-canvas-200 bg-canvas-50 px-4 py-6 text-center hover:bg-canvas-100"
              >
                <Upload size={24} className="text-ink-500" />
                <p className="mt-3 text-sm font-medium text-ink-800">
                  {form.work_order_file ? form.work_order_file.name : 'Drag and drop or click to upload'}
                </p>
              </button>
            </div>
            <div>
              <label className="label">Upload MAS File</label>
              <input
                ref={masFileInputRef}
                type="file"
                className="hidden"
                onChange={(e) => setForm({ ...form, mas_file: e.target.files?.[0] || null })}
              />
              <button
                type="button"
                onClick={() => masFileInputRef.current?.click()}
                className="flex min-h-[120px] w-full flex-col items-center justify-center rounded-2xl border border-dashed border-canvas-200 bg-canvas-50 px-4 py-6 text-center hover:bg-canvas-100"
              >
                <Upload size={24} className="text-ink-500" />
                <p className="mt-3 text-sm font-medium text-ink-800">
                  {form.mas_file ? form.mas_file.name : 'Drag and drop or click to upload'}
                </p>
              </button>
            </div>
          </div>

          {projectFormError && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {projectFormError}
            </div>
          )}

          <div className="flex flex-wrap justify-end gap-3 pt-2">
            <button type="button" onClick={closeProjectModal} className="btn-secondary" disabled={projectSubmitLoading}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={projectSubmitLoading}>
              {projectSubmitLoading
                ? projectModalMode === 'edit'
                  ? 'Saving Changes…'
                  : 'Creating Project…'
                : projectModalMode === 'edit'
                  ? 'Save Changes'
                  : 'Create Project'}
            </button>
          </div>
        </form>
        )}
      </Modal>

      <Modal
        open={Boolean(projectPendingDelete)}
        onClose={() => {
          if (!deleteLoadingId) setProjectPendingDelete(null)
        }}
        title="Delete Project"
        description={`Are you sure you want to delete ${projectPendingDelete?.name || 'this project'}? This action cannot be undone.`}
        width="max-w-md"
      >
        <div className="space-y-4">
          {deleteError && projectPendingDelete && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
              {deleteError}
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => setProjectPendingDelete(null)}
              className="btn-secondary"
              disabled={Boolean(deleteLoadingId)}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => handleDeleteProject(projectPendingDelete.id)}
              className="btn-danger"
              disabled={Boolean(deleteLoadingId)}
            >
              {deleteLoadingId ? 'Deleting…' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
