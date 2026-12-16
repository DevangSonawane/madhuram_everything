// Create / edit / duplicate a delivery challan, ported from the web app's
// CreateDeliveryChallan.jsx.
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/line_items.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../services/api_client.dart';
import '../services/file_service.dart';
import '../utils/boq_usage.dart';
import '../utils/dc_quantity.dart';
import '../utils/po_math.dart';

const _fields = ['item_no', 'name', 'description', 'quantity'];

class ChallanFormPage extends StatefulWidget {
  final String? id;
  final bool duplicate;
  const ChallanFormPage({super.key, this.id, this.duplicate = false});

  @override
  State<ChallanFormPage> createState() => _ChallanFormPageState();
}

class _ChallanFormPageState extends State<ChallanFormPage> {
  bool get _isEdit => widget.id != null && !widget.duplicate;
  final _f = {'number': '', 'date': todayKey(), 'work_order': '', 'order_date': todayKey(), 'invoice': ''};
  final _query = TextEditingController();
  List<Map<String, dynamic>> _pos = [];
  List<Map<String, dynamic>> _challans = [];
  List<LineItem> _items = [];
  List<LineItem> _lines = [];
  List<num> _delivered = [];
  Map<String, dynamic>? _po;
  String _poId = '';
  String _originalNumber = '';
  String _invoicePath = '';
  File? _invoiceFile;
  String? _error;
  bool _loading = true;
  bool _loadingPo = false;
  bool _saving = false;
  bool _dirty = false;
  int _seed = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _query.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final project = context.projectIdText;
    final [pos, dcs] = await Future.wait([
      ApiClient.getJson('/api/po/project/$project'),
      ApiClient.getJson('/api/dc/project/$project'),
    ]);
    if (pos['success'] == true) {
      _pos = extractList(pos['data'], ['purchase_orders', 'pos', 'po']);
    } else if (pos['status'] != 404) {
      _error = apiError(pos, 'Unable to load purchase orders.');
    }
    if (dcs['success'] == true) {
      _challans = extractList(dcs['data'], ['delivery_challans', 'dcs', 'dc']);
    } else if (dcs['status'] != 404) {
      _error ??= apiError(dcs, 'Unable to load delivery challans.');
    }
    if (widget.id != null) {
      final res = await ApiClient.getJson('/api/dc/${Uri.encodeComponent(widget.id!)}');
      if (res['success'] == true) {
        final d = extractRecord(res['data'], ['delivery_challan', 'dc']);
        final number = dcNumber(d);
        _originalNumber = number;
        if (dcPoId(d).isNotEmpty) await _fetchPo(dcPoId(d));
        String day(List<dynamic> v) => pickFirst(v).isEmpty ? todayKey() : dateKey(pickFirst(v));
        _f.addAll({
          'number': widget.duplicate ? '${pickOr([number], 'DC-${widget.id}')} (copy)' : number,
          'date': day([d['challan_date'], d['date'], d['created_at']]),
          'work_order': pickFirst([d['work_order_number'], d['workorder_no'], d['work_order_no'], _f['work_order']]),
          'order_date': day([d['order_date'], d['po_date'], _f['order_date']]),
          'invoice': pickFirst([d['invoice_number'], d['invoice_no']]),
        });
        _invoicePath = challanInvoice(d);
        _items = dcItemsOf(d).map((i) => dcFormItem(i)).toList();
      } else {
        _error = apiError(res, 'Unable to load delivery challan details.');
      }
    }
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _fetchPo(String id) async {
    final res = await ApiClient.getJson('/api/po/${Uri.encodeComponent(id)}');
    _poId = id;
    if (res['success'] != true) {
      _po = null;
      _lines = [];
      _delivered = [];
      _error = apiError(res, 'Unable to load purchase order details.');
      return;
    }
    final po = extractRecord(res['data'], ['purchase_order', 'po']);
    _po = po;
    _lines = [for (final (n, i) in poItemsOf(po).indexed) dcFormItem(i, fromPo: true, index: n)];
    _delivered = deliveredPerLine(_lines, _challans, id, excludeId: _isEdit ? widget.id! : '');
    _f['work_order'] =
        pickFirst([po['indent_no'], po['pr_no'], po['pr_number'], po['workorder_no'], po['work_order_no']]);
    final ordered = pickFirst([po['po_date'], po['date'], po['created_at'], po['updated_at']]);
    _f['order_date'] = ordered.isEmpty ? todayKey() : dateKey(ordered);
  }

  Future<void> _choosePo(String? id) async {
    if (id == null || id == _poId) return;
    setState(() {
      _loadingPo = id.isNotEmpty;
      _error = null;
      _dirty = true;
      if (id.isEmpty) {
        _poId = '';
        _po = null;
        _lines = [];
        _delivered = [];
      }
    });
    if (id.isNotEmpty) await _fetchPo(id);
    if (mounted) {
      setState(() {
        _loadingPo = false;
        _seed++;
      });
    }
  }

