import React, { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Search as SearchIcon, Briefcase, ClipboardList, Building2 } from 'lucide-react'
import { useApp } from '../context/AppContext'
import PageHeader from '../components/PageHeader'
import { vendors } from '../lib/data'

export default function SearchPage() {
  const { projects, setActiveProjectId } = useApp()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')

  const q = query.trim().toLowerCase()
  const matchedProjects = q ? projects.filter((p) => p.name.toLowerCase().includes(q)) : []
  const matchedVendors = q ? vendors.filter((v) => v.name.toLowerCase().includes(q)) : []

  const goProject = (id) => {
    setActiveProjectId(id)
    navigate(`/projects/${id}`)
  }

  return (
    <div className="mx-auto max-w-[900px]">
      <PageHeader title="Search" description="Find projects, vendors, and BOQ items across the workspace." />

      <div className="relative">
        <SearchIcon size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-ink-500/70" />
        <input
          autoFocus
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search anything…"
          className="input py-3.5 pl-12 text-base"
        />
      </div>

      {q && (
        <div className="mt-6 space-y-6">
          {matchedProjects.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-500">Projects</p>
              <div className="card divide-y divide-canvas-200">
                {matchedProjects.map((p) => (
                  <button
                    key={p.id}
                    onClick={() => goProject(p.id)}
                    className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-canvas-50"
                  >
                    <Briefcase size={16} className="text-brand-600" />
                    <span className="font-medium text-ink-900">{p.name}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {matchedVendors.length > 0 && (
            <div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-500">Vendors</p>
              <div className="card divide-y divide-canvas-200">
                {matchedVendors.map((v) => (
                  <div key={v.id} className="flex items-center gap-3 px-4 py-3">
                    <Building2 size={16} className="text-brand-600" />
                    <span className="font-medium text-ink-900">{v.name}</span>
                    <span className="text-sm text-ink-500">— {v.category}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {matchedProjects.length === 0 && matchedVendors.length === 0 && (
            <div className="card flex flex-col items-center gap-2 py-14 text-center">
              <ClipboardList size={22} className="text-ink-500" />
              <p className="text-sm text-ink-500">No results for "{query}".</p>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
