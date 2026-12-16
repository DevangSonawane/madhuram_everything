import React from 'react'

export default function StatCard({ label, value, delta, icon: Icon, accent = 'brand' }) {
  const accents = {
    brand: 'bg-brand-50 text-brand-600',
    clay: 'bg-clay-400/15 text-clay-600',
    moss: 'bg-moss-400/15 text-moss-600',
    rose: 'bg-rose-400/15 text-rose-600',
  }
  return (
    <div className="card p-5 transition-shadow hover:shadow-popover">
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-500">{label}</p>
        {Icon && (
          <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${accents[accent]}`}>
            <Icon size={17} />
          </div>
        )}
      </div>
      <p className="num mt-3 break-words text-3xl font-bold text-ink-950">{value}</p>
    </div>
  )
}
