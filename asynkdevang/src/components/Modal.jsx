import React, { useEffect } from 'react'
import { X } from 'lucide-react'

export default function Modal({ open, onClose, title, description, headerActions, children, width = 'max-w-lg', bodyClassName = 'max-h-[70vh]' }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.()
    if (open) document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto p-4">
      <div
        className="absolute inset-0 bg-ink-950/50 backdrop-blur-sm animate-fade-up"
        onClick={onClose}
      />
      <div className={`relative mx-auto my-4 w-full ${width} card shadow-popover animate-fade-up sm:my-8`}>
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-canvas-200 px-4 py-4 sm:px-6">
          <div className="min-w-0 flex-1 break-words">
            <h3 className="text-lg font-bold text-ink-950">{title}</h3>
            {description && <p className="mt-0.5 text-sm text-ink-500">{description}</p>}
          </div>
          <div className="flex max-w-full flex-wrap items-start gap-2">
            {headerActions && <div className="flex flex-wrap items-center justify-end gap-2">{headerActions}</div>}
            <button
              aria-label="Close dialog"
              onClick={onClose}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-500 hover:bg-canvas-100"
            >
              <X size={18} />
            </button>
          </div>
        </div>
        <div className={`${bodyClassName} overflow-auto px-4 py-5 sm:px-6`}>{children}</div>
      </div>
    </div>
  )
}
