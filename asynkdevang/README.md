# Madhuram — Project & Vendor Management CRM

A React + Vite + Tailwind CRM for construction/interior project management: projects, per-project dashboards, BOQ tracking, sample management, and purchase requests/orders, with a vendor module.

## Stack
- React 18 + React Router 6
- Vite 5
- Tailwind CSS 3
- lucide-react icons

## Getting started

```bash
npm install
npm run dev
```

Open http://localhost:5173 — you'll land on the login page. Any email/password combination signs you in (this is a frontend-only scaffold with mock data in `src/lib/data.js`; wire up `src/context/AppContext.jsx` to your real API when ready).

## Structure

```
src/
  components/     Sidebar, Topbar, Layout, PageHeader, Modal, StatCard, StatusBadge, EmptyState
  context/        AppContext.jsx — auth state + active project + mock CRUD
  lib/data.js     Mock data (projects, BOQ, samples, PRs, vendors, POs, attendance, inventory)
  pages/
    Login.jsx
    Projects.jsx              /projects            — project picker grid
    Dashboard.jsx              /projects/:id         — per-project metrics
    BOQManagement.jsx          /projects/:id/boq
    SampleManagement.jsx       /projects/:id/samples
    PurchaseRequests.jsx       /projects/:id/purchase-requests  (list + Create PR modal)
    Vendors.jsx                /projects/:id/vendors
    VendorComparison.jsx       /projects/:id/vendor-comparison
    PurchaseOrders.jsx         /projects/:id/purchase-orders
    Attendance.jsx              /attendance   (global)
    AddInventory.jsx            /inventory    (global)
    SearchPage.jsx               /search       (global)
```

## Design system

- Dark ink sidebar (`ink-950`) with a single indigo accent (`brand-500`), warm clay/moss/rose used sparingly for status states.
- Display type: Plus Jakarta Sans for headings, Inter for UI text, JetBrains Mono for all tabular/numeric data (quantities, rates, amounts, dates) — a quantity-surveying ledger feel throughout.
- All colors and type live in `tailwind.config.js`; shared component classes (`.btn-primary`, `.card`, `.input`, table styles) live in `src/index.css`.

## Build

```bash
npm run build
npm run preview
```
