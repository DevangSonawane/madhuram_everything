// Create / edit / duplicate purchase request, ported from the web app's
// CreatePurchaseRequest.jsx.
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
import '../utils/pr_quantity.dart';

class PurchaseRequestFormPage extends StatefulWidget {
  /// The request to edit, or to copy when [duplicate] is true. Null creates one.
  final String? id;
  final bool duplicate;
  const PurchaseRequestFormPage({super.key, this.id, this.duplicate = false});

  @override
  State<PurchaseRequestFormPage> createState() => _PurchaseRequestFormPageState();
}

class _PurchaseRequestFormPageState extends State<PurchaseRequestFormPage> {
  bool get _isEdit => widget.id != null && !widget.duplicate;
  String get _title => _isEdit ? 'Edit PR' : (widget.duplicate ? 'Duplicate PR' : 'Create PR');

  final Map<String, String> _form = {
    for (final k in [
      'project_name', 'pr_number', 'sample_id', 'workorder_no', 'floor_no', 'flat_no', 'mirno',
      'approved_by', 'location', 'remarks', 'pr_file_path', 'signature_file_path', //
    ])
      k: '',
    'urgency': 'Medium',
    'date': todayKey(),
  };
  String _projectId = '';
  final List<LineItem> _rows = [];
  final _search = TextEditingController();
  List<Map<String, dynamic>> _samples = [];
  List<LineItem> _sampleItems = [];
  List<Map<String, dynamic>> _samplePrs = [];
  final Set<LineItem> _added = Set.identity();
  num _sampleMultiplier = 0;
  String? _error;
  bool _loading = true;
  bool _loadFailed = false;
  bool _sampleLoading = false;
  bool _saving = false;
  bool _dirty = false;
  int _seed = 0;
  int _limit = 40;

