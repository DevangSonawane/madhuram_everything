// Access Control (admin), ported from the web app's AccessControl.jsx.
// Uses the server's access catalog, so whatever the admin switches here is
// exactly what both the web app and this app check.
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/parity_kit.dart';
import '../services/api_client.dart';
import '../theme/app_theme.dart';
import '../utils/riverpod_context.dart';

class _CatalogFunction {
  final String key;
  final String label;
  final String description;
  _CatalogFunction(this.key, this.label, this.description);
}

class _CatalogPage {
  final String pagePath;
  final String title;
  final String category;
  final String description;
  final int sortOrder;
  final List<_CatalogFunction> functions;
  _CatalogPage(this.pagePath, this.title, this.category, this.description, this.sortOrder, this.functions);

  factory _CatalogPage.from(Map<String, dynamic> e, int index) {
    final pagePath = pickFirst([e['page_path'], e['pagePath'], e['path'], e['page']]);
    final functions = <_CatalogFunction>[];
    final rawFunctions = asList(e['functions']);
    for (var i = 0; i < rawFunctions.length; i++) {
      final fn = asMap(rawFunctions[i]);
      final key = pickFirst([fn['function_key'], fn['key'], fn['name']]);
      if (key.isEmpty) continue;
      functions.add(_CatalogFunction(
        key,
        pickOr([fn['label'], fn['name'], fn['function_key']], 'Function ${i + 1}'),
        pickFirst([fn['description']]),
      ));
    }
    return _CatalogPage(
      pagePath,
      pickOr([e['page_title'], e['pageTitle'], e['title'], pagePath], 'Page ${index + 1}'),
      pickOr([e['category'], e['group'], e['section']], 'General'),
      pickFirst([e['description']]),
      toNum(e['sort_order'] ?? index + 1).toInt(),
      functions,
    );
  }
}

class _Access {
  final Map<String, bool> pages;
  final Map<String, bool> functions;
  _Access(this.pages, this.functions);
  _Access clone() => _Access(Map.of(pages), Map.of(functions));
}

bool _truthy(dynamic v) {
  if (v is bool) return v;
  if (v is num) return v != 0;
  if (v is Map) return _truthy(v['has_access'] ?? v['allowed'] ?? v['enabled'] ?? v['access'] ?? v['value']);
  return v?.toString() == 'true';
}

_Access _buildAccess(List<_CatalogPage> catalog, [dynamic source]) {
  final s = asMap(source);
  final pageMap = asMap(s['page_map'] ?? s['pageMap'] ?? s['pages']);
  final functionMap = asMap(s['function_map'] ?? s['functionMap'] ?? s['functions']);
  final access = _Access({}, {});
  for (final page in catalog) {
    access.pages[page.pagePath] = _truthy(pageMap[page.pagePath]);
    for (final fn in page.functions) {
      access.functions[fn.key] = _truthy(functionMap[fn.key]);
    }
  }
  return access;
}

class AccessControlPage extends StatefulWidget {
  const AccessControlPage({super.key});

  @override
  State<AccessControlPage> createState() => _AccessControlPageState();
}

