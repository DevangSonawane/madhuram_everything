import React from 'react'
import { Routes, Route, Navigate, useSearchParams } from 'react-router-dom'
import { useApp } from './context/AppContext'

import Layout from './components/Layout'
import Login from './pages/Login'
import Projects from './pages/Projects'
import Dashboard from './pages/Dashboard'
import BOQManagement from './pages/BOQManagement'
import SampleManagement from './pages/SampleManagement'
import CreateSample from './pages/CreateSample'
import SamplePreview from './pages/SamplePreview'
import InstallationManagement from './pages/InstallationManagement'
import CreateInstallation from './pages/CreateInstallation'
import InstallationPreview from './pages/InstallationPreview'
import Billing from './pages/Billing'
import LiveLocation from './pages/LiveLocation'
import PurchaseRequests from './pages/PurchaseRequests'
import CreatePurchaseRequest from './pages/CreatePurchaseRequest'
import Vendors from './pages/Vendors'
import VendorComparison from './pages/VendorComparison'
import SelectedVendors from './pages/SelectedVendors'
import CreateVendorComparison from './pages/CreateVendorComparison'
import PurchaseOrders from './pages/PurchaseOrders'
import CreatePurchaseOrder from './pages/CreatePurchaseOrder'
import DeliveryChallans from './pages/DeliveryChallans'
import CreateDeliveryChallan from './pages/CreateDeliveryChallan'
import MIR from './pages/MIR'
import CreateMIR from './pages/CreateMIR'
import ITR from './pages/ITR'
import CreateITR from './pages/CreateITR'
import Attendance from './pages/Attendance'
import AddInventory from './pages/AddInventory'
import SearchPage from './pages/SearchPage'
import ActivityHistory from './pages/ActivityHistory'
import Notifications from './pages/Notifications'
import UserManagement from './pages/UserManagement'
import AccessControl from './pages/AccessControl'
import NotFound from './pages/NotFound'

function RequireAuth({ children }) {
  const { isAuthed, authReady } = useApp()
  if (!authReady) return null
  if (!isAuthed) return <Navigate to="/login" replace />
  return children
}

function AccessDenied() {
  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-canvas-200 bg-white p-8 text-center shadow-card">
      <h1 className="text-xl font-bold text-ink-950">Access restricted</h1>
      <p className="mt-2 text-sm text-ink-500">You do not have permission to view this page.</p>
    </div>
  )
}

function RequirePageAccess({ page, children }) {
  const { access, hasPageAccess } = useApp()
  if (!access.loaded) return null
  if (!hasPageAccess(page)) return <AccessDenied />
  return children
}

function RequireFunctionAccess({ permissions, children }) {
  const { access, hasFunctionAccess } = useApp()
  if (!access.loaded) return null
  if (!hasFunctionAccess(...permissions)) return <AccessDenied />
  return children
}

function RequireDeliveryChallanAction({ children }) {
  const [searchParams] = useSearchParams()
  const isEdit = searchParams.get('mode') === 'edit'
  const permissions = isEdit
    ? ['challan_edit', 'edit_challan', 'delivery_challan_edit', 'edit_delivery_challan', 'dc_edit']
    : ['challan_create', 'create_challan', 'delivery_challan_create', 'create_delivery_challan', 'dc_create']
  return <RequireFunctionAccess permissions={permissions}>{children}</RequireFunctionAccess>
}

function RequirePurchaseRequestAction({ mode, children }) {
  const permissions = mode === 'edit'
    ? ['purchase_request_edit', 'edit_purchase_request', 'purchase_requests_edit', 'pr_edit']
    : [
        'purchase_request_add',
        'add_purchase_request',
        'purchase_requests_add',
        'purchase_request_create',
        'create_purchase_request',
        'purchase_requests_create',
        'pr_add',
        'pr_create',
      ]
  return <RequireFunctionAccess permissions={permissions}>{children}</RequireFunctionAccess>
}

