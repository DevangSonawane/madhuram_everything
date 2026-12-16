// Create / edit a vendor comparison, ported from the web app's
// CreateVendorComparison.jsx: pick a PR and its items, add vendor prices from an
// Excel sheet or by hand, compare them and save.
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/line_items.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../services/api_client.dart';
import '../services/item_sheet.dart';
import '../services/vendor_comparison_parser.dart';
import '../utils/boq_usage.dart';
import '../utils/pr_quantity.dart';
import '../utils/vendor_comparison.dart';

class _Entry {
  String vendorId;
  String name;
  String terms;
  final List<LineItem> rows;
  _Entry(this.vendorId, this.name, this.terms, this.rows);
  num get total => rows.fold<num>(0, (s, r) => s + toNum(r['amount']));
}

String _vendorId(Map<String, dynamic> v) => pickFirst([v['id'], v['vendor_id']]);
String _vendorName(Map<String, dynamic> v) =>
    pickOr([v['vendor_name'], v['name'], v['vendor_company_name'], v['company_name']], 'Vendor');
String _vendorTerms(Map<String, dynamic> v) =>
    pickFirst([v['payment_terms'], v['paymentTerms'], v['notes'], v['remark'], v['remarks']]);

class VendorComparisonFormPage extends StatefulWidget {
  final String? id;
  const VendorComparisonFormPage({super.key, this.id});

  @override
  State<VendorComparisonFormPage> createState() => _VendorComparisonFormPageState();
}

class _VendorComparisonFormPageState extends State<VendorComparisonFormPage> {
  bool get _isEdit => widget.id != null;
  List<Map<String, dynamic>> _prs = [];
  List<Map<String, dynamic>> _vendors = [];
  List<LineItem> _prItems = [];
  final Set<LineItem> _picked = Set.identity();
  final List<_Entry> _entries = [];
  PrLimits? _limits;
  String _prId = '';
  String? _error;
  String? _notice;
  bool _loading = true;
  bool _loadingPr = false;
  bool _saving = false;
  bool _dirty = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _loadVendors() async {
    final res = await ApiClient.getJson('/api/vendors');
    if (res['success'] == true) {
      _vendors = extractList(res['data'], ['vendors']);
    } else {
      _error ??= apiError(res, 'Unable to load vendors.');
    }
  }

  Future<void> _load() async {
    final prs = ApiClient.getJson('/api/pr/project/${context.projectIdText}');
    final record = _isEdit ? ApiClient.getJson('/api/vendor-comparison/${Uri.encodeComponent(widget.id!)}') : null;
    await _loadVendors();
    final prRes = await prs;
    if (prRes['success'] == true) {
      _prs = extractList(prRes['data'], ['prs']);
    } else if (prRes['status'] != 404) {
      _error ??= apiError(prRes, 'Unable to load purchase requests.');
    }
    if (record != null) {
      final res = await record;
      if (res['success'] == true) {
        final raw = extractRecord(res['data'], ['vendor_comparison']);
        _prId = pickFirst([raw['pr_no']]);
        _entries.addAll(_entriesOf(raw));
        if (mounted) await _loadLimits();
      } else {
        _error = apiError(res, 'Unable to load vendor comparison.');
      }
    }
    if (mounted) setState(() => _loading = false);
  }

