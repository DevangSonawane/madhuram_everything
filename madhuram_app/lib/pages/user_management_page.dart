// User Management (admin), ported from the web app's UserManagement.jsx.
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../services/api_client.dart';
import '../utils/access_control.dart';
import '../utils/riverpod_context.dart';

const _knownRoles = ['admin', 'operational_manager', 'po_officer', 'labour'];

List<dynamic> _assignedProjectValues(Map<String, dynamic> e) {
  final out = <dynamic>[];
  for (final source in [
    e['project'],
    e['projects'],
    e['project_ids'],
    e['projectIds'],
    e['assigned_projects'],
    e['project_list'],
    e['project_id'],
  ]) {
    if (source == null || source == '' || source == 0) continue;
    if (source is List) {
      out.addAll(source);
    } else {
      out.add(source);
    }
  }
  return out;
}

String _projectValueId(dynamic v) {
  if (v == null) return '';
  if (v is Map) return pickFirst([v['id'], v['project_id'], v['projectId'], v['uuid'], v['value']]);
  return v.toString();
}

class _User {
  final String id;
  final String name;
  final String username;
  final String email;
  final String phone;
  final String role;
  final String checkIn;
  final String checkOut;
  final Map<String, dynamic> raw;

  _User(this.id, this.name, this.username, this.email, this.phone, this.role, this.checkIn, this.checkOut, this.raw);

  factory _User.from(Map<String, dynamic> e, int i) {
    final timings = asMap(e['timings']);
    final name = pickOr([
      e['name'],
      e['full_name'],
      [e['first_name'], e['last_name']].where((v) => v != null && v.toString().isNotEmpty).join(' '),
      e['username'],
      e['email'],
    ], 'User ${i + 1}');
    return _User(
      pickOr([e['id'], e['user_id'], e['uuid']], 'user-${i + 1}'),
      name,
      pickOr([e['username'], e['user_name']], name),
      pickOr([e['email'], e['mail']]),
      pickOr([e['phone_number'], e['mobile_number'], e['phone'], e['contact_number']]),
      pickOr([e['role'], e['designation'], e['user_type']], 'user'),
      pickFirst([e['check_in_time'], e['check_in'], timings['check_in']]),
      pickFirst([e['check_out_time'], e['check_out'], timings['check_out']]),
      e,
    );
  }
}

class UserManagementPage extends StatefulWidget {
  const UserManagementPage({super.key});

  @override
  State<UserManagementPage> createState() => _UserManagementPageState();
}