function RequireVendorComparisonAction({ mode, children }) {
  const permissions = mode === 'edit'
    ? ['vendor_comparison_edit', 'edit_vendor_comparison', 'vendor_comparisons_edit']
    : ['vendor_comparison_add', 'add_vendor_comparison', 'vendor_comparisons_add', 'vendor_comparison_create', 'create_vendor_comparison', 'vendor_comparisons_create', 'vendor_comparison_new']
  return <RequireFunctionAccess permissions={permissions}>{children}</RequireFunctionAccess>
}

function RequirePurchaseOrderAction({ mode, children }) {
  const [searchParams] = useSearchParams()
  const actionMode = mode || (searchParams.get('mode') === 'edit' ? 'edit' : 'create')
  const permissions = actionMode === 'edit'
    ? ['purchase_order_edit', 'edit_purchase_order', 'purchase_orders_edit', 'po_edit']
    : ['purchase_order_add', 'add_purchase_order', 'purchase_orders_add', 'purchase_order_create', 'create_purchase_order', 'purchase_orders_create', 'po_add', 'po_create']
  return <RequireFunctionAccess permissions={permissions}>{children}</RequireFunctionAccess>
}

export default function App() {
  const { isAuthed, authReady } = useApp()

  if (!authReady) return null

  return (
    <Routes>
      <Route path="/login" element={isAuthed ? <Navigate to="/projects" replace /> : <Login />} />

      <Route
        element={
          <RequireAuth>
            <Layout />
          </RequireAuth>
        }
      >
        <Route path="/" element={<Navigate to="/projects" replace />} />
        <Route path="/projects" element={<RequirePageAccess page="projects"><Projects /></RequirePageAccess>} />
        <Route path="/notifications" element={<RequirePageAccess page="notifications"><Notifications /></RequirePageAccess>} />
        <Route path="/user-management" element={<RequirePageAccess page="user_management"><UserManagement /></RequirePageAccess>} />
        <Route path="/access-control" element={<RequirePageAccess page="access_control"><AccessControl /></RequirePageAccess>} />
        <Route path="/attendance" element={<RequirePageAccess page="attendance"><Attendance /></RequirePageAccess>} />
        <Route path="/attendance/user/:userId" element={<RequirePageAccess page="attendance"><Attendance /></RequirePageAccess>} />
        <Route path="/live-location" element={<RequirePageAccess page="live_location"><LiveLocation /></RequirePageAccess>} />
        <Route path="/inventory" element={<RequirePageAccess page="inventory"><AddInventory /></RequirePageAccess>} />
        <Route path="/search" element={<RequirePageAccess page="search"><SearchPage /></RequirePageAccess>} />
        <Route path="/activity-history" element={<RequirePageAccess page="activity_history"><ActivityHistory /></RequirePageAccess>} />

        <Route path="/projects/:id" element={<RequirePageAccess page="dashboard"><Dashboard /></RequirePageAccess>} />
        <Route path="/projects/:id/history" element={<RequirePageAccess page="activity_history"><ActivityHistory /></RequirePageAccess>} />
        <Route path="/projects/:id/boq" element={<RequirePageAccess page="boq"><BOQManagement /></RequirePageAccess>} />
        <Route path="/projects/:id/samples" element={<RequirePageAccess page="samples"><SampleManagement /></RequirePageAccess>} />
        <Route
          path="/projects/:id/samples/new"
          element={
            <RequirePageAccess page="samples">
              <RequireFunctionAccess permissions={['sample_add', 'add_sample', 'samples_add', 'sample_create', 'create_sample', 'samples_create']}>
                <CreateSample />
              </RequireFunctionAccess>
            </RequirePageAccess>
          }
        />
        <Route path="/projects/:id/samples/:sampleId" element={<RequirePageAccess page="samples"><SamplePreview /></RequirePageAccess>} />
        <Route
          path="/projects/:id/samples/:sampleId/edit"
          element={
            <RequirePageAccess page="samples">
              <RequireFunctionAccess permissions={['sample_edit', 'edit_sample', 'samples_edit']}>
                <CreateSample />
              </RequireFunctionAccess>
            </RequirePageAccess>
          }
        />
        <Route path="/projects/:id/installations" element={<RequirePageAccess page="installations"><InstallationManagement /></RequirePageAccess>} />
        <Route path="/projects/:id/installations/new" element={<RequirePageAccess page="installations"><CreateInstallation /></RequirePageAccess>} />
        <Route path="/projects/:id/installations/:installationId" element={<RequirePageAccess page="installations"><InstallationPreview /></RequirePageAccess>} />
        <Route path="/projects/:id/installations/:installationId/edit" element={<RequirePageAccess page="installations"><CreateInstallation /></RequirePageAccess>} />
        <Route path="/projects/:id/billing" element={<RequirePageAccess page="billing"><Billing /></RequirePageAccess>} />
        <Route path="/projects/:id/purchase-requests" element={<RequirePageAccess page="purchase_requests"><PurchaseRequests /></RequirePageAccess>} />
        <Route
          path="/projects/:id/purchase-requests/new"
          element={
            <RequirePageAccess page="purchase_requests">
              <RequirePurchaseRequestAction mode="create">
                <CreatePurchaseRequest />
              </RequirePurchaseRequestAction>
            </RequirePageAccess>
          }
        />
        <Route
          path="/projects/:id/purchase-requests/:prId/edit"
          element={
            <RequirePageAccess page="purchase_requests">
              <RequirePurchaseRequestAction mode="edit">
                <CreatePurchaseRequest />
              </RequirePurchaseRequestAction>
            </RequirePageAccess>
          }
        />
        <Route path="/projects/:id/vendor-comparison" element={<RequirePageAccess page="vendor_comparison"><VendorComparison /></RequirePageAccess>} />
        <Route path="/projects/:id/vendor-comparison/selected-vendors" element={<RequirePageAccess page="vendor_comparison"><SelectedVendors /></RequirePageAccess>} />
        <Route
          path="/projects/:id/vendor-comparison/new"
          element={<RequirePageAccess page="vendor_comparison"><CreateVendorComparison /></RequirePageAccess>}
        />
        <Route
          path="/projects/:id/vendor-comparison/:comparisonId/edit"
          element={<RequirePageAccess page="vendor_comparison"><RequireVendorComparisonAction mode="edit"><CreateVendorComparison /></RequireVendorComparisonAction></RequirePageAccess>}
        />
        <Route path="/projects/:id/purchase-orders" element={<RequirePageAccess page="purchase_orders"><PurchaseOrders /></RequirePageAccess>} />
        <Route
          path="/projects/:id/purchase-orders/new"
          element={<RequirePageAccess page="purchase_orders"><RequirePurchaseOrderAction><CreatePurchaseOrder /></RequirePurchaseOrderAction></RequirePageAccess>}
        />
        <Route path="/projects/:id/delivery-challans" element={<RequirePageAccess page="delivery_challans"><DeliveryChallans /></RequirePageAccess>} />
        <Route
          path="/projects/:id/delivery-challans/new"
          element={
            <RequirePageAccess page="delivery_challans">
              <RequireDeliveryChallanAction>
                <CreateDeliveryChallan />
              </RequireDeliveryChallanAction>
            </RequirePageAccess>
          }
        />
        <Route path="/projects/:id/mir" element={<RequirePageAccess page="mir"><MIR /></RequirePageAccess>} />
        <Route path="/projects/:id/mirs" element={<RequirePageAccess page="mir"><MIR /></RequirePageAccess>} />
        <Route path="/projects/:id/mir/new" element={<RequirePageAccess page="mir"><CreateMIR /></RequirePageAccess>} />
        <Route path="/projects/:id/itr" element={<RequirePageAccess page="itr"><ITR /></RequirePageAccess>} />
        <Route path="/projects/:id/itr/new" element={<RequirePageAccess page="itr"><CreateITR /></RequirePageAccess>} />
        <Route path="/projects/:id/vendors" element={<RequirePageAccess page="vendors"><Vendors /></RequirePageAccess>} />
        <Route path="/projects/:id/access-control" element={<RequirePageAccess page="access_control"><AccessControl /></RequirePageAccess>} />
      </Route>

      <Route path="*" element={<NotFound />} />
    </Routes>
  )
}
