import React, { useEffect, useMemo, useRef, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Plus, Search, Filter, Mail, Phone, MapPin, MoreHorizontal, Eye, Pencil, Trash2, UserPlus, X } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import Modal from '../components/Modal'
import RecordHistoryPanel from '../components/RecordHistoryPanel'
import { formatAuditDateTime } from '../lib/activityHistory'
import { buildVendorPayload, extractVendors, getVendorContacts } from '../lib/vendorApi'

const API_BASE_URL = 'https://api.madhuram.enterprises'

function asText(value, fallback = '-') {
  if (value == null) return fallback
  const text = String(value).trim()
  return text || fallback
}

function pickFirstText(...values) {
  for (const value of values) {
    if (value == null) continue
    const text = String(value).trim()
    if (text) return text
  }
  return ''
}

function joinParts(parts) {
  return parts.map((part) => pickFirstText(part)).filter(Boolean).join(', ')
}

function normalizeStatus(vendor) {
  const rawStatus = String(vendor?.status || vendor?.vendor_status || '').trim().toLowerCase()
  if (rawStatus) {
    if (rawStatus.includes('block')) return 'Blocked'
    if (rawStatus.includes('active')) return 'Active'
    return rawStatus.charAt(0).toUpperCase() + rawStatus.slice(1)
  }

  if (vendor?.is_blocked === true || vendor?.blocked === true) return 'Blocked'
  return 'Active'
}

function normalizeVendor(vendor, index) {
  const contacts = getVendorContacts(vendor)
  const primaryContact = contacts[0] || {}
  const contact = vendor?.contact && typeof vendor.contact === 'object' ? vendor.contact : {}
  const address = vendor?.address && typeof vendor.address === 'object' ? vendor.address : {}
  const location = vendor?.location && typeof vendor.location === 'object' ? vendor.location : {}
  const primaryLocation = pickFirstText(
    vendor?.location,
    vendor?.address,
    vendor?.full_address,
    vendor?.registered_address,
    vendor?.billing_address,
    vendor?.site_address
  )
  const mergedLocation =
    primaryLocation ||
    joinParts([
      location?.address,
      location?.line1,
      location?.line2,
      location?.area,
      location?.city,
      location?.state,
      location?.country,
      location?.pincode || location?.zip,
      address?.address,
      address?.line1,
      address?.line2,
      address?.area,
      address?.city,
      address?.state,
      address?.country,
      address?.pincode || address?.zip,
      vendor?.area,
      vendor?.city,
      vendor?.state,
      vendor?.country,
      vendor?.pincode || vendor?.zip || vendor?.postal_code,
    ])

  return {
    id: vendor?.id || vendor?.vendor_id || `vendor-${index + 1}`,
    name: vendor?.vendor_company_name || vendor?.company_name || vendor?.company || vendor?.vendor_name || vendor?.name || `Vendor ${index + 1}`,
    subtitle: `${contacts.length} contact${contacts.length === 1 ? '' : 's'}`,
    contacts,
    email: pickFirstText(
      primaryContact.email,
      vendor?.email,
      vendor?.email_address,
      vendor?.vendor_email,
      vendor?.company_email,
      vendor?.official_email,
      vendor?.primary_email,
      vendor?.mail,
      contact?.email,
      contact?.email_address,
      contact?.vendor_email,
      contact?.company_email,
      contact?.official_email,
      contact?.primary_email,
      contact?.mail
    ),
    phone: pickFirstText(
      primaryContact.mobileNumber,
      vendor?.phone,
      vendor?.phone_number,
      vendor?.mobile,
      vendor?.mobile_number,
      vendor?.contact_number,
      vendor?.contact_no,
      vendor?.whatsapp_number,
      contact?.phone,
      contact?.phone_number,
      contact?.mobile,
      contact?.mobile_number,
      contact?.contact_number
    ),
    location: mergedLocation,
    paymentTerms: pickFirstText(vendor?.payment_terms, vendor?.paymentTerms, vendor?.notes, vendor?.remark, vendor?.remarks),
    status: normalizeStatus(vendor),
    createdAt: vendor?.created_at || vendor?.date || '',
    updatedAt: vendor?.updated_at || '',
    raw: vendor,
  }
}

