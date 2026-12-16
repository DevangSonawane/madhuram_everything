// The list screen layout shared by document modules: stats, search, date filter,
// bulk delete, cards and paging.
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../services/api_client.dart';
import '../layout/main_layout.dart';
import 'parity_actions.dart';
import 'parity_kit.dart';

typedef Rec = Map<String, dynamic>;

class RecordListPage extends StatefulWidget {
  final String title, description, route, searchHint, noun;
  final String listPath;
  final List<String> listKeys;
  final String deletePath;
  final bool allowDelete;
  final String Function(Rec) idOf, searchText, titleOf, subtitleOf;
  final dynamic Function(Rec) dateOf;
  final List<Widget> Function(Rec) pillsOf;
  final List<Widget> Function(List<Rec>) stats;
  final List<ParityMenuAction> Function(Rec, VoidCallback reload) menuOf;
  final void Function(Rec, VoidCallback reload) onOpen;
  final List<Widget> Function(VoidCallback reload) actions;
  final Future<void> Function(BuildContext)? beforeLoad;

  const RecordListPage({
    super.key,
    required this.title,
    required this.description,
    required this.route,
    required this.searchHint,
    required this.noun,
    required this.listPath,
    required this.listKeys,
    required this.deletePath,
    required this.allowDelete,
    required this.idOf,
    required this.searchText,
    required this.titleOf,
    required this.subtitleOf,
    required this.dateOf,
    required this.pillsOf,
    required this.stats,
    required this.menuOf,
    required this.onOpen,
    required this.actions,
    this.beforeLoad,
  });

  @override
  State<RecordListPage> createState() => _RecordListPageState();
}

class _RecordListPageState extends State<RecordListPage> {
  final _search = TextEditingController();
  final Set<String> _selected = {};
  List<Rec> _items = [];
  String _date = '';
  String? _error;
  bool _loading = true;
  int _limit = 50;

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
    if (!mounted) return;
    setState(() {
      _loading = true;
      _error = null;
    });
    final extra = widget.beforeLoad?.call(context);
    final res = await ApiClient.getJson('${widget.listPath}/${context.projectIdText}');
    await extra;
    if (!mounted) return;
    setState(() {
      _loading = false;
      _selected.clear();
      _items = res['success'] == true ? extractList(res['data'], widget.listKeys) : [];
      if (res['success'] != true && res['status'] != 404) _error = apiError(res, 'Unable to load ${widget.noun}s.');
      final t = DateTime.fromMillisecondsSinceEpoch(0);
      DateTime when(Rec r) => parseDate(widget.dateOf(r)) ?? parseDate(r['updated_at']) ?? t;
      _items.sort((a, b) => when(b).compareTo(when(a)));
    });
  }

  Future<void> _delete(List<String> ids) async {
    final deleted = await bulkDeleteRecords(context, ids: ids, path: widget.deletePath, label: widget.noun);
    if (deleted.isNotEmpty && mounted) _load();
  }

  @override
  Widget build(BuildContext context) {
    final q = _search.text.trim().toLowerCase();
    final visible = _items
        .where((r) => _date.isEmpty || dateKey(widget.dateOf(r)) == _date)
        .where((r) => q.isEmpty || widget.searchText(r).toLowerCase().contains(q))
        .toList();
    return ProtectedRoute(
      title: widget.title,
      route: widget.route,
      child: RefreshIndicator(
        onRefresh: _load,
        child: ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
          ParityHeader(title: widget.title, description: widget.description, actions: [
            IconButton(onPressed: _load, icon: const Icon(LucideIcons.refreshCw, size: 18), tooltip: 'Refresh'),
            ...widget.actions(_load),
          ]),
          ParityStatGrid(children: widget.stats(_items)),
          ParitySearchField(
            controller: _search,
            hint: widget.searchHint,
            onChanged: (_) => setState(() => _limit = 50),
          ),
          ParityDateField(label: '', hint: 'Filter by date', value: _date, onChanged: (v) => setState(() => _date = v)),
          if (_loading)
            ParityLoading(label: 'Loading ${widget.noun}s...')
          else if (_error != null)
            ParityMessage(message: _error!, error: true, onRetry: _load)
          else if (visible.isEmpty)
            ParityMessage(
              message: _items.isEmpty
                  ? 'No ${widget.noun}s have been created for this project yet.'
                  : 'No ${widget.noun}s match the current filters.',
            )
          else ...[
            if (widget.allowDelete)
              ParitySelectionBar(
                selected: visible.where((r) => _selected.contains(widget.idOf(r))).length,
                total: visible.length,
                onSelectAll: (all) => setState(() {
                  final ids = visible.map(widget.idOf);
                  all ? _selected.addAll(ids) : _selected.removeAll(ids);
                }),
                onDelete: () => _delete(visible.map(widget.idOf).where(_selected.contains).toList()),
              ),
            for (final r in visible.take(_limit)) _card(r),
            if (visible.length > _limit)
              Center(
                child: TextButton(
                  onPressed: () => setState(() => _limit += 50),
                  child: Text('Show more (${visible.length - _limit} left)'),
                ),
              ),
          ],
          const SizedBox(height: 24),
        ]),
      ),
    );
  }

  Widget _card(Rec r) {
    final id = widget.idOf(r);
    final muted = TextStyle(fontSize: 12, color: context.mutedFg);
    return ParityCard(
      key: ValueKey(id),
      padding: EdgeInsets.fromLTRB(widget.allowDelete ? 2 : 14, 10, 2, 12),
      onTap: () => widget.onOpen(r, _load),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        if (widget.allowDelete)
          Checkbox(
            value: _selected.contains(id),
            onChanged: (v) => setState(() => v == true ? _selected.add(id) : _selected.remove(id)),
          ),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(widget.titleOf(r), style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: context.fg)),
              const SizedBox(height: 3),
              Text(widget.subtitleOf(r), maxLines: 2, overflow: TextOverflow.ellipsis, style: muted),
              const SizedBox(height: 7),
              Wrap(spacing: 6, runSpacing: 6, children: widget.pillsOf(r)),
              const SizedBox(height: 7),
              Text('${formatDate(widget.dateOf(r))} by ${createdByOf(r)}', style: muted),
              if (pickFirst([r['updated_at']]).isNotEmpty)
                Text('Updated ${formatDate(r['updated_at'])} by ${updatedByOf(r)}', style: muted),
            ]),
          ),
        ),
        IconButton(
          tooltip: 'Actions',
          icon: const Icon(LucideIcons.ellipsisVertical, size: 18),
          onPressed: () => showParityMenu(context, widget.titleOf(r), [
            ...widget.menuOf(r, _load),
            if (widget.allowDelete)
              ParityMenuAction('Delete', LucideIcons.trash2, () => _delete([id]), destructive: true),
          ]),
        ),
      ]),
    );
  }
}
