import React, { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { Download, Edit3 } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import { downloadInstallationPdf } from '../lib/installationPdf'
import { createInstallationSheetsFromRows } from '../lib/installationExcel'

const InstallationSheetEditor = lazy(() => import('../components/InstallationSheetEditor'))

const API_BASE_URL = 'https://api.madhuram.enterprises'

function formatDateTime(value) {
  if (!value) return '-'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
}

function getActorName(value) {
  if (!value) return '-'
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim() || '-'
  if (typeof value !== 'object') return String(value)
  const name = value.name || value.user_name || value.full_name || [value.first_name, value.last_name].filter(Boolean).join(' ') || value.username || value.email || value.id || value.user_id
  return name ? String(name) : '-'
}

function normalizeInstallationDetail(payload, fallbackProjectName) {
  const source = payload?.installation || payload?.data?.installation || payload?.data || payload || {}
  const location = source?.location && typeof source.location === 'object' ? source.location : {}
  const items = Array.isArray(source?.item_description)
    ? source.item_description
    : Array.isArray(source?.items)
      ? source.items
      : []

  return {
    raw: source,
    recordId: source?.id || source?.uuid || '',
    installationId: source?.installation_no || source?.installation_id || source?.id || '-',
    projectId: source?.project_id || '-',
    sampleId: source?.sample_id || '-',
    building: source?.building_name || source?.project_name || fallbackProjectName || '-',
    site: source?.site_name || source?.location_name || location?.coordinates || '-',
    flats: source?.flats ?? location?.flat_no ?? '-',
    floors: location?.floor ?? source?.floor ?? source?.floors ?? '-',
    workDone: source?.work_done || '-',
    createdAt: source?.created_at || source?.date || '',
    updatedAt: source?.updated_at || '',
    createdBy: getActorName(source?.created_by_name ?? source?.created_by?.name ?? source?.created_by ?? source?.createdBy),
    updatedBy: getActorName(source?.updated_by_name ?? source?.updated_by?.name ?? source?.updated_by ?? source?.updatedBy),
    block: location?.block || '-',
    wing: location?.wing || '-',
    coordinates: location?.coordinates || '-',
    items,
  }
}

export default function InstallationPreview() {
  const { id, installationId } = useParams()
  const navigate = useNavigate()
  const { projects, authToken } = useApp()
  const project = projects.find((entry) => String(entry.id) === String(id))
  const projectName = project?.name || 'Project'

  const [installation, setInstallation] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [downloadLoading, setDownloadLoading] = useState(false)
  const previewSheets = useMemo(
    () => (installation ? createInstallationSheetsFromRows(installation.items) : undefined),
    [installation]
  )

  useEffect(() => {
    const loadInstallation = async () => {
      if (!installationId) return

      setLoading(true)
      setError('')

      try {
        const installationResponse = await fetch(`${API_BASE_URL}/api/installation/${installationId}`, {
          headers: {
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
        })

        const installationText = await installationResponse.text()
        const installationData = installationText ? JSON.parse(installationText) : null

        if (!installationResponse.ok) {
          throw new Error(installationData?.message || installationData?.detail || `Failed to load installation (${installationResponse.status}).`)
        }

        setInstallation(normalizeInstallationDetail(installationData, projectName))
      } catch (nextError) {
        setError(nextError.message || 'Unable to load installation preview.')
      } finally {
        setLoading(false)
      }
    }

    loadInstallation()
  }, [installationId, authToken, projectName])

  const handleDownload = async () => {
    if (!installation?.raw) return
    setDownloadLoading(true)
    try {
      downloadInstallationPdf(installation.raw)
    } finally {
      setDownloadLoading(false)
    }
  }

  const handleEdit = () => {
    const nextInstallationId = installation?.raw?.installation_id || installationId
    navigate(`/projects/${id}/installations/${nextInstallationId}/edit`)
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: projectName, to: `/projects/${id}` },
          { label: 'Installations', to: `/projects/${id}/installations` },
          { label: 'Preview' },
        ]}
        title="Installation Preview"
        description="Detailed view and attachment inspection"
        actions={
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => navigate(`/projects/${id}/installations`)} className="btn-secondary">
              Back
            </button>
            <button type="button" onClick={handleEdit} className="btn-secondary" disabled={!installation}>
              <Edit3 size={15} />
              Edit
            </button>
            <button type="button" onClick={handleDownload} className="btn-primary" disabled={downloadLoading || !installation}>
              <Download size={15} />
              {downloadLoading ? 'Downloading…' : 'Download PDF'}
            </button>
          </div>
        }
      />

      {error ? <div className="mb-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div> : null}

      {loading ? (
        <div className="card p-8 text-sm text-ink-500">Loading installation preview...</div>
      ) : installation ? (
        <div className="card overflow-hidden p-7">
          <div className="flex flex-col gap-4 border-b border-canvas-200 pb-6 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <h2 className="text-[24px] font-bold text-ink-950">{`Installation #${installation.installationId}`}</h2>
              <p className="mt-1 text-[14px] text-ink-500">Showing the saved installation data from the installation record.</p>
            </div>
            <div className="inline-flex items-center rounded-full bg-brand-50 px-4 py-2 text-sm font-semibold text-brand-800">
              ID: {installation.installationId}
            </div>
          </div>

          <div className="mt-7 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-[20px] border border-canvas-200 bg-white p-5">
              <p className="text-sm text-ink-500">Project ID</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{installation.projectId}</p>
            </div>
            <div className="rounded-[20px] border border-canvas-200 bg-white p-5">
              <p className="text-sm text-ink-500">Sample ID</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{installation.sampleId}</p>
            </div>
            <div className="rounded-[20px] border border-canvas-200 bg-white p-5">
              <p className="text-sm text-ink-500">Created</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{formatDateTime(installation.createdAt)}</p>
            </div>
            <div className="rounded-[20px] border border-canvas-200 bg-white p-5">
              <p className="text-sm text-ink-500">Updated</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{formatDateTime(installation.updatedAt)}</p>
            </div>
            <div className="rounded-[20px] border border-canvas-200 bg-white p-5">
              <p className="text-sm text-ink-500">Created By</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{installation.createdBy}</p>
            </div>
            <div className="rounded-[20px] border border-canvas-200 bg-white p-5">
              <p className="text-sm text-ink-500">Updated By</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{installation.updatedBy}</p>
            </div>
            <div className="rounded-[20px] border border-canvas-200 bg-white p-5">
              <p className="text-sm text-ink-500">Building</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{installation.building}</p>
            </div>
            <div className="rounded-[20px] border border-canvas-200 bg-white p-5">
              <p className="text-sm text-ink-500">Site</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{installation.site}</p>
            </div>
            <div className="rounded-[20px] border border-canvas-200 bg-white p-5">
              <p className="text-sm text-ink-500">Flats</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{installation.flats}</p>
            </div>
            <div className="rounded-[20px] border border-canvas-200 bg-white p-5">
              <p className="text-sm text-ink-500">Floors</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{installation.floors}</p>
            </div>
            <div className="rounded-[20px] border border-canvas-200 bg-white p-5">
              <p className="text-sm text-ink-500">Work Done</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{installation.workDone}</p>
            </div>
          </div>

          <div className="mt-7 grid gap-4 md:grid-cols-4">
            <div className="rounded-[20px] border border-canvas-200 bg-white p-5">
              <p className="text-sm text-ink-500">Floor</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{installation.floors}</p>
            </div>
            <div className="rounded-[20px] border border-canvas-200 bg-white p-5">
              <p className="text-sm text-ink-500">Block</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{installation.block}</p>
            </div>
            <div className="rounded-[20px] border border-canvas-200 bg-white p-5">
              <p className="text-sm text-ink-500">Wing</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{installation.wing}</p>
            </div>
            <div className="rounded-[20px] border border-canvas-200 bg-white p-5">
              <p className="text-sm text-ink-500">Coordinates</p>
              <p className="mt-2 text-[14px] font-semibold text-ink-950">{installation.coordinates}</p>
            </div>
          </div>

          <div className="mt-7">
            <Suspense fallback={<div className="rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-sm text-brand-700">Loading Excel preview...</div>}>
              <InstallationSheetEditor
                initialSheets={previewSheets}
                initialFileName={`installation-${installation.installationId}.xlsx`}
                title="Installation Excel"
                readOnly
              />
            </Suspense>
          </div>

          {/* Keep the detailed allocation table for Rustomjee-style flat-wise records. */}
          {installation.items.some((item) => Array.isArray(item?.flats) && item.flats.length > 0) ? <div className="mt-7 overflow-hidden rounded-[20px] border border-canvas-200">
            <div className="overflow-auto">
              <table className="min-w-full border-collapse">
                <thead>
                  <tr className="bg-canvas-50">
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Sr No</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Item No</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Item Code</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Item Name</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Description</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Brand</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Specification</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[13px] font-semibold text-ink-500">Unit</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-right text-[13px] font-semibold text-ink-500">Quantity</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-right text-[13px] font-semibold text-ink-500">Value</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-right text-[13px] font-semibold text-ink-500">Issued Qty</th>
                  </tr>
                </thead>
                <tbody>
                  {installation.items.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="px-5 py-12 text-center text-sm text-ink-500">No installation items found.</td>
                    </tr>
                  ) : (
                    installation.items.map((item, index) => {
                      const flatAllocations = Array.isArray(item?.flats) ? item.flats : []
                      return (
                        <React.Fragment key={`${item?.boq_id || item?.item_no || item?.item_code || index}-${index}`}>
                          <tr>
                            <td className="border-b border-canvas-200 px-5 py-5 text-[15px] font-semibold text-ink-950">{item?.sr_no ?? index + 1}</td>
                            <td className="border-b border-canvas-200 px-5 py-5 text-[15px] font-semibold text-ink-950">{item?.item_no || '—'}</td>
                            <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-ink-800">{item?.item_code || '—'}</td>
                            <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-ink-800">{item?.item_name || '—'}</td>
                            <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-ink-800">{item?.description || '—'}</td>
                            <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-ink-800">{item?.brand_name || '—'}</td>
                            <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-ink-800">{item?.specification || '—'}</td>
                            <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-ink-800">{item?.unit || '—'}</td>
                            <td className="border-b border-canvas-200 px-5 py-5 text-right text-[15px] text-ink-800">{item?.quantity ?? 0}</td>
                            <td className="border-b border-canvas-200 px-5 py-5 text-right text-[15px] text-ink-800">{item?.value ?? 0}</td>
                            <td className="border-b border-canvas-200 px-5 py-5 text-right text-[15px] font-semibold text-ink-950">{item?.issued_qty ?? item?.boq_issued_qty ?? 0}</td>
                          </tr>
                          {flatAllocations.length ? (
                            <tr>
                              <td colSpan={11} className="border-b border-canvas-200 bg-canvas-50/60 px-5 py-4">
                                <p className="mb-3 text-[13px] font-semibold uppercase tracking-[0.08em] text-ink-500">Flat-wise Allocation</p>
                                <div className="overflow-auto rounded-xl border border-canvas-200 bg-white">
                                  <table className="min-w-[600px] border-collapse">
                                    <thead>
                                      <tr className="bg-canvas-50">
                                        <th className="border-b border-canvas-200 px-4 py-2.5 text-left text-[12px] font-semibold text-ink-500">Flat No</th>
                                        <th className="border-b border-canvas-200 px-4 py-2.5 text-right text-[12px] font-semibold text-ink-500">C+K</th>
                                        <th className="border-b border-canvas-200 px-4 py-2.5 text-right text-[12px] font-semibold text-ink-500">M</th>
                                        <th className="border-b border-canvas-200 px-4 py-2.5 text-right text-[12px] font-semibold text-ink-500">Total</th>
                                      </tr>
                                    </thead>
                                    <tbody>
                                      {flatAllocations.map((flat, flatIndex) => (
                                        <tr key={`${item?.item_no || index}-${flat?.flat_no || flatIndex}`}>
                                          <td className="border-b border-canvas-200 px-4 py-3 text-[14px] font-semibold text-ink-950">{flat?.flat_no || '-'}</td>
                                          <td className="border-b border-canvas-200 px-4 py-3 text-right text-[14px] text-ink-800">{flat?.['C+K'] ?? 0}</td>
                                          <td className="border-b border-canvas-200 px-4 py-3 text-right text-[14px] text-ink-800">{flat?.M ?? 0}</td>
                                          <td className="border-b border-canvas-200 px-4 py-3 text-right text-[14px] font-semibold text-ink-950">{flat?.Total ?? 0}</td>
                                        </tr>
                                      ))}
                                    </tbody>
                                  </table>
                                </div>
                              </td>
                            </tr>
                          ) : null}
                        </React.Fragment>
                      )
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div> : null}

        </div>
      ) : null}
    </div>
  )
}
