// BOQ item form, details and merge sheets, ported from the web app's
// BOQManagement.jsx modals.
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../models/boq.dart';
import '../../services/api_client.dart';
import '../../utils/boq_usage.dart';
import 'parity_actions.dart';
import 'parity_kit.dart';

/// Item number shown in the list (never the HSN / SAC code).
String boqItemNo(BOQItem item) => pickFirst([item.itemNo, item.code]);

/// Item code, which holds the HSN / SAC code for client formats.
String boqItemCode(BOQItem item) => pickFirst([item.itemCode, item.hsn, item.sacCode]);

/// PUT /api/boq/:id or POST /api/boq with the web app's form fields.
Future<Map<String, dynamic>> saveBoqItem(
  BuildContext context, {
  String? id,
  required Map<String, String> values,
  File? file,
}) {
  num n(String key) => toNum(values[key]);
  return ApiClient.sendForm(
    id == null ? 'POST' : 'PUT',
    id == null ? '/api/boq' : '/api/boq/$id',
    {
      for (final key in ['category', 'item_no', 'item_code', 'description', 'floor', 'unit']) key: values[key] ?? '',
      'quantity': '${n('quantity')}',
      'rate': '${n('rate')}',
      'amount': '${n('amount')}',
      'project_id': context.projectIdText,
      if (id == null) 'project_name': context.projectNameText,
      ...context.auditFields,
    },
    files: {
      if (file != null) 'boq_file': [file],
    },
  );
}

/// Add (no [item]) or edit a BOQ item. Returns true when saved.
Future<bool> showBoqItemForm(BuildContext context, {BOQItem? item}) async {
  final saved = await showParitySheet<bool>(
    context,
    title: item == null ? 'Add BOQ Item' : 'Edit BOQ Item',
    builder: (_) => _BoqItemForm(item: item),
  );
  return saved == true;
}

class _BoqItemForm extends StatefulWidget {
  final BOQItem? item;
  const _BoqItemForm({this.item});

  @override
  State<_BoqItemForm> createState() => _BoqItemFormState();
}

class _BoqItemFormState extends State<_BoqItemForm> {
  late final Map<String, String> _v;
  File? _file;
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final i = widget.item;
    _v = {
      'category': i?.category ?? '',
      'item_no': i == null ? '' : boqItemNo(i),
      'item_code': i == null ? '' : boqItemCode(i),
      'description': i?.description ?? '',
      'floor': i?.floor ?? '',
      'unit': i?.unit ?? '',
      'quantity': i == null ? '' : qtyText(i.quantity),
      'rate': i == null ? '' : qtyText(i.rate ?? 0),
      'amount': i == null ? '' : qtyText(i.amount ?? 0),
    };
  }

  void _set(String key, String value) => setState(() {
        _v[key] = value;
        _error = null;
        if (key == 'quantity' || key == 'rate') {
          final total = toNum(_v['quantity']) * toNum(_v['rate']);
          if (widget.item != null || total != 0) _v['amount'] = qtyText(total);
        }
      });

  Future<void> _save() async {
    if (_v['description']!.trim().isEmpty) {
      setState(() => _error = 'Description is required.');
      return;
    }
    setState(() => _saving = true);
    final res = await saveBoqItem(context, id: widget.item?.id, values: _v, file: _file);
    if (!mounted) return;
    if (res['success'] == true) {
      Navigator.of(context).pop(true);
    } else {
      setState(() {
        _saving = false;
        _error = apiError(res, 'Unable to save BOQ item.');
      });
    }
  }

  Widget _field(String key, String label, {bool number = false, int maxLines = 1}) => ParityField(
        label: label,
        value: _v[key]!,
        number: number,
        maxLines: maxLines,
        onChanged: (v) => _set(key, v),
      );

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (_error != null) ParityMessage(message: _error!, error: true),
          _field('category', 'Section'),
          ParityFormRow(children: [_field('item_no', 'Item No'), _field('item_code', 'Item Code')]),
          _field('description', 'Description', maxLines: 3),
          ParityFormRow(children: [_field('floor', 'Floor'), _field('unit', 'Unit')]),
          ParityFormRow(minWidth: 100, children: [
            _field('quantity', 'Quantity', number: true),
            _field('rate', 'Rate', number: true),
            _field('amount', 'Amount', number: true),
          ]),
          OutlinedButton.icon(
            onPressed: () async {
              final files = await pickAnyFiles(multiple: false);
              if (files.isNotEmpty && mounted) setState(() => _file = files.first);
            },
            icon: const Icon(LucideIcons.paperclip, size: 16),
            label: Text(_file == null ? 'Attach BOQ file (optional)' : fileNameOf(_file!.path),
                overflow: TextOverflow.ellipsis),
          ),
          const SizedBox(height: 16),
          FilledButton(
            onPressed: _saving ? null : _save,
            child: Text(_saving ? 'Saving...' : (widget.item == null ? 'Add Item' : 'Save Changes')),
          ),
        ],
      );
}

