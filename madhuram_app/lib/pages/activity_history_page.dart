// Activity History, ported from the web app's ActivityHistory.jsx.
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/parity_kit.dart';
import '../components/parity/record_history_panel.dart';
import '../utils/riverpod_context.dart';

const _entityTypes = <String, String>{
  '': 'All entity types',
  'project': 'Project',
  'sample': 'Sample',
  'pr': 'PR',
  'po': 'PO',
  'mir': 'MIR',
  'itr': 'ITR',
  'vendor': 'Vendor',
  'user': 'User',
};

const _actions = <String, String>{
  '': 'All actions',
  'created': 'Created',
  'updated': 'Updated',
  'deleted': 'Deleted',
};

class ActivityHistoryPage extends StatefulWidget {
  const ActivityHistoryPage({super.key});

  @override
  State<ActivityHistoryPage> createState() => _ActivityHistoryPageState();
}

class _ActivityHistoryPageState extends State<ActivityHistoryPage> {
  static const _limit = 20;
  bool _loading = true;
  String? _error;
  List<ActivityEntry> _rows = [];
  int _total = 0;
  int _offset = 0;
  String _entityType = '';
  String _action = '';
  bool _projectOnly = false;
  final _entityId = TextEditingController();
  final _userId = TextEditingController();

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (mounted && (context.appProject.selectedProjectId ?? '').isNotEmpty) {
        _projectOnly = true;
      }
      _load();
    });
  }

  @override
  void dispose() {
    _entityId.dispose();
    _userId.dispose();
    super.dispose();
  }

  Future<void> _load({int? offset}) async {
    setState(() {
      _loading = true;
      _error = null;
      if (offset != null) _offset = offset;
    });
    try {
      final page = await fetchActivity(
        projectId: _projectOnly ? context.appProject.selectedProjectId : null,
        entityType: _entityType,
        entityId: _entityId.text.trim(),
        userId: _userId.text.trim(),
        action: _action,
        limit: _limit,
        offset: _offset,
      );
      if (!mounted) return;
      setState(() {
        _rows = page.entries;
        _total = page.total;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _rows = [];
        _error = e.toString().replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  Widget _dropdown(String label, String value, Map<String, String> options, ValueChanged<String> onChanged) {
    return DropdownButtonFormField<String>(
      initialValue: value,
      isExpanded: true,
      isDense: true,
      decoration: InputDecoration(labelText: label, isDense: true, border: const OutlineInputBorder()),
      items: [
        for (final e in options.entries)
          DropdownMenuItem(
            value: e.key,
            child: Text(e.value, maxLines: 1, overflow: TextOverflow.ellipsis),
          ),
      ],
      onChanged: (v) => onChanged(v ?? ''),
    );
  }

  @override
  Widget build(BuildContext context) {
    final selectedProjectId = context.appProject.selectedProjectId ?? '';
    final projectName = context.appProject.selectedProjectName ?? 'selected project';
    return ProtectedRoute(
      title: 'Activity History',
      route: '/activity-history',
      requireProject: false,
      child: RefreshIndicator(
        onRefresh: () => _load(),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            ParityHeader(
              title: 'Activity History',
              description: 'Who created, updated or deleted what, and when.',
              actions: [
                IconButton(
                  tooltip: 'Refresh',
                  onPressed: () => _load(),
                  icon: const Icon(LucideIcons.refreshCw, size: 18),
                ),
              ],
            ),
            ParityCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text('Filters', style: TextStyle(fontWeight: FontWeight.w700, color: context.fg)),
                  const SizedBox(height: 12),
                  LayoutBuilder(
                    builder: (context, constraints) {
                      const spacing = 10.0;
                      final columns = constraints.maxWidth >= 520
                          ? 4
                          : (constraints.maxWidth >= 340 ? 2 : 1);
                      final fieldWidth =
                          (constraints.maxWidth - spacing * (columns - 1)) / columns;
                      final fields = [
                        _dropdown('Entity Type', _entityType, _entityTypes,
                            (v) => setState(() => _entityType = v)),
                        _dropdown('Action', _action, _actions,
                            (v) => setState(() => _action = v)),
                        TextField(
                          controller: _entityId,
                          decoration: const InputDecoration(
                            labelText: 'Entity ID',
                            hintText: 'Record id',
                            isDense: true,
                            border: OutlineInputBorder(),
                          ),
                        ),
                        TextField(
                          controller: _userId,
                          decoration: const InputDecoration(
                            labelText: 'User ID',
                            hintText: 'User id',
                            isDense: true,
                            border: OutlineInputBorder(),
                          ),
                        ),
                      ];
                      return Wrap(
                        spacing: spacing,
                        runSpacing: 12,
                        children: [
                          for (final field in fields)
                            SizedBox(width: fieldWidth, child: field),
                        ],
                      );
                    },
                  ),
                  SwitchListTile(
                    contentPadding: EdgeInsets.zero,
                    title: Text(
                      selectedProjectId.isEmpty
                          ? 'Only selected project (none selected)'
                          : 'Only $projectName',
                      style: const TextStyle(fontSize: 13),
                    ),
                    value: selectedProjectId.isNotEmpty && _projectOnly,
                    onChanged: selectedProjectId.isEmpty
                        ? null
                        : (v) => setState(() => _projectOnly = v),
                  ),
                  FilledButton.icon(
                    onPressed: () => _load(offset: 0),
                    icon: const Icon(LucideIcons.search, size: 16),
                    label: const Text('Apply filters'),
                  ),
                ],
              ),
            ),
            ParityStatGrid(children: [
              ParityStat(label: 'Total Records', value: '$_total', icon: LucideIcons.history),
              ParityStat(label: 'Showing', value: '${_rows.length}', icon: LucideIcons.list),
            ]),
            if (_loading)
              const ParityLoading(label: 'Loading history...')
            else if (_error != null)
              ParityMessage(message: _error!, error: true, onRetry: () => _load())
            else if (_rows.isEmpty)
              const ParityMessage(message: 'No history records found for the current filters.')
            else
              for (final row in _rows)
                ParityCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(children: [
                        ParityPill.status(row.action),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            '${pickOr([row.raw['entity_type']], _entityType.isEmpty ? '-' : _entityType).toUpperCase()} '
                            '#${pickOr([row.raw['entity_id']])}',
                            style: TextStyle(fontWeight: FontWeight.w700, color: context.fg),
                          ),
                        ),
                      ]),
                      const SizedBox(height: 6),
                      Text('By ${row.performedBy} · ${formatDateTime(row.createdAt)}',
                          style: TextStyle(fontSize: 12, color: context.mutedFg)),
                      if (pickFirst([row.raw['project_id']]).isNotEmpty)
                        Text('Project ${row.raw['project_id']}',
                            style: TextStyle(fontSize: 12, color: context.mutedFg)),
                      if (pickFirst([row.raw['description'], row.raw['details'], row.raw['message']]).isNotEmpty)
                        Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: Text(pickFirst([row.raw['description'], row.raw['details'], row.raw['message']]),
                              style: TextStyle(fontSize: 12, color: context.fg)),
                        ),
                    ],
                  ),
                ),
            if (!_loading && _rows.isNotEmpty)
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        'Showing ${_offset + 1} to ${_offset + _rows.length} of $_total',
                        style: TextStyle(fontSize: 12, color: context.mutedFg),
                      ),
                    ),
                    OutlinedButton(
                      onPressed: _offset == 0 ? null : () => _load(offset: (_offset - _limit).clamp(0, _offset)),
                      child: const Text('Previous'),
                    ),
                    const SizedBox(width: 8),
                    OutlinedButton(
                      onPressed: _offset + _rows.length >= _total ? null : () => _load(offset: _offset + _limit),
                      child: const Text('Next'),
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