  List<_Entry> _entriesOf(Map<String, dynamic> raw) {
    LineItem row(Map<String, dynamic> i) {
      final r = <String, dynamic>{
        'item_no': pickFirst([i['item_no']]),
        'item_code': pickFirst([i['item_code']]),
        'description': pickFirst([i['item_description'], i['description']]),
        'specification': pickFirst([i['specification'], i['specifications'], i['spec']]),
        'brand_name': pickFirst([i['brand_name'], i['make'], i['brand']]),
        'quantity': pickOr([i['total_qty']], '0'),
        'rate': pickOr([i['rate']], '0'),
        'discount': pickOr([i['discount']], '0'),
        'sgst': pickOr([i['sgst']], '0'),
        'cgst': pickOr([i['cgst']], '0'),
      };
      recalculatePriceRow(r);
      r['amount'] = toNum(i['amount']); // The saved total stays until the row is edited.
      return r;
    }

    String terms(Map<String, dynamic> v, List<Map<String, dynamic>> prices) => pickFirst([
          _vendorTerms(v),
          for (final p in prices) ...[p['payment_terms'], p['paymentTerms']],
        ]);
    final list = extractList(raw['vendorlist'] ?? raw['vendor_list']);
    if (list.isNotEmpty) {
      return [
        for (final v in list)
          _Entry(pickFirst([v['vendor_id'], v['id']]), _vendorName(v), terms(v, extractList(v['pricelist'])),
              [for (final i in extractList(v['pricelist'])) row(i)]),
      ];
    }
    final groups = <String, _Entry>{};
    for (final i in extractList(raw['pricelist'])) {
      final key = pickFirst([i['vendor_id'], i['vendor_name']]);
      groups
          .putIfAbsent(key, () => _Entry(pickFirst([i['vendor_id']]), pickOr([i['vendor_name']], 'Vendor'), terms(i, [i]), []))
          .rows
          .add(row(i));
    }
    return groups.values.toList();
  }

  /// PR lines and what its other comparisons already use.
  Future<void> _loadLimits() async {
    _limits = null;
    final res = await Future.wait([
      ApiClient.getJson('/api/pr/${Uri.encodeComponent(_prId)}'),
      ApiClient.getJson('/api/vendor-comparison', query: {'project_id': context.projectIdText, 'pr_no': _prId}),
    ]);
    if (res[0]['success'] != true) {
      _error = apiError(res[0], 'Unable to load PR items.');
      return;
    }
    final lines = prItemsOf(extractRecord(res[0]['data'], ['pr']));
    _limits = PrLimits.of(
      lines,
      extractList(res[1]['data'], ['vendor_comparisons'])
          .where((c) => pickFirst([c['pr_no']]) == _prId)
          .where((c) => !_isEdit || pickFirst([c['comparison_id'], c['id']]) != widget.id),
    );
    _prItems = [
      for (final i in lines)
        {
          'item_no': pickFirst([i['item_no'], i['boq_no'], i['boq_item_no'], i['item_code']]),
          'item_code': pickFirst([i['hsn_code'], i['item_code']]),
          'description': pickFirst([i['material_description'], i['description'], i['item_name']]),
          'specification': pickFirst([i['specification'], i['specifications'], i['spec']]),
          'brand_name': pickFirst([i['brand_name'], i['make'], i['brand']]),
          'unit': pickFirst([i['unit'], i['uom']]),
          'qty': toNum(i['req_qty'] ?? i['quantity'] ?? i['issued_qty']),
        },
    ];
  }

  num _left(LineItem i) => _limits?.remaining(i) ?? toNum(i['qty']);

  Future<void> _choosePr(String? id) async {
    if (id == null || id == _prId) return;
    if (_entries.isNotEmpty) {
      final ok = await confirmParity(context,
          title: 'Change PR?', message: 'The vendor prices added so far will be removed.', confirmText: 'Change PR', destructive: true);
      if (!ok || !mounted) return;
    }
    setState(() {
      _prId = id;
      _entries.clear();
      _prItems = [];
      _picked.clear();
      _error = null;
      _loadingPr = true;
      _dirty = true;
    });
    await _loadLimits();
    if (!mounted) return;
    setState(() {
      _loadingPr = false;
      _picked.addAll(_prItems);
      _notice = 'Loaded ${_prItems.length} item(s).';
    });
  }

  LineItem _priceRow(LineItem item, {num rate = 0, num? amount, num tax = 9}) {
    final row = <String, dynamic>{
      for (final k in ['item_no', 'item_code', 'description', 'specification', 'brand_name', 'unit']) k: item[k],
      'quantity': qtyText(_left(item)),
      'rate': '$rate',
      'discount': '0',
      'sgst': '$tax',
      'cgst': '$tax',
    };
    recalculatePriceRow(row);
    if (amount != null) row['amount'] = amount;
    return row;
  }

