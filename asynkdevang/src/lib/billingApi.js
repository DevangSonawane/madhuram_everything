// RA bills on the API (/api/billing): one record per RA bill holding the bill workbook, the
// billed quantities per BOQ item, the amounts and the bill's status.

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'https://api.madhuram.enterprises'

export class BillingApiError extends Error {
  constructor(message, status, data) {
    super(message)
    this.status = status
    this.data = data
  }
}

async function request(path, { method = 'GET', body, form, authToken } = {}) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
    },
    body: form || (body !== undefined ? JSON.stringify(body) : undefined),
  })
  const text = await response.text()
  let data = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  if (!response.ok) {
    const message = data?.error || data?.message || data?.detail || `Request failed (${response.status}).`
    throw new BillingApiError(message, response.status, data)
  }
  return data
}

const by = (user) => ({ user_id: user?.id || undefined, user_name: user?.name || undefined })

export function listBills(projectId, authToken) {
  return request(`/api/billing/project/${projectId}`, { authToken }).then((data) => (Array.isArray(data) ? data : []))
}

export function getBill(billId, authToken) {
  return request(`/api/billing/${billId}`, { authToken })
}

export function createBill(payload, { authToken, user } = {}) {
  return request('/api/billing', { method: 'POST', body: { ...payload, ...by(user) }, authToken })
}

// Send only what changed. `version` is the version that was loaded; a newer save by someone
// else makes the API answer 409 with `current_version`.
export function saveBill(billId, changes, { authToken, user } = {}) {
  return request(`/api/billing/${billId}`, { method: 'PUT', body: { ...changes, ...by(user) }, authToken })
}

export function setBillStatus(billId, status, { certifiedAmount, authToken, user } = {}) {
  const body = { status, ...by(user), ...(certifiedAmount !== undefined ? { certified_amount: certifiedAmount } : {}) }
  return request(`/api/billing/${billId}/status`, { method: 'PATCH', body, authToken })
}

export function deleteBill(billId, { authToken, user } = {}) {
  return request(`/api/billing/${billId}`, { method: 'DELETE', body: by(user), authToken })
}

export function getCumulative(projectId, { beforeRa, authToken } = {}) {
  const query = beforeRa ? `?before_ra=${beforeRa}` : ''
  return request(`/api/billing/project/${projectId}/cumulative${query}`, { authToken })
}

export function updateProjectBillingDetails(projectId, details, { authToken, user } = {}) {
  return request(`/api/projects/${projectId}/billing-details`, { method: 'PATCH', body: { ...details, ...by(user) }, authToken })
}

export const BILL_STATUSES = {
  draft: { label: 'Draft', tone: 'bg-canvas-100 text-ink-700' },
  submitted: { label: 'Submitted', tone: 'bg-brand-50 text-brand-700' },
  certified: { label: 'Certified', tone: 'bg-emerald-50 text-emerald-700' },
  paid: { label: 'Paid', tone: 'bg-emerald-600 text-white' },
}

export const LOCKED_STATUSES = ['certified', 'paid']
