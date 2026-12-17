// Attendance register for admins, ported from the web app's Attendance.jsx.
// The mobile check-in / check-out screens keep their own logic; this screen
// adds the web's admin view of everybody's attendance.
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../services/api_client.dart';
import '../services/excel_service.dart';
import '../utils/access_control.dart';
import '../utils/riverpod_context.dart';

const _inKeys = ['check_in_time', 'checkin_time', 'check_in_at', 'check_in', 'checkin_at', 'checkin', 'in_time'];
const _outKeys = [
  'check_out_time',
  'checkout_time',
  'check_out_at',
  'check_out',
  'out_time',
  'checkout_at',
  'checked_out_at',
  'checkout_datetime',
  'check_out_datetime',
  'checkout',
];
const _statusOptions = ['pending', 'present', 'half_day', 'absent', 'leave'];
const _tabs = [
  ('attendance', 'Attendance'),
  ('checked', 'Checked In'),
  ('checked-out', 'Checked Out'),
  ('not-checked', 'Not Checked'),
  ('users', 'Staff'),
  ('leave', 'Leave'),
];
const _presets = [
  ('all', 'All dates'),
  ('today', 'Today'),
  ('yesterday', 'Yesterday'),
  ('last-week', 'Last 7 days'),
  ('last-month', 'Last month'),
  ('monthly', 'Month'),
  ('custom-range', 'Custom range'),
];

dynamic _valueOf(Map<String, dynamic> item, List<String> keys) {
  for (final key in keys) {
    dynamic v = item;
    for (final part in key.split('.')) {
      v = v is Map ? v[part] : null;
    }
    if (v != null && v.toString().isNotEmpty) return v;
  }
  return '';
}

String _dateKey(dynamic value) {
  if (value == null || value.toString().isEmpty) return '';
  final text = value.toString();
  if (RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(text)) return text;
  final d = DateTime.tryParse(text)?.toLocal();
  return d == null ? '' : DateFormat('yyyy-MM-dd').format(d);
}

String _today() => DateFormat('yyyy-MM-dd').format(DateTime.now());
String _shift(int days) => DateFormat('yyyy-MM-dd').format(DateTime.now().add(Duration(days: days)));

String _statusOf(Map<String, dynamic> row) {
  final v = (_valueOf(row, ['status', 'attendance_status', 'marked_status', 'state']).toString().isEmpty
          ? 'pending'
          : _valueOf(row, ['status', 'attendance_status', 'marked_status', 'state']).toString())
      .toLowerCase()
      .replaceAll(RegExp(r'[ -]'), '_');
  return v == 'unmarked' ? 'pending' : v;
}

String _userId(Map<String, dynamic>? u) => u == null ? '' : _valueOf(u, ['user_id', 'userId', 'id', '_id', 'uuid']).toString();
String _rowUserId(Map<String, dynamic> r) =>
    _valueOf(r, ['user_id', 'userId', 'user.id', 'user.user_id', 'user._id']).toString();
String _phoneOf(Map<String, dynamic>? u) => u == null
    ? ''
    : _valueOf(u, ['phone_number', 'mobile_number', 'phone', 'contact_number', 'user.phone_number']).toString();
String _userName(Map<String, dynamic>? u) {
  if (u == null) return 'User';
  final v = _valueOf(u, ['name', 'user_name', 'username', 'employee_name', 'user.name', 'email']).toString();
  return v.isEmpty ? 'User' : v;
}

bool _matchesUser(Map<String, dynamic> row, Map<String, dynamic> user) {
  final id = _rowUserId(row);
  final uid = _userId(user);
  if (id.isNotEmpty && uid.isNotEmpty) return id == uid;
  final a = _phoneOf(row).replaceAll(RegExp(r'\D'), '');
  final b = _phoneOf(user).replaceAll(RegExp(r'\D'), '');
  return a.isNotEmpty && a == b;
}

String _projectIdOf(Map<String, dynamic> row) =>
    _valueOf(row, ['project_id', 'projectId', 'project.id', 'project.project_id']).toString();

String _attendanceId(Map<String, dynamic> row) => _valueOf(row, ['attendance_id', 'id', 'uuid']).toString();