  Map<String, dynamic>? _vendorNamed(String name) =>
      _vendors.where((v) => normalizeForMatch(_vendorName(v)) == normalizeForMatch(name)).firstOrNull;

  Future<void> _upload() async {
    final files = await pickAnyFiles(multiple: false, extensions: const ['xlsx', 'csv']);
    if (files.isEmpty || !mounted) return;
    if (_entries.isNotEmpty) {
      final ok = await confirmParity(context,
          title: 'Replace prices?', message: 'The vendor prices added so far will be replaced by the file.', confirmText: 'Replace');
      if (!ok || !mounted) return;
    }
    final QuotationSheet sheet;
    try {
      final tables = readSheetTables(files.first, fillMerged: true);
      if (tables.isEmpty) throw const FormatException('The file has no sheets.');
      sheet = parseQuotationSheet(tables.first.$2);
    } catch (e) {
      setState(() => _error = e is FormatException ? e.message : 'Unable to read this file.');
      return;
    }
    final chosen = _prItems.where(_picked.contains).toList();
    final matched = <(QuotedItem, LineItem)>[];
    for (final q in sheet.items) {
      final item = matchPrItem(itemNo: q.itemNo, description: q.description, prItems: chosen);
      if (item != null) matched.add((q, item));
    }
    if (matched.isEmpty) {
      setState(() => _error = 'None of the ${sheet.items.length} rows in the file match the selected PR items.');
      return;
    }
    for (final v in sheet.vendors) {
      if (_vendorNamed(v.name) == null && mounted) await _createVendor(v.name);
    }
    if (!mounted) return;
    setState(() {
      _entries.clear();
      for (var i = 0; i < sheet.vendors.length; i++) {
        final vendor = _vendorNamed(sheet.vendors[i].name);
        _entries.add(_Entry(
          vendor == null ? '' : _vendorId(vendor),
          vendor == null ? sheet.vendors[i].name : _vendorName(vendor),
          vendor == null ? '' : _vendorTerms(vendor),
          [
            for (final (q, item) in matched)
              _priceRow(item, rate: q.prices[i].rate ?? 0, amount: q.prices[i].amount ?? 0, tax: 0),
          ],
        ));
      }
      final skipped = sheet.items.length - matched.length;
      _error = null;
      _dirty = true;
      _notice = 'Read ${sheet.vendors.length} vendor(s) and ${matched.length} item(s).'
          '${skipped > 0 ? ' $skipped row(s) did not match a selected PR item and were left out.' : ''}';
    });
  }

  Future<Map<String, dynamic>?> _createVendor(String name) async {
    final created = await showParitySheet<String>(
      context,
      title: name.isEmpty ? 'Add Vendor' : 'Vendor "$name" was not found',
      builder: (_) => _NewVendor(name: name),
    );
    if (created == null) return null;
    await _loadVendors();
    if (mounted) setState(() {});
    return _vendorNamed(created);
  }

  Future<void> _editEntry([_Entry? entry]) async {
    final draft = _Entry(entry?.vendorId ?? '', entry?.name ?? '', entry?.terms ?? '', [
      if (entry != null)
        for (final r in entry.rows) {...r}
      else
        for (final i in _prItems.where(_picked.contains)) _priceRow(i),
    ]);
    final ok = await Navigator.of(context).push<bool>(MaterialPageRoute(
      builder: (_) => _PricesPage(
        entry: draft,
        vendors: () => _vendors,
        lockVendor: _isEdit && draft.vendorId.isNotEmpty,
        limits: _limits,
        onCreateVendor: () => _createVendor(''),
      ),
    ));
    if (ok != true || !mounted) return;
    setState(() {
      final at = entry == null ? -1 : _entries.indexOf(entry);
      if (at >= 0) {
        _entries[at] = draft;
      } else {
        _entries.add(draft);
      }
      // One price list per vendor: a new one replaces the old.
      _entries.removeWhere((e) => !identical(e, draft) && e.vendorId.isNotEmpty && e.vendorId == draft.vendorId);
      _dirty = true;
    });
  }

