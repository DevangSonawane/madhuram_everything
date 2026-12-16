// Audit history for one record (Created by / Updated by + timeline), the same
// data the web app's RecordHistoryPanel reads from /api/dashboard/activity.
import 'package:flutter/material.dart';

import '../../services/api_client.dart';
import 'parity_kit.dart';

class ActivityEntry {
  final String id;
  final String action;
  final String performedBy;
  final String createdAt;
  final Map<String, dynamic> raw;

  ActivityEntry(this.id, this.action, this.performedBy, this.createdAt, this.raw);

  factory ActivityEntry.fromJson(Map<String, dynamic> e, int index) => ActivityEntry(
        pickOr([e['id']], 'history-$index'),
        (pickFirst([e['action']]).toLowerCase().isEmpty ? 'updated' : pickFirst([e['action']]).toLowerCase()),
        pickOr([e['performed_by_name'], e['user_name'], e['performed_by']]),
        pickFirst([e['created_at'], e['date'], e['updated_at']]),
        e,
      );
}

class ActivityPage {
  final int total;
  final List<ActivityEntry> entries;
  const ActivityPage(this.total, this.entries);
}

/// GET /api/dashboard/activity with the web app's filters.
Future<ActivityPage> fetchActivity({
  String? userId,
  String? projectId,
  String? entityType,
  String? entityId,
  String? action,
  int? limit,
  int? offset,
}) async {
  final query = <String, String>{
    if (userId != null && userId.isNotEmpty) 'user_id': userId,
    if (projectId != null && projectId.isNotEmpty) 'project_id': projectId,
    if (entityType != null && entityType.isNotEmpty) 'entity_type': entityType,
    if (entityId != null && entityId.isNotEmpty) 'entity_id': entityId,
    if (action != null && action.isNotEmpty) 'action': action,
    if (limit != null) 'limit': '$limit',
    if (offset != null) 'offset': '$offset',
  };
  final result = await ApiClient.getJson('/api/dashboard/activity', query: query);
  if (result['success'] != true) {
    throw Exception(result['error']?.toString() ?? 'Failed to load history.');
  }
  final data = result['data'];
  final list = data is List ? data : asList(asMap(data)['history']);
  final entries = <ActivityEntry>[];
  for (var i = 0; i < list.length; i++) {
    if (list[i] is Map) entries.add(ActivityEntry.fromJson(asMap(list[i]), i));
  }
  final total = toNum(asMap(data)['total']).toInt();
  return ActivityPage(total > 0 ? total : entries.length, entries);
}

class RecordHistoryPanel extends StatefulWidget {
  final String entityType;
  final String? recordId;
  final String? projectId;
  final Map<String, dynamic> source;
  final String title;

  const RecordHistoryPanel({
    super.key,
    required this.entityType,
    required this.recordId,
    this.projectId,
    this.source = const {},
    this.title = 'Audit History',
  });

  @override
  State<RecordHistoryPanel> createState() => _RecordHistoryPanelState();
}

class _RecordHistoryPanelState extends State<RecordHistoryPanel> {
  bool _loading = true;
  String? _error;
  List<ActivityEntry> _entries = const [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final id = widget.recordId;
    if (id == null || id.isEmpty || id == '-') {
      setState(() => _loading = false);
      return;
    }
    try {
      final page = await fetchActivity(
        projectId: widget.projectId ?? pickFirst([widget.source['project_id']]),
        entityType: widget.entityType,
        entityId: id,
        limit: 20,
        offset: 0,
      );
      if (!mounted) return;
      setState(() {
        _entries = page.entries;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString().replaceFirst('Exception: ', '');
        _loading = false;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final created = _entries.where((e) => e.action == 'created').firstOrNull;
    final updated = _entries.reversed.where((e) => e.action == 'updated').firstOrNull;
    final s = widget.source;
    final createdBy = created?.performedBy ?? createdByOf(s);
    final updatedBy = updated?.performedBy ?? updatedByOf(s);
    final createdAt = created?.createdAt ?? pickFirst([s['created_at'], s['date']]);
    final updatedAt = updated?.createdAt ?? pickFirst([s['updated_at']]);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ParitySectionTitle(widget.title),
        ParityInfoGrid([
          MapEntry('Created By', createdBy),
          MapEntry('Created At', formatDateTime(createdAt)),
          MapEntry('Updated By', updatedBy),
          MapEntry('Updated At', formatDateTime(updatedAt)),
        ]),
        const SizedBox(height: 8),
        if (_loading)
          const ParityLoading(label: 'Loading history...')
        else if (_error != null)
          ParityMessage(message: _error!, error: true)
        else
          for (final e in _entries)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Row(
                children: [
                  ParityPill.status(e.action),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text('${e.performedBy} · ${formatDateTime(e.createdAt)}',
                        style: TextStyle(fontSize: 12, color: context.mutedFg)),
                  ),
                ],
              ),
            ),
      ],
    );
  }
}
