import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../utils/access_control.dart';

/// Menu item model matching React's menuItems.js exactly
class MenuItem {
  final String title;
  final String route;
  final String category;
  final IconData icon;
  final bool hidden;

  const MenuItem({
    required this.title,
    required this.route,
    required this.category,
    required this.icon,
    this.hidden = false,
  });
}

/// Menu category model
class MenuCategory {
  final String name;
  final List<MenuItem> items;

  const MenuCategory({required this.name, required this.items});
}

// Category constants matching the React web app's sidebar
const _main = 'Main';
const _projectManagement = 'Project Management';
const _procurement = 'Procurement';
const _deliveryInspection = 'Delivery & Inspection';
const _billing = 'Billing';
const _vendorManagement = 'Vendor Management';
const _global = 'Global';
const _settings = 'Settings';

/// Sidebar items, in the same order and sections as the web app's Sidebar.jsx.
/// Attendance keeps the mobile app's own screens.
const menuItems = <MenuItem>[
  // Main
  MenuItem(title: 'Dashboard', route: '/dashboard', category: _main, icon: LucideIcons.layoutGrid),
  MenuItem(title: 'Attendance', route: '/attendance', category: _main, icon: LucideIcons.clipboardCheck),
  MenuItem(title: 'Attendance Register', route: '/attendance/register', category: _main, icon: LucideIcons.users),

  // Project Management
  MenuItem(title: 'Projects', route: '/projects', category: _projectManagement, icon: LucideIcons.briefcase),
  MenuItem(title: 'Notifications', route: '/notifications', category: _projectManagement, icon: LucideIcons.bell),
  MenuItem(title: 'BOQ Management', route: '/boq', category: _projectManagement, icon: LucideIcons.clipboardList),
  MenuItem(title: 'Activity History', route: '/activity-history', category: _projectManagement, icon: LucideIcons.history),

  // Procurement
  MenuItem(title: 'Sample Management', route: '/samples', category: _procurement, icon: LucideIcons.layers),
  MenuItem(title: 'Installation Management', route: '/installations', category: _procurement, icon: LucideIcons.layers),
  MenuItem(title: 'Purchase Requests', route: '/purchase-requests', category: _procurement, icon: LucideIcons.shoppingCart),
  MenuItem(title: 'Vendor Comparison', route: '/vendor-comparison', category: _procurement, icon: LucideIcons.arrowLeftRight),
  MenuItem(
    title: 'Selected Vendors',
    route: '/vendor-comparison/selected-vendors',
    category: _procurement,
    icon: LucideIcons.arrowLeftRight,
  ),
  MenuItem(title: 'Purchase Orders', route: '/purchase-orders', category: _procurement, icon: LucideIcons.fileText),

  // Delivery & Inspection
  MenuItem(title: 'Delivery Challans', route: '/challans', category: _deliveryInspection, icon: LucideIcons.truck),
  MenuItem(title: 'MIR', route: '/mir', category: _deliveryInspection, icon: LucideIcons.clipboardCheck),
  MenuItem(title: 'ITR', route: '/itr', category: _deliveryInspection, icon: LucideIcons.hammer),

  // Billing
  MenuItem(title: 'Billing', route: '/billing', category: _billing, icon: LucideIcons.receipt),

  // Vendor Management
  MenuItem(title: 'Vendors', route: '/vendors', category: _vendorManagement, icon: LucideIcons.building2),

  // Global
  MenuItem(title: 'Live Location', route: '/live-location', category: _global, icon: LucideIcons.mapPin),
  MenuItem(title: 'Add Inventory', route: '/inventory', category: _global, icon: LucideIcons.packagePlus),
  MenuItem(title: 'Search', route: '/search', category: _global, icon: LucideIcons.search),

  // Settings (admin)
  MenuItem(title: 'User Management', route: '/user-management', category: _settings, icon: LucideIcons.users),
  MenuItem(title: 'Access Control', route: '/access-control', category: _settings, icon: LucideIcons.shield),

  // Older mobile-only screens, kept reachable by URL but not in the sidebar
  MenuItem(title: 'MER', route: '/mer', category: _deliveryInspection, icon: LucideIcons.fileCheck, hidden: true),
  MenuItem(title: 'Stock Overview', route: '/stock-areas', category: _global, icon: LucideIcons.warehouse, hidden: true),
  MenuItem(title: 'Product Master', route: '/materials', category: _global, icon: LucideIcons.package, hidden: true),
  MenuItem(title: 'Stock Transfers', route: '/stock-transfers', category: _global, icon: LucideIcons.arrowRightLeft, hidden: true),
  MenuItem(title: 'Consumption', route: '/consumption', category: _global, icon: LucideIcons.trendingDown, hidden: true),
  MenuItem(title: 'Returns', route: '/returns', category: _global, icon: LucideIcons.undo2, hidden: true),
  MenuItem(title: 'Repository', route: '/documents', category: _global, icon: LucideIcons.folderOpen, hidden: true),
  MenuItem(title: 'Reports', route: '/reports', category: _global, icon: Icons.bar_chart, hidden: true),
  MenuItem(title: 'Audit Logs', route: '/audit-logs', category: _global, icon: LucideIcons.history, hidden: true),
];

/// Get menu items grouped by category
List<MenuCategory> getMenuCategories({Map<String, dynamic>? user}) {
  final categories = <String, List<MenuItem>>{};
  for (final item in menuItems) {
    if (item.hidden || !hasRouteAccess(user, item.route)) {
      continue;
    }
    categories.putIfAbsent(item.category, () => []).add(item);
  }
  return categories.entries
      .map((e) => MenuCategory(name: e.key, items: e.value))
      .toList();
}

/// First visible sidebar route the user can access.
String? getFirstVisibleMenuRoute({Map<String, dynamic>? user}) {
  for (final item in menuItems) {
    if (item.hidden) continue;
    if (!hasRouteAccess(user, item.route)) continue;
    return item.route;
  }
  return null;
}
