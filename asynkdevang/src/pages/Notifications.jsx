import React from 'react'
import { Bell, RefreshCw } from 'lucide-react'
import PageHeader from '../components/PageHeader'
import { useApp } from '../context/AppContext'

function formatDateTime(value) {
  if (!value) return 'Just now'

  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)

  return new Intl.DateTimeFormat('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)
}

function getNotificationId(notification, index) {
  return notification?.id || notification?.notification_id || notification?.uuid || `notification-${index}`
}

function getNotificationTitle(notification) {
  return notification?.title || notification?.subject || notification?.heading || notification?.type || 'Notification'
}

function getNotificationMessage(notification) {
  return (
    notification?.message ||
    notification?.description ||
    notification?.body ||
    notification?.content ||
    'No additional details were provided for this notification.'
  )
}

function getNotificationTime(notification) {
  return (
    notification?.created_at ||
    notification?.createdAt ||
    notification?.timestamp ||
    notification?.updated_at ||
    notification?.date ||
    null
  )
}

function isRead(notification) {
  return Boolean(notification?.is_read ?? notification?.read ?? false)
}

export default function Notifications() {
  const {
    notifications,
    notificationsLoading,
    unreadNotificationCount,
    refreshNotifications,
  } = useApp()

  return (
    <div className="mx-auto max-w-[1400px]">
      <PageHeader
        title="Notifications"
        description={`All workspace notifications in one place. ${unreadNotificationCount} unread.`}
        actions={
          <button onClick={refreshNotifications} className="btn-secondary" disabled={notificationsLoading}>
            <RefreshCw size={15} className={notificationsLoading ? 'animate-spin' : ''} />
            Refresh
          </button>
        }
      />

      <div className="space-y-4">
        {notificationsLoading && (
          <div className="card p-6 text-sm text-ink-500">
            Loading notifications...
          </div>
        )}

        {!notificationsLoading && notifications.length === 0 && (
          <div className="card flex flex-col items-center gap-3 p-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
              <Bell size={22} />
            </div>
            <div>
              <p className="text-base font-semibold text-ink-950">No notifications yet</p>
              <p className="mt-1 text-sm text-ink-500">New updates from your projects will appear here.</p>
            </div>
          </div>
        )}

        {notifications.map((notification, index) => (
          <article
            key={getNotificationId(notification, index)}
            className={`card border-l-4 p-5 ${isRead(notification) ? 'border-l-canvas-200' : 'border-l-brand-500'}`}
          >
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-ink-950">{getNotificationTitle(notification)}</h2>
                  {!isRead(notification) && (
                    <span className="badge bg-brand-50 text-brand-700">Unread</span>
                  )}
                </div>
                <p className="mt-2 text-sm leading-6 text-ink-600">{getNotificationMessage(notification)}</p>
              </div>

              <div className="shrink-0 text-xs font-medium uppercase tracking-wide text-ink-500">
                {formatDateTime(getNotificationTime(notification))}
              </div>
            </div>
          </article>
        ))}
      </div>
    </div>
  )
}
