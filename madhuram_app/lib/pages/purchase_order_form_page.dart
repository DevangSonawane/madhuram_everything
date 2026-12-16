// Create / edit / duplicate a purchase order, ported from the web app's
// CreatePurchaseOrder.jsx.
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/line_items.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../services/api_client.dart';
import '../utils/boq_usage.dart';
import '../utils/po_math.dart';
import '../utils/pr_quantity.dart';

const _textKeys = [
  'sample_id', 'comparison_id', 'vendor_id', 'indent_no', 'indent_date', 'order_no', 'po_date', 'vendor_name', 'site', //
  'site_address', 'primary_contact_name', 'primary_contact_number', 'secondary_contact_name',
  'secondary_contact_number', 'discount', 'cgst', 'sgst', 'delivery', 'payment', 'status', 'notes', 'terms',
];

/// The PUT/POST /api/po body.
Map<String, dynamic> poBody(
  Map<String, String> f,
  List<LineItem> items, {
  Map<String, dynamic> saved = const {},
  bool usedForMir = true,
}) {
  final t = poTotals(items, discount: toNum(f['discount']), cgst: toNum(f['cgst']), sgst: toNum(f['sgst']));
  final comparison = f['comparison_id'] ?? '';
  return {
    'sample_id': f['sample_id'],
    'vendor_id': int.tryParse(f['vendor_id'] ?? '') ?? (pickFirst([f['vendor_id']]).isEmpty ? 0 : f['vendor_id']),
    'vendor_source_id': comparison,
    'vendor_comparison_id': comparison,
    'comparison_id': int.tryParse(comparison) ?? 0,
    'source_id': comparison,
    'company_name': pickFirst([saved['company_name'], f['site']]),
    'company_subtitle': pickFirst([saved['company_subtitle']]),
    'company_email': pickFirst([saved['company_email']]),
    'company_gst': pickFirst([saved['company_gst']]),
    for (final k in [
      'indent_no', 'indent_date', 'order_no', 'po_date', 'vendor_name', 'site', 'site_address', 'primary_contact_name', //
      'primary_contact_number', 'secondary_contact_name', 'secondary_contact_number', 'delivery', 'payment', 'notes',
    ])
      k: f[k] ?? '',
    'contact_person': f['primary_contact_name'] ?? '',
    'vendor_address': f['site_address'] ?? '',
    'items': poItemsBody(items),
    'discount': toNum(f['discount']),
    'discount_amount': t.discount,
    'after_discount': t.afterDiscount,
    'cgst': toNum(f['cgst']),
    'cgst_amount': t.cgst,
    'sgst': toNum(f['sgst']),
    'sgst_amount': t.sgst,
    'total_amount': t.total,
    'termsAndConditions': [
      for (final l in (f['terms'] ?? '').split('\n'))
        if (l.trim().isNotEmpty) l.trim(),
    ],
    'status': pickOr([f['status']], 'created'),
    'used_for_mir': usedForMir,
  };
}

/// Form values of a saved purchase order.
Map<String, String> poFormValues(Map<String, dynamic> r) {
  String lines(dynamic v) => v is List ? v.join('\n') : pickFirst([v]);
  String day(List<dynamic> v) {
    final d = pickFirst(v);
    return d.isEmpty ? todayKey() : dateKey(d);
  }

  return {
    for (final k in _textKeys) k: pickFirst([r[k]]),
    'comparison_id': poComparisonId(r),
    'indent_date': day([r['indent_date'], r['created_at']]),
    'po_date': day([r['po_date'], r['date'], r['created_at']]),
    'site': pickFirst([r['site'], r['company_name']]),
    'site_address': pickFirst([r['site_address'], r['vendor_address']]),
    'primary_contact_name': pickFirst([r['primary_contact_name'], r['contact_person']]),
    'notes': lines(r['notes']),
    'terms': lines(r['terms'] ?? r['terms_and_conditions'] ?? r['termsAndConditions']),
  };
}

class PurchaseOrderFormPage extends StatefulWidget {
  final String? id;
  final bool duplicate;
  const PurchaseOrderFormPage({super.key, this.id, this.duplicate = false});

  @override
  State<PurchaseOrderFormPage> createState() => _PurchaseOrderFormPageState();
}