  Future<void> _save() async {
    String? problem;
    if (_prId.isEmpty) problem = 'Select a PR before saving.';
    if (_entries.isEmpty) problem ??= 'Add at least one vendor before saving.';
    for (final e in _entries) {
      if (e.vendorId.isEmpty) problem ??= 'Vendor "${e.name}" must exist before saving. Open it and choose a vendor.';
      problem ??= _limits?.check(e.name, e.rows);
    }
    if (problem != null) {
      setState(() => _error = problem);
      paritySnack(context, problem, error: true);
      return;
    }
    setState(() => _saving = true);
    final res = await ApiClient.sendJson(
      _isEdit ? 'PUT' : 'POST',
      '/api/vendor-comparison${_isEdit ? '/${Uri.encodeComponent(widget.id!)}' : ''}',
      body: {
        'project_id': int.tryParse(context.projectIdText) ?? 0,
        'pr_no': int.tryParse(_prId) ?? 0,
        'vendorlist': [
          for (final e in _entries)
            {
              'vendor_id': e.vendorId,
              'vendor_name': e.name,
              'pricelist': [
                for (final r in e.rows)
                  {
                    for (final k in ['item_no', 'item_code', 'specification', 'brand_name']) k: pickFirst([r[k]]),
                    'item_description': pickFirst([r['description']]),
                    'total_qty': toNum(r['quantity']),
                    for (final k in ['rate', 'amount', 'discount', 'sgst', 'cgst']) k: toNum(r[k]),
                    'payment_terms': e.terms.trim(),
                  },
              ],
            },
        ],
        ...context.auditFields,
      },
    );
    if (!mounted) return;
    if (res['success'] == true) {
      paritySnack(context, 'Vendor comparison ${_isEdit ? 'updated' : 'saved'}.');
      Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _saving = false;
      _error = apiError(res, 'Unable to save vendor comparison.');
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

  @override
  Widget build(BuildContext context) {
    final title = '${_isEdit ? 'Edit' : 'New'} Vendor Comparison';
    return PopScope(
      canPop: !_dirty,
      onPopInvokedWithResult: (popped, _) {
        if (!popped) _leave();
      },
      child: ProtectedRoute(
        title: title,
        route: '/vendor-comparison',
        headerLeadingIcon: LucideIcons.arrowLeft,
        onHeaderLeadingPressed: _leave,
        child: _loading
            ? const ParityLoading(label: 'Loading vendor comparison...')
            : ListView(children: [
                ParityHeader(
                  title: title,
                  description: _isEdit
                      ? 'Update vendors, rates, and taxes for this vendor comparison.'
                      : 'Select a PR, tick the items you want, then upload Excel or add vendor prices.',
                ),
                if (_error != null) ParityMessage(message: _error!, error: true),
                if (_notice != null) ParityMessage(message: _notice!),
                if (_isEdit)
                  ParityInfoGrid([MapEntry('PR No', pickOr([_prId])), MapEntry('Vendors', '${_entries.length}')])
                else ...[
                  ParityDropdown(
                    label: 'Step 1: Purchase Request',
                    value: _prId.isEmpty ? null : _prId,
                    hint: _prs.isEmpty ? 'No purchase requests' : 'Select a PR',
                    options: [
                      for (final p in _prs)
                        ParityOption(pickFirst([p['id'], p['pr_id']]), pickOr([p['pr_number'], p['pr_no'], p['id']])),
                    ],
                    onChanged: _choosePr,
                  ),
                  _itemsSection(),
                ],
                _vendorSection(),
                if (_entries.isNotEmpty) _comparison(),
                const SizedBox(height: 14),
                FilledButton.icon(
                  onPressed: _saving || _entries.isEmpty ? null : _save,
                  icon: const Icon(LucideIcons.save, size: 16),
                  label: Text(_saving ? 'Saving...' : '${_isEdit ? 'Update' : 'Save'} Comparison'),
                ),
                const SizedBox(height: 24),
              ]),
      ),
    );
  }

  Widget _itemsSection() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        ParitySectionTitle('PR Items (${_picked.length} selected)'),
        if (_loadingPr)
          const ParityLoading(label: 'Loading PR items...')
        else if (_prItems.isEmpty)
          ParityMessage(message: _prId.isEmpty ? 'Select a PR to load items.' : 'No PR items found.')
        else
          for (final i in _prItems)
            CheckboxListTile(
              contentPadding: EdgeInsets.zero,
              dense: true,
              controlAffinity: ListTileControlAffinity.leading,
              value: _picked.contains(i),
              onChanged: (v) => setState(() => v == true ? _picked.add(i) : _picked.remove(i)),
              title: Text(pickOr([i['description']]), maxLines: 3, overflow: TextOverflow.ellipsis),
              subtitle: Text([
                'Item ${pickOr([i['item_no']])}',
                'Qty ${qtyText(toNum(i['qty']))} ${i['unit']}'.trim(),
                if (_left(i) != toNum(i['qty'])) 'Left to compare ${qtyText(_left(i))}',
              ].join(' · ')),
            ),
      ]);

