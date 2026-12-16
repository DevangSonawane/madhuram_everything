export function buildAccessUpdateRequest(userId, savedAccess, draftAccess, grantor) {
  const pages = Object.fromEntries(
    Object.entries(draftAccess.pages).filter(([key, value]) => value !== savedAccess.pages[key]),
  )
  const functions = Object.fromEntries(
    Object.entries(draftAccess.functions).filter(([key, value]) => value !== savedAccess.functions[key]),
  )
  const changes = [
    ...Object.entries(pages).map(([key, value]) => ({ type: 'page', key, value })),
    ...Object.entries(functions).map(([key, value]) => ({ type: 'function', key, value })),
  ]

  if (!changes.length) return null

  const basePath = `/api/access/user/${encodeURIComponent(userId)}`
  const audit = { granted_by: grantor.id, granted_by_name: grantor.name }

  if (changes.length === 1) {
    const { type, key, value } = changes[0]
    return {
      path: `${basePath}/${type}/${encodeURIComponent(key)}`,
      method: 'PUT',
      body: { has_access: value, ...audit },
    }
  }

  return {
    path: `${basePath}/bulk`,
    method: 'PUT',
    body: { pages, functions, ...audit },
  }
}
