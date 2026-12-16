import '../constants/access_control_catalog.dart';

const alwaysAllowedPagePaths = <String>['/profile', '/settings'];

Map<String, dynamic> buildNoAccessControl() {
  final pages = <String, bool>{};
  final functions = <String, bool>{};

  for (final page in accessControlCatalog) {
    pages[page.pagePath] = false;
    for (final fn in page.functions) {
      functions[fn.key] = false;
    }
  }

  return {'pages': pages, 'functions': functions};
}

Map<String, dynamic> buildDefaultAccessControl() {
  return buildNoAccessControl();
}

Map<String, dynamic> normalizeAccessControl(dynamic rawAccessControl) {
  final fallback = buildNoAccessControl();

  final fallbackPages = Map<String, bool>.from(
    fallback['pages'] as Map<String, bool>,
  );
  final fallbackFunctions = Map<String, bool>.from(
    fallback['functions'] as Map<String, bool>,
  );

  final raw = rawAccessControl is Map ? rawAccessControl : <String, dynamic>{};
  final rawPages = raw['pages'];
  final rawFunctions = raw['functions'];

  if (rawPages is Map) {
    rawPages.forEach((key, value) {
      final rawKey = key.toString();
      final normalizedKey =
          rawKey.startsWith('/') ? rawKey : '/${rawKey.trim()}';
      fallbackPages[normalizedKey] = value == true;
    });
  }
  if (rawPages is Map && rawPages.containsKey('/')) {
    fallbackPages['/dashboard'] = rawPages['/'] == true;
  }
  if (rawPages is Map && rawPages.containsKey('/dashboard')) {
    fallbackPages['/dashboard'] = rawPages['/dashboard'] == true;
  }
  if (rawFunctions is Map) {
    rawFunctions.forEach((key, value) {
      fallbackFunctions[key.toString()] = value == true;
    });
  }

  return {'pages': fallbackPages, 'functions': fallbackFunctions};
}

String normalizeRouteForAccess(String route) {
  if (route.isEmpty || route == '/') return '/dashboard';
  if (accessControlPagePaths.contains(route)) return route;

  final segments = route.split('/').where((part) => part.isNotEmpty).toList();
  if (segments.isEmpty) return '/dashboard';

  final fullPath = '/${segments.join('/')}';
  if (accessControlPagePaths.contains(fullPath)) return fullPath;

  if (segments.length > 1) {
    final twoSegmentPath = '/${segments.take(2).join('/')}';
    if (accessControlPagePaths.contains(twoSegmentPath)) return twoSegmentPath;
  }

  if (segments.length > 2) {
    final secondThirdPath = '/${segments[1]}/${segments[2]}';
    if (accessControlPagePaths.contains(secondThirdPath)) return secondThirdPath;
  }

  if (segments.length > 1) {
    final secondSegmentPath = '/${segments[1]}';
    if (accessControlPagePaths.contains(secondSegmentPath)) return secondSegmentPath;
  }

  final firstSegmentPath = '/${segments.first}';
  if (accessControlPagePaths.contains(firstSegmentPath)) return firstSegmentPath;

  return '/dashboard';
}

// ---------------------------------------------------------------------------
// Permission model shared with the React web app (AppContext.jsx).
//
// * Admin roles (admin / super_admin / site_admin) can do everything.
// * Every user can VIEW every project page (view is compulsory for all).
// * Admin-only modules (user management, access control, live location) need
//   an explicit grant from the admin.
// * Create / edit / delete / approve actions need an explicit function grant
//   from the admin in Access Control. Nothing is granted by default.
// ---------------------------------------------------------------------------

String _normalizedRole(Map<String, dynamic>? user) {
  final raw = (user?['role'] ?? user?['designation'] ?? user?['user_type'] ?? '')
      .toString()
      .trim()
      .toLowerCase();
  return raw.replaceAll(RegExp(r'[\s-]+'), '_');
}

bool isAdminUser(Map<String, dynamic>? user) {
  final role = _normalizedRole(user);
  return role == 'admin' || role == 'super_admin' || role == 'site_admin';
}

bool isPoOfficerUser(Map<String, dynamic>? user) =>
    _normalizedRole(user) == 'po_officer';

String normalizePermissionKey(String value) {
  return value
      .trim()
      .toLowerCase()
      .replaceAll(RegExp(r':[^/]+'), 'id')
      .replaceAll(RegExp(r'[^a-z0-9]+'), '_')
      .replaceAll(RegExp(r'^_+|_+$'), '');
}

bool _permissionValue(dynamic value) {
  if (value is bool) return value;
  if (value is num) return value != 0;
  if (value is Map) {
    for (final key in const [
      'has_access',
      'hasAccess',
      'allowed',
      'enabled',
      'access',
      'value',
    ]) {
      if (value.containsKey(key)) return _permissionValue(value[key]);
    }
    return value.isNotEmpty;
  }
  if (value is String) {
    final v = value.trim().toLowerCase();
    return v == 'true' || v == '1' || v == 'yes';
  }
  return value != null;
}

/// Same matching rules as the web `findPermission`: keys are normalised and a
/// trailing "s" is ignored, and `x_y` also matches `prefix_x_y`. When several
/// stored keys match, any granted one wins.
bool? findPermission(Map? map, List<String> keys) {
  if (map == null || map.isEmpty) return null;
  String comparable(String v) => v.endsWith('s') ? v.substring(0, v.length - 1) : v;
  final requested = keys
      .map(normalizePermissionKey)
      .where((k) => k.isNotEmpty)
      .map(comparable)
      .toList();
  bool? result;
  map.forEach((key, value) {
    final entry = comparable(normalizePermissionKey(key.toString()));
    final matches = requested.any(
      (candidate) => entry == candidate || entry.endsWith('_$candidate'),
    );
    if (!matches) return;
    final granted = _permissionValue(value);
    if (granted) {
      result = true;
    } else {
      result ??= false;
    }
  });
  return result;
}