  Widget _vendorSection() {
    final ready = _isEdit || _picked.isNotEmpty;
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      ParitySectionTitle(_isEdit ? 'Vendors' : 'Step 2: Vendor prices (${_entries.length})'),
      if (!_isEdit)
        Wrap(spacing: 8, runSpacing: 8, children: [
          OutlinedButton.icon(
            onPressed: ready ? _upload : null,
            icon: const Icon(LucideIcons.upload, size: 16),
            label: const Text('Upload Excel'),
          ),
          OutlinedButton.icon(
            onPressed: ready ? _editEntry : null,
            icon: const Icon(LucideIcons.plus, size: 16),
            label: const Text('Add vendor prices'),
          ),
        ]),
      const SizedBox(height: 10),
      for (final e in _entries)
        ParityCard(
          padding: const EdgeInsets.fromLTRB(14, 10, 4, 10),
          onTap: () => _editEntry(e),
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(e.name, style: TextStyle(fontWeight: FontWeight.w700, color: context.fg)),
                const SizedBox(height: 3),
                Text('${e.rows.length} item(s) · ${money(e.total)}', style: TextStyle(fontSize: 12, color: context.mutedFg)),
                if (e.vendorId.isEmpty)
                  const Padding(padding: EdgeInsets.only(top: 6), child: ParityPill('Not a saved vendor yet', color: dangerColor)),
              ]),
            ),
            if (!_isEdit)
              IconButton(
                tooltip: 'Remove vendor',
                icon: const Icon(LucideIcons.trash2, size: 17, color: dangerColor),
                onPressed: () => setState(() => _entries.remove(e)),
              ),
            const Padding(padding: EdgeInsets.only(right: 8), child: Icon(LucideIcons.pencil, size: 16)),
          ]),
        ),
    ]);
  }

  Widget _comparison() {
    LineItem? find(_Entry e, LineItem base, int index) =>
        e.rows
            .where((r) => ['item_no', 'description', 'specification', 'brand_name']
                .every((k) => normalizeForMatch(r[k]) == normalizeForMatch(base[k])))
            .firstOrNull ??
        e.rows.elementAtOrNull(index);
    final base = _entries.first.rows;
    final rows = <Map<String, dynamic>>[
      for (var i = 0; i < base.length; i++)
        {
          ...base[i],
          for (var v = 0; v < _entries.length; v++) 'v$v': find(_entries[v], base[i], i),
        },
      {
        'description': 'Total',
        for (var v = 0; v < _entries.length; v++) 'v$v': {'amount': _entries[v].total},
      },
    ];
    final best = _entries.map((e) => e.total).where((t) => t > 0).fold<num?>(null, (a, b) => a == null || b < a ? b : a);
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      const ParitySectionTitle('Preview'),
      if (_entries.length > 1 && best != null)
        Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: ParityPill('Lowest total: ${_entries.firstWhere((e) => e.total == best).name}', color: successColor),
        ),
      ParityTable(rows: rows, columns: [
        ParityColumn('Item No', (r) => pickFirst([r['item_no']])),
        ParityColumn('Description', (r) => pickOr([r['description']])),
        ParityColumn('Qty', (r) => pickFirst([r['quantity']]), numeric: true),
        for (var v = 0; v < _entries.length; v++) ...[
          ParityColumn('${_entries[v].name} Rate',
              (r) => asMap(r['v$v'])['rate'] == null ? '' : money(asMap(r['v$v'])['rate'], symbol: false), numeric: true),
          ParityColumn('${_entries[v].name} Amount', (r) => money(asMap(r['v$v'])['amount'], symbol: false), numeric: true),
        ],
      ]),
    ]);
  }
}

