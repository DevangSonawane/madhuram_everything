// Create / edit form shared by samples and installations, ported from the web
// app's CreateSample.jsx and CreateInstallation.jsx. Both store the same shape:
// building details plus item rows whose total is quantity x floors x flats
// (or a total typed in directly).
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/line_items.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../services/api_client.dart';
import '../services/file_service.dart';
import '../services/item_sheet.dart';
import '../utils/boq_usage.dart';
import '../utils/riverpod_context.dart';

enum QuantityRecord { sample, installation }

/// Where a new installation's items come from (the web's "format" choice).
enum InstallationSource { boq, sample, rustomjee, excel }

num rowTotal(LineItem row, num multiplier) {
  final direct = toNum(row['total_quantity']);
  if (direct > 0) return direct;
  final quantity = toNum(row['quantity']);
  return multiplier > 0 ? quantity * multiplier : quantity;
}

/// API item → editable row. A stored total that equals quantity x floors x flats
/// is left blank for samples, so later edits to those numbers still apply.
LineItem toEditableRow(Map<String, dynamic> item, {num multiplier = 0, bool inferTotal = true}) {
  final quantity = toNum(item['quantity'] ?? item['qty']);
  final issued = toNum(item['issued_qty'] ?? item['boq_issued_qty'] ?? item['totalQuantity'] ?? item['total_qty']);
  final computed = inferTotal && multiplier > 0 && quantity > 0 && issued == quantity * multiplier;
  return {
    'item_no': pickFirst([item['item_no'], item['itemNo']]),
    'description': pickFirst([item['description'], item['item_name'], item['name']]),
    'item_code': pickFirst([item['item_code'], item['boq_item_code'], item['itemCode']]),
    'brand_name': pickFirst([item['brand_name'], item['brandName']]),
    'specification': pickFirst([item['specification'], item['specifications'], item['spec']]),
    'unit': pickFirst([item['unit'], item['uom']]),
    'quantity': pickFirst([item['quantity'], item['qty']]),
    'total_quantity': issued == 0 || computed ? '' : qtyText(issued),
    'value': pickFirst([item['value'], item['rate'], item['amount']]),
    'inventory_id': item['inventory_id'] ?? item['inventoryId'],
    'boq_id': item['boq_id'] ?? item['boqId'] ?? item['id'],
    'flats': asList(item['flats']).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList(),
  };
}

Map<String, dynamic> toSavedRow(LineItem row, int index, num multiplier) {
  String t(String key) => pickFirst([row[key]]);
  final total = rowTotal(row, multiplier);
  return {
    'sr_no': index + 1,
    'item_name': pickOr([t('description'), t('item_no')], 'Item ${index + 1}'),
    'item_code': pickFirst([t('item_code'), t('item_no')]),
    'item_no': t('item_no'),
    'brand_name': t('brand_name'),
    'description': t('description'),
    'specification': t('specification'),
    'unit': t('unit'),
    'quantity': toNum(row['quantity']),
    'value': toNum(row['value']),
    'inventory_id': row['inventory_id'],
    'issued_qty': total,
    'boq_id': row['boq_id'],
    'boq_issued_qty': total,
  };
}

class QuantityFormPage extends StatefulWidget {
  final QuantityRecord record;

  /// Null when creating.
  final String? id;
  final InstallationSource source;
  final File? excelFile;

  const QuantityFormPage.sample({super.key, this.id})
      : record = QuantityRecord.sample,
        source = InstallationSource.boq,
        excelFile = null;

  const QuantityFormPage.installation({super.key, this.id, this.source = InstallationSource.boq, this.excelFile})
      : record = QuantityRecord.installation;

  @override
  State<QuantityFormPage> createState() => _QuantityFormPageState();
}

class _QuantityFormPageState extends State<QuantityFormPage> {
  bool get _isSample => widget.record == QuantityRecord.sample;
  bool get _isEdit => widget.id != null;
  String get _noun => _isSample ? 'Sample' : 'Installation';
  String get _idKey => _isSample ? 'sample_id' : 'installation_id';
  bool get _usesSample => !_isSample && !_isEdit && widget.source != InstallationSource.boq;

