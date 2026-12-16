import React from 'react'
import { Link } from 'react-router-dom'
import { Bell, Menu } from 'lucide-react'
import { useApp } from '../context/AppContext'

export default function Topbar({ sidebarOpen, onToggleSidebar, menuButtonRef }) {
  const { user, unreadNotificationCount, notifications } = useApp()
  return (
    <header className="sticky top-0 z-10 flex h-16 shrink-0 items-center gap-3 border-b border-canvas-200 bg-canvas-50/85 px-4 backdrop-blur sm:px-6 lg:px-8">
      <button
        ref={menuButtonRef}
        type="button"
        onClick={onToggleSidebar}
        aria-label={sidebarOpen ? 'Close navigation menu' : 'Open navigation menu'}
        aria-expanded={sidebarOpen}
        aria-controls={sidebarOpen ? 'app-sidebar' : undefined}
        className="mr-auto flex h-11 w-11 items-center justify-center rounded-lg text-ink-700 hover:bg-canvas-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-500"
      >
        <Menu size={22} />
      </button>
      <Link
        to="/notifications"
        aria-label="Notifications"
        className="relative flex h-11 w-11 items-center justify-center rounded-lg text-ink-600 transition-colors hover:bg-canvas-100"
        title={notifications[0]?.title || notifications[0]?.message || 'Notifications'}
      >
        <Bell size={18} />
        {unreadNotificationCount > 0 && (
          <span className="absolute -right-1 -top-1 min-w-[18px] rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-semibold leading-none text-white">
            {unreadNotificationCount > 99 ? '99+' : unreadNotificationCount}
          </span>
        )}
      </Link>
      <div className="flex h-9 w-9 items-center justify-center rounded-full bg-ink-900 text-sm font-semibold text-white">
        {user?.initials || 'U'}
      </div>
    </header>
  )
}