/// One vendor's price list.
class _PricesPage extends StatefulWidget {
  final _Entry entry;
  final List<Map<String, dynamic>> Function() vendors;
  final bool lockVendor;
  final PrLimits? limits;
  final Future<Map<String, dynamic>?> Function() onCreateVendor;
  const _PricesPage({
    required this.entry,
    required this.vendors,
    required this.lockVendor,
    required this.limits,
    required this.onCreateVendor,
  });

  @override
  State<_PricesPage> createState() => _PricesPageState();
}

class _PricesPageState extends State<_PricesPage> {
  late final _shown = {for (final r in widget.entry.rows) r: _text(r['discount_amount'])};
  late final _inputs = {for (final r in widget.entry.rows) r: _key(r)};
  int _seed = 0;

  String _text(dynamic v) => v is num ? qtyText(v) : '${v ?? ''}';
  String _key(LineItem r) => ['quantity', 'rate', 'discount', 'sgst', 'cgst'].map((k) => '${r[k]}').join('|');

  void _changed() => setState(() {
        for (final r in widget.entry.rows) {
          if (_text(r['discount_amount']) != _shown[r]) {
            recalculatePriceRow(r, 'discount_amount');
          } else if (_key(r) != _inputs[r]) {
            recalculatePriceRow(r);
          }
          _shown[r] = _text(r['discount_amount']);
          _inputs[r] = _key(r);
        }
      });

  void _choose(Map<String, dynamic> v) => setState(() {
        widget.entry
          ..vendorId = _vendorId(v)
          ..name = _vendorName(v)
          ..terms = _vendorTerms(v).isEmpty ? widget.entry.terms : _vendorTerms(v);
        _seed++;
      });

