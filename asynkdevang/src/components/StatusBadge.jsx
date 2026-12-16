import React from 'react'

const styles = {
  Planning: 'bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200',
  Active: 'bg-moss-400/15 text-moss-600 ring-1 ring-inset ring-moss-400/30',
  'On Hold': 'bg-clay-400/15 text-clay-600 ring-1 ring-inset ring-clay-400/30',
  Issued: 'bg-brand-50 text-brand-700 ring-1 ring-inset ring-brand-200',
  Delivered: 'bg-moss-400/15 text-moss-600 ring-1 ring-inset ring-moss-400/30',
  Present: 'bg-moss-400/15 text-moss-600 ring-1 ring-inset ring-moss-400/30',
  Pending: 'bg-clay-400/15 text-clay-600 ring-1 ring-inset ring-clay-400/30',
  'Pending Review': 'bg-clay-400/15 text-clay-600 ring-1 ring-inset ring-clay-400/30',
  High: 'bg-rose-400/15 text-rose-600 ring-1 ring-inset ring-rose-400/30',
  Medium: 'bg-clay-400/15 text-clay-600 ring-1 ring-inset ring-clay-400/30',
  Low: 'bg-moss-400/15 text-moss-600 ring-1 ring-inset ring-moss-400/30',
}

export default function StatusBadge({ status }) {
  return (
    <span className={`badge ${styles[status] || 'bg-canvas-100 text-ink-600 ring-1 ring-inset ring-canvas-200'}`}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {status}
    </span>
  )
}