  final Map<String, String> _form = {
    for (final k in ['id', 'building', 'site', 'work', 'floor', 'flat', 'block', 'wing', 'coordinates']) k: '',
  };
  final List<LineItem> _rows = [];
  final List<LineItem> _flatChoices = [];
  List<String> _files = [];
  List<dynamic> _addFields = [];
  List<Map<String, dynamic>> _boq = [];
  List<Map<String, dynamic>> _samples = [];
  String _projectId = '';
  String _sampleId = '';
  String? _boqError;
  String? _error;
  bool _loading = true;
  bool _saving = false;
  bool _dirty = false;
  int _seed = 0;

  num get _multiplier => toNum(_form['floor']) * toNum(_form['flat']);
  bool get _flatWise => widget.source == InstallationSource.rustomjee;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    _projectId = context.projectIdText;
    final project = asMap(context.appProject.selectedProject);
    _form['building'] = context.projectNameText;
    if (!_isEdit) {
      _form['floor'] = pickFirst([project['floor']]);
      _form['flat'] = pickFirst([project['flats']]);
    }
    final boqLoad = fetchProjectBoq(_projectId).then((v) => _boq = v, onError: (e) {
      _boqError = '$e'.replaceFirst('Exception: ', '');
      return <Map<String, dynamic>>[];
    });
    if (_usesSample) {
      final res = await ApiClient.getJson('/api/sample/project/$_projectId');
      if (res['success'] == true) {
        _samples = extractList(res['data'], ['samples']);
      } else if (res['status'] != 404) {
        _error = apiError(res, 'Unable to load project samples.');
      }
    }
    if (_isEdit) await _loadRecord();
    await boqLoad;
    if (widget.excelFile != null) _readSheet(widget.excelFile!);
    if (mounted) {
      setState(() {
        _loading = false;
        _seed++;
      });
    }
  }

  Future<void> _loadRecord() async {
    final path = _isSample ? 'sample' : 'installation';
    final res = await ApiClient.getJson('/api/$path/${Uri.encodeComponent(widget.id!)}');
    if (res['success'] != true) {
      _error = apiError(res, 'Unable to load ${_noun.toLowerCase()} details.');
      return;
    }
    final r = extractRecord(res['data'], [path]);
    _applyDetails(r);
    _form['id'] = pickFirst(_isSample
        ? [r['sample_id'], r['id']]
        : [r['installation_no'], r['installation_id'], r['id']]);
    if (pickFirst([r['project_id']]).isNotEmpty) _projectId = pickFirst([r['project_id']]);
    _sampleId = _isSample ? '' : pickFirst([r['sample_id']]);
    _addFields = asList(r['add_fields']);
    _files = sampleFilesOf(r);
    _rows
      ..clear()
      ..addAll([
        for (final item in _itemsOf(r)) toEditableRow(item, multiplier: _multiplier, inferTotal: _isSample),
      ]);
  }

  List<Map<String, dynamic>> _itemsOf(Map<String, dynamic> r) =>
      extractList(r['item_description'] is List ? r['item_description'] : r['items']);

  void _applyDetails(Map<String, dynamic> r) {
    final loc = asMap(r['location']);
    void set(String key, List<dynamic> values) {
      final v = pickFirst(values);
      if (v.isNotEmpty || _isEdit) _form[key] = v;
    }

    set('building', [r['building_name'], r['project_name'], context.projectNameText]);
    set('site', [r['site_name'], r['location_name']]);
    set('work', [r['work_done']]);
    set('floor', [loc['floor'], r['floor'], r['floors']]);
    set('flat', [r['flats'], loc['flat_no'], loc['flats']]);
    set('block', [loc['block']]);
    set('wing', [loc['wing']]);
    set('coordinates', [loc['coordinates']]);
  }

  Future<void> _chooseSample(String? id) async {
    if (id == null || id.isEmpty) return;
    setState(() => _loading = true);
    final res = await ApiClient.getJson('/api/sample/${Uri.encodeComponent(id)}');
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res['success'] != true) {
        _error = apiError(res, 'Unable to load sample details.');
        return;
      }
      _error = null;
      final r = extractRecord(res['data'], ['sample']);
      _sampleId = id;
      _applyDetails(r);
      if (_form['id']!.isEmpty) _form['id'] = pickFirst([r['installation_id'], r['sample_id']]);
      final items = [for (final i in _itemsOf(r)) toEditableRow(i, inferTotal: false)];
      _flatChoices.clear();
      // Rows brought in by the previously chosen sample are swapped, not stacked.
      _rows.removeWhere((row) => row['_from_sample'] == true);
      if (_flatWise) {
        _flatChoices.addAll(items);
      } else {
        _rows.addAll([for (final i in items) {...i, '_from_sample': true}]);
      }
      _dirty = true;
      _seed++;
    });
  }

  void _readSheet(File file) {
    try {
      final items = itemsFromTables(readSheetTables(file));
      if (items.isEmpty) {
        _error = 'No item rows found. The sheet needs a header row with a Description column.';
        return;
      }
      for (final item in items) {
        final match = exactBoqItem(item, _boq);
        item['boq_id'] = match == null ? null : match['boq_id'] ?? match['id'];
        item['inventory_id'] = match?['inventory_id'];
        _rows.add(item);
      }
      _dirty = true;
    } catch (e) {
      _error = e is FormatException ? e.message : 'Unable to read this Excel file.';
    }
  }

  Future<void> _importSheet() async {
    final files = await pickAnyFiles(multiple: false, extensions: const ['xlsx', 'csv']);
    if (files.isEmpty || !mounted) return;
    setState(() {
      _error = null;
      _readSheet(files.first);
    });
  }

  Future<void> _exportSheet() async {
    final bytes = itemsToXlsx([
      for (final r in _rows) {...r, 'total_quantity': qtyText(rowTotal(r, _multiplier))},
    ], sheetName: '$_noun Items');
    final path = await FileService.saveFileAs(
      filename: '${_noun.toLowerCase()}-${pickOr([_form['id']], 'items')}.xlsx',
      bytes: bytes,
    );
    if (mounted && path != null) paritySnack(context, 'Excel file saved.');
  }

  Future<void> _addFiles() async {
    final picked = await FileService.pickMultipleFilesWithSource(context: context);
    if (picked.isEmpty || !mounted) return;
    String? failed;
    await runWithProgress(context, 'Uploading...', () async {
      for (final file in picked) {
        final res = await ApiClient.sendForm('POST', '/api/sample/upload', const {}, files: {
          'file': [file],
        });
        final paths = uploadedPaths(res['data']);
        if (res['success'] == true && paths.isNotEmpty) {
          _files.add(paths.first);
          _dirty = true;
        } else {
          failed ??= apiError(res, 'Failed to upload ${fileNameOf(file.path)}.');
        }
      }
    });
    if (!mounted) return;
    setState(() {});
    if (failed != null) paritySnack(context, failed!, error: true);
  }

  Map<String, dynamic> _payload() => {
        _idKey: _form['id']!.trim(),
        'project_id': int.tryParse(_projectId) ?? 0,
        if (!_isSample) 'sample_id': _sampleId,
        'flats': _form['flat']!.trim(),
        'building_name': _form['building']!.trim(),
        'site_name': _form['site']!.trim(),
        'location': {
          'floor': _form['floor']!.trim(),
          'flat_no': _form['flat']!.trim(),
          'block': _form['block']!.trim(),
          'wing': _form['wing']!.trim(),
          'coordinates': _form['coordinates']!.trim(),
        },
        'work_done': _form['work']!.trim(),
        'item_description': [
          for (var i = 0; i < _rows.length; i++)
            {
              ...toSavedRow(_rows[i], i, _multiplier),
              if (!_isSample)
                'flats': [
                  for (final f in asList(_rows[i]['flats']).whereType<Map>())
                    {
                      'flat_no': pickFirst([f['flat_no']]),
                      'C+K': toNum(f['C+K']),
                      'M': toNum(f['M']),
                      'Total': toNum(f['C+K']) + toNum(f['M']),
                    },
                ],
            },
        ],
        if (_isSample) ...{
          'sample_file': _files,
          'add_fields': _addFields,
          ...context.auditFields,
          'project_name': context.projectNameText,
        },
      };

  Future<void> _save() async {
    if (_form['id']!.trim().isEmpty ||
        _form['flat']!.trim().isEmpty ||
        _form['floor']!.trim().isEmpty ||
        _rows.isEmpty) {
      setState(() => _error = '$_noun ID, flat, floor, and at least one item are required.');
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final base = _isSample ? '/api/sample' : '/api/installation';
    final res = await ApiClient.sendJson(
      _isEdit ? 'PUT' : 'POST',
      _isEdit ? '$base/${Uri.encodeComponent(widget.id!)}' : (_isSample ? '$base/create-sample' : base),
      body: _payload(),
    );
    if (!mounted) return;
    if (res['success'] == true) {
      _dirty = false;
      paritySnack(context, '$_noun ${_isEdit ? 'updated' : 'created'}.');
      Navigator.of(context).pop(true);
      return;
    }
    final message = apiError(res, 'Unable to save ${_noun.toLowerCase()}.');
    setState(() {
      _saving = false;
      _error = message.toLowerCase().contains('duplicate key')
          ? 'The ${_noun.toLowerCase()} is already created.'
          : message;
    });
  }

  Future<void> _leave() async {
    if (_dirty) {
      final ok = await confirmParity(context,
          title: 'Discard changes?', message: 'Your changes have not been saved.', confirmText: 'Discard', destructive: true);
      if (!ok || !mounted) return;
    }
    _dirty = false;
    Navigator.of(context).pop();
  }

  void _changed() => setState(() => _dirty = true);

  Widget _field(String key, String label, {bool number = false, String? hint, bool readOnly = false}) => ParityField(
        key: ValueKey('$key$_seed'),
        label: label,
        value: _form[key]!,
        number: number,
        hint: hint,
        readOnly: readOnly,
        onChanged: (v) {
          _form[key] = v;
          _changed();
        },
      );

  @override
  Widget build(BuildContext context) {
    final total = _rows.fold<num>(0, (s, r) => s + rowTotal(r, _multiplier));
    return PopScope(
      canPop: !_dirty,
      onPopInvokedWithResult: (popped, _) {
        if (!popped) _leave();
      },
      child: ProtectedRoute(
        title: '${_isEdit ? 'Edit' : 'Create'} $_noun',
        route: _isSample ? '/samples' : '/installations',
        headerLeadingIcon: LucideIcons.arrowLeft,
        onHeaderLeadingPressed: _leave,
        child: _loading
            ? ParityLoading(label: 'Loading ${_noun.toLowerCase()} details...')
            : ListView(
                children: [
                  ParityHeader(
                    title: '${_isEdit ? 'Edit' : 'Create'} $_noun',
                    description:
                        '${_isEdit ? 'Update' : 'Fill'} the ${_noun.toLowerCase()} details and save them to the system.',
                    actions: [
                      OutlinedButton(onPressed: _leave, child: const Text('Cancel')),
                      FilledButton.icon(
                        onPressed: _saving ? null : _save,
                        icon: const Icon(LucideIcons.save, size: 16),
                        label: Text(_saving ? 'Saving...' : (_isEdit ? 'Update' : 'Save')),
                      ),
                    ],
                  ),
                  if (_error != null) ParityMessage(message: _error!, error: true),
                  _details(),
                  if (_flatWise && !_isEdit) _flatSelection(),
                  _items(total),
                  if (_isSample) _documents(),
                  _preview(total),
                  const SizedBox(height: 12),
                  FilledButton.icon(
                    onPressed: _saving ? null : _save,
                    icon: const Icon(LucideIcons.save, size: 16),
                    label: Text(_saving ? 'Saving...' : '${_isEdit ? 'Update' : 'Save'} $_noun'),
                  ),
                  const SizedBox(height: 24),
                ],
              ),
      ),
    );
  }

  Widget _details() => ParityCard(
        child: Column(children: [
          if (_usesSample)
            ParityDropdown(
              label: 'Sample',
              value: _sampleId.isEmpty ? null : _sampleId,
              hint: _samples.isEmpty ? 'No samples in this project' : 'Select a sample',
              options: [
                for (var i = 0; i < _samples.length; i++)
                  ParityOption(
                    pickOr([_samples[i]['sample_id'], _samples[i]['id'], _samples[i]['uuid']], 'sample-${i + 1}'),
                    pickOr([_samples[i]['sample_id'], _samples[i]['sample_name'], _samples[i]['name'], _samples[i]['id']]),
                  ),
              ],
              onChanged: _chooseSample,
            ),
          ParityFormRow(children: [
            _field('id', '$_noun ID *', hint: 'e.g. ${_noun.toUpperCase()}-001'),
            _field('building', 'Building Name'),
            _field('site', 'Site Name'),
            _field('work', 'Work Done'),
            _field('floor', 'Floor/Shaft *', number: _isSample),
            _field('flat', 'Flat/Zone *', number: _isSample, hint: 'Flat count'),
            _field('block', 'Block'),
            _field('wing', 'Wing'),
            _field('coordinates', 'Coordinates'),
          ]),
        ]),
      );

  Widget _items(num total) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ParitySectionTitle('Items (${_rows.length})'),
          Text(
            'Total quantity = quantity x floors x flats, unless you enter a direct total.',
            style: TextStyle(fontSize: 12, color: context.mutedFg),
          ),
          const SizedBox(height: 10),
          Wrap(spacing: 8, runSpacing: 8, children: [
            OutlinedButton.icon(
              onPressed: _boq.isEmpty
                  ? null
                  : () => showBoqPicker(context, items: _boq, onAdd: (item, qty) {
                        _rows.add(boqToLineItem(item, qty));
                        _changed();
                      }),
              icon: const Icon(LucideIcons.layers, size: 16),
              label: const Text('View Items in BOQ'),
            ),
            OutlinedButton.icon(
              onPressed: () {
                _rows.add({'quantity': ''});
                _changed();
              },
              icon: const Icon(LucideIcons.plus, size: 16),
              label: const Text('Add Item'),
            ),
            if (!_isSample)
              OutlinedButton.icon(
                onPressed: _importSheet,
                icon: const Icon(LucideIcons.upload, size: 16),
                label: const Text('Import Excel'),
              ),
            if (_rows.isNotEmpty)
              OutlinedButton.icon(
                onPressed: _exportSheet,
                icon: const Icon(LucideIcons.download, size: 16),
                label: const Text('Download Excel'),
              ),
            if (_rows.isNotEmpty)
              TextButton(
                onPressed: () async {
                  final ok = await confirmParity(context,
                      title: 'Clear table', message: 'Remove all ${_rows.length} items?', confirmText: 'Clear', destructive: true);
                  if (!ok) return;
                  _rows.clear();
                  _changed();
                },
                child: const Text('Clear Table'),
              ),
          ]),
          const SizedBox(height: 10),
          if (_boqError != null) ParityMessage(message: _boqError!, error: true),
          LineItemsEditor(
            rows: _rows,
            onChanged: _changed,
            titleOf: (r) => pickFirst([r['description'], r['item_no']]),
            summaryOf: (r) => [
              if (pickFirst([r['item_no']]).isNotEmpty) 'Item ${r['item_no']}',
              'Qty ${pickOr([r['quantity']], '0')} ${pickFirst([r['unit']])}'.trim(),
              'Total ${qtyText(rowTotal(r, _multiplier))}',
            ].join(' · '),
            extraActions: (row) => [
              if (_boq.isNotEmpty) ParityMenuAction('Replace with BOQ item', LucideIcons.repeat, () => _replace(row)),
            ],
            footer: _flatFooter,
            fields: const [
              LineField('description', 'Description', maxLines: 3),
              LineField('item_no', 'Item No'),
              LineField('item_code', 'Item Code'),
              LineField('brand_name', 'Brand Name'),
              LineField('specification', 'Specification'),
              LineField('unit', 'Unit'),
              LineField('quantity', 'Quantity', number: true),
              LineField('value', 'Value', number: true),
              LineField('total_quantity', 'Direct Total Qty', number: true),
            ],
          ),
        ],
      );

  Future<void> _replace(LineItem row) async {
    final item = await pickBoqItem(context, items: _boq, like: row, title: 'Replace with BOQ item');
    if (item == null || !mounted) return;
    // The row keeps its own quantities; the item details come from the BOQ.
    final next = boqToLineItem(item, 0)
      ..remove('quantity')
      ..remove('brand_name');
    row.addAll(next);
    _changed();
  }

  // ---- Rustomjee: quantities per flat ----

  num _flatSum(LineItem row) =>
      asList(row['flats']).whereType<Map>().fold<num>(0, (s, f) => s + toNum(f['C+K']) + toNum(f['M']));

  Widget? _flatFooter(LineItem row) {
    final flats = asList(row['flats']).whereType<Map>().toList();
    if (flats.isEmpty) return null;
    return Align(
      alignment: Alignment.centerLeft,
      child: Wrap(spacing: 6, runSpacing: 6, children: [
        for (final f in flats)
          ParityPill('Flat ${pickOr([f['flat_no']])}: C+K ${qtyText(toNum(f['C+K']))}, M ${qtyText(toNum(f['M']))}'),
        TextButton(onPressed: () => _editFlats(row), child: const Text('Edit flats')),
      ]),
    );
  }

  Widget _flatSelection() => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ParitySectionTitle('Sample items (${_flatChoices.length})'),
          Text('Enter the quantity used in each flat, then use the selected items.',
              style: TextStyle(fontSize: 12, color: context.mutedFg)),
          const SizedBox(height: 8),
          if (_flatChoices.isEmpty) const ParityMessage(message: 'Select a sample to see its items.'),
          for (final item in _flatChoices)
            ParityCard(
              onTap: () => _editFlats(item),
              child: Row(children: [
                Expanded(
                  child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Text(pickOr([item['description'], item['item_no']]),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: context.fg)),
                    const SizedBox(height: 4),
                    Text('Used ${qtyText(_flatSum(item))} of ${qtyText(_available(item))} ${pickFirst([item['unit']])}',
                        style: TextStyle(fontSize: 12, color: context.mutedFg)),
                  ]),
                ),
                const Icon(LucideIcons.chevronRight, size: 18),
              ]),
            ),
          if (_flatChoices.isNotEmpty)
            Align(
              alignment: Alignment.centerRight,
              child: FilledButton(
                onPressed: !_flatChoices.any((i) => _flatSum(i) > 0)
                    ? null
                    : () {
                        _rows
                          ..clear()
                          ..addAll([
                            for (final i in _flatChoices.where((i) => _flatSum(i) > 0))
                              {
                                ...i,
                                'flats': asList(i['flats']).map((f) => Map<String, dynamic>.from(f as Map)).toList(),
                                'quantity': qtyText(_flatSum(i)),
                                'total_quantity': qtyText(_flatSum(i)),
                              },
                          ]);
                        _changed();
                      },
                child: const Text('Use Selected Items'),
              ),
            ),
        ],
      );

  num _available(LineItem item) {
    final total = toNum(item['total_quantity']);
    return total > 0 ? total : toNum(item['quantity']);
  }

  Future<void> _editFlats(LineItem row) async {
    final flats = asList(row['flats']).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
    if (flats.isEmpty) flats.add({});
    // Only choosing from a sample is capped by the sample's quantity.
    final limit = _flatChoices.any((i) => identical(i, row)) ? _available(row) : null;
    final saved = await showParitySheet<bool>(
      context,
      title: 'Quantity per flat',
      builder: (ctx) => StatefulBuilder(builder: (ctx, setSheet) {
        final used = flats.fold<num>(0, (s, f) => s + toNum(f['C+K']) + toNum(f['M']));
        final over = limit != null && used > limit;
        return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
          Text(pickOr([row['description']]), style: TextStyle(color: ctx.fg)),
          const SizedBox(height: 10),
          for (final f in flats)
            Padding(
              key: ObjectKey(f),
              padding: const EdgeInsets.only(bottom: 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  ParityFormRow(
                    minWidth: 96,
                    children: [
                      for (final (key, label) in const [('flat_no', 'Flat No'), ('C+K', 'C+K'), ('M', 'M')])
                        ParityField(
                          label: label,
                          value: pickFirst([f[key]]),
                          number: key != 'flat_no',
                          onChanged: (v) => setSheet(() => f[key] = v),
                        ),
                    ],
                  ),
                  Align(
                    alignment: Alignment.centerRight,
                    child: TextButton.icon(
                      onPressed: () => setSheet(() => flats.removeWhere((e) => identical(e, f))),
                      icon: const Icon(LucideIcons.trash2, size: 15, color: dangerColor),
                      label: const Text('Remove flat', style: TextStyle(color: dangerColor)),
                    ),
                  ),
                ],
              ),
            ),
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              onPressed: () => setSheet(() => flats.add({})),
              icon: const Icon(LucideIcons.plus, size: 16),
              label: const Text('Add Flat'),
            ),
          ),
          Text('Total ${qtyText(used)}${limit == null ? '' : ' of ${qtyText(limit)} available'}',
              style: TextStyle(fontWeight: FontWeight.w600, color: over ? dangerColor : ctx.fg)),
          const SizedBox(height: 12),
          FilledButton(onPressed: over ? null : () => Navigator.of(ctx).pop(true), child: const Text('Done')),
        ]);
      }),
    );
    if (saved != true || !mounted) return;
    row['flats'] = flats.where((f) => toNum(f['C+K']) + toNum(f['M']) > 0 || pickFirst([f['flat_no']]).isNotEmpty).toList();
    if (limit == null) {
      row['quantity'] = qtyText(_flatSum(row));
      row['total_quantity'] = qtyText(_flatSum(row));
    }
    _changed();
  }

  // ---- Documents and preview ----

  Widget _documents() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        ParitySectionTitle(
          'Other documents/diagrams (${_files.length})',
          trailing: TextButton.icon(
            onPressed: _addFiles,
            icon: const Icon(LucideIcons.upload, size: 16),
            label: const Text('Select Files'),
          ),
        ),
        for (final path in _files)
          ParityCard(
            padding: const EdgeInsets.only(left: 14),
            child: Row(children: [
              const Icon(LucideIcons.paperclip, size: 16),
              const SizedBox(width: 8),
              Expanded(child: Text(fileNameOf(path), overflow: TextOverflow.ellipsis)),
              IconButton(
                tooltip: 'Remove',
                icon: const Icon(LucideIcons.trash2, size: 16, color: dangerColor),
                onPressed: () {
                  _files.remove(path);
                  _changed();
                },
              ),
            ]),
          ),
      ]);

  Widget _preview(num total) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        const ParitySectionTitle('Calculated Preview'),
        ParityStatGrid(children: [
          ParityStat(label: 'Floors', value: pickOr([_form['floor']])),
          ParityStat(label: 'Flats', value: pickOr([_form['flat']])),
          ParityStat(label: 'Multiplier', value: _multiplier > 0 ? qtyText(_multiplier) : '-'),
          ParityStat(label: 'Total Quantity', value: qtyText(total)),
        ]),
        ParityTable(
          rows: _rows,
          emptyText: 'No rows to preview',
          columns: [
            ParityColumn('Item No', (r) => pickOr([r['item_no']])),
            ParityColumn('Description', (r) => pickOr([r['description']])),
            ParityColumn('Item Code', (r) => pickOr([r['item_code']])),
            ParityColumn('Brand Name', (r) => pickOr([r['brand_name']])),
            ParityColumn('Specification', (r) => pickOr([r['specification']])),
            ParityColumn('Unit', (r) => pickOr([r['unit']])),
            ParityColumn('Quantity', (r) => pickOr([r['quantity']], '0'), numeric: true),
            ParityColumn('Total Quantity', (r) => qtyText(rowTotal(r, _multiplier)), numeric: true),
          ],
        ),
      ]);
}

/// Stored file paths of a sample (`sample_files`, `sample_file` or `documents`).
List<String> sampleFilesOf(Map<String, dynamic> r) {
  for (final key in const ['sample_files', 'sample_file', 'documents']) {
    final v = r[key];
    if (v is String && v.trim().isNotEmpty) return [v.trim()];
    if (v is List) {
      return [
        for (final e in v)
          if (e is String && e.trim().isNotEmpty)
            e.trim()
          else if (e is Map && pickFirst([e['file_url'], e['url'], e['path']]).isNotEmpty)
            pickFirst([e['file_url'], e['url'], e['path']]),
      ];
    }
  }
  return [];
}
