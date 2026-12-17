// Editable item rows and the "View Items in BOQ" picker shared by the create
// and edit screens (samples, installations, purchase requests, orders, ...).
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../services/api_client.dart';
import '../../utils/boq_usage.dart';
import 'parity_actions.dart';
import 'parity_kit.dart';

/// An item row. Values are edited in place; keys the form does not show are kept.
typedef LineItem = Map<String, dynamic>;

class LineField {
  final String key;
  final String label;
  final bool number;
  final int maxLines;

  /// Shown read-only with this value instead of an input.
  final String Function(LineItem row)? computed;
  const LineField(this.key, this.label, {this.number = false, this.maxLines = 1, this.computed});
}

String _raw(dynamic v) => v == null ? '' : (v is num ? qtyText(v) : v.toString());

/// Item cards with a collapsed summary; tap one to edit its fields.
class LineItemsEditor extends StatefulWidget {
  final List<LineItem> rows;
  final List<LineField> fields;
  final VoidCallback onChanged;
  final String Function(LineItem row) titleOf;
  final String Function(LineItem row) summaryOf;
  final List<ParityMenuAction> Function(LineItem row)? extraActions;
  final Widget? Function(LineItem row)? footer;
  final bool canRemove;
  final String emptyText;

  const LineItemsEditor({
    super.key,
    required this.rows,
    required this.fields,
    required this.onChanged,
    required this.titleOf,
    required this.summaryOf,
    this.extraActions,
    this.footer,
    this.canRemove = true,
    this.emptyText = 'No items added yet.',
  });

  @override
  State<LineItemsEditor> createState() => _LineItemsEditorState();
}

class _LineItemsEditorState extends State<LineItemsEditor> {
  final Set<LineItem> _open = Set.identity();
  final Set<LineItem> _seen = Set.identity();

  @override
  Widget build(BuildContext context) {
    if (widget.rows.isEmpty) return ParityMessage(message: widget.emptyText);
    return Column(
      children: [
        for (var i = 0; i < widget.rows.length; i++) _card(context, i, widget.rows[i]),
      ],
    );
  }

  Widget _card(BuildContext context, int index, LineItem row) {
    // A freshly added blank row opens straight away.
    if (_seen.add(row) && widget.titleOf(row).isEmpty) _open.add(row);
    final open = _open.contains(row);
    final title = widget.titleOf(row);
    final actions = widget.extraActions?.call(row) ?? const <ParityMenuAction>[];
    final footer = widget.footer?.call(row);
    return ParityCard(
      key: ObjectKey(row),
      padding: const EdgeInsets.fromLTRB(14, 10, 6, 10),
      onTap: () => setState(() => open ? _open.remove(row) : _open.add(row)),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Padding(
                padding: const EdgeInsets.only(top: 9, right: 10),
                child: Text('${index + 1}', style: TextStyle(fontWeight: FontWeight.w700, color: context.mutedFg)),
              ),
              Expanded(
                child: Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        title.isEmpty ? 'New item' : title,
                        maxLines: open ? null : 2,
                        overflow: open ? null : TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: context.fg),
                      ),
                      const SizedBox(height: 3),
                      Text(widget.summaryOf(row), style: TextStyle(fontSize: 12, color: context.mutedFg)),
                    ],
                  ),
                ),
              ),
              if (actions.isNotEmpty)
                IconButton(
                  tooltip: 'More',
                  icon: const Icon(LucideIcons.ellipsisVertical, size: 18),
                  onPressed: () => showParityMenu(context, title.isEmpty ? 'Item ${index + 1}' : title, actions),
                ),
              if (widget.canRemove)
                IconButton(
                  tooltip: 'Remove item',
                  icon: const Icon(LucideIcons.trash2, size: 17, color: dangerColor),
                  onPressed: () {
                    widget.rows.removeWhere((r) => identical(r, row));
                    _open.remove(row);
                    widget.onChanged();
                  },
                ),
              Padding(
                padding: const EdgeInsets.only(top: 12, right: 6),
                child: Icon(open ? LucideIcons.chevronUp : LucideIcons.chevronDown, size: 18, color: context.mutedFg),
              ),
            ],
          ),
          if (open)
            Padding(
              padding: const EdgeInsets.only(top: 12, right: 8),
              child: Column(children: [
                for (final f in widget.fields.where((f) => f.maxLines > 1)) _input(f, row),
                ParityFormRow(
                  minWidth: 130,
                  children: [for (final f in widget.fields.where((f) => f.maxLines == 1)) _input(f, row)],
                ),
              ]),
            ),
          if (footer != null) Padding(padding: const EdgeInsets.only(top: 6, right: 8), child: footer),
        ],
      ),
    );
  }

  Widget _input(LineField f, LineItem row) => ParityField(
        key: ValueKey(f.key),
        label: f.label,
        value: f.computed?.call(row) ?? _raw(row[f.key]),
        number: f.number,
        maxLines: f.maxLines,
        readOnly: f.computed != null,
        onChanged: (v) {
          row[f.key] = v;
          widget.onChanged();
        },
      );
}

