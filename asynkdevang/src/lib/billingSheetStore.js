// Billing sheets are kept in the browser (IndexedDB) per project and builder,
// because there is no billing endpoint on the API yet.
const DB_NAME = 'madhuram-billing'
const STORE_NAME = 'sheets'

export const BILLING_BUILDERS = [
  { id: 'hiranandani', title: 'Hiranandani' },
  { id: 'lodha', title: 'Lodha' },
  { id: 'rustomjee', title: 'Rustomjee' },
]

function openDb() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function run(mode, action) {
  const db = await openDb()
  try {
    return await new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE_NAME, mode)
      const request = action(transaction.objectStore(STORE_NAME))
      transaction.oncomplete = () => resolve(request.result)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}

function sheetKey(projectId, builderId) {
  return `${projectId}:${builderId}`
}

// The editor reports sheets as cell matrices; they are stored in the compact cell-list form it loads from.
export function toStorableSheets(sheets) {
  const storable = (Array.isArray(sheets) ? sheets : []).map((sheet) => {
    const { data, ...rest } = sheet
    if (!Array.isArray(data)) return rest

    const celldata = []
    data.forEach((row, r) => {
      ;(row || []).forEach((cell, c) => {
        if (cell != null) celldata.push({ r, c, v: cell })
      })
    })
    return { ...rest, celldata, row: data.length, column: data[0]?.length || rest.column }
  })

  return JSON.parse(JSON.stringify(storable))
}

export function loadBillingSheet(projectId, builderId) {
  return run('readonly', (store) => store.get(sheetKey(projectId, builderId))).then((record) => record || null)
}

export function saveBillingSheet(projectId, builderId, { fileName, sheets }) {
  const record = { fileName: fileName || '', sheets: toStorableSheets(sheets), updatedAt: new Date().toISOString() }
  return run('readwrite', (store) => store.put(record, sheetKey(projectId, builderId)))
}

export function deleteBillingSheet(projectId, builderId) {
  return run('readwrite', (store) => store.delete(sheetKey(projectId, builderId)))
}

export function getSelectedBillingBuilder(projectId) {
  try {
    const value = localStorage.getItem(`madhuram-billing-builder:${projectId}`)
    return BILLING_BUILDERS.some((builder) => builder.id === value) ? value : ''
  } catch {
    return ''
  }
}

export function setSelectedBillingBuilder(projectId, builderId) {
  try {
    localStorage.setItem(`madhuram-billing-builder:${projectId}`, builderId)
  } catch {
    // Selection simply will not be remembered when storage is unavailable.
  }
}

const BUILDER_PATTERNS = [
  { id: 'hiranandani', pattern: /hiranandani|\bhgp\b/ },
  { id: 'lodha', pattern: /lodha|macrotech/ },
  { id: 'rustomjee', pattern: /rustomjee|keystone realtors/ },
]

// Works out the developer from whatever the project record says about its client / developer.
export function detectBillingBuilder(project) {
  if (!project) return ''
  const text = [
    project.developer,
    project.developer_name,
    project.builder,
    project.builder_name,
    project.client_name,
    project.client,
    project.company_name,
    project.project_name,
    project.name,
  ]
    .filter((value) => typeof value === 'string')
    .join(' ')
    .toLowerCase()
  return BUILDER_PATTERNS.find((entry) => entry.pattern.test(text))?.id || ''
}

export function clearSelectedBillingBuilder(projectId) {
  try {
    localStorage.removeItem(`madhuram-billing-builder:${projectId}`)
  } catch {
    // Nothing remembered to clear.
  }
}