  @override
  Widget build(BuildContext context) {
    final e = widget.entry;
    final over = widget.limits?.check(e.name.isEmpty ? 'this vendor' : e.name, e.rows);
    return Scaffold(
      appBar: AppBar(title: const Text('Vendor prices')),
      body: SafeArea(
        child: ListView(padding: const EdgeInsets.all(16), children: [
          if (widget.lockVendor)
            Text(e.name, style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: context.fg))
          else ...[
            ParityDropdown(
              label: 'Vendor',
              value: e.vendorId.isEmpty ? null : e.vendorId,
              hint: e.name.isEmpty ? 'Select a vendor' : e.name,
              options: [for (final v in widget.vendors()) ParityOption(_vendorId(v), _vendorName(v))],
              onChanged: (id) => _choose(widget.vendors().firstWhere((v) => _vendorId(v) == id)),
            ),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: () async {
                  final v = await widget.onCreateVendor();
                  if (v != null && mounted) _choose(v);
                },
                icon: const Icon(LucideIcons.plus, size: 16),
                label: const Text('Add Vendor'),
              ),
            ),
          ],
          const SizedBox(height: 8),
          ParityField(
            key: ValueKey(_seed),
            label: 'Payment Terms / Notes',
            value: e.terms,
            maxLines: 3,
            onChanged: (v) => e.terms = v,
          ),
          if (over != null) ParityMessage(message: over, error: true),
          LineItemsEditor(
            rows: e.rows,
            canRemove: false,
            onChanged: _changed,
            titleOf: (r) => pickOr([r['description'], r['item_no']]),
            summaryOf: (r) => [
              'Qty ${r['quantity']}',
              'Rate ${r['rate']}',
              money(r['amount']),
              if (widget.limits?.remaining(r) case final num left when toNum(r['quantity']) > left + 1e-9)
                'max left ${qtyText(left)}',
            ].join(' · '),
            fields: [
              LineField('item_no', 'Item No', computed: (r) => pickOr([r['item_no']])),
              LineField('brand_name', 'Brand', computed: (r) => pickOr([r['brand_name']])),
              const LineField('quantity', 'Quantity', number: true),
              const LineField('rate', 'Rate', number: true),
              const LineField('discount', 'Discount %', number: true),
              const LineField('discount_amount', 'Discount Amount', number: true),
              const LineField('sgst', 'SGST %', number: true),
              LineField('sgst_amount', 'SGST Amount', computed: (r) => money(r['sgst_amount'], symbol: false)),
              const LineField('cgst', 'CGST %', number: true),
              LineField('cgst_amount', 'CGST Amount', computed: (r) => money(r['cgst_amount'], symbol: false)),
              LineField('amount', 'Total Amount', computed: (r) => money(r['amount'], symbol: false)),
            ],
          ),
          const SizedBox(height: 8),
          Text('Total ${money(e.total)}', style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: context.fg)),
          const SizedBox(height: 12),
          FilledButton(
            onPressed: e.vendorId.isEmpty || e.rows.isEmpty || over != null ? null : () => Navigator.of(context).pop(true),
            child: const Text('Use these prices'),
          ),
        ]),
      ),
    );
  }
}

class _NewVendor extends StatefulWidget {
  final String name;
  const _NewVendor({required this.name});

  @override
  State<_NewVendor> createState() => _NewVendorState();
}

class _NewVendorState extends State<_NewVendor> {
  late final _v = {'name': widget.name, 'company': widget.name, 'email': '', 'mobile': '', 'location': '', 'status': 'active'};
  String? _error;
  bool _saving = false;

  Future<void> _save() async {
    if (_v['name']!.trim().isEmpty) {
      setState(() => _error = 'Vendor name is required.');
      return;
    }
    setState(() => _saving = true);
    final res = await ApiClient.sendJson('POST', '/api/vendors', body: {
      'vendor_details': [
        {'vendor_name': _v['name']!.trim(), 'vendor_email': _v['email']!.trim(), 'mobile_number': _v['mobile']!.trim()},
      ],
      'vendor_company_name': _v['company']!.trim(),
      'location': _v['location']!.trim(),
      'status': _v['status'],
      ...context.auditFields,
    });
    if (!mounted) return;
    if (res['success'] == true) {
      Navigator.of(context).pop(_v['name']!.trim());
    } else {
      setState(() {
        _saving = false;
        _error = apiError(res, 'Unable to create vendor.');
      });
    }
  }

  Widget _f(String key, String label) => ParityField(label: label, value: _v[key]!, onChanged: (v) => _v[key] = v);

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        if (_error != null) ParityMessage(message: _error!, error: true),
        _f('name', 'Vendor Name *'),
        _f('company', 'Company Name'),
        _f('email', 'Email'),
        _f('mobile', 'Mobile Number'),
        _f('location', 'Location'),
        ParityDropdown(
          label: 'Status',
          value: _v['status'],
          options: const [ParityOption('active', 'Active'), ParityOption('blocked', 'Blocked')],
          onChanged: (v) => setState(() => _v['status'] = v ?? 'active'),
        ),
        FilledButton(onPressed: _saving ? null : _save, child: Text(_saving ? 'Creating Vendor...' : 'Create Vendor')),
        if (widget.name.isNotEmpty) TextButton(onPressed: () => Navigator.of(context).pop(), child: const Text('Skip')),
      ]);
}