class _PurchaseOrderFormPageState extends State<PurchaseOrderFormPage> {
  bool get _isEdit => widget.id != null && !widget.duplicate;
  Map<String, String> _f = {for (final k in _textKeys) k: '', 'indent_date': todayKey(), 'po_date': todayKey(), 'status': 'created'};
  Map<String, dynamic> _saved = {};
  List<LineItem> _items = [];
  List<Map<String, dynamic>> _samples = [];
  List<Map<String, dynamic>> _comparisons = [];
  Map<String, num> _allowed = {};
  Map<String, num> _used = {};
  bool _usedForMir = true;
  bool _loading = true;
  bool _loadingSource = false;
  bool _saving = false;
  bool _dirty = false;
  String? _error;
  String? _draft;
  int _seed = 0;

  String get _draftKey => 'po_form_draft_${context.projectIdText}';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final project = context.projectIdText;
    final lists = Future.wait([
      ApiClient.getJson('/api/sample/project/$project'),
      ApiClient.getJson('/api/vendor-comparison', query: {'project_id': project}),
    ]);
    if (widget.id != null) {
      final res = await ApiClient.getJson('/api/po/${Uri.encodeComponent(widget.id!)}');
      if (res['success'] == true) {
        _saved = extractRecord(res['data'], ['purchase_order', 'po']);
        _f = poFormValues(_saved);
        _items = poItemsOf(_saved).map(poFormItem).toList();
        _usedForMir = _saved['used_for_mir'] != false;
        if (widget.duplicate) {
          _f['order_no'] = '${pickOr([_f['order_no']], 'PO-${widget.id}')} (copy)';
          _f['indent_date'] = _f['po_date'] = todayKey();
          _f['status'] = 'created';
        }
        if (mounted && _f['comparison_id']!.isNotEmpty) await _loadLimits(await _fetchComparison(_f['comparison_id']!));
        if (widget.duplicate) _clampToRemaining();
      } else {
        _error = apiError(res, 'Unable to load purchase order details.');
      }
    } else {
      _draft = (await SharedPreferences.getInstance()).getString(_draftKey);
    }
    final [samples, comparisons] = await lists;
    if (!mounted) return;
    setState(() {
      _samples = extractList(samples['data'], ['samples']);
      _comparisons = extractList(comparisons['data'], ['vendor_comparisons'])
          .where((c) => pickOr([c['project_id']], project) == project)
          .toList();
      if (samples['success'] != true && samples['status'] != 404) _error ??= apiError(samples, 'Unable to load samples.');
      if (comparisons['success'] != true && comparisons['status'] != 404) {
        _error ??= apiError(comparisons, 'Unable to load vendor comparisons.');
      }
      _loading = false;
    });
  }

  Future<Map<String, dynamic>?> _fetchComparison(String id) async {
    final res = await ApiClient.getJson('/api/vendor-comparison/${Uri.encodeComponent(id)}');
    if (res['success'] == true) return extractRecord(res['data'], ['vendor_comparison']);
    _error = apiError(res, 'Unable to load vendor source detail.');
    return null;
  }

  static String _vendorIdOf(Map<String, dynamic> c) => c['approved_vendor'] is Map
      ? pickFirst([asMap(c['approved_vendor'])['vendor_id'], asMap(c['approved_vendor'])['id']])
      : pickFirst([c['approved_vendor_id'], c['approved_vendor'], c['vendor_id']]);

  static String _vendorNameOf(Map<String, dynamic> c) {
    final v = asMap(c['approved_vendor_details']);
    return pickFirst([v['vendor_name'], v['name'], c['approved_vendor_name'], c['vendor_name']]);
  }

  /// The approved vendor's own entry when the comparison lists several vendors.
  static Map<String, dynamic> _vendorEntry(Map<String, dynamic> c) => extractList(c['vendorlist'] ?? c['vendor_list'])
      .where((v) =>
          (pickFirst([v['vendor_id']]) == _vendorIdOf(c) && _vendorIdOf(c).isNotEmpty) ||
          (pickFirst([v['vendor_name']]) == _vendorNameOf(c) && _vendorNameOf(c).isNotEmpty))
      .firstOrNull ??
      {};

  static List<Map<String, dynamic>> _priceItems(Map<String, dynamic> c) {
    final own = extractList(c['pricelist'] ?? c['price_list'] ?? c['items']);
    final vendor = _vendorIdOf(c);
    final mine = vendor.isEmpty ? own : own.where((i) => pickOr([i['vendor_id']], vendor) == vendor).toList();
    return mine.isNotEmpty ? mine : extractList(_vendorEntry(c)['pricelist']);
  }

  /// Approved quantities, and what other purchase orders on this comparison use.
  Future<void> _loadLimits(Map<String, dynamic>? comparison) async {
    _allowed = {};
    _used = {};
    if (comparison == null || !mounted) return;
    _allowed = sumPoQuantities(
        _priceItems(comparison).map(poFormItem), (i) => toNum(i['total_qty'] ?? i['quantity'] ?? i['qty']));
    final id = pickFirst([comparison['comparison_id'], comparison['id'], _f['comparison_id']]);
    final res = await ApiClient.getJson('/api/po/project/${context.projectIdText}');
    final others = extractList(res['data'], ['purchase_orders', 'pos', 'po']).where((r) {
      final key = pickFirst([r['id'], r['po_id']]);
      // The list may leave the comparison out, so those records are opened below.
      return !(_isEdit && key == widget.id) && (poComparisonId(r) == id || poComparisonId(r).isEmpty);
    }).toList();
    final full = await Future.wait(others.map((r) async {
      if (poComparisonId(r) == id && poItemsOf(r).isNotEmpty) return r;
      final one = await ApiClient.getJson('/api/po/${pickFirst([r['id'], r['po_id']])}');
      return one['success'] == true ? extractRecord(one['data'], ['purchase_order', 'po']) : r;
    }));
    _used = sumPoQuantities(full.where((r) => poComparisonId(r) == id).expand(poItemsOf), poQtyOf);
  }

  num? _left(LineItem i) {
    final max = _allowed[poItemKey(i)];
    return max == null ? null : (max - (_used[poItemKey(i)] ?? 0)).clamp(0, max);
  }

  void _clampToRemaining() {
    for (final i in _items) {
      final left = _left(i);
      if (left != null && toNum(i['qty']) > left) i['qty'] = qtyText(left);
    }
  }

  /// Fills empty units and HSN codes from a purchase request or sample.
  Future<void> _fillFrom(String path, List<String> keys) async {
    final res = await ApiClient.getJson(path);
    if (res['success'] != true) return;
    final raw = extractRecord(res['data'], keys);
    final source = keys.first == 'pr' ? prItemsOf(raw) : extractList(raw['items'] ?? raw['item_description']);
    for (final i in _items) {
      String norm(dynamic v) => pickFirst([v]).toLowerCase();
      String text(Map<String, dynamic> s) => norm(pickFirst([s['material_description'], s['description'], s['item_name']]));
      final match = source.where((s) => text(s).isNotEmpty && text(s) == norm(i['description'])).firstOrNull ??
          source
              .where((s) => norm(i['item_no']).isNotEmpty && norm(s['item_no'] ?? s['boq_no']) == norm(i['item_no']))
              .firstOrNull;
      if (match == null) continue;
      i['unit'] = pickFirst([i['unit'], match['unit'], match['uom']]);
      i['hsn'] = pickFirst([i['hsn'], match['hsn_code'], match['item_code']]);
    }
  }

  Future<void> _chooseSample(String? id) async {
    setState(() {
      _f['sample_id'] = id ?? '';
      _dirty = true;
    });
    if (id == null || id.isEmpty || _items.isEmpty) return;
    await _fillFrom('/api/sample/${Uri.encodeComponent(id)}', const ['sample']);
    if (mounted) setState(() {});
  }

  Future<void> _chooseSource(String? id) async {
    if (id == null || id == _f['comparison_id']) return;
    if (_items.isNotEmpty) {
      final ok = await confirmParity(context,
          title: 'Change vendor source?',
          message: 'The items and vendor details will be replaced.',
          confirmText: 'Change',
          destructive: true);
      if (!ok || !mounted) return;
    }
    setState(() {
      _f['comparison_id'] = id;
      _items = [];
      _allowed = {};
      _used = {};
      _error = null;
      _loadingSource = id.isNotEmpty;
      _dirty = true;
      if (id.isEmpty) {
        for (final k in ['vendor_id', 'vendor_name', 'indent_no']) {
          _f[k] = '';
        }
        _seed++;
      }
    });
    if (id.isEmpty) return;
    final c = await _fetchComparison(id);
    if (c != null && mounted) {
      final project = context.projectNameText;
      final v = asMap(c['approved_vendor_details']);
      final prices = _priceItems(c);
      _items = [
        for (final i in prices) poFormItem(i)..['source_rate'] = i['rate'],
      ];
      final prId = pickFirst([c['pr_id'], c['purchase_request_id'], c['pr_no']]);
      await Future.wait([
        _loadLimits(c),
        if (prId.isNotEmpty) _fillFrom('/api/pr/${Uri.encodeComponent(prId)}', const ['pr']),
        if (_f['sample_id']!.isNotEmpty)
          _fillFrom('/api/sample/${Uri.encodeComponent(_f['sample_id']!)}', const ['sample']),
      ]);
      _clampToRemaining();
      _items.removeWhere((i) => _left(i) == 0);
      if (_items.isEmpty) _error = 'Everything approved in this comparison is already on purchase orders.';
      _f = {
        ..._f,
        'vendor_id': _vendorIdOf(c),
        'vendor_name': _vendorNameOf(c),
        'indent_no': pickFirst([c['pr_no'], c['pr_number']]),
        'site': pickOr([c['project_name']], project),
        'site_address': pickFirst([v['location'], v['address'], c['location']]),
        'primary_contact_name': pickFirst([v['contact_person'], v['vendor_name'], v['name']]),
        'primary_contact_number': pickFirst([v['mobile_number'], v['phone'], v['contact_number']]),
        'payment': pickFirst([
          c['payment'],
          for (final i in [...extractList(_vendorEntry(c)['pricelist']), ...prices]) ...[i['payment_terms'], i['paymentTerms']],
        ]),
        'delivery': pickFirst([c['delivery']]),
      };
    }
    if (mounted) {
      setState(() {
        _loadingSource = false;
        _seed++;
      });
    }
  }

  void _restoreDraft() {
    final d = asMap(jsonDecode(_draft!));
    setState(() {
      _f = {..._f, for (final e in asMap(d['form']).entries) e.key: '${e.value ?? ''}'};
      _items = extractList(d['items']);
      _usedForMir = d['used_for_mir'] != false;
      _draft = null;
      _dirty = true;
      _seed++;
    });
    if (_f['comparison_id']!.isNotEmpty) {
      _fetchComparison(_f['comparison_id']!).then(_loadLimits).then((_) {
        if (mounted) setState(() {});
      });
    }
  }

  Future<void> _saveDraft() async {
    final prefs = await SharedPreferences.getInstance();
    if (!mounted) return;
    await prefs.setString(_draftKey, jsonEncode({'form': _f, 'items': _items, 'used_for_mir': _usedForMir}));
    if (!mounted) return;
    setState(() => _dirty = false);
    paritySnack(context, 'Draft saved on this device.');
  }

  Future<void> _save() async {
    String? problem;
    if (_f['sample_id']!.isEmpty) problem = 'Please select a sample before saving the purchase order.';
    if (_items.isEmpty) problem ??= 'Add at least one item.';
    if (_items.any((i) => pickFirst([i['description']]).isEmpty)) problem ??= 'Every item needs a description.';
    problem ??= poQuantityError(_items, _allowed, _used);
    if (problem != null) {
      setState(() => _error = problem);
      paritySnack(context, problem, error: true);
      return;
    }
    setState(() => _saving = true);
    final key = _draftKey;
    final res = await ApiClient.sendJson(_isEdit ? 'PUT' : 'POST', '/api/po${_isEdit ? '/${Uri.encodeComponent(widget.id!)}' : ''}',
        body: {
          ...poBody(_f, _items, saved: _saved, usedForMir: _usedForMir),
          'project_id': int.tryParse(context.projectIdText) ?? 0,
          ...context.auditFields,
        });
    if (!mounted) return;
    if (res['success'] == true) {
      if (widget.id == null) (await SharedPreferences.getInstance()).remove(key);
      if (!mounted) return;
      paritySnack(context, 'Purchase order ${_isEdit ? 'updated' : 'created'}.');
      Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _saving = false;
      _error = apiError(res, 'Unable to save purchase order.');
    });
    paritySnack(context, _error!, error: true);
  }

  Future<void> _leave() async {
    if (_dirty &&
        !await confirmParity(context,
            title: 'Discard changes?', message: 'Your changes have not been saved.', confirmText: 'Discard', destructive: true)) {
      return;
    }
    if (mounted) Navigator.of(context).pop();
  }

  Widget _field(String key, String label, {bool number = false, int maxLines = 1, bool readOnly = false, String? hint}) =>
      ParityField(
        key: ValueKey('$key-$_seed'),
        label: label,
        value: _f[key] ?? '',
        number: number,
        maxLines: maxLines,
        readOnly: readOnly,
        hint: hint,
        onChanged: (v) {
          _f[key] = v;
          _dirty = true;
          if (number) setState(() {});
        },
      );

  Widget _day(String key, String label) => ParityDateField(
        label: label,
        value: _f[key] ?? '',
        onChanged: (v) => setState(() {
          _f[key] = v;
          _dirty = true;
        }),
      );

  List<ParityOption> _options(Iterable<(String, String)> source, String current) {
    final out = <String, String>{'': 'None'};
    for (final (id, label) in source) {
      if (id.isNotEmpty) out[id] = label;
    }
    if (current.isNotEmpty) out.putIfAbsent(current, () => current);
    return [for (final e in out.entries) ParityOption(e.key, e.value)];
  }

  String? _priceChange(LineItem i) {
    final was = i['vendor_comparison_rate'] ?? i['comparison_rate'] ?? i['vendor_rate'] ?? i['source_rate'];
    if (was == null) return null;
    final diff = toNum(i['rate']) - toNum(was);
    if (diff.abs() < 0.005) return null;
    return '${money(diff.abs())} ${diff > 0 ? 'more' : 'less'} than the vendor comparison rate (${money(was)})';
  }

  @override
  Widget build(BuildContext context) {
    final title = '${_isEdit ? 'Edit' : widget.duplicate ? 'Duplicate' : 'Create'} Purchase Order';
    final t = poTotals(_items, discount: toNum(_f['discount']), cgst: toNum(_f['cgst']), sgst: toNum(_f['sgst']));
    final over = poQuantityError(_items, _allowed, _used);
    final fromSource = _f['comparison_id']!.isNotEmpty;
    return PopScope(
      canPop: !_dirty,
      onPopInvokedWithResult: (popped, _) {
        if (!popped) _leave();
      },
      child: ProtectedRoute(
        title: title,
        route: '/purchase-orders',
        headerLeadingIcon: LucideIcons.arrowLeft,
        onHeaderLeadingPressed: _leave,
        child: _loading
            ? const ParityLoading(label: 'Loading purchase order...')
            : ListView(children: [
                ParityHeader(title: title, description: 'Header, vendor source, items and financial details.'),
                if (_error != null) ParityMessage(message: _error!, error: true),
                if (_draft != null)
                  ParityCard(
                    child: Row(children: [
                      const Expanded(child: Text('You have a saved draft.')),
                      TextButton(onPressed: _restoreDraft, child: const Text('Open draft')),
                    ]),
                  ),
                ParityDropdown(
                  label: 'Sample ID *',
                  value: _f['sample_id'],
                  options: _options(
                    _samples.map((s) {
                      final id = pickFirst([s['sample_id'], s['id']]);
                      return (id, id);
                    }),
                    _f['sample_id']!,
                  ),
                  onChanged: _chooseSample,
                ),
                ParityDropdown(
                  label: 'Vendor Source (Vendor Comparison)',
                  value: _f['comparison_id'],
                  enabled: !_loadingSource,
                  options: _options(
                    _comparisons.map((c) {
                      final id = pickFirst([c['id'], c['comparison_id']]);
                      return (id, '$id - ${pickOr([_vendorNameOf(c)], 'Not approved yet')}');
                    }),
                    _f['comparison_id']!,
                  ),
                  onChanged: _chooseSource,
                ),
                ParityFormRow(children: [
                  _field('indent_no', 'Indent No (Auto)', readOnly: fromSource),
                  _day('indent_date', 'Indent Date'),
                  _field('order_no', 'Order No'),
                  _day('po_date', 'PO Date'),
                  _field('vendor_name', 'Vendor Name'),
                  _field('site', 'Site'),
                ]),
                _field('site_address', 'Site Address', maxLines: 2),
                ParityFormRow(children: [
                  _field('primary_contact_name', 'Primary Contact Name'),
                  _field('primary_contact_number', 'Primary Contact Phone'),
                  _field('secondary_contact_name', 'Secondary Contact Name'),
                  _field('secondary_contact_number', 'Secondary Contact Phone'),
                ]),
                ParitySectionTitle(
                  'Items (${_items.length})',
                  trailing: fromSource
                      ? null
                      : TextButton.icon(
                          onPressed: () => setState(() {
                            _items.add(poFormItem({})..['qty'] = '');
                            _dirty = true;
                          }),
                          icon: const Icon(LucideIcons.plus, size: 16),
                          label: const Text('Add item'),
                        ),
                ),
                if (_loadingSource)
                  const ParityLoading(label: 'Loading items...')
                else
                  LineItemsEditor(
                    rows: _items,
                    emptyText: 'Select a vendor source to load its items, or add them yourself.',
                    onChanged: () => setState(() => _dirty = true),
                    titleOf: (i) => pickFirst([i['description']]),
                    summaryOf: (i) => [
                      if (pickFirst([i['item_no']]).isNotEmpty) 'Item ${i['item_no']}',
                      'Qty ${i['qty']} ${i['unit']}'.trim(),
                      'Rate ${i['rate']}',
                      money(poTotals([i]).total),
                    ].join(' · '),
                    footer: (i) {
                      final left = _left(i);
                      final text = [
                        if (left != null) 'Max ${qtyText(left)}',
                        if (_priceChange(i) != null) _priceChange(i)!,
                      ].join(' · ');
                      final bad = left != null && toNum(i['qty']) > left + 1e-9;
                      return text.isEmpty
                          ? null
                          : Text(text, style: TextStyle(fontSize: 12, color: bad ? dangerColor : context.mutedFg));
                    },
                    fields: [
                      if (fromSource) ...[
                        LineField('item_no', 'Item No', computed: (i) => pickOr([i['item_no']])),
                        LineField('specification', 'Specification', computed: (i) => pickOr([i['specification']])),
                        LineField('brand_name', 'Brand Name', computed: (i) => pickOr([i['brand_name']])),
                      ] else ...const [
                        LineField('description', 'Description', maxLines: 3),
                        LineField('item_no', 'Item No'),
                        LineField('specification', 'Specification'),
                        LineField('brand_name', 'Brand Name'),
                      ],
                      const LineField('hsn', 'HSN / Item Code'),
                      const LineField('unit', 'Unit'),
                      const LineField('qty', 'Qty', number: true),
                      const LineField('rate', 'Rate', number: true),
                      LineField('amount', 'Amount',
                          computed: (i) => money(roundMoney(toNum(i['qty']) * toNum(i['rate'])), symbol: false)),
                      const LineField('discount', 'Discount %', number: true),
                      const LineField('sgst', 'SGST %', number: true),
                      const LineField('cgst', 'CGST %', number: true),
                      const LineField('remark', 'Remark'),
                    ],
                  ),
                if (over != null) ParityMessage(message: over, error: true),
                const ParitySectionTitle('Totals'),
                ParityInfoGrid([
                  MapEntry('Subtotal', money(t.subtotal)),
                  MapEntry('Discount', money(t.discount)),
                  MapEntry('After Discount', money(t.afterDiscount)),
                  MapEntry('CGST', money(t.cgst)),
                  MapEntry('SGST', money(t.sgst)),
                  MapEntry('Total Amount', money(t.total)),
                ]),
                const SizedBox(height: 12),
                SwitchListTile(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Use this PO for MIR?'),
                  subtitle: Text(_usedForMir
                      ? 'This PO will be listed when creating an MIR.'
                      : 'This PO will not be listed when creating an MIR.'),
                  value: _usedForMir,
                  onChanged: (v) => setState(() {
                    _usedForMir = v;
                    _dirty = true;
                  }),
                ),
                _field('delivery', 'Delivery', maxLines: 2),
                _field('payment', 'Payment Terms', maxLines: 2),
                _field('notes', 'Notes', maxLines: 3),
                _field('terms', 'Terms & Conditions (one per line)', maxLines: 4),
                const SizedBox(height: 8),
                Row(children: [
                  if (widget.id == null) ...[
                    Expanded(child: OutlinedButton(onPressed: _saving ? null : _saveDraft, child: const Text('Save Draft'))),
                    const SizedBox(width: 10),
                  ],
                  Expanded(
                    child: FilledButton.icon(
                      onPressed: _saving || _loadingSource ? null : _save,
                      icon: const Icon(LucideIcons.save, size: 16),
                      label: Text(_saving ? 'Saving...' : _isEdit ? 'Update PO' : 'Save PO'),
                    ),
                  ),
                ]),
                const SizedBox(height: 24),
              ]),
      ),
    );
  }
}