class _UserManagementPageState extends State<UserManagementPage> {
  bool _loading = true;
  String? _error;
  List<_User> _users = [];
  String _roleFilter = 'all';
  Set<String> _selected = {};
  final _search = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final result = await ApiClient.getJson('/api/auth/users');
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (result['success'] == true) {
        final list = extractList(result['data'], ['users']);
        _users = [for (var i = 0; i < list.length; i++) _User.from(list[i], i)]
          ..sort((a, b) => a.name.toLowerCase().compareTo(b.name.toLowerCase()));
      } else {
        _error = result['error']?.toString() ?? 'Unable to load users.';
      }
    });
  }

  List<String> _projectLabels(Map<String, dynamic> raw) {
    final projects = context.appProject.projects;
    final seen = <String>{};
    final labels = <String>[];
    for (final value in _assignedProjectValues(raw)) {
      final id = _projectValueId(value);
      final match = projects.where((p) => pickFirst([p['id'], p['project_id']]) == id).firstOrNull;
      final label = value is Map
          ? pickFirst([value['name'], value['project_name'], value['title'], match?['name'], id])
          : pickFirst([match?['name'], match?['project_name'], id]);
      if (label.isEmpty || !seen.add(label)) continue;
      labels.add(label);
    }
    return labels;
  }

  void _view(_User user) {
    showParitySheet(
      context,
      title: user.name,
      builder: (ctx) => FutureBuilder<Map<String, dynamic>>(
        future: ApiClient.getJson('/api/auth/users/${user.id}'),
        builder: (ctx, snap) {
          if (snap.connectionState != ConnectionState.done) return const ParityLoading(label: 'Loading user details...');
          final res = snap.data ?? {};
          final detail = res['success'] == true
              ? _User.from({...user.raw, ...extractRecord(res['data'], ['user'])}, 0)
              : user;
          final projects = _projectLabels(detail.raw);
          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              ParityInfoGrid([
                MapEntry('Name', detail.name),
                MapEntry('Username', detail.username),
                MapEntry('Email', detail.email),
                MapEntry('Phone', detail.phone),
                MapEntry('Role', titleCase(detail.role)),
                MapEntry('Check-in', detail.checkIn.isEmpty ? '-' : detail.checkIn),
                MapEntry('Check-out', detail.checkOut.isEmpty ? '-' : detail.checkOut),
              ]),
              const ParitySectionTitle('Assigned Projects'),
              if (projects.isEmpty)
                const ParityMessage(message: 'No projects assigned')
              else
                Wrap(spacing: 6, runSpacing: 6, children: [for (final p in projects) ParityPill(p)]),
            ],
          );
        },
      ),
    );
  }

  Future<void> _openForm({_User? existing}) async {
    final saved = await showParitySheet<bool>(
      context,
      title: existing == null ? 'Add New User' : 'Edit User',
      builder: (ctx) => _UserForm(existing: existing),
    );
    if (saved == true) _load();
  }

  Future<void> _delete(_User user) async {
    final ok = await confirmParity(context,
        title: 'Delete User',
        message: 'Delete ${user.name}? This cannot be undone.',
        confirmText: 'Delete',
        destructive: true);
    if (!ok || !mounted) return;
    final result = await ApiClient.sendJson('DELETE', '/api/auth/users/${user.id}');
    if (!mounted) return;
    if (result['success'] == true) {
      paritySnack(context, '${user.name} deleted');
      _load();
    } else {
      paritySnack(context, result['error']?.toString() ?? 'Unable to delete user.', error: true);
    }
  }

  Future<void> _deleteSelected() async {
    final deleted = await bulkDeleteRecords(context, ids: _selected, path: '/api/auth/users', label: 'user');
    if (!mounted || deleted.isEmpty) return;
    setState(() => _selected = _selected.difference(deleted));
    _load();
  }

  @override
  Widget build(BuildContext context) {
    final me = context.appAuth.user;
    final allowCreate = canCreate(me, 'user');
    final allowEdit = canEdit(me, 'user');
    final allowDelete = canDelete(me, 'user');
    final roles = <String>{'all', ..._knownRoles, ..._users.map((u) => u.role)}.toList();
    final q = _search.text.trim().toLowerCase();
    final visible = _users.where((u) {
      if (_roleFilter != 'all' && u.role != _roleFilter) return false;
      if (q.isEmpty) return true;
      return '${u.name} ${u.username} ${u.email} ${u.phone} ${u.role}'.toLowerCase().contains(q);
    }).toList();
    final myId = pickFirst([me?['id'], me?['user_id']]);
    final selectable = {for (final u in visible) if (u.id != myId) u.id};

    return ProtectedRoute(
      title: 'User Management',
      route: '/user-management',
      requireProject: false,
      child: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            ParityHeader(
              title: 'User Management',
              description: 'System users, their roles and assigned projects.',
              actions: [
                IconButton(onPressed: _load, icon: const Icon(LucideIcons.refreshCw, size: 18), tooltip: 'Refresh'),
                if (allowCreate)
                  FilledButton.icon(
                    onPressed: () => _openForm(),
                    icon: const Icon(LucideIcons.userPlus, size: 16),
                    label: const Text('Add User'),
                  ),
              ],
            ),
            ParityStatGrid(children: [
              ParityStat(label: 'Users', value: '${_users.length}', icon: LucideIcons.users),
              ParityStat(
                label: 'Admins',
                value: '${_users.where((u) => isAdminUser(u.raw)).length}',
                icon: LucideIcons.shield,
                color: const Color(0xFF7C3AED),
              ),
              for (final (label, role) in const [
                ('Operational Managers', 'operational_manager'),
                ('PO Officers', 'po_officer'),
                ('Labours', 'labour'),
              ])
                ParityStat(
                  label: label,
                  value: '${_users.where((u) => u.role.toLowerCase() == role).length}',
                  icon: LucideIcons.hardHat,
                ),
            ]),
            ParitySearchField(
              controller: _search,
              hint: 'Search by name, username, email, or role...',
              onChanged: (_) => setState(() {}),
            ),
            SizedBox(
              height: 38,
              child: ListView(
                scrollDirection: Axis.horizontal,
                children: [
                  for (final r in roles)
                    Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: ChoiceChip(
                        label: Text(r == 'all' ? 'All roles' : titleCase(r)),
                        selected: _roleFilter == r,
                        onSelected: (_) => setState(() => _roleFilter = r),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 10),
            if (allowDelete && visible.isNotEmpty && !_loading)
              Row(children: [
                Checkbox(
                  value: selectable.isNotEmpty && selectable.every(_selected.contains),
                  onChanged: (v) => setState(() => v == true ? _selected.addAll(selectable) : _selected.clear()),
                ),
                Expanded(child: Text(_selected.isEmpty ? 'Select all' : '${_selected.length} selected')),
                if (_selected.isNotEmpty)
                  TextButton.icon(
                    onPressed: _deleteSelected,
                    icon: const Icon(LucideIcons.trash2, size: 16),
                    label: const Text('Delete Selected'),
                  ),
              ]),
            if (_loading)
              const ParityLoading(label: 'Loading users...')
            else if (_error != null)
              ParityMessage(message: _error!, error: true, onRetry: _load)
            else if (visible.isEmpty)
              const ParityMessage(message: 'No users found.')
            else
              for (final u in visible)
                ParityCard(
                  onTap: () => _view(u),
                  child: Row(
                    children: [
                      if (allowDelete && selectable.contains(u.id))
                        Checkbox(
                          value: _selected.contains(u.id),
                          onChanged: (v) => setState(() => v == true ? _selected.add(u.id) : _selected.remove(u.id)),
                        ),
                      CircleAvatar(
                        radius: 18,
                        child: Text(u.name.isNotEmpty ? u.name[0].toUpperCase() : 'U'),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(u.name, style: TextStyle(fontWeight: FontWeight.w700, color: context.fg)),
                            Text('@${u.username} · ${u.email}',
                                style: TextStyle(fontSize: 12, color: context.mutedFg),
                                overflow: TextOverflow.ellipsis),
                            Text(u.phone, style: TextStyle(fontSize: 12, color: context.mutedFg)),
                            const SizedBox(height: 4),
                            ParityPill(titleCase(u.role), solid: u.role == 'admin'),
                          ],
                        ),
                      ),
                      if (allowEdit || allowDelete)
                        PopupMenuButton<String>(
                          onSelected: (v) {
                            if (v == 'edit') _openForm(existing: u);
                            if (v == 'delete') _delete(u);
                          },
                          itemBuilder: (_) => [
                            if (allowEdit) const PopupMenuItem(value: 'edit', child: Text('Edit')),
                            if (allowDelete && myId != u.id)
                              const PopupMenuItem(value: 'delete', child: Text('Delete')),
                          ],
                        ),
                    ],
                  ),
                ),
          ],
        ),
      ),
    );
  }
}

