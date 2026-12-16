import React, { useEffect, useRef, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import Sidebar from './Sidebar'
import Topbar from './Topbar'
import { useApp } from '../context/AppContext'

export default function Layout() {
  const location = useLocation()
  const [isDesktop, setIsDesktop] = useState(() => window.matchMedia('(min-width: 1024px)').matches)
  const [sidebarOpen, setSidebarOpen] = useState(() => window.matchMedia('(min-width: 1024px)').matches)
  const menuButtonRef = useRef(null)
  const contentRef = useRef(null)

  const closeSidebar = () => {
    setSidebarOpen(false)
    contentRef.current?.removeAttribute('inert')
    menuButtonRef.current?.focus()
  }

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)')
    const handleChange = (event) => {
      setIsDesktop(event.matches)
      setSidebarOpen(event.matches)
    }
    media.addEventListener('change', handleChange)
    return () => media.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    if (!isDesktop) setSidebarOpen(false)
  }, [location.pathname, isDesktop])

  useEffect(() => {
    contentRef.current?.toggleAttribute('inert', sidebarOpen && !isDesktop)
  }, [sidebarOpen, isDesktop])
  const { activeProjectId, setActiveProjectId } = useApp()

  useEffect(() => {
    const match = location.pathname.match(/^\/projects\/([^/]+)/)
    const routeProjectId = match?.[1] || null
    if (routeProjectId && String(routeProjectId) !== String(activeProjectId || '')) {
      setActiveProjectId(routeProjectId)
    }
  }, [location.pathname, activeProjectId, setActiveProjectId])

  return (
    <div className="flex h-[100dvh] w-full overflow-hidden bg-canvas-50">
      {sidebarOpen && (
        <>
          {!isDesktop && <div className="fixed inset-0 z-40 bg-ink-950/50 backdrop-blur-sm" onClick={closeSidebar} aria-hidden="true" />}
          <Sidebar onClose={closeSidebar} isDesktop={isDesktop} />
        </>
      )}
      <div ref={contentRef} className="flex min-w-0 flex-1 flex-col">
        <Topbar sidebarOpen={sidebarOpen} onToggleSidebar={() => setSidebarOpen((open) => !open)} menuButtonRef={menuButtonRef} />
        <main className="app-content min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6 sm:py-6 lg:px-8 lg:py-7">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
