import React, { useRef } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutGrid,
  Briefcase,
  ClipboardList,
  Layers,
  ShoppingCart,
  ArrowLeftRight,
  FileText,
  Building2,
  Truck,
  ClipboardCheck,
  PackagePlus,
  Search,
  History,
  Bell,
  LogOut,
  Boxes,
  Hammer,
  Receipt,
  Users,
  Shield,
  MapPin,
} from 'lucide-react'
import { useApp } from '../context/AppContext'

function Section({ label, children }) {
  return (
    <div className="mb-1">
      {label && (
        <p className="px-3 pt-5 pb-2 text-[11px] font-semibold uppercase tracking-wider text-ink-500/70">
          {label}
        </p>
      )}
      <div className="space-y-0.5">{children}</div>
    </div>
  )
}

function Item({ to, icon: Icon, children, end }) {
  return (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) => `sidebar-link ${isActive ? 'active' : ''}`}
    >
      <Icon size={17} strokeWidth={2} className="shrink-0" />
      <span>{children}</span>
    </NavLink>
  )
}

export default function Sidebar({ onClose, isDesktop }) {
  const sidebarRef = useRef(null)

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.preventDefault()
      onClose()
    }
    if (!isDesktop && event.key === 'Tab') {
      const controls = sidebarRef.current.querySelectorAll('a[href], button:not([disabled])')
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last?.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first?.focus()
      }
    }
  }

  const { activeProject, logout, user, hasPlatformAccess } = useApp()
  const navigate = useNavigate()
  const location = useLocation()

  const handleLogout = () => {
    logout()
    navigate('/login')
  }

  const base = activeProject ? `/projects/${activeProject.id}` : ''
  const isGlobalRoute =
    location.pathname === '/projects' ||
    location.pathname === '/user-management' ||
    location.pathname === '/access-control' ||
    location.pathname.startsWith('/attendance') ||
    location.pathname === '/live-location' ||
    location.pathname === '/inventory' ||
    location.pathname === '/search' ||
    location.pathname === '/activity-history' ||
    location.pathname === '/notifications'

  return (
    <aside ref={sidebarRef} id="app-sidebar" role={isDesktop ? undefined : 'dialog'} aria-modal={isDesktop ? undefined : true} aria-label="Navigation menu" onKeyDown={handleKeyDown} className={`${isDesktop ? 'relative shrink-0' : 'fixed inset-y-0 left-0 z-50 shadow-2xl'} flex h-[100dvh] w-[280px] max-w-[calc(100vw-24px)] flex-col bg-ink-950 text-white`}>
      <div className="flex items-center gap-2.5 px-4 py-4">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-500 shadow-lg shadow-brand-500/30">
          <Boxes size={18} strokeWidth={2.4} className="text-white" />
        </div>
        <div className="min-w-0 break-words leading-tight">
          <p className="font-display text-[17px] font-bold text-white">Madhuram</p>
          <p className="text-[11px] text-ink-500">Project &amp; Vendor OS</p>
        </div>
      </div>

      <nav onClick={(event) => { if (!isDesktop && event.target.closest('a')) onClose() }} aria-label="Main navigation" className="scrollbar-hidden min-h-0 flex-1 overflow-y-auto px-3 pb-4">
        {!activeProject || isGlobalRoute ? (
          <>
            <Section label="Global">
              <Item to="/projects" icon={Briefcase} end>
                Projects
              </Item>
              {hasPlatformAccess('attendance') && (
                <Item to="/attendance" icon={ClipboardCheck}>
                  Attendance
                </Item>
              )}
              {hasPlatformAccess('live_location') && (
                <Item to="/live-location" icon={MapPin}>
                  Live Location
                </Item>
              )}
              {hasPlatformAccess('inventory') && (
                <Item to="/inventory" icon={PackagePlus}>
                  Add Inventory
                </Item>
              )}
              {hasPlatformAccess('search') && (
                <Item to="/search" icon={Search}>
                  Search
                </Item>
              )}
              {hasPlatformAccess('activity_history') && (
                <Item to="/activity-history" icon={History}>
                  Activity History
                </Item>
              )}
              {hasPlatformAccess('notifications') && (
                <Item to="/notifications" icon={Bell} end>
                  Notifications
                </Item>
              )}
            </Section>
            {(hasPlatformAccess('user_management') || hasPlatformAccess('access_control')) && (
              <Section label="Settings">
                {hasPlatformAccess('user_management') && (
                  <Item to="/user-management" icon={Users}>
                    User Management
                  </Item>
                )}
                {hasPlatformAccess('access_control') && (
                  <Item to={activeProject ? `${base}/access-control` : '/access-control'} icon={Shield}>
                    Access Control
                  </Item>
                )}
              </Section>
            )}
          </>
        ) : (
          <>
            {hasPlatformAccess('dashboard') && (
              <Section label="Main">
                <Item to={`${base}`} icon={LayoutGrid} end>
                  Dashboard
                </Item>
              </Section>
            )}
            <Section label="Project Management">
              <Item to="/projects" icon={Briefcase} end>
                Projects
              </Item>
              {hasPlatformAccess('notifications') && (
                <Item to="/notifications" icon={Bell} end>
                  Notifications
                </Item>
              )}
              {hasPlatformAccess('boq') && (
                <Item to={`${base}/boq`} icon={ClipboardList}>
                  BOQ Management
                </Item>
              )}
              <Item to={`${base}/history`} icon={History}>
                Activity History
              </Item>
            </Section>
            {(hasPlatformAccess('samples') ||
              hasPlatformAccess('installations') ||
              hasPlatformAccess('purchase_requests') ||
              hasPlatformAccess('vendor_comparison') ||
              hasPlatformAccess('purchase_orders')) && (
              <Section label="Procurement">
                {hasPlatformAccess('samples') && (
                  <Item to={`${base}/samples`} icon={Layers}>
                    Sample Management
                  </Item>
                )}
                {hasPlatformAccess('installations') && (
                  <Item to={`${base}/installations`} icon={Layers}>
                    Installation Management
                  </Item>
                )}
                {hasPlatformAccess('purchase_requests') && (
                  <Item to={`${base}/purchase-requests`} icon={ShoppingCart}>
                    Purchase Requests
                  </Item>
                )}
                {hasPlatformAccess('vendor_comparison') && (
                  <>
                    <Item to={`${base}/vendor-comparison`} icon={ArrowLeftRight} end>
                      Vendor Comparison
                    </Item>
                    <Item to={`${base}/vendor-comparison/selected-vendors`} icon={ArrowLeftRight}>
                      Selected Vendors
                    </Item>
                  </>
                )}
                {hasPlatformAccess('purchase_orders') && (
                  <Item to={`${base}/purchase-orders`} icon={FileText}>
                    Purchase Orders
                  </Item>
                )}
              </Section>
            )}
            {(hasPlatformAccess('delivery_challans') || hasPlatformAccess('mir') || hasPlatformAccess('itr')) && (
              <Section label="Delivery & Inspection">
              {hasPlatformAccess('delivery_challans') && (
                <Item to={`${base}/delivery-challans`} icon={Truck}>
                  Delivery Challans
                </Item>
              )}
              {hasPlatformAccess('mir') && (
                <Item to={`${base}/mir`} icon={ClipboardCheck}>
                  MIR
                </Item>
              )}
              {hasPlatformAccess('itr') && (
                <Item to={`${base}/itr`} icon={Hammer}>
                  ITR
                </Item>
              )}
              </Section>
            )}
            {hasPlatformAccess('billing') && (
              <Section label="Billing">
                <Item to={`${base}/billing`} icon={Receipt}>
                  Billing
                </Item>
              </Section>
            )}
            {hasPlatformAccess('vendors') && (
              <Section label="Vendor Management">
                <Item to={`${base}/vendors`} icon={Building2}>
                  Vendors
                </Item>
              </Section>
            )}
            {hasPlatformAccess('access_control') && (
              <Section label="Settings">
                <Item to={`${base}/access-control`} icon={Shield}>
                  Access Control
                </Item>
              </Section>
            )}
          </>
        )}
      </nav>

      <div className="border-t border-white/10 p-3">
        <div className="mb-2 flex items-center gap-2.5 rounded-lg px-2 py-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-500/20 text-sm font-semibold text-brand-300">
            {user?.initials || 'U'}
          </div>
          <div className="min-w-0 break-words leading-tight">
            <p className="text-sm font-medium text-white">{user?.name || 'User'}</p>
            <p className="text-[11px] text-ink-500">{user?.role || 'User'}</p>
          </div>
        </div>
        <button onClick={handleLogout} className="sidebar-link w-full text-rose-300 hover:bg-rose-500/10 hover:text-rose-200">
          <LogOut size={17} />
          <span>Logout</span>
        </button>
      </div>
    </aside>
  )
}
