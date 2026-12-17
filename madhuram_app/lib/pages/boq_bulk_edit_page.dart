// Bulk edit for BOQ items, ported from the web app's BOQManagement.jsx.
// Only rows that really changed are saved, one PUT /api/boq/:id each, so rows
// outside the current search are never touched.
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/parity/boq_sheets.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../models/boq.dart';
import '../utils/boq_usage.dart';

class BoqEditRow {
  final BOQItem item;
  final Map<String, String> _original;
  final Map<String, String> values;

  BoqEditRow(this.item)
      : _original = _valuesOf(item),
        values = _valuesOf(item);

  static Map<String, String> _valuesOf(BOQItem i) => {
        'category': i.category,
        'item_no': boqItemNo(i),
        'item_code': boqItemCode(i),
        'description': i.description,
        'floor': i.floor ?? '',
        'unit': i.unit,
        'quantity': qtyText(i.quantity),
        'rate': qtyText(i.rate ?? 0),
        'amount': qtyText(i.amount ?? 0),
      };

  bool get changed => values.entries.any((e) => _original[e.key] != e.value);

  void set(String key, String value) {
    values[key] = value;
    if (key == 'quantity' || key == 'rate') {
      values['amount'] = qtyText(toNum(values['quantity']) * toNum(values['rate']));
    }
  }

  bool matches(String query) => query.isEmpty || values.values.join(' ').toLowerCase().contains(query);

  // Bulk tools
  void removeText(String text) =>
      set('description', values['description']!.split(text).join().replaceAll(RegExp(r'\s{2,}'), ' ').trim());

  void adjustQuantity(num delta) {
    final next = toNum(values['quantity']) + delta;
    set('quantity', qtyText(next < 0 ? 0 : next));
  }
}

class BoqBulkEditPage extends StatefulWidget {
  final List<BOQItem> items;
  const BoqBulkEditPage({super.key, required this.items});

  @override
  State<BoqBulkEditPage> createState() => _BoqBulkEditPageState();
}

class _BoqBulkEditPageState extends State<BoqBulkEditPage> {
  late final _rows = widget.items.map(BoqEditRow.new).toList();
  late final Set<BoqEditRow> _selected = _rows.toSet();
  final _search = TextEditingController();
  String? _error;
  bool _savedAny = false;

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  void _apply(void Function(BoqEditRow row) change) => setState(() => _selected.forEach(change));

  Future<void> _save() async {
    final changed = _rows.where((r) => r.changed).toList();
    if (changed.isEmpty) {
      paritySnack(context, 'Nothing has changed.');
      return;
    }
    setState(() => _error = null);
    String? failure;
    var saved = 0;
    await runWithProgress(context, 'Saving ${changed.length} item(s)...', () async {
      for (final row in changed) {
        final res = await saveBoqItem(context, id: row.item.id, values: row.values);
        if (res['success'] == true) {
          saved++;
          _savedAny = true;
          row._original.addAll(row.values);
        } else {
          failure ??= apiError(res, 'Unable to update BOQ items.');
        }
      }
    });
    if (!mounted) return;
    if (failure == null) {
      paritySnack(context, 'Updated $saved BOQ item(s).');
      Navigator.of(context).pop(true);
    } else {
      setState(() => _error = '$saved of ${changed.length} saved. $failure Press Save to try the rest again.');
    }
  }

  Future<void> _close() async {
    if (_rows.any((r) => r.changed)) {
      final ok = await confirmParity(context,
          title: 'Discard changes?', message: 'Unsaved changes will be lost.', confirmText: 'Discard', destructive: true);
      if (!ok || !mounted) return;
    }
    Navigator.of(context).pop(_savedAny);
  }

  Future<void> _edit(BoqEditRow row) async {
    await showParitySheet<void>(
      context,
      title: 'Edit Row',
      builder: (_) => StatefulBuilder(
        builder: (ctx, setSheet) {
          Widget f(String key, String label, {bool number = false, int lines = 1}) => ParityField(
                label: label,
                value: row.values[key]!,
                number: number,
                maxLines: lines,
                onChanged: (v) => setSheet(() => row.set(key, v)),
              );
          return Column(children: [
            f('description', 'Description', lines: 3),
            f('category', 'Section'),
            ParityFormRow(children: [f('item_no', 'Item No'), f('item_code', 'Item Code')]),
            ParityFormRow(children: [f('floor', 'Floor'), f('unit', 'Unit')]),
            ParityFormRow(minWidth: 100, children: [
              f('quantity', 'Quantity', number: true),
              f('rate', 'Rate', number: true),
              f('amount', 'Amount', number: true),
            ]),
            SizedBox(
              width: double.infinity,
              child: FilledButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Done')),
            ),
          ]);
        },
      ),
    );
    if (mounted) setState(() {});
  }