String _displayTime(dynamic value) {
  if (value == null || value.toString().isEmpty) return '—';
  final text = value.toString().trim();
  final m = RegExp(r'^(\d{1,2}):(\d{2})').firstMatch(text);
  if (m != null && !text.contains('T')) {
    final h = int.parse(m.group(1)!), mi = int.parse(m.group(2)!);
    return DateFormat('hh:mm a').format(DateTime(2000, 1, 1, h, mi));
  }
  final d = DateTime.tryParse(text)?.toLocal();
  return d == null ? text : DateFormat('hh:mm a').format(d);
}

String _statusLabel(String s) => titleCase(s.isEmpty ? 'pending' : s);

class _Row {
  final Map<String, dynamic> raw;
  final Map<String, dynamic>? user;
  final String id;
  final String date;
  final String status;
  final String checkIn;
  final String checkOut;
  final String name;
  final String phone;
  final String projectId;
  final String location;
  _Row(this.raw, this.user, this.id, this.date, this.status, this.checkIn, this.checkOut, this.name, this.phone,
      this.projectId, this.location);
}

List<_Row> _expand(List<Map<String, dynamic>> items, List<Map<String, dynamic>> users) {
  final out = <_Row>[];
  for (final raw in items) {
    final user = users.where((u) => _matchesUser(raw, u)).firstOrNull;
    final status = _statusOf(raw);
    final checkIns = _valueOf(raw, _inKeys);
    final checkOuts = _valueOf(raw, _outKeys);
    final firstIn = checkIns is List ? (checkIns.isEmpty ? '' : checkIns.first) : checkIns;
    final lastOut = checkOuts is List ? (checkOuts.isEmpty ? '' : checkOuts.last) : checkOuts;
    final date = _dateKey(raw['date'] ?? raw['created_at'] ?? firstIn);
    final name = _valueOf(raw, ['user_name', 'name', 'employee_name', 'user.name']).toString();
    out.add(_Row(
      raw,
      user,
      _attendanceId(raw),
      date,
      status,
      status == 'absent' ? '' : pickFirst([raw['created_at'], firstIn]),
      status == 'absent' ? '' : lastOut.toString(),
      name.isNotEmpty ? name : (user != null ? _userName(user) : 'User'),
      _phoneOf(raw).isNotEmpty ? _phoneOf(raw) : _phoneOf(user),
      _projectIdOf(raw),
      pickOr([_valueOf(raw, ['location', 'check_in_location', 'site_location', 'address'])], '—'),
    ));
  }
  return out;
}

bool _leaveCovers(Map<String, dynamic> leave, String day) {
  final status = pickOr([leave['status']], 'approved').toLowerCase();
  return status == 'approved' &&
      _dateKey(leave['from_date'] ?? leave['start_date']).compareTo(day) <= 0 &&
      _dateKey(leave['to_date'] ?? leave['end_date']).compareTo(day) >= 0;
}

bool _userInProject(Map<String, dynamic> user, String project, List<Map<String, dynamic>> records) {
  if (project.isEmpty) return true;
  if (_projectIdOf(user) == project) return true;
  for (final key in ['project_list', 'projects', 'project', 'project_ids', 'assigned_projects']) {
    final v = user[key];
    final list = v is List ? v : (v == null ? const [] : v.toString().split(RegExp(r'[;,]')));
    for (final e in list) {
      final id = e is Map ? pickFirst([e['id'], e['project_id']]) : e.toString().trim();
      if (id == project) return true;
    }
  }
  return records.any((r) => _matchesUser(r, user) && _projectIdOf(r) == project);
}

class AttendanceRegisterPage extends StatefulWidget {
  final String? userId;
  const AttendanceRegisterPage({super.key, this.userId});

  @override
  State<AttendanceRegisterPage> createState() => _AttendanceRegisterPageState();
}