// ---------------------------------------------------------------------------
// BOQ picker
// ---------------------------------------------------------------------------

Future<List<Map<String, dynamic>>> fetchProjectBoq(String projectId) async {
  final res = await ApiClient.getJson('/api/boq/project/$projectId');
  if (res['success'] == true) return extractList(res['data'], ['boqs']);
  if (res['status'] == 404) return [];
  throw Exception(apiError(res, 'Failed to load BOQ items.'));
}

String boqRowKey(Map item, [int index = 0]) =>
    pickOr([item['boq_id'], item['id'], item['item_no']], '${item['description']}-$index');

bool boqMatches(Map item, String query) {
  final q = query.trim().toLowerCase();
  if (q.isEmpty) return true;
  return [item['description'], item['category'], item['section'], item['item_no'], item['item_code'], item['unit']]
      .whereType<Object>()
      .join(' ')
      .toLowerCase()
      .contains(q);
}

/// The web's BOQ item → sample / installation row mapping.
LineItem boqToLineItem(Map<String, dynamic> item, num quantity) => {
      'item_no': pickFirst([item['item_no'], item['itemCode'], item['code']]),
      'description': pickFirst([item['description']]),
      'item_code': pickFirst([item['item_code'], item['hsn'], item['sac_code']]),
      'brand_name': '',
      'specification': pickFirst([item['category'], item['section']]),
      'unit': pickFirst([item['unit']]),
      'quantity': qtyText(quantity),
      'value': pickFirst([item['rate'], item['value'], item['amount']]),
      'inventory_id': item['inventory_id'] ?? item['inventoryId'],
      'boq_id': item['boq_id'] ?? item['id'],
    };

/// Search the project BOQ and add any number of items with a quantity.
Future<void> showBoqPicker(
  BuildContext context, {
  required List<Map<String, dynamic>> items,
  required void Function(Map<String, dynamic> item, num quantity) onAdd,
}) =>
    showParitySheet<void>(context, title: 'BOQ Items', builder: (_) => _BoqPicker(items: items, onAdd: onAdd));

class _BoqPicker extends StatefulWidget {
  final List<Map<String, dynamic>> items;
  final void Function(Map<String, dynamic>, num) onAdd;
  const _BoqPicker({required this.items, required this.onAdd});

  @override
  State<_BoqPicker> createState() => _BoqPickerState();
}

class _BoqPickerState extends State<_BoqPicker> {
  final _search = TextEditingController();
  final Map<String, String> _quantity = {};
  final Map<String, num> _added = {};
  int _limit = 60;

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final found = widget.items.where((i) => boqMatches(i, _search.text)).toList();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        ParitySearchField(
          controller: _search,
          hint: 'Search by item no, section, unit, or description',
          onChanged: (_) => setState(() => _limit = 60),
        ),
        Text('${found.length} item(s)', style: TextStyle(fontSize: 12, color: context.mutedFg)),
        const SizedBox(height: 8),
        if (found.isEmpty) const ParityMessage(message: 'No BOQ items found.'),
        for (var i = 0; i < found.length && i < _limit; i++) _row(context, found[i], boqRowKey(found[i], i)),
        if (found.length > _limit)
          Center(
            child: TextButton(onPressed: () => setState(() => _limit += 60), child: const Text('Show more items')),
          ),
      ],
    );
  }

  Widget _row(BuildContext context, Map<String, dynamic> item, String key) => ParityCard(
        key: ValueKey(key),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(pickOr([item['description']]),
                maxLines: 4,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: context.fg)),
            const SizedBox(height: 6),
            Wrap(spacing: 10, runSpacing: 4, children: [
              for (final t in [
                'Item ${pickOr([item['item_no']])}',
                'Code ${pickOr([item['item_code'], item['hsn'], item['sac_code']])}',
                pickOr([item['category'], item['section']]),
                'Qty ${pickOr([item['quantity']])} ${pickFirst([item['unit']])}',
                money(item['rate']),
              ])
                Text(t, style: TextStyle(fontSize: 12, color: context.mutedFg)),
            ]),
            const SizedBox(height: 8),
            Wrap(
              spacing: 10,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                SizedBox(
                  width: 90,
                  child: TextFormField(
                    initialValue: _quantity[key] ?? '1',
                    keyboardType: const TextInputType.numberWithOptions(decimal: true),
                    decoration: const InputDecoration(labelText: 'Qty', isDense: true, border: OutlineInputBorder()),
                    onChanged: (v) => _quantity[key] = v,
                  ),
                ),
                if (_added[key] != null) ParityPill('${qtyText(_added[key]!)} added', color: successColor),
                FilledButton.icon(
                  onPressed: () {
                    final qty = toNum(_quantity[key] ?? '1');
                    widget.onAdd(item, qty < 0 ? 0 : qty);
                    setState(() => _added[key] = qty);
                  },
                  icon: const Icon(LucideIcons.plus, size: 16),
                  label: const Text('Add'),
                ),
              ],
            ),
          ],
        ),
      );
}