class _AccessControlPageState extends State<AccessControlPage> {
  List<_CatalogPage> _catalog = [];
  List<Map<String, dynamic>> _users = [];
  String _selectedUserId = '';
  _Access _draft = _Access({}, {});
  _Access? _saved;
  String? _savedFor;
  bool _loadingCatalog = true;
  bool _loadingUsers = true;
  bool _loadingAccess = false;
  bool _saving = false;
  String? _error;
  String? _message;
  final Set<String> _expanded = {};

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _loadAll());
  }

  Future<void> _loadAll() async {
    await Future.wait([_loadCatalog(), _loadUsers()]);
    if (_selectedUserId.isNotEmpty) await _loadUserAccess(_selectedUserId);
  }

  Future<void> _loadCatalog() async {
    setState(() {
      _loadingCatalog = true;
      _error = null;
    });
    final result = await ApiClient.getJson('/api/access/catalog');
    if (!mounted) return;
    setState(() {
      _loadingCatalog = false;
      if (result['success'] == true) {
        final list = extractList(result['data']);
        _catalog = [for (var i = 0; i < list.length; i++) _CatalogPage.from(list[i], i)]
          ..sort((a, b) => a.sortOrder.compareTo(b.sortOrder));
        if (_catalog.isNotEmpty && _expanded.isEmpty) _expanded.add(_catalog.first.pagePath);
      } else {
        _catalog = [];
        _error = result['error']?.toString() ?? 'Unable to load access catalog.';
      }
    });
  }

  Future<void> _loadUsers() async {
    setState(() => _loadingUsers = true);
    final result = await ApiClient.getJson('/api/auth/users');
    if (!mounted) return;
    setState(() {
      _loadingUsers = false;
      if (result['success'] == true) {
        _users = extractList(result['data'], ['users'])
          ..sort((a, b) => _userName(a).toLowerCase().compareTo(_userName(b).toLowerCase()));
        if (_selectedUserId.isEmpty && _users.isNotEmpty) {
          final me = pickFirst([context.appAuth.user?['id'], context.appAuth.user?['user_id']]);
          final mine = _users.where((u) => _userId(u) == me).firstOrNull;
          _selectedUserId = _userId(mine ?? _users.first);
        }
      } else {
        _users = [];
        _error = result['error']?.toString() ?? 'Unable to load users.';
      }
    });
  }

  String _userId(Map<String, dynamic> u) => pickFirst([u['id'], u['user_id'], u['uuid']]);
  String _userName(Map<String, dynamic> u) =>
      pickOr([u['name'], u['full_name'], u['username'], u['email']], 'User');
  String _userRole(Map<String, dynamic> u) => pickOr([u['role'], u['designation'], u['user_type']], 'user');

  Future<void> _loadUserAccess(String userId) async {
    setState(() {
      _saved = null;
      _savedFor = null;
      _loadingAccess = true;
      _message = null;
    });
    final result = await ApiClient.getJson('/api/access/user/$userId');
    if (!mounted) return;
    setState(() {
      _loadingAccess = false;
      if (result['success'] == true) {
        _draft = _buildAccess(_catalog, result['data']);
        _saved = _draft.clone();
        _savedFor = userId;
      } else {
        _draft = _buildAccess(_catalog);
        _error = result['error']?.toString() ?? 'Unable to load selected user access.';
      }
    });
  }

  void _setPage(_CatalogPage page, bool enabled) {
    setState(() {
      _draft.pages[page.pagePath] = enabled;
      if (!enabled) {
        for (final fn in page.functions) {
          _draft.functions[fn.key] = false;
        }
      }
      _message = null;
    });
  }

  void _setFunction(_CatalogPage page, _CatalogFunction fn, bool enabled) {
    setState(() {
      _draft.functions[fn.key] = enabled;
      if (enabled) _draft.pages[page.pagePath] = true;
      _message = null;
    });
  }

  void _setAll(bool enabled) {
    setState(() {
      for (final page in _catalog) {
        _draft.pages[page.pagePath] = enabled;
        for (final fn in page.functions) {
          _draft.functions[fn.key] = enabled;
        }
      }
      _message = null;
    });
  }

  Future<void> _save() async {
    final saved = _saved;
    if (_selectedUserId.isEmpty || saved == null || _savedFor != _selectedUserId) return;
    final me = context.appAuth.user;
    final grantorId = pickFirst([me?['id'], me?['user_id']]);
    final grantorName = pickFirst([me?['name'], me?['username']]);
    if (grantorId.isEmpty || grantorName.isEmpty) {
      setState(() => _error = 'Your user details are unavailable. Please sign in again before updating permissions.');
      return;
    }
    final pages = {
      for (final e in _draft.pages.entries)
        if (e.value != (saved.pages[e.key] ?? false)) e.key: e.value,
    };
    final functions = {
      for (final e in _draft.functions.entries)
        if (e.value != (saved.functions[e.key] ?? false)) e.key: e.value,
    };
    final changes = [
      for (final e in pages.entries) ('page', e.key, e.value),
      for (final e in functions.entries) ('function', e.key, e.value),
    ];
    if (changes.isEmpty) {
      setState(() => _message = 'No permission changes to save.');
      return;
    }
    final base = '/api/access/user/${Uri.encodeComponent(_selectedUserId)}';
    final audit = {'granted_by': grantorId, 'granted_by_name': grantorName};
    setState(() {
      _saving = true;
      _error = null;
      _message = null;
    });
    final result = changes.length == 1
        ? await ApiClient.sendJson(
            'PUT',
            '$base/${changes.first.$1}/${Uri.encodeComponent(changes.first.$2)}',
            body: {'has_access': changes.first.$3, ...audit},
          )
        : await ApiClient.sendJson('PUT', '$base/bulk', body: {'pages': pages, 'functions': functions, ...audit});
    if (!mounted) return;
    if (result['success'] == true) {
      await _loadUserAccess(_selectedUserId);
      if (!mounted) return;
      final name = _users.where((u) => _userId(u) == _selectedUserId).map(_userName).firstOrNull ?? 'selected user';
      setState(() {
        _saving = false;
        _message = 'Permissions updated for $name.';
      });
    } else {
      setState(() {
        _saving = false;
        _error = result['error']?.toString() ?? 'Unable to save access.';
      });
    }
  }

  Widget _toggleRow(String title, String subtitle, bool value, ValueChanged<bool> onChanged) {
    return Container(
      margin: const EdgeInsets.only(top: 8),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 4),
      decoration: BoxDecoration(
        border: Border.all(color: context.parityBorder),
        borderRadius: BorderRadius.circular(12),
      ),
      child: SwitchListTile(
        contentPadding: EdgeInsets.zero,
        title: Text(title, style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14, color: context.fg)),
        subtitle: subtitle.isEmpty ? null : Text(subtitle, style: TextStyle(fontSize: 12, color: context.mutedFg)),
        value: value,
        onChanged: _saving ? null : onChanged,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final selectedUser = _users.where((u) => _userId(u) == _selectedUserId).firstOrNull;
    final enabledPages = _draft.pages.values.where((v) => v).length;
    final enabledFunctions = _draft.functions.values.where((v) => v).length;
    final totalFunctions = _catalog.fold<int>(0, (s, p) => s + p.functions.length);
    final canSave = selectedUser != null &&
        !_saving &&
        !_loadingAccess &&
        !_loadingCatalog &&
        _savedFor == _selectedUserId;

    return ProtectedRoute(
      title: 'Access Control',
      route: '/access-control',
      requireProject: false,
      child: ListView(
        children: [
          ParityHeader(
            title: 'Access Control Settings',
            description: 'Set user-level page and function visibility.',
            actions: [
              OutlinedButton(onPressed: selectedUser == null || _saving ? null : () => _setAll(true), child: const Text('Allow all')),
              OutlinedButton(onPressed: selectedUser == null || _saving ? null : () => _setAll(false), child: const Text('Deny all')),
              FilledButton.icon(
                onPressed: canSave ? _save : null,
                icon: const Icon(LucideIcons.save, size: 16),
                label: Text(_saving ? 'Saving...' : 'Save'),
              ),
              IconButton(
                onPressed: _loadingCatalog || _loadingUsers || _saving ? null : _loadAll,
                icon: const Icon(LucideIcons.refreshCw, size: 18),
                tooltip: 'Refresh',
              ),
            ],
          ),
          if (_error != null) ParityMessage(message: _error!, error: true),
          if (_message != null) ParityMessage(message: _message!),
          DropdownButtonFormField<String>(
            initialValue: _selectedUserId.isEmpty ? null : _selectedUserId,
            isExpanded: true,
            decoration: InputDecoration(
              labelText: _loadingUsers ? 'Loading users...' : 'Select user',
              border: const OutlineInputBorder(),
            ),
            items: [
              for (final u in _users)
                DropdownMenuItem(
                  value: _userId(u),
                  child: Text('${_userName(u)} (${_userRole(u)})', overflow: TextOverflow.ellipsis),
                ),
            ],
            onChanged: _saving
                ? null
                : (v) {
                    if (v == null) return;
                    setState(() => _selectedUserId = v);
                    _loadUserAccess(v);
                  },
          ),
          const SizedBox(height: 12),
          if (selectedUser != null)
            ParityCard(
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(_userName(selectedUser),
                            style: TextStyle(fontWeight: FontWeight.w700, color: context.fg)),
                        if (pickFirst([selectedUser['email']]).isNotEmpty)
                          Text(pickFirst([selectedUser['email']]),
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 12, color: context.mutedFg)),
                      ],
                    ),
                  ),
                  const SizedBox(width: 8),
                  ParityPill(_userRole(selectedUser), color: AppTheme.primaryColor),
                ],
              ),
            ),
          ParityStatGrid(children: [
            ParityStat(label: 'Pages Enabled', value: '$enabledPages / ${_catalog.length}', icon: LucideIcons.layoutGrid),
            ParityStat(
              label: 'Functions Enabled',
              value: '$enabledFunctions / $totalFunctions',
              icon: LucideIcons.squareCheck,
              color: const Color(0xFF059669),
            ),
          ]),
          if (selectedUser == null)
            const ParityMessage(message: 'Select a user to configure access.')
          else if (_loadingCatalog || _loadingAccess)
            const ParityLoading(label: 'Loading access matrix...')
          else if (_catalog.isEmpty)
            const ParityMessage(message: 'No access catalog found.')
          else ...[
            for (final page in _catalog)
              ParityCard(
                padding: EdgeInsets.zero,
                child: Column(
                  children: [
                    ListTile(
                      title: Text(page.title, style: TextStyle(fontWeight: FontWeight.w700, color: context.fg)),
                      subtitle: Text(
                        [page.category, if (page.description.isNotEmpty) page.description].join(' • '),
                        style: TextStyle(fontSize: 12, color: context.mutedFg),
                      ),
                      trailing: Icon(
                        _expanded.contains(page.pagePath) ? LucideIcons.chevronUp : LucideIcons.chevronDown,
                        size: 18,
                      ),
                      onTap: () => setState(() {
                        if (!_expanded.remove(page.pagePath)) _expanded.add(page.pagePath);
                      }),
                    ),
                    if (_expanded.contains(page.pagePath))
                      Padding(
                        padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
                        child: Column(
                          children: [
                            _toggleRow('Page Access', 'Allow this page in sidebar and direct URL.',
                                _draft.pages[page.pagePath] ?? false, (v) => _setPage(page, v)),
                            for (final fn in page.functions)
                              _toggleRow(fn.label, fn.description, _draft.functions[fn.key] ?? false,
                                  (v) => _setFunction(page, fn, v)),
                          ],
                        ),
                      ),
                  ],
                ),
              ),
            const ParityMessage(message: 'Review page and function switches, then save the updated permissions.'),
          ],
        ],
      ),
    );
  }
}