class _AttendanceRegisterPageState extends State<AttendanceRegisterPage> {
  bool _loading = true;
  String? _loadError;
  List<Map<String, dynamic>> _records = [];
  List<Map<String, dynamic>> _users = [];
  List<Map<String, dynamic>> _leaves = [];
  String _tab = 'attendance';
  String _preset = 'all';
  String _month = _today().substring(0, 7);
  String _from = '';
  String _to = '';
  String _status = '';
  String _project = '';
  final _query = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _project = context.appProject.selectedProjectId ?? '';
      _load();
    });
  }

  @override
  void dispose() {
    _query.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    final results = await Future.wait([
      ApiClient.getJson(widget.userId != null
          ? '/api/attendance/user/${Uri.encodeComponent(widget.userId!)}'
          : '/api/attendance'),
      ApiClient.getJson('/api/auth/users'),
      ApiClient.getJson('/api/leave', query: {'status': 'approved', 'leave_type': 'admin_granted'}),
    ]);
    if (!mounted) return;
    final problems = <String>[];
    // Same as the web: non-admins only see their own attendance and leave.
    final me = Map<String, dynamic>.from(context.appAuth.user ?? const {});
    final admin = isAdminUser(context.appAuth.user);
    setState(() {
      if (results[0]['success'] == true) {
        _records = extractList(results[0]['data'], ['attendance', 'attendances']);
      } else {
        _records = [];
        problems.add('Attendance: ${results[0]['error']}');
      }
      if (results[1]['success'] == true) {
        _users = extractList(results[1]['data'], ['users']);
      } else {
        _users = [];
        problems.add('Staff: ${results[1]['error']}');
      }
      if (results[2]['success'] == true) {
        _leaves = extractList(results[2]['data'], ['leaves', 'leave']);
      } else {
        _leaves = [];
        problems.add('Leave: ${results[2]['error']}');
      }
      if (!admin) {
        _records = _records.where((r) => _matchesUser(r, me)).toList();
        _users = me.isEmpty ? [] : [me];
        _leaves = _leaves.where((l) => _matchesUser(l, me)).toList();
      }
      _loadError = problems.isEmpty ? null : problems.join(' ');
      _loading = false;
    });
  }

  ({String from, String to}) get _range {
    final today = _today();
    switch (_preset) {
      case 'today':
        return (from: today, to: today);
      case 'yesterday':
        return (from: _shift(-1), to: _shift(-1));
      case 'last-week':
        return (from: _shift(-6), to: today);
      case 'last-month':
        final now = DateTime.now();
        final f = DateTime(now.year, now.month - 1, 1);
        final t = DateTime(now.year, now.month, 0);
        return (from: DateFormat('yyyy-MM-dd').format(f), to: DateFormat('yyyy-MM-dd').format(t));
      case 'monthly':
        final parts = _month.split('-').map(int.parse).toList();
        final t = DateTime(parts[0], parts[1] + 1, 0);
        return (from: '$_month-01', to: DateFormat('yyyy-MM-dd').format(t));
      case 'custom-range':
        return (from: _from, to: _to);
    }
    return (from: '', to: '');
  }

  String get _targetDate =>
      _preset == 'yesterday' ? _range.from : (_preset == 'custom-range' && _from.isNotEmpty ? _from : _today());

  bool _onLeave(Map<String, dynamic> user, String day) =>
      _leaves.any((l) => _matchesUser(l, user) && _leaveCovers(l, day));

  Future<void> _setStatus({_Row? row, Map<String, dynamic>? user, required String status}) async {
    final name = row?.name ?? _userName(user);
    final date = row?.date ?? _targetDate;
    final ok = await confirmParity(context,
        title: 'Confirm status change',
        message: 'Mark $name as ${_statusLabel(status)} for ${formatDate(date)}?',
        confirmText: 'Confirm');
    if (!ok || !mounted) return;
    try {
      var id = row?.id ?? '';
      if (id.isEmpty) {
        final target = user ?? row?.user;
        if (target == null) throw Exception('This staff member has no user record.');
        final pid = _project.isNotEmpty
            ? _project
            : (context.appProject.selectedProjectId ?? _projectIdOf(target));
        if (pid.isEmpty) throw Exception('Select a project before marking attendance.');
        final uid = _userId(target);
        if (uid.isEmpty) throw Exception('This staff member has no user ID.');
        final created = await ApiClient.sendJson('POST', '/api/attendance', body: {
          'project_id': pid,
          'user_id': uid,
          'user_name': _userName(target),
          'phone_number': _phoneOf(target),
          'date': date,
          'status': status,
        });
        if (created['success'] != true) throw Exception(created['error']?.toString() ?? 'Unable to create attendance.');
        id = _attendanceId(asMap(created['data']));
        if (id.isEmpty) {
          if (mounted) paritySnack(context, 'Attendance was created. Refresh to verify its status.');
          _load();
          return;
        }
      }
      final res = await ApiClient.sendJson('PATCH', '/api/attendance/${Uri.encodeComponent(id)}/status',
          body: {'status': status});
      if (res['success'] != true) throw Exception(res['error']?.toString() ?? 'Unable to update status.');
      if (mounted) paritySnack(context, 'Attendance marked ${_statusLabel(status)}.');
      _load();
    } catch (e) {
      if (mounted) paritySnack(context, e.toString().replaceFirst('Exception: ', ''), error: true);
    }
  }

  Future<void> _grantLeave(Map<String, dynamic> user) async {
    final reason = TextEditingController();
    var from = _targetDate;
    var to = _targetDate;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) {
          Future<void> pick(bool isFrom) async {
            final picked = await showDatePicker(
              context: ctx,
              initialDate: DateTime.tryParse(isFrom ? from : to) ?? DateTime.now(),
              firstDate: DateTime(2020),
              lastDate: DateTime(2100),
            );
            if (picked != null) {
              setLocal(() {
                final v = DateFormat('yyyy-MM-dd').format(picked);
                if (isFrom) {
                  from = v;
                  if (to.compareTo(from) < 0) to = v;
                } else {
                  to = v;
                }
              });
            }
          }

          return AlertDialog(
            title: Text('Grant leave to ${_userName(user)}'),
            content: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                ListTile(contentPadding: EdgeInsets.zero, title: const Text('From'), trailing: Text(formatDate(from)), onTap: () => pick(true)),
                ListTile(contentPadding: EdgeInsets.zero, title: const Text('To'), trailing: Text(formatDate(to)), onTap: () => pick(false)),
                TextField(controller: reason, decoration: const InputDecoration(labelText: 'Reason')),
              ],
            ),
            actions: [
              TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
              FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Grant')),
            ],
          );
        },
      ),
    );
    if (ok != true || !mounted) return;
    final res = await ApiClient.grantLeaveAdmin(
      userId: _userId(user),
      userName: _userName(user),
      fromDate: from,
      toDate: to,
      reason: reason.text.trim().isEmpty ? 'Leave' : reason.text.trim(),
    );
    if (!mounted) return;
    if (res['success'] == true) {
      paritySnack(context, 'Leave granted');
      _load();
    } else {
      paritySnack(context, res['error']?.toString() ?? 'Unable to grant leave.', error: true);
    }
  }

  Future<void> _export(List<_Row> rows, List<Map<String, dynamic>> staff, bool staffView) async {
    final excel = ExcelService.createWorkbook();
    final sheet = excel['Sheet1'];
    if (staffView) {
      ExcelService.addHeaderRow(sheet, ['Name', 'Email', 'Phone', 'Role', if (_tab != 'users') ...['Date', 'Status']]);
      for (var i = 0; i < staff.length; i++) {
        final u = staff[i];
        ExcelService.addDataRow(sheet, [
          _userName(u),
          pickFirst([u['email']]),
          _phoneOf(u),
          pickFirst([u['role']]),
          if (_tab != 'users') ...[_targetDate, _tab == 'leave' ? 'Leave' : 'Not checked in'],
        ], i + 1);
      }
    } else {
      ExcelService.addHeaderRow(sheet, ['Name', 'Phone', 'Project', 'Date', 'Check In', 'Check Out', 'Location', 'Status']);
      for (var i = 0; i < rows.length; i++) {
        final r = rows[i];
        ExcelService.addDataRow(sheet, [
          r.name,
          r.phone,
          _projectName(r.projectId),
          r.date,
          _displayTime(r.checkIn),
          _displayTime(r.checkOut),
          r.location,
          _statusLabel(r.status),
        ], i + 1);
      }
    }
    final label = _tabs.firstWhere((t) => t.$1 == _tab).$2;
    await ExcelService.shareExcel(excel, 'Attendance $label ${_today()}');
  }

  String _projectName(String id) {
    final p = context.appProject.projects.where((p) => pickFirst([p['id'], p['project_id']]) == id).firstOrNull;
    return p == null ? (id.isEmpty ? '—' : id) : pickOr([p['name'], p['project_name']]);
  }

  Future<void> _pickDate(bool isFrom) async {
    final picked = await showDatePicker(
      context: context,
      initialDate: DateTime.tryParse(isFrom ? _from : _to) ?? DateTime.now(),
      firstDate: DateTime(2020),
      lastDate: DateTime(2100),
    );
    if (picked == null) return;
    setState(() {
      final v = DateFormat('yyyy-MM-dd').format(picked);
      if (isFrom) {
        _from = v;
      } else {
        _to = v;
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final me = context.appAuth.user;
    final allowStatus = canPerform(me, [...actionKeys('attendance', 'approve'), ...actionKeys('attendance', 'edit')]);
    final allowLeave = canPerform(me, ['leave_grant', 'grant_leave', 'attendance_leave', ...actionKeys('leave', 'create')]);
    final today = _today();
    final expanded = _expand(_records, _users);
    final projectRows = expanded.where((r) => _project.isEmpty || r.projectId == _project).toList();
    final projectUsers = _users.where((u) => _userInProject(u, _project, _records)).toList();
    final target = _targetDate;
    final pending = _loading
        ? <Map<String, dynamic>>[]
        : projectUsers
            .where((u) =>
                !projectRows.any((r) => r.date == target && _matchesUser(r.raw, u)) && !_onLeave(u, target))
            .toList();
    final onLeave = projectUsers.where((u) => _onLeave(u, target)).toList();
    final q = _query.text.trim().toLowerCase();
    bool search(String v) => v.toLowerCase().contains(q);
    final staffView = ['users', 'not-checked', 'leave'].contains(_tab);
    final staff = (_tab == 'not-checked' ? pending : (_tab == 'leave' ? onLeave : projectUsers))
        .where((u) => q.isEmpty || [_userName(u), _phoneOf(u), pickFirst([u['email']]), pickFirst([u['role']])].any(search))
        .toList();
    final range = _range;
    final invalidRange = (_preset == 'custom-range' && (_from.isEmpty || _to.isEmpty || _from.compareTo(_to) > 0));
    final rows = projectRows.where((r) {
      if (invalidRange) return false;
      if (range.from.isNotEmpty && r.date.compareTo(range.from) < 0) return false;
      if (range.to.isNotEmpty && r.date.compareTo(range.to) > 0) return false;
      if (_status.isNotEmpty && r.status != _status) return false;
      if (_tab == 'checked' && r.checkIn.isEmpty) return false;
      if (_tab == 'checked-out' && r.checkOut.isEmpty) return false;
      if ((_tab == 'checked' || _tab == 'checked-out') && _preset == 'all' && r.date != today) return false;
      return q.isEmpty || [r.name, r.phone, r.date, r.location, r.status].any(search);
    }).toList()
      ..sort((a, b) => b.date.compareTo(a.date));
    final todayRows = projectRows.where((r) => r.date == today).toList();
    int people(List<_Row> list) => list.map((r) => r.user != null ? _userId(r.user) : r.phone + r.name).toSet().length;

    return ProtectedRoute(
      title: 'Attendance Register',
      route: '/attendance/register',
      requireProject: false,
      child: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            ParityHeader(
              title: widget.userId != null ? 'Attendance History' : 'Attendance Register',
              description: 'Everyone\'s attendance, check-ins and leave.',
              actions: [
                IconButton(
                  tooltip: 'Export Excel',
                  onPressed: _loading ? null : () => _export(rows, staff, staffView),
                  icon: const Icon(LucideIcons.fileSpreadsheet, size: 18),
                ),
                IconButton(onPressed: _load, icon: const Icon(LucideIcons.refreshCw, size: 18), tooltip: 'Refresh'),
              ],
            ),
            if (_loadError != null) ParityMessage(message: _loadError!, error: true, onRetry: _load),
            ParityStatGrid(children: [
              ParityStat(label: 'Checked in today', value: '${people(todayRows.where((r) => r.checkIn.isNotEmpty).toList())}', icon: LucideIcons.logIn, color: const Color(0xFF059669)),
              ParityStat(label: 'Checked out today', value: '${people(todayRows.where((r) => r.checkOut.isNotEmpty).toList())}', icon: LucideIcons.logOut),
              ParityStat(label: 'Not checked', value: '${pending.length}', icon: LucideIcons.userX, color: const Color(0xFFD97706)),
              ParityStat(label: 'On leave', value: '${onLeave.length}', icon: LucideIcons.plane, color: const Color(0xFF7C3AED)),
            ]),
            SizedBox(
              height: 40,
              child: ListView(
                scrollDirection: Axis.horizontal,
                children: [
                  for (final t in _tabs)
                    Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: ChoiceChip(
                        label: Text(t.$2),
                        selected: _tab == t.$1,
                        onSelected: (_) => setState(() => _tab = t.$1),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 10),
            ExpansionTile(
              tilePadding: EdgeInsets.zero,
              title: Text('Filters', style: TextStyle(fontWeight: FontWeight.w700, color: context.fg)),
              children: [
                DropdownButtonFormField<String>(
                  initialValue: _project,
                  isExpanded: true,
                  decoration: const InputDecoration(labelText: 'Project', isDense: true, border: OutlineInputBorder()),
                  items: [
                    const DropdownMenuItem(value: '', child: Text('All projects')),
                    for (final p in context.appProject.projects)
                      DropdownMenuItem(
                        value: pickFirst([p['id'], p['project_id']]),
                        child: Text(pickOr([p['name'], p['project_name']]), overflow: TextOverflow.ellipsis),
                      ),
                  ],
                  onChanged: (v) => setState(() => _project = v ?? ''),
                ),
                const SizedBox(height: 10),
                ParityFormRow(
                  minWidth: 140,
                  children: [
                    DropdownButtonFormField<String>(
                      initialValue: _preset,
                      isExpanded: true,
                      decoration: const InputDecoration(labelText: 'Dates', isDense: true, border: OutlineInputBorder()),
                      items: [
                        for (final p in _presets)
                          DropdownMenuItem(
                            value: p.$1,
                            child: Text(p.$2, overflow: TextOverflow.ellipsis),
                          ),
                      ],
                      onChanged: (v) => setState(() => _preset = v ?? 'all'),
                    ),
                    DropdownButtonFormField<String>(
                      initialValue: _status,
                      isExpanded: true,
                      decoration: const InputDecoration(labelText: 'Status', isDense: true, border: OutlineInputBorder()),
                      items: [
                        const DropdownMenuItem(value: '', child: Text('All statuses', overflow: TextOverflow.ellipsis)),
                        for (final s in _statusOptions)
                          DropdownMenuItem(
                            value: s,
                            child: Text(_statusLabel(s), overflow: TextOverflow.ellipsis),
                          ),
                      ],
                      onChanged: (v) => setState(() => _status = v ?? ''),
                    ),
                  ],
                ),
                if (_preset == 'monthly')
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Month'),
                    trailing: Text(_month),
                    onTap: () async {
                      final picked = await showDatePicker(
                        context: context,
                        initialDate: DateTime.tryParse('$_month-01') ?? DateTime.now(),
                        firstDate: DateTime(2020),
                        lastDate: DateTime(2100),
                      );
                      if (picked != null) setState(() => _month = DateFormat('yyyy-MM').format(picked));
                    },
                  ),
                if (_preset == 'custom-range')
                  Row(children: [
                    Expanded(
                      child: ListTile(
                        contentPadding: EdgeInsets.zero,
                        title: const Text('From'),
                        subtitle: Text(_from.isEmpty ? 'Pick' : formatDate(_from)),
                        onTap: () => _pickDate(true),
                      ),
                    ),
                    Expanded(
                      child: ListTile(
                        contentPadding: EdgeInsets.zero,
                        title: const Text('To'),
                        subtitle: Text(_to.isEmpty ? 'Pick' : formatDate(_to)),
                        onTap: () => _pickDate(false),
                      ),
                    ),
                  ]),
                TextButton(
                  onPressed: () => setState(() {
                    _project = '';
                    _preset = 'all';
                    _status = '';
                    _month = DateFormat('yyyy-MM').format(DateTime.now());
                    _from = '';
                    _to = '';
                    _query.clear();
                  }),
                  child: const Text('Reset filters'),
                ),
              ],
            ),
            ParitySearchField(controller: _query, hint: 'Name, phone, date, location…', onChanged: (_) => setState(() {})),
            if (invalidRange) const ParityMessage(message: 'Choose a start date before the end date.', error: true),
            if (_loading)
              const ParityLoading(label: 'Loading attendance...')
            else if (staffView)
              if (staff.isEmpty)
                const ParityMessage(message: 'Nobody here.')
              else
                for (final u in staff)
                  ParityCard(
                    onTap: () => Navigator.of(context).push(MaterialPageRoute(
                      builder: (_) => AttendanceRegisterPage(userId: _userId(u)),
                    )),
                    child: Row(children: [
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Text(_userName(u), style: TextStyle(fontWeight: FontWeight.w700, color: context.fg)),
                          Text([_phoneOf(u), pickFirst([u['role']])].where((e) => e.isNotEmpty).join(' · '),
                              style: TextStyle(fontSize: 12, color: context.mutedFg)),
                          if (_tab != 'users') Text('For ${formatDate(target)}', style: TextStyle(fontSize: 12, color: context.mutedFg)),
                        ]),
                      ),
                      if (_tab == 'leave') ParityPill.status('leave'),
                      if (_tab != 'leave' && (allowStatus || allowLeave))
                        PopupMenuButton<String>(
                          onSelected: (v) => v == 'grant_leave' ? _grantLeave(u) : _setStatus(user: u, status: v),
                          itemBuilder: (_) => [
                            if (allowStatus)
                              for (final s in ['present', 'half_day', 'absent'])
                                PopupMenuItem(value: s, child: Text('Mark ${_statusLabel(s)}')),
                            if (allowLeave) const PopupMenuItem(value: 'grant_leave', child: Text('Grant leave')),
                          ],
                        ),
                    ]),
                  )
            else if (rows.isEmpty)
              const ParityMessage(message: 'No attendance records for these filters.')
            else
              for (final r in rows)
                ParityCard(
                  onTap: r.user == null || widget.userId != null
                      ? null
                      : () => Navigator.of(context).push(MaterialPageRoute(
                            builder: (_) => AttendanceRegisterPage(userId: _userId(r.user)),
                          )),
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Row(children: [
                      Expanded(child: Text(r.name, style: TextStyle(fontWeight: FontWeight.w700, color: context.fg))),
                      ParityPill.status(_statusLabel(r.status)),
                      if (allowStatus)
                        PopupMenuButton<String>(
                          onSelected: (v) => _setStatus(row: r, status: v),
                          itemBuilder: (_) => [
                            for (final s in _statusOptions.where((s) => s != 'leave' && s != r.status))
                              PopupMenuItem(value: s, child: Text('Mark ${_statusLabel(s)}')),
                          ],
                        ),
                    ]),
                    Text('${formatDate(r.date)} · ${_projectName(r.projectId)}', style: TextStyle(fontSize: 12, color: context.mutedFg)),
                    Text('In ${_displayTime(r.checkIn)} · Out ${_displayTime(r.checkOut)}',
                        style: TextStyle(fontSize: 12, color: context.mutedFg)),
                    if (r.phone.isNotEmpty) Text(r.phone, style: TextStyle(fontSize: 12, color: context.mutedFg)),
                    Text(r.location, style: TextStyle(fontSize: 12, color: context.mutedFg), maxLines: 2, overflow: TextOverflow.ellipsis),
                  ]),
                ),
          ],
        ),
      ),
    );
  }
}