  num _left(int line) {
    final left = toNum(_lines[line]['quantity']) - _delivered[line];
    return left < 0 ? 0 : left;
  }

  void _insertPoItems() {
    setState(() {
      _items = [
        for (var i = 0; i < _lines.length; i++)
          if (_left(i) > 0) {..._lines[i], 'quantity': qtyText(_left(i))},
      ];
      _dirty = true;
      if (_items.isEmpty) _error = 'Everything on this purchase order has already been delivered.';
    });
  }

  List<LineItem> get _filled => _items.where((i) => _fields.any((k) => pickFirst([i[k]]).isNotEmpty)).toList();

  String? get _numberError {
    String norm(String v) => v.trim().toLowerCase();
    final number = norm(_f['number']!);
    if (number.isEmpty || (_isEdit && number == norm(_originalNumber))) return null;
    final clash = _challans.any((c) => norm(dcNumber(c)) == number && !(_isEdit && dcId(c) == widget.id));
    return clash ? 'Challan number "${_f['number']!.trim()}" is already used in this project.' : null;
  }

  String? get _quantityError {
    final totals = <int, num>{};
    for (final i in _filled) {
      final line = dcLineOf(i, _lines);
      if (line >= 0) totals.update(line, (v) => v + dcQty(i), ifAbsent: () => dcQty(i));
    }
    for (final e in totals.entries) {
      if (e.value > _left(e.key) + 1e-9) {
        final l = _lines[e.key];
        return '${'${l['item_no']} ${l['description']}'.trim()} exceeds the PO quantity. '
            'Ordered ${l['quantity']}, already delivered ${qtyText(_delivered[e.key])}, left ${qtyText(_left(e.key))}.';
      }
    }
    return null;
  }