function toVendorForm(detail) {
  return {
    companyName: pickFirstText(detail?.vendor_company_name, detail?.company_name, detail?.company),
    vendorDetails: getVendorContacts(detail).map((contact) => ({
      vendorName: contact.vendorName,
      email: contact.email,
      mobileNumber: contact.mobileNumber,
    })),
    location: pickFirstText(detail?.location, detail?.address, detail?.city),
    status: String(detail?.status || 'active').toLowerCase().includes('block') ? 'blocked' : 'active',
  }
}

function StatusPill({ status }) {
  const normalized = String(status || 'Active')
  const isBlocked = normalized.toLowerCase() === 'blocked'

  return (
    <span
      className={`inline-flex items-center rounded-full border px-3 py-1 text-sm font-semibold ${
        isBlocked
          ? 'border-rose-200 bg-rose-50 text-rose-700'
          : 'border-emerald-200 bg-emerald-100 text-emerald-800'
      }`}
    >
      {normalized}
    </span>
  )
}

export default function Vendors() {
  const { id } = useParams()
  const { projects, authToken, user } = useApp()
  const project = projects.find((p) => String(p.id) === String(id))
  const name = project?.name || 'Project'

  const [vendors, setVendors] = useState([])
  const [query, setQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('All')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [showVendorModal, setShowVendorModal] = useState(false)
  const [vendorModalMode, setVendorModalMode] = useState('create')
  const [createLoading, setCreateLoading] = useState(false)
  const [openMenu, setOpenMenu] = useState(null)
  const [menuPosition, setMenuPosition] = useState(null)
  const [selectedVendorDetail, setSelectedVendorDetail] = useState(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [vendorToDelete, setVendorToDelete] = useState(null)
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [activeVendorId, setActiveVendorId] = useState(null)
  const [vendorForm, setVendorForm] = useState({
    vendorDetails: [{ vendorName: '', email: '', mobileNumber: '' }],
    companyName: '',
    location: '',
    status: 'active',
  })
  const menuRef = useRef(null)

  const loadVendors = async () => {
    setLoading(true)
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/vendors`, {
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to load vendors (${response.status}).`)
      }

      setVendors(extractVendors(data).map(normalizeVendor))
    } catch (nextError) {
      setError(nextError.message || 'Unable to load vendors.')
      setVendors([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadVendors()
  }, [authToken])

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (menuRef.current && !menuRef.current.contains(event.target)) {
        setOpenMenu(null)
        setMenuPosition(null)
      }
    }

    document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [])

  const resetVendorForm = () => {
    setVendorForm({
      vendorDetails: [{ vendorName: '', email: '', mobileNumber: '' }],
      companyName: '',
      location: '',
      status: 'active',
    })
  }

  const closeVendorModal = () => {
    if (createLoading) return
    setShowVendorModal(false)
    setActiveVendorId(null)
    setVendorModalMode('create')
    resetVendorForm()
  }

  const toggleActionMenu = (index, event) => {
    if (openMenu === index) {
      setOpenMenu(null)
      setMenuPosition(null)
      return
    }

    const rect = event.currentTarget.getBoundingClientRect()
    const menuWidth = 200
    const viewportPadding = 16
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
  }

  const fetchVendorDetail = async (vendorId) => {
    const response = await fetch(`${API_BASE_URL}/api/vendors/${vendorId}`, {
      headers: {
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
    })

    const text = await response.text()
    const data = text ? JSON.parse(text) : null
    const detail = data?.vendor || data?.data?.vendor || data?.data || data || {}

    if (!response.ok) {
      throw new Error(data?.message || data?.detail || `Failed to load vendor (${response.status}).`)
    }

    return detail
  }

  const handleCreateVendor = async () => {
    if (!vendorForm.companyName.trim()) {
      setError('Vendor company name is required.')
      return
    }

    if (!vendorForm.vendorDetails.some((contact) => contact.vendorName.trim())) {
      setError('At least one vendor name is required.')
      return
    }

    setCreateLoading(true)
    setError('')

    try {
      const response = await fetch(
        vendorModalMode === 'edit' && activeVendorId ? `${API_BASE_URL}/api/vendors/${activeVendorId}` : `${API_BASE_URL}/api/vendors`,
        {
          method: vendorModalMode === 'edit' ? 'PUT' : 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
          },
          body: JSON.stringify(buildVendorPayload({ ...vendorForm, contacts: vendorForm.vendorDetails, user })),
        }
      )

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(
          data?.message ||
            data?.detail ||
            `Failed to ${vendorModalMode === 'edit' ? 'update' : 'create'} vendor (${response.status}).`
        )
      }

      closeVendorModal()
      await loadVendors()
    } catch (nextError) {
      setError(nextError.message || `Unable to ${vendorModalMode === 'edit' ? 'update' : 'create'} vendor.`)
    } finally {
      setCreateLoading(false)
    }
  }

  const handleOpenView = async () => {
    const vendor = filteredVendors[openMenu]
    if (!vendor?.id) return

    setDetailLoading(true)
    setError('')
    closeActionMenu()

    try {
      const detail = await fetchVendorDetail(vendor.id)
      setSelectedVendorDetail(normalizeVendor(detail, 0))
    } catch (nextError) {
      setError(nextError.message || 'Unable to load vendor details.')
    } finally {
      setDetailLoading(false)
    }
  }

  const handleOpenEdit = async () => {
    const vendor = filteredVendors[openMenu]
    if (!vendor?.id) return

    setCreateLoading(true)
    setError('')
    closeActionMenu()

    try {
      const detail = await fetchVendorDetail(vendor.id)
      setActiveVendorId(vendor.id)
      setVendorModalMode('edit')
      setVendorForm(toVendorForm(detail))
      setShowVendorModal(true)
    } catch (nextError) {
      setError(nextError.message || 'Unable to load vendor details.')
    } finally {
      setCreateLoading(false)
    }
  }

  const handleOpenDelete = () => {
    const vendor = filteredVendors[openMenu]
    if (!vendor) return
    setVendorToDelete(vendor)
    closeActionMenu()
  }

  const handleDeleteVendor = async () => {
    if (!vendorToDelete?.id) return

    setDeleteLoading(true)
    setError('')

    try {
      const response = await fetch(`${API_BASE_URL}/api/vendors/${vendorToDelete.id}`, {
        method: 'DELETE',
        headers: {
          ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
        },
      })

      const text = await response.text()
      const data = text ? JSON.parse(text) : null

      if (!response.ok) {
        throw new Error(data?.message || data?.detail || `Failed to delete vendor (${response.status}).`)
      }

      setVendorToDelete(null)
      await loadVendors()
    } catch (nextError) {
      setError(nextError.message || 'Unable to delete vendor.')
    } finally {
      setDeleteLoading(false)
    }
  }

  const filteredVendors = useMemo(() => {
    return vendors.filter((vendor) => {
      const contactText = vendor.contacts.map((contact) => `${contact.vendorName} ${contact.email} ${contact.mobileNumber}`).join(' ')
      const haystack = `${vendor.name} ${vendor.subtitle} ${contactText} ${vendor.location}`.toLowerCase()
      const matchesQuery = haystack.includes(query.trim().toLowerCase())
      const matchesStatus = statusFilter === 'All' || vendor.status === statusFilter
      return matchesQuery && matchesStatus
    })
  }, [vendors, query, statusFilter])

  const totalVendors = vendors.length
  const activeVendors = vendors.filter((vendor) => vendor.status === 'Active').length
  const blockedVendors = vendors.filter((vendor) => vendor.status === 'Blocked').length

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        crumbs={[
          { label: 'Dashboard', to: `/projects/${id}` },
          { label: name, to: `/projects/${id}` },
          { label: 'Vendors' },
        ]}
        title="Vendors"
        description="Manage vendors in one place."
        actions={
          <button
            type="button"
            onClick={() => {
              setVendorModalMode('create')
              setActiveVendorId(null)
              resetVendorForm()
              setShowVendorModal(true)
            }}
            className="btn-primary"
          >
            <Plus size={15} />
            Add Vendor
          </button>
        }
      />

      <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
        <div className="card p-7">
          <p className="text-[14px] text-ink-500">Total Vendors</p>
          <p className="mt-3 text-[44px] font-bold leading-none text-ink-950">{totalVendors}</p>
          <p className="mt-4 text-[14px] text-ink-500">Across loaded scope</p>
        </div>
        <div className="card p-7">
          <p className="text-[14px] text-ink-500">Active</p>
          <p className="mt-3 text-[44px] font-bold leading-none text-ink-950">{activeVendors}</p>
          <p className="mt-4 text-[14px] text-ink-500">Ready for procurement</p>
        </div>
        <div className="card p-7">
          <p className="text-[14px] text-ink-500">Blocked</p>
          <p className="mt-3 text-[44px] font-bold leading-none text-ink-950">{blockedVendors}</p>
          <p className="mt-4 text-[14px] text-ink-500">Need review before use</p>
        </div>
      </div>

      <div className="card mt-7 overflow-hidden">
        <div className="flex flex-col gap-5 border-b border-canvas-200 p-7 xl:flex-row xl:items-center xl:justify-between">
          <div>
            <h2 className="text-[24px] font-bold text-ink-950">Vendor Directory</h2>
            <p className="mt-1 text-[14px] text-ink-500">Search and filter real vendor records.</p>
          </div>

          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative sm:w-[320px]">
              <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-400" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search vendors..."
                className="input h-[48px] pl-12"
              />
            </div>

            <div className="relative sm:w-[205px]">
              <Filter size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-400" />
              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value)}
                className="input h-[48px] appearance-none pl-12"
              >
                <option value="All">All statuses</option>
                <option value="Active">Active</option>
                <option value="Blocked">Blocked</option>
              </select>
            </div>
          </div>
        </div>

        {error ? (
          <div className="border-b border-canvas-200 bg-rose-50 px-7 py-3 text-sm text-rose-700">{error}</div>
        ) : null}

        <div className="p-7 pt-6">
          <div className="overflow-hidden rounded-[20px] border border-canvas-200">
            <div className="overflow-auto">
              <table className="min-w-full border-collapse">
                <thead>
                  <tr className="bg-canvas-50">
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Vendor</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Contact</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Location</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Created</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Updated</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-left text-[14px] font-semibold text-ink-500">Status</th>
                    <th className="border-b border-canvas-200 px-5 py-4 text-right text-[14px] font-semibold text-ink-500">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {loading ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-10 text-center text-sm text-ink-500">
                        Loading vendors...
                      </td>
                    </tr>
                  ) : filteredVendors.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-5 py-10 text-center text-sm text-ink-500">
                        No vendors found.
                      </td>
                    </tr>
                  ) : (
                    filteredVendors.map((vendor, index) => (
                      <tr key={vendor.id}>
                        <td className="border-b border-canvas-200 px-5 py-5 align-top">
                          <p className="text-[16px] font-semibold text-ink-950">{vendor.name}</p>
                          <p className="mt-1 text-[14px] text-ink-500">{asText(vendor.subtitle, '')}</p>
                        </td>
                        <td className="border-b border-canvas-200 px-5 py-5 align-top">
                          <div className="space-y-3 text-[14px] text-ink-500">
                            {vendor.contacts.map((contact, contactIndex) => (
                              <div key={`${vendor.id}-contact-${contactIndex}`} className="space-y-1">
                                <p className="font-semibold text-ink-800">{asText(contact.vendorName)}</p>
                                <div className="flex items-center gap-2">
                                  <Mail size={15} className="text-ink-400" />
                                  <span>{asText(contact.email)}</span>
                                </div>
                                <div className="flex items-center gap-2">
                                  <Phone size={15} className="text-ink-400" />
                                  <span>{asText(contact.mobileNumber)}</span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </td>
                        <td className="border-b border-canvas-200 px-5 py-5 align-top">
                          <div className="flex items-center gap-2 text-[14px] text-ink-500">
                            <MapPin size={15} className="mt-0.5 shrink-0 text-ink-400" />
                            <span>{asText(vendor.location)}</span>
                          </div>
                        </td>
                        <td className="border-b border-canvas-200 px-5 py-5 align-top text-[14px] text-ink-700">{formatAuditDateTime(vendor.createdAt)}</td>
                        <td className="border-b border-canvas-200 px-5 py-5 align-top text-[14px] text-ink-700">{formatAuditDateTime(vendor.updatedAt)}</td>
                        <td className="border-b border-canvas-200 px-5 py-5 align-top">
                          <StatusPill status={vendor.status} />
                        </td>
                        <td className="border-b border-canvas-200 px-5 py-5 text-right align-top">
                          <button
                            type="button"
                            onClick={(event) => toggleActionMenu(index, event)}
                            className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-canvas-200 bg-white text-ink-500 transition hover:bg-canvas-100"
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
      </div>

      {openMenu !== null && menuPosition ? (
        <div
          ref={menuRef}
          className="fixed z-[80] w-[200px] overflow-hidden rounded-[18px] border border-canvas-200 bg-white py-1.5 shadow-popover"
          style={{ top: `${menuPosition.top}px`, left: `${menuPosition.left}px` }}
        >
          <button
            type="button"
            onClick={handleOpenView}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100"
          >
            <Eye size={17} />
            View
          </button>
          <button
            type="button"
            onClick={handleOpenEdit}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] text-ink-800 transition hover:bg-canvas-100"
          >
            <Pencil size={17} />
            Edit
          </button>
          <button
            type="button"
            onClick={handleOpenDelete}
            className="flex w-full items-center gap-3 border-t border-canvas-200 px-4 py-2.5 text-left text-[14px] text-rose-600 transition hover:bg-rose-50"
          >
            <Trash2 size={17} />
            Delete
          </button>
        </div>
      ) : null}

      <Modal
        open={showVendorModal}
        onClose={closeVendorModal}
        title={vendorModalMode === 'edit' ? 'Edit Vendor' : 'Create Vendor'}
        description="Update vendor details and status."
        width="max-w-2xl"
      >
        <div className="space-y-5">
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <label className="label">Status</label>
              <select
                className="input"
                value={vendorForm.status}
                onChange={(event) => setVendorForm((current) => ({ ...current, status: event.target.value }))}
              >
                <option value="active">Active</option>
                <option value="blocked">Blocked</option>
              </select>
            </div>

            <div>
              <label className="label">Company Name</label>
              <input
                className="input"
                value={vendorForm.companyName}
                onChange={(event) => setVendorForm((current) => ({ ...current, companyName: event.target.value }))}
              />
            </div>

            <div>
              <label className="label">Location</label>
              <input
                className="input"
                value={vendorForm.location}
                onChange={(event) => setVendorForm((current) => ({ ...current, location: event.target.value }))}
              />
            </div>
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between gap-3">
              <label className="label mb-0">Vendor Contacts *</label>
              <button
                type="button"
                className="inline-flex items-center gap-2 text-sm font-semibold text-brand-600 hover:text-brand-700"
                onClick={() => setVendorForm((current) => ({ ...current, vendorDetails: [...current.vendorDetails, { vendorName: '', email: '', mobileNumber: '' }] }))}
              >
                <UserPlus size={16} />
                Add Contact
              </button>
            </div>
            <div className="space-y-3">
              {vendorForm.vendorDetails.map((contact, contactIndex) => (
                <div key={`vendor-contact-${contactIndex}`} className="rounded-xl border border-canvas-200 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <p className="text-sm font-semibold text-ink-800">Contact {contactIndex + 1}</p>
                    {vendorForm.vendorDetails.length > 1 ? (
                      <button type="button" className="text-ink-400 hover:text-rose-600" onClick={() => setVendorForm((current) => ({ ...current, vendorDetails: current.vendorDetails.filter((_, index) => index !== contactIndex) }))}>
                        <X size={17} />
                      </button>
                    ) : null}
                  </div>
                  <div className="grid gap-3 md:grid-cols-3">
                    <input autoFocus={contactIndex === 0} className="input" placeholder="Vendor name *" value={contact.vendorName} onChange={(event) => setVendorForm((current) => ({ ...current, vendorDetails: current.vendorDetails.map((entry, index) => index === contactIndex ? { ...entry, vendorName: event.target.value } : entry) }))} />
                    <input type="email" className="input" placeholder="Email" value={contact.email} onChange={(event) => setVendorForm((current) => ({ ...current, vendorDetails: current.vendorDetails.map((entry, index) => index === contactIndex ? { ...entry, email: event.target.value } : entry) }))} />
                    <input className="input" placeholder="Mobile number" value={contact.mobileNumber} onChange={(event) => setVendorForm((current) => ({ ...current, vendorDetails: current.vendorDetails.map((entry, index) => index === contactIndex ? { ...entry, mobileNumber: event.target.value } : entry) }))} />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-3 pt-4">
            <button type="button" onClick={closeVendorModal} className="btn-secondary" disabled={createLoading}>
              Cancel
            </button>
            <button type="button" onClick={handleCreateVendor} className="btn-primary" disabled={createLoading}>
              {createLoading ? (vendorModalMode === 'edit' ? 'Saving...' : 'Creating Vendor...') : vendorModalMode === 'edit' ? 'Save Vendor' : 'Create Vendor'}
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        open={Boolean(selectedVendorDetail)}
        onClose={() => {
          if (!detailLoading) setSelectedVendorDetail(null)
        }}
        title={selectedVendorDetail?.name || 'Vendor Details'}
        description="Single vendor detail record."
        width="max-w-2xl"
      >
        {selectedVendorDetail ? (
          <div className="grid gap-5 md:grid-cols-2">
            <div>
              <p className="text-sm text-ink-500">Company Name</p>
              <p className="mt-2 text-[17px] font-semibold text-ink-950">{asText(selectedVendorDetail.raw?.vendor_company_name || selectedVendorDetail.raw?.company_name)}</p>
            </div>
            <div className="md:col-span-2">
              <p className="text-sm text-ink-500">Vendor Contacts</p>
              <div className="mt-2 space-y-2">
                {selectedVendorDetail.contacts.map((contact, contactIndex) => (
                  <div key={`detail-contact-${contactIndex}`} className="rounded-xl border border-canvas-200 px-4 py-3 text-[15px] text-ink-800">
                    <p className="font-semibold">{asText(contact.vendorName)}</p>
                    <p className="mt-1 text-sm text-ink-500">{asText(contact.email)} · {asText(contact.mobileNumber)}</p>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <p className="text-sm text-ink-500">Location</p>
              <p className="mt-2 text-[17px] font-semibold text-ink-950">{asText(selectedVendorDetail.location)}</p>
            </div>
            <div>
              <p className="text-sm text-ink-500">Status</p>
              <div className="mt-2">
                <StatusPill status={selectedVendorDetail.status} />
              </div>
            </div>
            <div className="md:col-span-2">
              <RecordHistoryPanel
                authToken={authToken}
                section="vendors"
                entityType="vendors"
                recordId={selectedVendorDetail.id}
                source={selectedVendorDetail.raw}
              />
            </div>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={Boolean(vendorToDelete)}
        onClose={() => {
          if (!deleteLoading) setVendorToDelete(null)
        }}
        title="Delete Vendor"
        description="This action will permanently remove the vendor."
        width="max-w-md"
      >
        <div className="space-y-5">
          <p className="text-sm text-ink-600">
            Delete vendor <span className="font-semibold text-ink-950">{vendorToDelete?.name}</span>?
          </p>
          <div className="flex flex-wrap justify-end gap-3">
            <button
              type="button"
              onClick={() => setVendorToDelete(null)}
              className="btn-secondary"
              disabled={deleteLoading}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleDeleteVendor}
              className="btn-danger"
              disabled={deleteLoading}
            >
              {deleteLoading ? 'Deleting...' : 'Confirm Delete'}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  )
}