Map? _accessMap(Map<String, dynamic>? user, String kind) {
  final accessControl = user?['access_control'];
  if (accessControl is! Map) return null;
  final map = accessControl[kind];
  return map is Map ? map : null;
}

const pagePermissionAliases = <String, List<String>>{
  'projects': ['projects', 'project'],
  'dashboard': ['dashboard', 'project_dashboard', 'projects_id'],
  'boq': ['boq', 'boq_management'],
  'samples': ['samples', 'sample_management'],
  'installations': ['installations', 'installation_management'],
  'billing': ['billing', 'bills', 'billing_management'],
  'purchase_requests': ['purchase_requests', 'purchase_request'],
  'vendor_comparison': ['vendor_comparison', 'vendor_comparisons', 'selected_vendors'],
  'purchase_orders': ['purchase_orders', 'purchase_order'],
  'delivery_challans': [
    'delivery_challans',
    'delivery_challan',
    'delivery_challan_management',
    'challans',
    'challan',
    'dc',
  ],
  'mir': ['mir', 'mirs'],
  'itr': ['itr', 'itrs'],
  'vendors': ['vendors', 'vendor_management'],
  'attendance': ['attendance'],
  'live_location': ['live_location', 'location_tracking'],
  'inventory': ['inventory', 'add_inventory'],
  'search': ['search'],
  'activity_history': ['activity_history', 'history'],
  'notifications': ['notifications'],
  'user_management': ['user_management', 'users'],
  'access_control': ['access_control'],
};

/// Modules that only the admin (or users the admin granted) can open.
const adminOnlyModules = <String>{'user_management', 'access_control', 'live_location'};

/// Whether the user may open a module (web `hasPlatformAccess`). Regular
/// project pages are viewable by everyone.
bool canViewModule(Map<String, dynamic>? user, String moduleKey) {
  if (isAdminUser(user)) return true;
  if (!adminOnlyModules.contains(moduleKey)) return true;
  final aliases = pagePermissionAliases[moduleKey] ?? [moduleKey];
  final granted = findPermission(_accessMap(user, 'pages'), aliases);
  return granted ?? false;
}

/// Whether the user may perform a create / edit / delete / approve action.
/// Pass every alias the web app uses for that action.
bool canPerform(Map<String, dynamic>? user, List<String> keys) {
  if (keys.isEmpty) return true;
  if (isAdminUser(user)) return true;
  if (isPoOfficerUser(user) &&
      keys.any((k) => normalizePermissionKey(k).startsWith('vendor_comparison'))) {
    return true;
  }
  return findPermission(_accessMap(user, 'functions'), keys) ?? false;
}

/// Standard action aliases, matching the keys the web app checks.
List<String> actionKeys(String module, String action) {
  // module: singular entity key, e.g. 'sample', 'purchase_request'.
  final verbs = switch (action) {
    'create' => ['add', 'create', 'new'],
    'edit' => ['edit', 'update'],
    'delete' => ['delete', 'remove'],
    'approve' => ['approve', 'finalize', 'status'],
    _ => [action],
  };
  final plural = '${module}s';
  return [
    for (final v in verbs) ...[
      '${module}_$v',
      '${v}_$module',
      '${plural}_$v',
      '$plural.$v',
      '$module.$v',
    ],
  ];
}

bool canCreate(Map<String, dynamic>? user, String module, [List<String> extra = const []]) =>
    canPerform(user, [...actionKeys(module, 'create'), ...extra]);
bool canEdit(Map<String, dynamic>? user, String module, [List<String> extra = const []]) =>
    canPerform(user, [...actionKeys(module, 'edit'), ...extra]);
bool canDelete(Map<String, dynamic>? user, String module, [List<String> extra = const []]) =>
    canPerform(user, [...actionKeys(module, 'delete'), ...extra]);
bool canApprove(Map<String, dynamic>? user, String module, [List<String> extra = const []]) =>
    canPerform(user, [...actionKeys(module, 'approve'), ...extra]);

const _routeModules = <String, String>{
  '/users': 'user_management',
  '/user-management': 'user_management',
  '/access-control': 'access_control',
  '/live-location': 'live_location',
};

bool hasPageAccess(Map<String, dynamic>? user, String? pagePath) {
  if (pagePath == null || pagePath.isEmpty) return true;
  final module = _routeModules[pagePath];
  if (module != null) return canViewModule(user, module);
  return true;
}

bool hasFunctionAccess(Map<String, dynamic>? user, String? functionKey) {
  if (functionKey == null || functionKey.isEmpty) return true;
  return canPerform(user, [functionKey]);
}

String? primaryFunctionKeyForPage(String? pagePath) {
  if (pagePath == null || pagePath.isEmpty) return null;
  final page = accessControlCatalog.where((p) => p.pagePath == pagePath);
  if (page.isEmpty) return null;
  final functions = page.first.functions;
  if (functions.isEmpty) return null;

  for (final fn in functions) {
    if (fn.key.endsWith('.view')) return fn.key;
  }
  return functions.first.key;
}

bool hasRouteAccess(Map<String, dynamic>? user, String? route) {
  if (route == null || route.isEmpty) return true;
  for (final entry in _routeModules.entries) {
    if (route == entry.key || route.startsWith('${entry.key}/')) {
      return canViewModule(user, entry.value);
    }
  }
  return true;
}