/// Pick a single BOQ item; the closest matches to [like] are listed first.
Future<Map<String, dynamic>?> pickBoqItem(
  BuildContext context, {
  required List<Map<String, dynamic>> items,
  LineItem? like,
  String title = 'Choose a BOQ item',
}) {
  final related = like == null ? const <Map<String, dynamic>>[] : relatedBoqItems(like, items);
  return showParitySheet<Map<String, dynamic>>(
    context,
    title: title,
    builder: (_) => _SinglePicker(items: items, related: related),
  );
}

class _SinglePicker extends StatefulWidget {
  final List<Map<String, dynamic>> items, related;
  const _SinglePicker({required this.items, required this.related});

  @override
  State<_SinglePicker> createState() => _SinglePickerState();
}

class _SinglePickerState extends State<_SinglePicker> {
  final _search = TextEditingController();

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final searching = _search.text.trim().isNotEmpty;
    final list = !searching && widget.related.isNotEmpty
        ? widget.related
        : widget.items.where((i) => boqMatches(i, _search.text)).take(100).toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      ParitySearchField(controller: _search, hint: 'Search BOQ items', onChanged: (_) => setState(() {})),
      if (!searching && widget.related.isNotEmpty)
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: Text('Closest matches', style: TextStyle(fontSize: 12, color: context.mutedFg)),
        ),
      if (list.isEmpty) const ParityMessage(message: 'No BOQ items found.'),
      for (final item in list)
        ParityCard(
          onTap: () => Navigator.of(context).pop(item),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(pickOr([item['description']]),
                maxLines: 3, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, color: context.fg)),
            const SizedBox(height: 4),
            Text(
              'Item ${pickOr([item['item_no']])} · ${pickOr([item['quantity']])} ${pickFirst([item['unit']])}',
              style: TextStyle(fontSize: 12, color: context.mutedFg),
            ),
          ]),
        ),
    ]);
  }
}

const _stopWords = {
  'and', 'the', 'for', 'with', 'of', 'to', 'in', 'on', 'as', 'per', 'all', //
  'including', 'complete', 'etc', 'nos', 'mtr', 'mm',
};

Set<String> _tokens(String text) => text
    .toLowerCase()
    .split(RegExp('[^a-z0-9]+'))
    .where((t) => t.length >= 2 && !_stopWords.contains(t))
    .toSet();

/// BOQ items ranked by how many description words they share with [row].
List<Map<String, dynamic>> relatedBoqItems(LineItem row, List<Map<String, dynamic>> boq, [int limit = 8]) {
  final words = _tokens('${row['description'] ?? ''} ${row['specification'] ?? ''}');
  if (words.isEmpty) return const [];
  final unit = pickFirst([row['unit']]).toLowerCase();
  final itemNo = pickFirst([row['item_no']]);
  final scored = <(double, Map<String, dynamic>)>[];
  for (final item in boq) {
    final shared = words
        .intersection(_tokens('${item['description'] ?? ''} ${pickFirst([item['category'], item['section']])}'))
        .length;
    var score = shared / words.length;
    if (itemNo.isNotEmpty && pickFirst([item['item_no']]) == itemNo) score += 0.5;
    if (unit.isNotEmpty && pickFirst([item['unit']]).toLowerCase() == unit) score += 0.1;
    if (shared > 0 || score >= 0.5) scored.add((score, item));
  }
  scored.sort((a, b) => b.$1.compareTo(a.$1));
  return [for (final s in scored.take(limit)) s.$2];
}

/// The BOQ row with the same description (and item no, when the row has one).
Map<String, dynamic>? exactBoqItem(LineItem row, List<Map<String, dynamic>> boq) {
  final description = pickFirst([row['description']]).toLowerCase();
  if (description.isEmpty) return null;
  final itemNo = pickFirst([row['item_no']]);
  for (final item in boq) {
    if (pickFirst([item['description']]).toLowerCase() == description &&
        (itemNo.isEmpty || pickFirst([item['item_no']]) == itemNo)) {
      return item;
    }
  }
  return null;
}