  Future<void> _save() async {
    String? problem;
    if (_f['number']!.trim().isEmpty) problem = 'Challan number is required.';
    problem ??= _numberError;
    if (_po == null) problem ??= 'Select a purchase order.';
    if (_filled.isEmpty) problem ??= 'Add at least one challan item.';
    problem ??= _quantityError;
    if (problem != null) {
      setState(() => _error = problem);
      paritySnack(context, problem, error: true);
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    if (_invoiceFile != null) {
      final up = await ApiClient.sendForm('POST', '/api/dc/upload-invoice', const {}, files: {'file': [_invoiceFile!]});
      final data = asMap(up['data']);
      final path = [
        ...uploadedPaths(up['data']),
        for (final k in ['file', 'invoice_upload', 'invoice_path', 'uploaded_file_path', 'location']) ...uploadedPaths(data[k]),
      ].firstOrNull;
      if (!mounted) return;
      if (up['success'] != true || path == null) {
        setState(() {
          _saving = false;
          _error = up['success'] == true
              ? 'Invoice uploaded, but no file path was returned by the server.'
              : apiError(up, 'Failed to upload invoice.');
        });
        return;
      }
      _invoicePath = path;
      _invoiceFile = null;
    }
    final po = _po!;
    final res = await ApiClient.sendJson(
      _isEdit ? 'PUT' : 'POST',
      '/api/dc${_isEdit ? '/${Uri.encodeComponent(widget.id!)}' : ''}',
      body: {
        'project_id': int.tryParse(context.projectIdText) ?? 0,
        'project_name': context.projectNameText,
        'sample_id': pickFirst([po['sample_id']]),
        'po_id': int.tryParse(_poId) ?? 0,
        'po_number': pickFirst([po['order_no'], po['po_no'], po['po_number']]),
        'challan_number': _f['number']!.trim(),
        'invoice_number': _f['invoice'],
        'invoice_upload': _invoicePath,
        'items': [
          for (final i in _filled)
            () {
              final at = dcLineOf(i, _lines);
              final line = at < 0 ? const <String, dynamic>{} : _lines[at];
              final unit = pickFirst([i['unit'], line['unit']]);
              return {
                for (final k in ['name', 'description', 'brand_name', 'specification', 'item_no']) k: pickFirst([i[k]]),
                for (final k in ['width', 'length', 'quantity']) k: toNum(i[k]),
                'price': toNum(pickFirst([line['rate'], i['rate']])),
                'uom': unit,
                'UOM': unit,
                'unit': unit,
                'boq_id': toNum(pickFirst([i['boq_id'], line['boq_id']])).toInt(),
                'boq_qty': toNum(pickFirst([line['boq_qty'], i['quantity']])),
                'po_item_id': toNum(pickFirst([i['po_item_id'], line['po_item_id']])).toInt(),
              };
            }(),
        ],
        'challan_date': _f['date'],
        'work_order_number': _f['work_order'],
        'order_date': _f['order_date'],
        'auto_sync_inventory': true,
        ...context.auditFields,
      },
    );
    if (!mounted) return;
    if (res['success'] == true) {
      paritySnack(context, 'Delivery challan ${_isEdit ? 'updated' : 'saved'}.');
      Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _saving = false;
      _error = apiError(res, 'Unable to save delivery challan.');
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

  Widget _text(String key, String label) => ParityField(
        key: ValueKey('$key-$_seed'),
        label: label,
        value: _f[key]!,
        onChanged: (v) => setState(() {
          _f[key] = v;
          _dirty = true;
        }),
      );

  Widget _day(String key, String label) => ParityDateField(
        label: label,
        value: _f[key]!,
        onChanged: (v) => setState(() {
          _f[key] = v;
          _dirty = true;
        }),
      );

  /// "Find which PO has an item": every typed word must appear in the line.
  List<Widget> _searchResults() {
    final words = _query.text.toLowerCase().split(RegExp(r'\s+')).where((w) => w.isNotEmpty).toList();
    if (words.join().length < 2) return const [];
    final out = <Widget>[];
    for (final po in _pos) {
      final id = pickFirst([po['id'], po['po_id'], po['purchase_order_id']]);
      final lines = [for (final (n, i) in poItemsOf(po).indexed) dcFormItem(i, fromPo: true, index: n)];
      final delivered = deliveredPerLine(lines, _challans, id);
      final hits = <String>[];
      for (final (n, l) in lines.indexed) {
        final text = ['item_no', 'name', 'description', 'brand_name', 'specification'].map((k) => l[k]).join(' ').toLowerCase();
        if (!words.every(text.contains)) continue;
        final left = toNum(l['quantity']) - delivered[n];
        hits.add('${l['item_no']} ${pickOr([l['description'], l['name']])}\n'
            'Ordered ${l['quantity']} ${l['unit']} · ${left > 0 ? '${qtyText(left)} left to deliver' : 'All delivered'}');
      }
      if (hits.isEmpty) continue;
      out.add(ParityCard(
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Expanded(
              child: Text('PO ${pickOr([po['order_no']], '#$id')} · ${pickOr([po['vendor_name']])}',
                  style: TextStyle(fontWeight: FontWeight.w700, color: context.fg)),
            ),
            if (id == _poId)
              const ParityPill('Selected', color: successColor)
            else
              TextButton(onPressed: _loadingPo ? null : () => _choosePo(id), child: const Text('Use this PO')),
          ]),
          for (final h in hits)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(h, style: TextStyle(fontSize: 12, color: context.mutedFg)),
            ),
        ]),
      ));
      if (out.length == 25) break;
    }
    return out.isEmpty ? [const ParityMessage(message: 'No purchase order in this project has a matching item.')] : out;
  }

  @override
  Widget build(BuildContext context) {
    final title = '${_isEdit ? 'Edit' : widget.duplicate ? 'Duplicate' : 'New'} Delivery Challan';
    final poOptions = {
      '': 'None',
      for (final p in _pos)
        pickFirst([p['id'], p['po_id'], p['purchase_order_id']]):
            pickOr([p['order_no'], p['po_no'], p['po_number']], 'PO-${pickFirst([p['id'], p['po_id']])}'),
    };
    if (_poId.isNotEmpty) poOptions.putIfAbsent(_poId, () => 'PO-$_poId');
    final over = _quantityError;
    return PopScope(
      canPop: !_dirty,
      onPopInvokedWithResult: (popped, _) {
        if (!popped) _leave();
      },
      child: ProtectedRoute(
        title: title,
        route: '/challans',
        headerLeadingIcon: LucideIcons.arrowLeft,
        onHeaderLeadingPressed: _leave,
        child: _loading
            ? const ParityLoading(label: 'Loading delivery challan...')
            : ListView(children: [
                ParityHeader(title: title, description: 'Select a PO, review its items, then add challan items.'),
                if (_error != null) ParityMessage(message: _error!, error: true),
                ParitySearchField(
                  controller: _query,
                  hint: 'Find which PO has an item...',
                  onChanged: (_) => setState(() {}),
                ),
                ..._searchResults(),
                _text('number', 'Challan Number *'),
                if (_numberError != null) ParityMessage(message: _numberError!, error: true),
                ParityDropdown(
                  label: 'PO Number *',
                  value: _poId,
                  enabled: !_loadingPo,
                  options: [for (final e in poOptions.entries) ParityOption(e.key, e.value)],
                  onChanged: _choosePo,
                ),
                ParityFormRow(children: [
                  _day('date', 'Challan Date'),
                  _text('work_order', 'Work Order Number'),
                  _text('invoice', 'Invoice Number'),
                  _day('order_date', 'Order Date'),
                ]),
                ParityCard(
                  child: Row(children: [
                    const Icon(LucideIcons.paperclip, size: 18),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Text(
                        _invoiceFile != null
                            ? fileNameOf(_invoiceFile!.path)
                            : _invoicePath.isEmpty
                                ? 'No invoice uploaded'
                                : fileNameOf(_invoicePath),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    if (_invoiceFile != null || _invoicePath.isNotEmpty)
                      IconButton(
                        tooltip: 'Remove invoice',
                        icon: const Icon(LucideIcons.x, size: 16),
                        onPressed: () => setState(() {
                          _invoiceFile = null;
                          _invoicePath = '';
                          _dirty = true;
                        }),
                      ),
                    TextButton(
                      onPressed: () async {
                        final files = await FileService.pickMultipleFilesWithSource(context: context);
                        if (files.isEmpty || !mounted) return;
                        setState(() {
                          _invoiceFile = files.first;
                          _dirty = true;
                        });
                      },
                      child: const Text('Upload invoice'),
                    ),
                  ]),
                ),
                if (_loadingPo)
                  const ParityLoading(label: 'Loading PO items...')
                else if (_po != null) ...[
                  ParitySectionTitle(
                    'PO Items (${_lines.length})',
                    trailing: TextButton.icon(
                      onPressed: _lines.isEmpty ? null : _insertPoItems,
                      icon: const Icon(LucideIcons.arrowDown, size: 16),
                      label: const Text('Insert PO items'),
                    ),
                  ),
                  ParityTable(
                    rows: [for (var i = 0; i < _lines.length; i++) {..._lines[i], '_line': i}],
                    emptyText: 'This purchase order has no items.',
                    columns: [
                      ParityColumn('Item No', (r) => pickOr([r['item_no']])),
                      ParityColumn('Description', (r) => pickOr([r['description'], r['name']])),
                      ParityColumn('Specification', (r) => pickOr([r['specification']])),
                      ParityColumn('Brand', (r) => pickOr([r['brand_name']])),
                      ParityColumn('Ordered', (r) => '${r['quantity']} ${r['unit']}'.trim(), numeric: true),
                      ParityColumn('Delivered', (r) => qtyText(_delivered[r['_line'] as int]), numeric: true),
                      ParityColumn('Left', (r) => qtyText(_left(r['_line'] as int)), numeric: true),
                    ],
                  ),
                ],
                ParitySectionTitle(
                  'Challan Items (${_items.length})',
                  trailing: TextButton.icon(
                    onPressed: () => setState(() {
                      _items.add(dcFormItem({}));
                      _dirty = true;
                    }),
                    icon: const Icon(LucideIcons.plus, size: 16),
                    label: const Text('Add item'),
                  ),
                ),
                LineItemsEditor(
                  rows: _items,
                  emptyText: 'No challan items yet. Insert the PO items or add them yourself.',
                  onChanged: () => setState(() => _dirty = true),
                  titleOf: (i) => pickFirst([i['description'], i['name']]),
                  summaryOf: (i) => [
                    if ('${i['item_no']}'.isNotEmpty) 'Item ${i['item_no']}',
                    'Qty ${i['quantity']} ${i['unit']}'.trim(),
                  ].join(' · '),
                  footer: (i) {
                    final line = dcLineOf(i, _lines);
                    return line < 0
                        ? null
                        : Text('${qtyText(_left(line))} left on this PO line',
                            style: TextStyle(fontSize: 12, color: dcQty(i) > _left(line) ? dangerColor : context.mutedFg));
                  },
                  fields: const [
                    LineField('description', 'Description', maxLines: 3),
                    LineField('item_no', 'Item No'),
                    LineField('name', 'Name'),
                    LineField('specification', 'Specification'),
                    LineField('brand_name', 'Brand Name'),
                    LineField('width', 'Width', number: true),
                    LineField('length', 'Length', number: true),
                    LineField('quantity', 'Quantity', number: true),
                    LineField('unit', 'Unit'),
                  ],
                ),
                if (over != null) ParityMessage(message: over, error: true),
                const SizedBox(height: 12),
                FilledButton.icon(
                  onPressed: _saving || _loadingPo ? null : _save,
                  icon: const Icon(LucideIcons.save, size: 16),
                  label: Text(_saving ? 'Saving...' : _isEdit ? 'Update Challan' : 'Save Challan'),
                ),
                const SizedBox(height: 24),
              ]),
      ),
    );
  }
}

String challanInvoice(Map<String, dynamic> d) => pickFirst(
    [d['invoice_upload'], d['invoice_path'], d['invoice_file'], d['invoice_url'], d['uploaded_file_path']]);