  num get _multiplier => prMultiplier(_form['floor_no'], _form['flat_no']);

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
    _projectId = context.projectIdText;
    _form['project_name'] = context.projectNameText;
    final samples = await ApiClient.getJson('/api/sample/project/$_projectId');
    if (!mounted) return;
    if (samples['success'] == true) {
      _samples = extractList(samples['data'], ['samples']);
    } else if (samples['status'] != 404) {
      _error = apiError(samples, 'Unable to load samples.');
    }
    if (widget.id != null) await _loadRequest();
    if (!mounted) return;
    setState(() {
      _loading = false;
      _seed++;
    });
  }

  Future<void> _loadRequest() async {
    final res = await ApiClient.getJson('/api/pr/${Uri.encodeComponent(widget.id!)}');
    if (res['success'] != true) {
      _loadFailed = true;
      _error = apiError(res, 'Unable to load purchase request details.');
      return;
    }
    final pr = extractRecord(res['data'], ['pr']);
    if (pickFirst([pr['project_id']]).isNotEmpty) _projectId = pickFirst([pr['project_id']]);
    final number = pickFirst([pr['pr_number'], pr['id']]);
    _form.addAll({
      'project_name': pickFirst([pr['project_name'], _form['project_name']]),
      'pr_number': widget.duplicate ? '${number.isEmpty ? 'PR' : number} (copy)' : number,
      'sample_id': pickFirst([pr['sample_id']]),
      'workorder_no': pickFirst([pr['workorder_no'], pr['work_order'], pr['wo_number']]),
      'floor_no': pickFirst([pr['floor_no'], pr['floor']]),
      'flat_no': pickFirst([pr['flat_no'], pr['flat']]),
      'mirno': pickFirst([pr['mirno'], pr['mir_no']]),
      'urgency': pickOr([pr['urgency'], pr['priority']], 'Medium'),
      'date': pickOr([dateKey(pr['date'] ?? pr['created_at'])], todayKey()),
      'approved_by': pickFirst([pr['approved_by'], pr['approvedBy']]),
      'location': pickFirst([pr['location']]),
      'remarks': pickFirst([pr['remarks']]),
      'pr_file_path': pickFirst([pr['pr_file_path']]),
      'signature_file_path': pickFirst([pr['signature_file_path']]),
    });
    final items = prItemsOf(pr)
      ..sort((a, b) => toNum(a['pr_item_id']).compareTo(toNum(b['pr_item_id'])));
    for (final i in items) {
      final quantity = pickFirst([i['quantity'], i['boq_qty'], i['req_qty'], i['issued_qty']]);
      final total = pickFirst([i['req_qty'], i['issued_qty'], i['quantity']]);
      _rows.add({
        'source': i['inventory_id'] != null || toNum(i['issued_qty']) > 0 ? 'Sample' : 'Manual',
        'item_no': pickFirst([i['item_no'], i['item_code'], i['boq_item_code']]),
        'description': pickFirst([i['material_description'], i['description'], i['item_name']]),
        'specification': pickFirst([i['specification']]),
        'unit': pickFirst([i['unit'], i['uom']]),
        'quantity': quantity,
        'brand': pickFirst([i['make'], i['brand_name']]),
        'place': pickFirst([i['place_of_utilisation'], i['place']]),
        'total': total,
        'custom': isCustomTotalQty(quantity, total, _multiplier),
        'sample_qty': total,
        'inventory_id': i['inventory_id'],
        'boq_id': i['boq_id'],
        'boq_qty': i['boq_qty'] ?? i['quantity'] ?? i['req_qty'],
        'item_name': pickFirst([i['item_name']]),
        'item_code': pickFirst([i['item_code']]),
        'boq_item_code': pickFirst([i['boq_item_code']]),
      });
    }
    _recalculate();
    if (_form['sample_id']!.isNotEmpty) await _loadSample(_form['sample_id']!, keepForm: true);
  }

  Future<void> _loadSample(String id, {bool keepForm = false}) async {
    final results = await Future.wait([
      ApiClient.getJson('/api/sample/${Uri.encodeComponent(id)}'),
      ApiClient.getJson('/api/pr/sample/${Uri.encodeComponent(id)}'),
    ]);
    if (!mounted) return;
    final failed = [results[0], if (results[1]['status'] != 404) results[1]].where((r) => r['success'] != true);
    _sampleItems = [];
    _samplePrs = [];
    _sampleMultiplier = 0;
    if (failed.isNotEmpty) {
      _error = apiError(failed.first, 'Unable to load sample details.');
      return;
    }
    final s = extractRecord(results[0]['data'], ['sample']);
    final loc = asMap(s['location']);
    final floor = pickFirst([loc['floor'], s['floor']]);
    final flat = pickFirst([loc['flat_no'], s['flats']]);
    if (!keepForm) {
      void fill(String key, List<dynamic> values) {
        if (_form[key]!.trim().isEmpty) _form[key] = pickFirst(values);
      }

      fill('workorder_no', [s['work_order'], s['wo_number']]);
      fill('floor_no', [floor]);
      fill('flat_no', [flat]);
      fill('location', [loc['coordinates'], s['site_name'], s['location_name'], s['building_name']]);
      fill('remarks', [s['remarks']]);
    }
    _sampleMultiplier = prMultiplier(floor, flat);
    _samplePrs = extractList(results[1]['data'], ['prs', 'purchase_requests']);
    _sampleItems = [
      for (final i in extractList(s['item_description'] is List ? s['item_description'] : s['items']))
        {
          'source': 'Sample',
          'item_no': pickFirst([i['item_no'], i['item_code'], i['sr_no']]),
          'description': pickFirst([i['description'], i['item_name']]),
          'specification': pickFirst([i['specification']]),
          'unit': pickFirst([i['unit']]),
          'quantity': pickFirst([i['quantity']]),
          'brand': pickFirst([i['make'], i['brand_name']]),
          'place': pickFirst([i['place_of_utilisation'], i['place'], i['location']]),
          'sample_qty': i['issued_qty'] ?? i['quantity'] ?? 0,
          'inventory_id': i['inventory_id'],
          'boq_id': i['boq_id'],
          'boq_qty': i['quantity'],
        },
    ];
  }

  Future<void> _chooseSample(String? id) async {
    if (id == null || id == _form['sample_id']) return;
    if (_rows.isNotEmpty) {
      final ok = await confirmParity(context,
          title: 'Change sample?',
          message: 'The ${_rows.length} items already in this PR will be removed.',
          confirmText: 'Change sample',
          destructive: true);
      if (!ok || !mounted) return;
    }
    setState(() {
      _form['sample_id'] = id;
      _rows.clear();
      _added.clear();
      _sampleItems = [];
      _samplePrs = [];
      _error = null;
      _dirty = true;
      _sampleLoading = id.isNotEmpty;
    });
    if (id.isEmpty) return;
    await _loadSample(id);
    if (!mounted) return;
    setState(() {
      _sampleLoading = false;
      _seed++;
    });
  }

  /// Refreshes calculated totals; a total that was typed over becomes custom.
  void _recalculate() {
    for (final row in _rows) {
      final auto = row['_auto'];
      if (auto != null && row['custom'] != true && pickFirst([row['total']]) != auto) row['custom'] = true;
      if (row['custom'] == true) continue;
      final total = calculatedTotalQty(row, _multiplier);
      row['total'] = row['_auto'] = total > 0 ? qtyText(total) : '';
    }
  }

  void _changed() => setState(() {
        _dirty = true;
        _recalculate();
      });

  Future<void> _upload(String key, Future<Map<String, dynamic>> Function(File) send) async {
    final file = await FileService.pickFileWithSource(context: context);
    if (file == null || !mounted) return;
    final res = await runWithProgress(context, 'Uploading...', () => send(file));
    if (!mounted) return;
    final paths = uploadedPaths(res['data']);
    if (res['success'] == true && paths.isNotEmpty) {
      _form[key] = paths.first;
      _changed();
    } else {
      paritySnack(context, apiError(res, 'Unable to upload the file.'), error: true);
    }
  }

  Map<String, dynamic> _payload() {
    num total(LineItem r) => toNum(r['total']) > 0 ? toNum(r['total']) : toNum(r['quantity']);
    int id(dynamic v) => toNum(v).toInt();
    String t(LineItem r, String key) => pickFirst([r[key]]);
    return {
      'project_id': int.tryParse(_projectId) ?? 0,
      for (final k in [
        'project_name', 'sample_id', 'pr_number', 'workorder_no', 'location', 'mirno', 'urgency', 'floor_no',
        'flat_no', 'approved_by', 'remarks', 'pr_file_path', 'signature_file_path', //
      ])
        k: _form[k]!.trim(),
      'date': _form['date']!.isEmpty ? todayKey() : _form['date'],
      'items': [
        for (final r in _rows)
          {
            'material_description': t(r, 'description'),
            'specification': t(r, 'specification'),
            'unit': t(r, 'unit'),
            'req_qty': total(r),
            'quantity': toNum(r['quantity']),
            'make': t(r, 'brand'),
            'brand_name': t(r, 'brand'),
            'place_of_utilisation': t(r, 'place'),
            'inventory_id': id(r['inventory_id']),
            'issued_qty': total(r),
            'boq_id': id(r['boq_id']),
            'boq_qty': toNum(r['boq_qty']) > 0 ? toNum(r['boq_qty']) : toNum(r['quantity']),
            if (_isEdit) ...{
              'item_no': pickFirst([r['item_no'], r['description']]),
              'item_name': pickFirst([r['item_name'], r['description']]),
              'item_code': pickFirst([r['item_code'], r['item_no'], r['description']]),
              'boq_item_code': pickFirst([r['boq_item_code'], r['item_code'], r['item_no'], r['description']]),
            } else
              'item_no': t(r, 'item_no'),
          },
      ],
      ...context.auditFields,
    };
  }

  String? _validate() {
    _rows.removeWhere((r) => ['item_no', 'description', 'unit', 'total', 'brand'].every((k) => pickFirst([r[k]]).isEmpty));
    for (var i = 0; i < _rows.length; i++) {
      final r = _rows[i];
      if (pickFirst([r['description']]).isEmpty ||
          pickFirst([r['unit']]).isEmpty ||
          (toNum(r['quantity']) <= 0 && toNum(r['total']) <= 0)) {
        return 'Item ${i + 1} needs a description, unit and quantity.';
      }
    }
    if (_projectId.isEmpty ||
        _form['project_name']!.trim().isEmpty ||
        _form['pr_number']!.trim().isEmpty ||
        _rows.isEmpty) {
      return 'Project, PR number, and at least one PR item are required.';
    }
    return prQuantityError(
      sampleItems: _sampleItems,
      otherRequests: [
        for (final r in _samplePrs)
          if (!_isEdit || pickFirst([r['id'], r['pr_id'], r['uuid']]) != widget.id) r,
      ],
      rows: _rows,
    );
  }

  Future<void> _save() async {
    _recalculate();
    final problem = _validate();
    if (problem != null) {
      setState(() => _error = problem);
      paritySnack(context, problem, error: true);
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final res = await ApiClient.sendJson(
      _isEdit ? 'PUT' : 'POST',
      _isEdit ? '/api/pr/${Uri.encodeComponent(widget.id!)}' : '/api/pr',
      body: _payload(),
    );
    if (!mounted) return;
    if (res['success'] == true) {
      _dirty = false;
      paritySnack(context, 'Purchase request ${_isEdit ? 'updated' : 'created'}.');
      Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _saving = false;
      _error = apiError(res, 'Unable to ${_isEdit ? 'update' : 'create'} PR.');
    });
    paritySnack(context, _error!, error: true);
  }

  Future<void> _leave() async {
    if (_dirty) {
      final ok = await confirmParity(context,
          title: 'Discard changes?', message: 'Your changes have not been saved.', confirmText: 'Discard', destructive: true);
      if (!ok || !mounted) return;
    }
    setState(() => _dirty = false);
    await WidgetsBinding.instance.endOfFrame;
    if (mounted) Navigator.of(context).pop();
  }

  Widget _field(String key, String label, {bool number = false, int maxLines = 1, String? hint}) => ParityField(
        key: ValueKey('$key$_seed'),
        label: label,
        value: _form[key]!,
        number: number,
        maxLines: maxLines,
        hint: hint,
        onChanged: (v) {
          _form[key] = v;
          _changed();
        },
      );

  Widget _saveButton() => FilledButton.icon(
        onPressed: _saving || _loading || _loadFailed ? null : _save,
        icon: const Icon(LucideIcons.save, size: 16),
        label: Text(_saving ? 'Saving...' : (_isEdit ? 'Update PR' : (widget.duplicate ? 'Save Duplicate PR' : 'Save PR'))),
      );

  @override
  Widget build(BuildContext context) => PopScope(
        canPop: !_dirty,
        onPopInvokedWithResult: (popped, _) {
          if (!popped) _leave();
        },
        child: ProtectedRoute(
          title: _title,
          route: '/purchase-requests',
          headerLeadingIcon: LucideIcons.arrowLeft,
          onHeaderLeadingPressed: _leave,
          child: _loading
              ? const ParityLoading(label: 'Loading purchase request details...')
              : ListView(children: [
                  ParityHeader(
                    title: _title,
                    description: _isEdit
                        ? 'Update PR header details and selected items.'
                        : widget.duplicate
                            ? 'Review the copied PR details, make changes if needed, and save as a new record.'
                            : 'Fill PR header details and load items from a selected sample.',
                    actions: [OutlinedButton(onPressed: _leave, child: const Text('Cancel')), _saveButton()],
                  ),
                  if (_error != null) ParityMessage(message: _error!, error: true),
                  if (!_loadFailed) ...[
                    _header(),
                    _sampleSection(),
                    _selectedSection(),
                    const SizedBox(height: 12),
                    _saveButton(),
                  ],
                  const SizedBox(height: 24),
                ]),
        ),
      );

  Widget _header() {
    final ids = {
      for (final s in _samples) pickFirst([s['sample_id'], s['id'], s['uuid']]): pickFirst([s['sample_id'], s['sample_name'], s['name'], s['id']]),
    };
    final current = _form['sample_id']!;
    if (current.isNotEmpty) ids.putIfAbsent(current, () => current);
    return ParityCard(
      child: Column(children: [
        ParityFormRow(children: [
          _field('project_name', 'Project Name *'),
          _field('pr_number', 'PR Number *', hint: 'Enter PR number'),
        ]),
        ParityDropdown(
          label: 'Sample ID',
          value: current,
          options: [const ParityOption('', 'None'), for (final e in ids.entries) ParityOption(e.key, e.value)],
          onChanged: _chooseSample,
        ),
        ParityFormRow(children: [
          _field('workorder_no', 'Work Order No'),
          _field('mirno', 'MIR No', hint: 'Optional'),
          _field('floor_no', 'Floor No *', hint: 'e.g. 2'),
          _field('flat_no', 'Flat No *', hint: 'e.g. 7'),
          ParityDropdown(
            label: 'Urgency',
            value: _form['urgency'],
            options: const [ParityOption('Low', 'Low'), ParityOption('Medium', 'Medium'), ParityOption('High', 'High')],
            onChanged: (v) {
              _form['urgency'] = v ?? 'Medium';
              _changed();
            },
          ),
          ParityDateField(
            label: 'Date',
            value: _form['date']!,
            onChanged: (v) {
              _form['date'] = v;
              _changed();
            },
          ),
          _field('approved_by', 'Approved By'),
          _field('location', 'Location'),
        ]),
        _field('remarks', 'Remarks', maxLines: 3),
        _attachment('pr_file_path', 'PR file', ApiClient.uploadPrFile),
        _attachment('signature_file_path', 'Signature', ApiClient.uploadPrSignature),
      ]),
    );
  }

  Widget _attachment(String key, String label, Future<Map<String, dynamic>> Function(File) send) {
    final path = _form[key]!;
    return Row(children: [
      Expanded(
        child: Text(path.isEmpty ? '$label (optional)' : '$label: ${fileNameOf(path)}',
            overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 13, color: context.fg)),
      ),
      if (path.isNotEmpty)
        IconButton(
          tooltip: 'Remove $label',
          icon: const Icon(LucideIcons.x, size: 16),
          onPressed: () {
            _form[key] = '';
            _changed();
          },
        ),
      TextButton(onPressed: () => _upload(key, send), child: Text(path.isEmpty ? 'Upload' : 'Replace')),
    ]);
  }

  Widget _sampleSection() {
    final q = _search.text.trim().toLowerCase();
    final found = _sampleItems
        .where((i) =>
            q.isEmpty ||
            ['item_no', 'description', 'specification', 'unit', 'brand', 'place']
                .any((k) => pickFirst([i[k]]).toLowerCase().contains(q)))
        .toList();
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      ParitySectionTitle('Sample Item List (${_sampleItems.length})'),
      if (_sampleLoading)
        const ParityLoading(label: 'Loading selected sample details...')
      else if (_form['sample_id']!.isEmpty)
        const ParityMessage(message: 'Select a sample to load its items.')
      else ...[
        ParitySearchField(
          controller: _search,
          hint: 'Search by description, make, place, or unit...',
          onChanged: (_) => setState(() => _limit = 40),
        ),
        if (found.isEmpty) const ParityMessage(message: 'No sample items match the current search.'),
        for (final item in found.take(_limit)) _sampleCard(item),
        if (found.length > _limit)
          Center(
            child: TextButton(
              onPressed: () => setState(() => _limit += 40),
              child: Text('Show more (${found.length - _limit} left)'),
            ),
          ),
      ],
    ]);
  }

  Widget _sampleCard(LineItem item) {
    final perFlat = toNum(item['quantity']);
    final total = calculatedTotalQty(item, _sampleMultiplier);
    return ParityCard(
      child: Row(children: [
        Expanded(
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(pickOr([item['description']]),
                maxLines: 3,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: context.fg)),
            const SizedBox(height: 4),
            Text(
              [
                'Item ${pickOr([item['item_no']])}',
                'Qty/flat ${qtyText(perFlat)} ${pickFirst([item['unit']])}'.trim(),
                if (perFlat > 0 && _sampleMultiplier > 0) 'x ${qtyText(_sampleMultiplier)}',
                'Total ${qtyText(total)}',
                if (pickFirst([item['brand']]).isNotEmpty) pickFirst([item['brand']]),
              ].join(' · '),
              style: TextStyle(fontSize: 12, color: context.mutedFg),
            ),
            if (_added.contains(item))
              const Padding(padding: EdgeInsets.only(top: 6), child: ParityPill('Selected', color: successColor)),
          ]),
        ),
        const SizedBox(width: 8),
        FilledButton(
          onPressed: () {
            _rows.add({...item});
            _added.add(item);
            _changed();
          },
          child: const Text('Add'),
        ),
      ]),
    );
  }

  Widget _selectedSection() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        ParitySectionTitle(
          'Selected PR Items (${_rows.length})',
          trailing: TextButton.icon(
            onPressed: () {
              _rows.add({'source': 'Manual', 'quantity': ''});
              _changed();
            },
            icon: const Icon(LucideIcons.plus, size: 16),
            label: const Text('Add Row'),
          ),
        ),
        LineItemsEditor(
          rows: _rows,
          onChanged: _changed,
          emptyText: 'No PR items selected yet. Add rows from the sample list, or add one by hand.',
          titleOf: (r) => pickFirst([r['description'], r['item_no']]),
          summaryOf: (r) {
            final perFlat = toNum(r['quantity']);
            return [
              '${r['source']}',
              if (perFlat > 0) 'Qty/flat ${qtyText(perFlat)}',
              if (perFlat > 0 && _multiplier > 0 && r['custom'] != true)
                'x ${_form['flat_no']} x ${_form['floor_no']}',
              'Total ${pickOr([r['total']], '0')} ${pickFirst([r['unit']])}'.trim(),
              if (perFlat > 0 && r['custom'] == true) 'custom qty',
            ].join(' · ');
          },
          extraActions: (r) => [
            if (toNum(r['quantity']) > 0)
              r['custom'] == true
                  ? ParityMenuAction('Use calculated quantity', LucideIcons.calculator, () {
                      r['custom'] = false;
                      r.remove('_auto');
                      _changed();
                    })
                  : ParityMenuAction('Custom quantity', LucideIcons.pencil, () {
                      r['custom'] = true;
                      _changed();
                    }),
          ],
          fields: [
            const LineField('description', 'Material Description *', maxLines: 3),
            const LineField('item_no', 'Item No'),
            const LineField('specification', 'Specification'),
            const LineField('unit', 'Unit *'),
            const LineField('total', 'Total Qty *', number: true),
            LineField('quantity', 'Qty / Flat', computed: (r) => pickOr([r['quantity']])),
            const LineField('brand', 'Brand'),
            const LineField('place', 'Place of use'),
          ],
        ),
      ]);
}