  @override
  Widget build(BuildContext context) {
    final query = _search.text.trim().toLowerCase();
    final visible = _rows.where((r) => r.matches(query)).toList();
    final selectedVisible = visible.where(_selected.contains).length;
    final changed = _rows.where((r) => r.changed).length;
    final enabled = _selected.isNotEmpty;

    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _close();
      },
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Bulk Edit BOQ Items'),
          leading: IconButton(tooltip: 'Close', icon: const Icon(LucideIcons.x), onPressed: _close),
          actions: [
            TextButton(onPressed: changed == 0 ? null : _save, child: Text('Save${changed == 0 ? '' : ' ($changed)'}')),
          ],
        ),
        body: CustomScrollView(
          slivers: [
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 0),
              sliver: SliverToBoxAdapter(
                child: Column(children: [
                  if (_error != null) ParityMessage(message: _error!, error: true),
                  ParityCard(
                    padding: EdgeInsets.zero,
                    child: ExpansionTile(
                      shape: const Border(),
                      initiallyExpanded: true,
                      title: const Text('Bulk tools', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700)),
                      subtitle: Text('Applied to ${_selected.length} selected row(s)',
                          style: TextStyle(fontSize: 12, color: context.mutedFg)),
                      childrenPadding: const EdgeInsets.fromLTRB(14, 0, 14, 6),
                      children: [
                        _Tool('Remove text from descriptions', enabled, {
                          'Remove': (v) => _apply((r) => r.removeText(v)),
                        }),
                        _Tool('Item No prefix / suffix', enabled, {
                          'Prefix': (v) => _apply((r) => r.set('item_no', '$v${r.values['item_no']}')),
                          'Suffix': (v) => _apply((r) => r.set('item_no', '${r.values['item_no']}$v')),
                        }),
                        _Tool('Quantity adjustment', enabled, number: true, {
                          'Add': (v) => _apply((r) => r.adjustQuantity(toNum(v))),
                          'Subtract': (v) => _apply((r) => r.adjustQuantity(-toNum(v))),
                        }),
                        _Tool('Change unit', enabled, {'Apply': (v) => _apply((r) => r.set('unit', v.trim()))}),
                        _Tool('Change floor', enabled, {'Apply': (v) => _apply((r) => r.set('floor', v.trim()))}),
                        _Tool('Change item code', enabled, {'Apply': (v) => _apply((r) => r.set('item_code', v.trim()))}),
                      ],
                    ),
                  ),
                  ParitySearchField(
                    controller: _search,
                    hint: 'Search description, item no, code, floor, unit...',
                    onChanged: (_) => setState(() {}),
                  ),
                  Row(children: [
                    Checkbox(
                      tristate: true,
                      value: visible.isNotEmpty && selectedVisible == visible.length
                          ? true
                          : (selectedVisible == 0 ? false : null),
                      onChanged: visible.isEmpty
                          ? null
                          : (_) => setState(() => selectedVisible == visible.length
                              ? _selected.removeAll(visible)
                              : _selected.addAll(visible)),
                    ),
                    Expanded(
                      child: Text('${_selected.length} of ${_rows.length} selected',
                          style: TextStyle(fontSize: 13, color: context.mutedFg)),
                    ),
                    TextButton(
                      onPressed: _rows.isEmpty ? null : () => setState(() => _selected.addAll(_rows)),
                      child: const Text('All'),
                    ),
                    if (enabled)
                      TextButton(onPressed: () => setState(_selected.clear), child: const Text('Clear')),
                  ]),
                ]),
              ),
            ),
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 32),
              sliver: SliverList.builder(
                itemCount: visible.length,
                itemBuilder: (context, i) {
                  final row = visible[i];
                  final v = row.values;
                  return ParityCard(
                    padding: const EdgeInsets.fromLTRB(4, 8, 12, 10),
                    onTap: () => _edit(row),
                    child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Checkbox(
                        value: _selected.contains(row),
                        onChanged: (on) => setState(() => on == true ? _selected.add(row) : _selected.remove(row)),
                      ),
                      Expanded(
                        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                          Row(children: [
                            Expanded(
                              child: Text('${v['item_no']!.isEmpty ? '-' : v['item_no']} · ${v['category']}',
                                  maxLines: 1,
                                  overflow: TextOverflow.ellipsis,
                                  style: TextStyle(fontSize: 12, color: context.mutedFg)),
                            ),
                            if (row.changed) const ParityPill('Edited', color: Color(0xFFD97706)),
                          ]),
                          const SizedBox(height: 2),
                          Text(v['description']!,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(fontSize: 14, fontWeight: FontWeight.w600, color: context.fg)),
                          const SizedBox(height: 4),
                          Text(
                            '${v['quantity']} ${v['unit']} × ${money(v['rate'])} = ${money(v['amount'])}'
                            '${v['floor']!.isEmpty ? '' : ' · Floor ${v['floor']}'}'
                            '${v['item_code']!.isEmpty ? '' : ' · ${v['item_code']}'}',
                            style: TextStyle(fontSize: 12, color: context.mutedFg),
                          ),
                        ]),
                      ),
                    ]),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// One input with one or two actions that receive its text.
class _Tool extends StatefulWidget {
  final String label;
  final bool enabled;
  final bool number;
  final Map<String, ValueChanged<String>> actions;
  const _Tool(this.label, this.enabled, this.actions, {this.number = false});

  @override
  State<_Tool> createState() => _ToolState();
}

class _ToolState extends State<_Tool> {
  String _text = '';

  @override
  Widget build(BuildContext context) {
    final ready = widget.enabled && (widget.number ? toNum(_text) != 0 : _text.trim().isNotEmpty);
    return Wrap(
      spacing: 6,
      runSpacing: 4,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        ConstrainedBox(
          constraints: const BoxConstraints(minWidth: 160),
          child: ParityField(
            label: widget.label,
            value: _text,
            number: widget.number,
            onChanged: (v) => setState(() => _text = v),
          ),
        ),
        for (final action in widget.actions.entries)
          TextButton(onPressed: ready ? () => action.value(_text) : null, child: Text(action.key)),
      ],
    );
  }
}