/// Read-only details, including merged items and who created / updated it.
void showBoqDetails(
  BuildContext context,
  BOQItem item,
  List<BOQItem> all, {
  required num used,
  required num remaining,
  required num installationUsed,
}) {
  final merged = mergedReferences(item.raw).map((ref) {
    final id = ref is Map ? pickFirst([ref['boq_id'], ref['id'], ref['item_id']]) : ref.toString();
    final match = all.where((e) => e.id == id).firstOrNull;
    final text = match?.description ?? (ref is Map ? pickFirst([ref['description'], ref['item_description']]) : '');
    return '#${id.isEmpty ? '-' : id}${text.isEmpty ? '' : ' - $text'}';
  }).toList();

  showParitySheet(
    context,
    title: 'BOQ Item Details',
    builder: (ctx) => Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text('Item #${item.id}', style: TextStyle(fontSize: 13, color: ctx.mutedFg)),
        const SizedBox(height: 8),
        SelectableText(item.description,
            style: TextStyle(fontSize: 15, fontWeight: FontWeight.w600, color: ctx.fg)),
        const SizedBox(height: 12),
        ParityInfoGrid([
          MapEntry('Section', pickOr([item.category])),
          MapEntry('Item No', pickOr([boqItemNo(item)])),
          MapEntry('Item Code', pickOr([boqItemCode(item)])),
          MapEntry('Floor', pickOr([item.floor])),
          MapEntry('Unit', pickOr([item.unit])),
          MapEntry('Original Quantity', qtyText(item.quantity)),
          MapEntry('Used Quantity', qtyText(used)),
          MapEntry('Installation Used', qtyText(installationUsed)),
          MapEntry('Remaining Quantity', qtyText(remaining)),
          MapEntry('Rate', money(item.rate ?? 0)),
          MapEntry('Amount', money(item.amount ?? 0)),
          MapEntry('Created By', createdByOf(item.raw)),
          MapEntry('Created At', formatDateTime(item.raw['created_at'])),
          MapEntry('Updated By', updatedByOf(item.raw)),
          MapEntry('Updated At', formatDateTime(item.raw['updated_at'])),
        ]),
        const ParitySectionTitle('Merged Items'),
        if (merged.isEmpty)
          const ParityMessage(message: 'No items have been merged into this BOQ item.')
        else
          for (final text in merged)
            ParityCard(
              margin: const EdgeInsets.only(bottom: 6),
              child: Text(text, style: TextStyle(fontSize: 13, color: ctx.fg)),
            ),
      ],
    ),
  );
}

/// Merges the selected items. Returns a summary message when saved.
Future<String?> showBoqMergeSheet(BuildContext context, List<BOQItem> selected) => showParitySheet<String>(
      context,
      title: 'Merge BOQ Items',
      builder: (_) => _MergeForm(items: selected),
    );

class _MergeGroup {
  String keep;
  final Set<String> merge;
  _MergeGroup(this.keep, this.merge);
}

class _MergeForm extends StatefulWidget {
  final List<BOQItem> items;
  const _MergeForm({required this.items});

  @override
  State<_MergeForm> createState() => _MergeFormState();
}

class _MergeFormState extends State<_MergeForm> {
  // A merge links every selected item to all the others, so start with one
  // group per item.
  late final List<_MergeGroup> _groups = [
    for (final item in widget.items)
      _MergeGroup(item.id, {
        for (final other in widget.items)
          if (other.id != item.id) other.id,
      }),
  ];
  bool _saving = false;
  String? _error;

  Future<void> _submit() async {
    final merges = [
      for (final g in _groups)
        if (g.merge.isNotEmpty) {'boq_id': apiId(g.keep), 'merge_items': g.merge.map(apiId).toList()},
    ];
    if (merges.isEmpty) {
      setState(() => _error = 'Add at least one merge group with one merge item.');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final res = await ApiClient.sendJson('POST', '/api/boq/merge-items/bulk', body: {
      'merges': merges,
      ...context.auditFields,
    });
    if (!mounted) return;
    if (res['success'] == true) {
      final count = _groups.fold<int>(0, (s, g) => s + g.merge.length);
      Navigator.of(context).pop('Merged $count BOQ item(s) into ${merges.length} item(s).');
    } else {
      setState(() {
        _saving = false;
        _error = apiError(res, 'Unable to merge BOQ items.');
      });
    }
  }

  @override
  Widget build(BuildContext context) => Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Each selected item will reference every other selected item as merged.',
              style: TextStyle(fontSize: 13, color: context.mutedFg)),
          const SizedBox(height: 12),
          if (_error != null) ParityMessage(message: _error!, error: true),
          for (final group in _groups)
            ParityCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  ParityDropdown(
                    label: 'Keep item',
                    value: group.keep,
                    options: [for (final i in widget.items) ParityOption(i.id, '#${i.id} - ${i.description}')],
                    onChanged: (v) => setState(() {
                      group.keep = v ?? group.keep;
                      group.merge.remove(group.keep);
                    }),
                  ),
                  for (final item in widget.items)
                    if (item.id != group.keep)
                      CheckboxListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        controlAffinity: ListTileControlAffinity.leading,
                        value: group.merge.contains(item.id),
                        title: Text('#${item.id} - ${item.description}',
                            maxLines: 2, overflow: TextOverflow.ellipsis, style: const TextStyle(fontSize: 13)),
                        onChanged: (v) =>
                            setState(() => v == true ? group.merge.add(item.id) : group.merge.remove(item.id)),
                      ),
                  if (_groups.length > 1)
                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton(
                        style: TextButton.styleFrom(foregroundColor: dangerColor),
                        onPressed: () => setState(() => _groups.remove(group)),
                        child: const Text('Remove group'),
                      ),
                    ),
                ],
              ),
            ),
          if (_groups.length < widget.items.length)
            OutlinedButton.icon(
              onPressed: () => setState(() {
                final next = widget.items.firstWhere((i) => !_groups.any((g) => g.keep == i.id),
                    orElse: () => widget.items.first);
                _groups.add(_MergeGroup(next.id, {}));
              }),
              icon: const Icon(LucideIcons.plus, size: 16),
              label: const Text('Add merge group'),
            ),
          const SizedBox(height: 12),
          FilledButton(onPressed: _saving ? null : _submit, child: Text(_saving ? 'Merging...' : 'Merge Items')),
        ],
      );
}
