import React from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'

export default function PageHeader({ crumbs = [], title, description, actions, tint }) {
  return (
    <div className="mb-6 animate-fade-up">
      {crumbs.length > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-1.5 text-sm text-ink-500">
          {crumbs.map((c, i) => (
            <React.Fragment key={i}>
              {i > 0 && <ChevronRight size={14} className="shrink-0 text-ink-500/50" />}
              {c.to ? (
                <Link to={c.to} className="hover:text-brand-600 transition-colors">
                  {c.label}
                </Link>
              ) : (
                <span className="font-medium text-ink-800">{c.label}</span>
              )}
            </React.Fragment>
          ))}
        </div>
      )}

      <div
        className={`flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between rounded-2xl ${
          tint ? 'bg-gradient-to-r from-brand-50 to-moss-400/10 border border-brand-100 p-4 sm:p-6' : ''
        }`}
      >
        <div className="min-w-0 break-words">
          {title && <h1 className="text-2xl sm:text-[28px] font-bold text-ink-950">{title}</h1>}
          {description && <p className="mt-1 text-[15px] text-ink-500">{description}</p>}
        </div>
        {actions && <div className="flex max-w-full flex-wrap items-center gap-2 lg:justify-end">{actions}</div>}
      </div>
    </div>
  )
}
