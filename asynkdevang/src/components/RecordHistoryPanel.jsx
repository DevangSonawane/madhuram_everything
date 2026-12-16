import React, { useEffect, useState } from 'react'
import { fetchRecordHistory, formatAuditDateTime, summarizeHistory } from '../lib/activityHistory'

function SummaryCard({ label, value }) {
  return (
    <div className="rounded-[18px] border border-canvas-200 bg-white p-4">
      <p className="text-[12px] font-semibold uppercase tracking-[0.12em] text-ink-500">{label}</p>
      <p className="mt-2 text-[15px] font-semibold text-ink-950">{value || '-'}</p>
    </div>
  )
}

export default function RecordHistoryPanel({ authToken, userId, projectId, section, entityType, recordId, source, title = 'Audit History' }) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [historyResult, setHistoryResult] = useState({ total: 0, history: [] })

  useEffect(() => {
    let active = true

    const loadHistory = async () => {
      if (!recordId) {
        setHistoryResult({ total: 0, history: [] })
        return
      }

      setLoading(true)
      setError('')

      try {
        const next = await fetchRecordHistory({
          authToken,
          userId,
          projectId: projectId || source?.project_id || source?.projectId || source?.project?.id || '',
          entityType: entityType || section,
          entityId: recordId,
        })

        if (active) {
          setHistoryResult(next)
        }
      } catch (nextError) {
        if (active) {
          setError(nextError.message || 'Unable to load history.')
          setHistoryResult({ total: 0, history: [] })
        }
      } finally {
        if (active) setLoading(false)
      }
    }

    loadHistory()
    return () => {
      active = false
    }
  }, [authToken, entityType, projectId, recordId, section, source, userId])

  const summary = summarizeHistory(historyResult.history, source)

  return (
    <section className="rounded-[22px] border border-canvas-200 p-5">
      <div className="mb-4">
        <h4 className="text-[18px] font-bold text-ink-950">{title}</h4>
        <p className="mt-1 text-[14px] text-ink-500">Created and updated activity for this record.</p>
      </div>

      {error ? <div className="mb-4 rounded-[16px] border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div> : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <SummaryCard label="Created By" value={summary.createdByName} />
        <SummaryCard label="Created At" value={formatAuditDateTime(summary.createdAt)} />
        <SummaryCard label="Updated By" value={summary.updatedByName} />
        <SummaryCard label="Updated At" value={formatAuditDateTime(summary.updatedAt)} />
      </div>

      <div className="mt-5 overflow-hidden rounded-[18px] border border-canvas-200">
        <div className="border-b border-canvas-200 bg-canvas-50 px-4 py-3">
          <p className="text-[13px] font-semibold text-ink-900">Timeline</p>
        </div>
        {loading ? (
          <div className="px-4 py-5 text-sm text-ink-500">Loading history...</div>
        ) : historyResult.history.length ? (
          <div className="divide-y divide-canvas-200">
            {historyResult.history.map((entry) => (
              <div key={entry.id} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3">
                  <span className="inline-flex rounded-full border border-canvas-200 bg-white px-3 py-1 text-[12px] font-semibold uppercase tracking-[0.08em] text-ink-700">
                    {entry.action}
                  </span>
                  <span className="text-[14px] text-ink-900">{entry.performedByName || '-'}</span>
                </div>
                <span className="text-[13px] text-ink-500">{formatAuditDateTime(entry.createdAt)}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="px-4 py-5 text-sm text-ink-500">No history found for this record.</div>
        )}
      </div>
    </section>
  )
}