class _UserForm extends StatefulWidget {
  final _User? existing;
  const _UserForm({this.existing});

  @override
  State<_UserForm> createState() => _UserFormState();
}

class _UserFormState extends State<_UserForm> {
  late final _name = TextEditingController(text: widget.existing?.name ?? '');
  late final _username = TextEditingController(text: widget.existing?.username ?? '');
  late final _email = TextEditingController(text: widget.existing?.email == '-' ? '' : widget.existing?.email ?? '');
  late final _phone = TextEditingController(text: widget.existing?.phone == '-' ? '' : widget.existing?.phone ?? '');
  final _password = TextEditingController();
  late final _checkInTime = TextEditingController(
      text: pickFirst([widget.existing?.raw['check_in_time'], widget.existing?.raw['checkInTime']]));
  late final _checkOutTime = TextEditingController(
      text: pickFirst([widget.existing?.raw['check_out_time'], widget.existing?.raw['checkOutTime']]));
  late String _role = widget.existing?.role ?? 'labour';
  late final Set<String> _projects = {
    for (final v in _assignedProjectValues(widget.existing?.raw ?? const {})) _projectValueId(v),
  }..removeWhere((e) => e.isEmpty);
  bool _saving = false;
  String? _error;

  @override
  void dispose() {
    for (final c in [_name, _username, _email, _phone, _password, _checkInTime, _checkOutTime]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _save() async {
    final isEdit = widget.existing != null;
    final payload = <String, dynamic>{
      'name': _name.text.trim(),
      'username': _username.text.trim(),
      'email': _email.text.trim(),
      'phone_number': _phone.text.trim(),
      'role': _role,
      if (_role == 'labour') ...{
        if (_checkInTime.text.trim().isNotEmpty) 'check_in_time': _checkInTime.text.trim(),
        if (_checkOutTime.text.trim().isNotEmpty) 'check_out_time': _checkOutTime.text.trim(),
      },
      'project_id': 0,
      'project': _projects.toList(),
    };
    if (_password.text.trim().isNotEmpty || !isEdit) payload['password'] = _password.text;
    if ([payload['name'], payload['username'], payload['email'], payload['phone_number']].any((v) => v == '') ||
        (!isEdit && _password.text.isEmpty)) {
      setState(() => _error = isEdit
          ? 'Fill in name, username, email, and phone.'
          : 'Fill in name, username, email, phone, and password.');
      return;
    }
    if (_projects.isEmpty) {
      setState(() => _error = 'Select at least one project or use Select All.');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final result = isEdit
        ? await ApiClient.sendJson('PUT', '/api/auth/users/${widget.existing!.id}', body: payload)
        : await ApiClient.sendJson('POST', '/api/auth/signup', body: payload);
    if (!mounted) return;
    if (result['success'] == true) {
      Navigator.of(context).pop(true);
    } else {
      setState(() {
        _saving = false;
        _error = result['error']?.toString() ?? (isEdit ? 'Unable to update user.' : 'Unable to create user.');
      });
    }
  }

  Widget _field(TextEditingController c, String label, {bool obscure = false, String? hint, TextInputType? type}) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: TextField(
        controller: c,
        obscureText: obscure,
        keyboardType: type,
        decoration: InputDecoration(labelText: label, hintText: hint, border: const OutlineInputBorder(), isDense: true),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final projects = context.appProject.projects;
    final allIds = [for (final p in projects) pickFirst([p['id'], p['project_id']])];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (_error != null) ParityMessage(message: _error!, error: true),
        _field(_name, 'Name'),
        _field(_username, 'Username'),
        _field(_email, 'Email', type: TextInputType.emailAddress),
        _field(_phone, 'Phone', type: TextInputType.phone),
        _field(_password, 'Password',
            obscure: true, hint: widget.existing != null ? 'Leave blank to keep current password' : null),
        DropdownButtonFormField<String>(
          initialValue: {..._knownRoles, _role}.contains(_role) ? _role : 'labour',
          decoration: const InputDecoration(labelText: 'Role', border: OutlineInputBorder(), isDense: true),
          items: [for (final r in {..._knownRoles, _role}) DropdownMenuItem(value: r, child: Text(titleCase(r)))],
          onChanged: (v) => setState(() => _role = v ?? _role),
        ),
        if (_role == 'labour') ...[
          const SizedBox(height: 10),
          ParityFormRow(
            children: [
              _field(_checkInTime, 'Check In Time', hint: 'e.g. 09:00'),
              _field(_checkOutTime, 'Check Out Time', hint: 'e.g. 18:00'),
            ],
          ),
        ],
        ParitySectionTitle(
          'Projects (${_projects.length})',
          trailing: TextButton(
            onPressed: () => setState(() {
              if (_projects.length == allIds.length) {
                _projects.clear();
              } else {
                _projects
                  ..clear()
                  ..addAll(allIds);
              }
            }),
            child: Text(_projects.length == allIds.length ? 'Clear' : 'Select All'),
          ),
        ),
        for (final p in projects)
          CheckboxListTile(
            dense: true,
            contentPadding: EdgeInsets.zero,
            value: _projects.contains(pickFirst([p['id'], p['project_id']])),
            title: Text(pickOr([p['name'], p['project_name']])),
            onChanged: (v) => setState(() {
              final id = pickFirst([p['id'], p['project_id']]);
              if (v == true) {
                _projects.add(id);
              } else {
                _projects.remove(id);
              }
            }),
          ),
        const SizedBox(height: 12),
        FilledButton(
          onPressed: _saving ? null : _save,
          child: Text(_saving ? 'Saving...' : (widget.existing == null ? 'Create User' : 'Save Changes')),
        ),
      ],
    );
  }
}
