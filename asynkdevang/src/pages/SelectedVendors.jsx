import React, { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { CheckCircle2, Edit3, Eye } from 'lucide-react'
import { useApp } from '../context/AppContext'
import Modal from '../components/Modal'
import PageHeader from '../components/PageHeader'
import RecordHistoryPanel from '../components/RecordHistoryPanel'

const API_BASE_URL = 'https://api.madhuram.enterprises'

function formatDate(value) {
  if (!value) return '-'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return String(value)
  return parsed.toLocaleDateString('en-GB')
}

function normalizeVendorComparison(entry, index) {
  const pricelist = Array.isArray(entry?.pricelist)
    ? entry.pricelist
    : Array.isArray(entry?.price_list)
      ? entry.price_list
      : Array.isArray(entry?.items)
        ? entry.items
        : []
  const prSource = entry?.pr || entry?.purchase_request || entry?.purchaseRequest || entry?.raw?.pr || entry?.raw?.purchase_request || {}
  const resolvedPrNo =
    entry?.pr_no ||
    entry?.pr_number ||
    entry?.prNo ||
    prSource?.pr_number ||
    prSource?.pr_no ||
    prSource?.number ||
    prSource?.prNo ||
    '-'
  const vendorList = Array.isArray(entry?.vendorlist) ? entry.vendorlist : Array.isArray(entry?.vendor_list) ? entry.vendor_list : []
  const approvedVendorValue = entry?.approved_vendor || entry?.approved_vendor_id || entry?.vendor_id || null
  const approvedVendorId = typeof approvedVendorValue === 'object'
    ? approvedVendorValue?.id || approvedVendorValue?.vendor_id
    : approvedVendorValue
  const approvedVendorFromList = vendorList.find((vendor) => String(vendor?.vendor_id || vendor?.id || '') === String(approvedVendorId))
  const approvedVendorObject = typeof approvedVendorValue === 'object' ? approvedVendorValue : entry?.approved_vendor_details
  const vendorSource = approvedVendorObject || approvedVendorFromList || entry?.vendor || {}
  const approvedVendorCompanyName =
    entry?.vendor_company_name ||
    entry?.company_name ||
    entry?.vendor_company ||
    vendorSource?.vendor_company_name ||
    vendorSource?.company_name ||
    vendorSource?.company ||
    '-'
  const approvedVendorContactName =
    entry?.contact_name ||
    entry?.contact_person ||
    entry?.primary_contact_name ||
    vendorSource?.contact_name ||
    vendorSource?.contact_person ||
    vendorSource?.primary_contact_name ||
    vendorSource?.vendor_name ||
    vendorSource?.name ||
    '-'

  return {
    id: entry?.id || entry?.comparison_id || `comparison-${index + 1}`,
    vendorId: approvedVendorId || vendorSource?.id || vendorSource?.vendor_id || '-',
    prNo: resolvedPrNo,
    approvedVendorName:
      entry?.approved_vendor_name ||
      entry?.vendor_name ||
      approvedVendorObject?.vendor_name ||
      approvedVendorObject?.name ||
      approvedVendorFromList?.vendor_name ||
      approvedVendorFromList?.name ||
      '-',
    approvedVendorContactName,
    approvedVendorCompanyName,
    itemCount: pricelist.length,
    totalAmount: pricelist.reduce((sum, item) => sum + (Number(item?.amount) || 0), 0),
    status: entry?.status || (entry?.approved_vendor ? 'Submitted' : 'Draft'),
    createdAt: entry?.created_at || entry?.date || entry?.updated_at || '',
    updatedAt: entry?.updated_at || '',
    raw: entry,
  }
}

function StatusPill({ status }) {
  const normalized = String(status || 'Draft')
  const isSubmitted = normalized.toLowerCase().includes('submit')
  return (
    <span
      className={`inline-flex items-center rounded-full border px-3 py-1 text-sm font-semibold ${
        isSubmitted
          ? 'border-emerald-200 bg-emerald-100 text-emerald-800'
          : 'border-amber-200 bg-amber-50 text-amber-700'
      }`}
    >
      {normalized}
    </span>
  )
}

function asCurrency(value) {
  const amount = Number(value)
  if (!Number.isFinite(amount)) return '-'
  return amount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function recalculateVendorRow(row, changedKey, changedValue) {
  const next = { ...row, [changedKey]: changedValue }
  const quantity = Number(next.quantity) || 0
  const rate = Number(next.rate) || 0
  const baseAmount = quantity * rate
  const discountPercentage = Number(next.discountPercentage) || 0

  if (changedKey === 'discountPercentage') {
    next.discountAmount = (baseAmount * discountPercentage) / 100
  }

  const discountAmount = Number(next.discountAmount) || 0
  const taxableAmount = Math.max(0, baseAmount - discountAmount)
  const sgstPercentage = Number(next.sgstPercentage) || 0
  const cgstPercentage = Number(next.cgstPercentage) || 0
  next.sgstAmount = (taxableAmount * sgstPercentage) / 100
  next.cgstAmount = (taxableAmount * cgstPercentage) / 100
  next.totalAmount = taxableAmount + next.sgstAmount + next.cgstAmount
  return next
}

function normalizeEditableRows(pricelist) {
  return (Array.isArray(pricelist) ? pricelist : []).map((item, index) => {
    const quantity = Number(item?.total_qty) || 0
    const rate = Number(item?.rate) || 0
    const discountPercentage = Number(item?.discount) || 0
    const discountAmount = (quantity * rate * discountPercentage) / 100
    const taxableAmount = Math.max(0, quantity * rate - discountAmount)
    const sgstPercentage = Number(item?.sgst) || 0
    const cgstPercentage = Number(item?.cgst) || 0
    const sgstAmount = (taxableAmount * sgstPercentage) / 100
    const cgstAmount = (taxableAmount * cgstPercentage) / 100

    return {
      id: `${item?.item_no || item?.item_code || index}-${index}`,
      itemNo: item?.item_no || '',
      itemCode: item?.item_code || '',
      description: item?.item_description || '',
      quantity,
      rate,
      discountPercentage,
      discountAmount,
      sgstPercentage,
      sgstAmount,
      cgstPercentage,
      cgstAmount,
      totalAmount: Number(item?.amount) || taxableAmount + sgstAmount + cgstAmount,
      raw: item,
    }
  })
}

export default function SelectedVendors() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { projects, authToken } = useApp()
  const project = projects.find((entry) => String(entry.id) === String(id))
  const name = project?.name || 'Project'

  const [selectedVendors, setSelectedVendors] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [selectedVendorDetail, setSelectedVendorDetail] = useState(null)
  const [editVendorDetail, setEditVendorDetail] = useState(null)
  const [editRows, setEditRows] = useState([])
  const [editLoading, setEditLoading] = useState(false)
  const [editSaving, setEditSaving] = useState(false)
  const [editError, setEditError] = useState('')

  const loadSelectedVendors = async () => {
    if (!id) return

    setLoading(true)
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/vendor-comparison-finalize/project/${id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (response.status === 404) {
        setSelectedVendors([])
        return
      }

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load selected vendors (${response.status}).`)
      }

      const source = Array.isArray(data)
        ? data
        : data?.vendor_comparisons || data?.finalized_vendor_comparisons || data?.data?.vendor_comparisons || data?.data?.finalized_vendor_comparisons || data?.data || data?.items || data?.results || []

      setSelectedVendors((Array.isArray(source) ? source : []).map(normalizeVendorComparison))
    } catch (nextError) {
      setError(nextError.message || 'Unable to load selected vendors.')
      setSelectedVendors([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadSelectedVendors()
  }, [authToken, id])

  const handleEditSelectedVendor = async (entry) => {
    if (!entry?.id) return

    setEditLoading(true)
    setEditSaving(false)
    setEditError('')
    setEditVendorDetail(null)
    setEditRows([])

    try {
      const response = await fetch(`${API_BASE_URL}/api/vendor-comparison/${entry.id}`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load vendor comparison (${response.status}).`)
      }

      const raw = data?.vendor_comparison || data?.data?.vendor_comparison || data?.data || data || {}
      setEditVendorDetail(normalizeVendorComparison(raw, 0))
      setEditRows(normalizeEditableRows(raw?.pricelist))
    } catch (nextError) {
      setEditError(nextError.message || 'Unable to load vendor comparison for editing.')
    } finally {
      setEditLoading(false)
    }
  }

  const handleEditRowChange = (rowId, key, value) => {
    setEditRows((current) => current.map((row) => (row.id === rowId ? recalculateVendorRow(row, key, value) : row)))
  }

  const handleSaveEditedVendor = async () => {
    if (!editVendorDetail?.id) return

    setEditSaving(true)
    setEditError('')

    try {
      const source = editVendorDetail.raw || {}
      const payload = {
        ...source,
        project_id: Number(source?.project_id || id) || 0,
        pr_no: Number(source?.pr_no || editVendorDetail.prNo) || 0,
        approved_vendor: Number(source?.approved_vendor || source?.approved_vendor_id || source?.vendor_id) || 0,
        pricelist: editRows.map((row) => ({
          vendor_id: Number(row?.raw?.vendor_id || source?.approved_vendor || source?.approved_vendor_id || source?.vendor_id) || 0,
          vendor_name: row?.raw?.vendor_name || editVendorDetail.approvedVendorName || '',
          item_no: row.itemNo || '',
          item_code: row.itemCode || '',
          item_description: row.description || '',
          total_qty: Number(row.quantity) || 0,
          rate: Number(row.rate) || 0,
          amount: Number(row.totalAmount) || 0,
          discount: Number(row.discountPercentage) || 0,
          sgst: Number(row.sgstPercentage) || 0,
          cgst: Number(row.cgstPercentage) || 0,
        })),
      }

      const response = await fetch(`${API_BASE_URL}/api/vendor-comparison/${editVendorDetail.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
        body: JSON.stringify(payload),
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null
      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to update vendor comparison (${response.status}).`)
      }

      setEditVendorDetail(null)
      setEditRows([])
      await loadSelectedVendors()
    } catch (nextError) {
      setEditError(nextError.message || 'Unable to update selected vendor.')
    } finally {
      setEditSaving(false)
    }
  }

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: name, to: `/projects/${id}` },
          { label: 'Vendor Comparison', to: `/projects/${id}/vendor-comparison` },
          { label: 'Selected Vendors' },
        ]}
        title="Selected Vendors"
        description="Finalized vendor selections loaded from the project finalize API."
        actions={
          <button type="button" onClick={() => navigate(`/projects/${id}/vendor-comparison`)} className="btn-secondary">
            Back
          </button>
        }
      />

      <section className="card overflow-hidden">
        {error ? (
          <div className="border-b border-canvas-200 bg-rose-50 px-7 py-3 text-sm text-rose-700">{error}</div>
        ) : null}
        {loading ? (
          <div className="px-7 py-10 text-sm text-ink-500">Loading selected vendors...</div>
        ) : selectedVendors.length === 0 ? (
          <div className="px-7 py-10 text-sm text-ink-500">No selected vendors yet.</div>
        ) : (
          <div className="p-7">
            <div className="overflow-hidden rounded-[20px] border border-canvas-200">
              <div className="overflow-auto">
                <table className="min-w-full border-collapse">
                  <thead>
                    <tr className="bg-canvas-50">
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Vendor Details</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-right text-[14px] font-semibold text-ink-500">Items</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-right text-[14px] font-semibold text-ink-500">Total</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Status</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Date</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Updated</th>
                      <th className="border-b border-canvas-200 px-5 py-4 text-right text-[14px] font-semibold text-ink-500">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedVendors.map((entry) => (
                      <tr key={`selected-${entry.id}`}>
                        <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-ink-800">
                          <div className="flex items-center gap-2">
                            <CheckCircle2 size={16} className="text-emerald-600" />
                            <div>
                              <p className="font-semibold text-ink-950">{entry.approvedVendorContactName || entry.approvedVendorName || '-'}</p>
                              <p className="text-[13px] text-ink-500">ID: {entry.vendorId || '-'}</p>
                              <p className="text-[13px] text-ink-500">Company: {entry.approvedVendorCompanyName || '-'}</p>
                            </div>
                          </div>
                        </td>
                        <td className="border-b border-canvas-200 px-5 py-5 text-right text-[15px] text-ink-950">{entry.itemCount}</td>
                        <td className="border-b border-canvas-200 px-5 py-5 text-right text-[15px] text-ink-950">
                          {entry.totalAmount ? entry.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}
                        </td>
                        <td className="border-b border-canvas-200 px-5 py-5">
                          <StatusPill status={entry.status} />
                        </td>
                        <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-ink-800">{formatDate(entry.createdAt)}</td>
                        <td className="border-b border-canvas-200 px-5 py-5 text-[15px] text-ink-800">{formatDate(entry.updatedAt)}</td>
                        <td className="border-b border-canvas-200 px-5 py-5">
                          <div className="flex flex-wrap justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedVendorDetail(entry)}
                              className="inline-flex items-center gap-2 rounded-[14px] border border-canvas-200 bg-white px-4 py-2 text-[14px] font-semibold text-ink-900 shadow-soft transition hover:border-brand-200 hover:text-brand-700"
                            >
                              <Eye size={15} />
                              View
                            </button>
                            <button
                              type="button"
                              onClick={() => handleEditSelectedVendor(entry)}
                              className="inline-flex items-center gap-2 rounded-[14px] border border-canvas-200 bg-white px-4 py-2 text-[14px] font-semibold text-ink-900 shadow-soft transition hover:border-brand-200 hover:text-brand-700"
                            >
                              <Edit3 size={15} />
                              Edit
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </section>

      <Modal
        open={Boolean(editVendorDetail) || editLoading}
        onClose={() => {
          if (!editSaving && !editLoading) {
            setEditVendorDetail(null)
            setEditRows([])
            setEditError('')
          }
        }}
        title={editVendorDetail ? `Edit Vendor - ${editVendorDetail.approvedVendorName || ''}` : 'Edit Vendor'}
        description="Update finalized vendor prices and taxes."
        width="max-w-6xl"
      >
        {editLoading ? (
          <div className="py-10 text-center text-[15px] text-ink-500">Loading vendor comparison details...</div>
        ) : editVendorDetail ? (
          <div className="space-y-6">
            {editError ? (
              <div className="rounded-[18px] border border-rose-200 bg-rose-50 px-4 py-3 text-[14px] text-rose-700">{editError}</div>
            ) : null}

            <div className="grid gap-4 md:grid-cols-3">
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">PR No</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{editVendorDetail.prNo}</p>
              </div>
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Vendor</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{editVendorDetail.approvedVendorName}</p>
              </div>
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Items</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{editRows.length}</p>
              </div>
            </div>

            <div className="overflow-hidden rounded-[20px] border border-canvas-200">
              <div className="overflow-auto">
                <table className="min-w-[1360px] border-collapse">
                  <thead>
                    <tr className="bg-canvas-50">
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Item No</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Item Code</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Description</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Qty</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Rate</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Discount %</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Discount Amt</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">SGST %</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">SGST Amt</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">CGST %</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">CGST Amt</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {editRows.map((row) => (
                      <tr key={row.id}>
                        <td className="border-b border-canvas-200 px-4 py-4 text-[14px] font-semibold text-ink-950">{row.itemNo || '-'}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-900">{row.itemCode || '-'}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{row.description || '-'}</td>
                        <td className="border-b border-canvas-200 px-4 py-4">
                          <input type="number" min="0" step="0.01" className="input h-[42px] min-w-[90px] text-right" value={row.quantity} onChange={(event) => handleEditRowChange(row.id, 'quantity', event.target.value)} />
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-4">
                          <input type="number" min="0" step="0.01" className="input h-[42px] min-w-[110px] text-right" value={row.rate} onChange={(event) => handleEditRowChange(row.id, 'rate', event.target.value)} />
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-4">
                          <input type="number" min="0" step="0.01" className="input h-[42px] min-w-[100px] text-right" value={row.discountPercentage} onChange={(event) => handleEditRowChange(row.id, 'discountPercentage', event.target.value)} />
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{asCurrency(row.discountAmount)}</td>
                        <td className="border-b border-canvas-200 px-4 py-4">
                          <input type="number" min="0" step="0.01" className="input h-[42px] min-w-[100px] text-right" value={row.sgstPercentage} onChange={(event) => handleEditRowChange(row.id, 'sgstPercentage', event.target.value)} />
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{asCurrency(row.sgstAmount)}</td>
                        <td className="border-b border-canvas-200 px-4 py-4">
                          <input type="number" min="0" step="0.01" className="input h-[42px] min-w-[100px] text-right" value={row.cgstPercentage} onChange={(event) => handleEditRowChange(row.id, 'cgstPercentage', event.target.value)} />
                        </td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{asCurrency(row.cgstAmount)}</td>
                        <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] font-semibold text-ink-950">{asCurrency(row.totalAmount)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setEditVendorDetail(null)
                  setEditRows([])
                  setEditError('')
                }}
                className="btn-secondary"
                disabled={editSaving}
              >
                Cancel
              </button>
              <button type="button" onClick={handleSaveEditedVendor} className="btn-primary" disabled={editSaving}>
                {editSaving ? 'Saving...' : 'Save'}
              </button>
            </div>

            <RecordHistoryPanel
              authToken={authToken}
              section="vendor-comparison-finalize"
              entityType="vendor-comparison-finalize"
              recordId={editVendorDetail.id}
              source={editVendorDetail.raw}
            />
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(selectedVendorDetail)}
        onClose={() => setSelectedVendorDetail(null)}
        title={selectedVendorDetail ? `Selected Vendor ${selectedVendorDetail.approvedVendorName ? `- ${selectedVendorDetail.approvedVendorName}` : ''}` : 'Selected Vendor'}
        description="Detailed finalized vendor pricing for this selection."
        width="max-w-6xl"
      >
        {selectedVendorDetail ? (
          <div className="space-y-6">
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">PR No</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedVendorDetail.prNo}</p>
              </div>
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Vendor</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedVendorDetail.approvedVendorName}</p>
              </div>
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Items</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{selectedVendorDetail.itemCount}</p>
              </div>
              <div className="rounded-[18px] border border-canvas-200 bg-canvas-50 p-4">
                <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-500">Date</p>
                <p className="mt-2 text-[18px] font-semibold text-ink-950">{formatDate(selectedVendorDetail.createdAt)}</p>
              </div>
            </div>

            <div className="overflow-hidden rounded-[20px] border border-canvas-200">
              <div className="overflow-auto">
                <table className="min-w-full border-collapse">
                  <thead>
                    <tr className="bg-canvas-50">
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Item No</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Item Code</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-left text-[13px] font-semibold text-ink-500">Description</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Qty</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Rate</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Discount</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">SGST</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">CGST</th>
                      <th className="border-b border-canvas-200 px-4 py-3 text-right text-[13px] font-semibold text-ink-500">Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(Array.isArray(selectedVendorDetail.raw?.pricelist) ? selectedVendorDetail.raw.pricelist : []).length ? (
                      selectedVendorDetail.raw.pricelist.map((item, itemIndex) => (
                        <tr key={`${selectedVendorDetail.id}-${itemIndex}`}>
                          <td className="border-b border-canvas-200 px-4 py-4 text-[14px] font-semibold text-ink-950">{item?.item_no || '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-900">{item?.item_code || '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-[14px] text-ink-800">{item?.item_description || '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{item?.total_qty ?? '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{item?.rate != null ? Number(item.rate).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{item?.discount != null ? Number(item.discount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{item?.sgst != null ? Number(item.sgst).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] text-ink-900">{item?.cgst != null ? Number(item.cgst).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}</td>
                          <td className="border-b border-canvas-200 px-4 py-4 text-right text-[14px] font-semibold text-ink-950">{item?.amount != null ? Number(item.amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-'}</td>
                        </tr>
                      ))
                    ) : (
                      <tr>
                        <td colSpan={9} className="px-4 py-8 text-center text-[14px] text-ink-500">
                          No finalized pricelist items found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
