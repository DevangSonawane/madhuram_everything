// Create / edit / duplicate an MIR, ported from the web app's CreateMIR.jsx.
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/line_items.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../services/api_client.dart';
import '../services/file_service.dart';
import '../services/pdf/inspection_sheets.dart' show mirDisciplines;
import '../utils/dc_quantity.dart';
import '../utils/mir_payload.dart';

export '../utils/mir_payload.dart' show mirChallanNo;

const mirFormats = {'lodha': 'Lodha', 'hiranandani': 'Hiranandani', 'rustomjee': 'Rustomjee'};

Future<String?> pickMirFormat(BuildContext context) => showParitySheet<String>(
      context,
      title: 'Select MIR Format',
      builder: (sheet) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        for (final f in mirFormats.entries)
          ParityCard(
            onTap: () => Navigator.of(sheet).pop(f.key),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(f.value, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: sheet.fg)),
              Text('${f.value} MIR format', style: TextStyle(color: sheet.mutedFg)),
            ]),
          ),
      ]),
    );

class MirFormPage extends StatefulWidget {
  final String format;
  final String? id;
  final bool duplicate;
  final String challanId;
  final String challanNo;
  const MirFormPage({
    super.key,
    this.format = 'lodha',
    this.id,
    this.duplicate = false,
    this.challanId = '',
    this.challanNo = '',
  });

  @override
  State<MirFormPage> createState() => _MirFormPageState();
}

class _MirFormPageState extends State<MirFormPage> {
  bool get _isEdit => widget.id != null && !widget.duplicate;
  late String _format = widget.format;
  final Map<String, String> _f = {'inspection_date': todayKey(), 'client_submission_date': todayKey()};
  final Set<String> _disciplines = {};
  List<Map<String, dynamic>> _docs = [];
  List<LineItem> _items = [];
  Map<String, String> _pos = {};
  Map<String, String> _challans = {};
  String _challanId = '';
  String? _error;
  bool _loading = true;
  bool _busy = false;
  bool _saving = false;
  bool _dirty = false;
  int _seed = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final project = context.projectIdText;
    _f.addAll({'project_name': context.projectNameText, 'client_name': mirFormats[_format] ?? 'Lodha'});
    final [pos, dcs, mirs] = await Future.wait([
      ApiClient.getJson('/api/po/project/$project'),
      ApiClient.getJson('/api/dc/project/$project'),
      ApiClient.getJson('/api/mir/project/$project'),
    ]);
    for (final r in [pos, dcs]) {
      if (r['success'] != true && r['status'] != 404) _error ??= apiError(r, 'Unable to load MIR dropdown options.');
    }
    String poId(Map<String, dynamic> p) => pickFirst([p['id'], p['po_id'], p['purchase_order_id']]);
    final allPos = extractList(pos['data'], ['purchase_orders', 'pos', 'po']);
    final notForMir = {for (final p in allPos) if (p['used_for_mir'] == false) poId(p)};
    _pos = {
      for (final p in allPos)
        if (p['used_for_mir'] != false) poId(p): pickOr([p['po_no'], p['po_number'], p['order_no']], 'PO-${poId(p)}'),
    };
    final used = {
      for (final m in extractList(mirs['data'], ['mirs', 'mir']))
        if (mirId(m) != widget.id) mirChallanNo(m),
    };
    final open = extractList(dcs['data'], ['delivery_challans', 'dcs', 'dc'])
        .where((c) => !notForMir.contains(dcPoId(c)) && (!used.contains(dcNumber(c)) || dcId(c) == widget.challanId));
    _challans = {for (final c in open) dcId(c): pickOr([dcNumber(c)], 'DC-${dcId(c)}')};

    if (widget.id != null) {
      await _loadMir();
    } else {
      final preset = widget.challanId.isNotEmpty
          ? widget.challanId
          : _challans.entries.where((e) => e.value == widget.challanNo).map((e) => e.key).firstOrNull ?? '';
      if (preset.isNotEmpty) await _loadChallan(preset);
    }
    if (mounted) setState(() => _loading = false);
  }

  Future<void> _loadMir() async {
    final res = await ApiClient.getJson('/api/mir/${Uri.encodeComponent(widget.id!)}');
    if (res['success'] != true) {
      _error = apiError(res, 'Unable to load MIR details.');
      return;
    }
    final s = extractRecord(res['data'], ['mir']);
    _format = mirFormat(s);
    String day(List<dynamic> v) => pickFirst(v).isEmpty ? todayKey() : dayText(pickFirst(v));
    _f.addAll(mirFormValues(s));
    for (final k in ['project_name', 'project_code', 'client_name', 'pmc', 'contractor', 'vendor_code', 'po_id', 'sample_id']) {
      final v = pickFirst([s[k]]);
      if (v.isNotEmpty) _f[k] = v;
    }
    _f['material_code'] = pickFirst([s['material_code'], s['material_to_inspect']]);
    _f['mir_reference_no'] = widget.duplicate ? '${pickOr([mirNumber(s)], 'MIR-${widget.id}')} (copy)' : mirNumber(s);
    _f['inspection_date'] = day([s['inspection_date_time'], s['inspection_date']]);
    _f['client_submission_date'] = day([s['client_submission_date']]);
    _f['challan_no'] = mirChallanNo(s);
    _challanId = pickFirst([
      s['challan_id'],
      s['dc_id'],
      s['delivery_challan_id'],
      _challans.entries.where((e) => e.value == _f['challan_no']).map((e) => e.key).firstOrNull,
    ]);
    if (_challanId.isEmpty && _f['challan_no']!.isNotEmpty) _challanId = 'saved';
    if (_challanId.isNotEmpty) _challans.putIfAbsent(_challanId, () => pickOr([_f['challan_no']], 'DC-$_challanId'));
    final po = _f['po_id'] ?? '';
    if (po.isNotEmpty) _pos.putIfAbsent(po, () => pickOr([s['purchase_order_no'], s['po_no'], s['order_no']], 'PO-$po'));
    _disciplines.addAll(asList(asMap(s['request_submission'])['discipline']).map((e) => '$e'));
    _docs = [
      for (final d in asList(s['refrence_docs_attached'] ?? s['reference_docs_attached']))
        d is Map ? asMap(d) : {'file_name': fileNameOf('$d'), 'file_url': '$d'},
    ];
    _items = [for (final (n, i) in extractList(s['items'] ?? s['mir_items']).indexed) mirFormItem(i, n)];
  }

  Future<void> _loadPo(String id) async {
    _f['po_id'] = id;
    _f['sample_id'] = '';
    if (id.isEmpty) return;
    final res = await ApiClient.getJson('/api/po/${Uri.encodeComponent(id)}');
    if (res['success'] == true) {
      final p = extractRecord(res['data'], ['purchase_order', 'po']);
      _f['sample_id'] = pickFirst([p['sample_id'], asMap(p['sample'])['sample_id'], asMap(p['sample'])['id']]);
    } else {
      _error = apiError(res, 'Unable to load purchase order details.');
    }
  }

  Future<void> _loadChallan(String id) async {
    _challanId = id;
    _f['challan_no'] = _challans[id] ?? '';
    _items = [];
    if (id.isEmpty) return;
    final res = await ApiClient.getJson('/api/dc/${Uri.encodeComponent(id)}');
    if (res['success'] != true) {
      _error = apiError(res, 'Unable to load challan detail.');
      return;
    }
    final d = extractRecord(res['data'], ['delivery_challan', 'dc']);
    _challans.putIfAbsent(id, () => pickOr([dcNumber(d)], 'DC-$id'));
    _f['challan_no'] = _challans[id]!;
    _items = [for (final (n, i) in dcItemsOf(d).indexed) mirFormItem({...i, 'srno': n + 1}, n)];
    if (dcPoId(d).isNotEmpty) {
      _pos.putIfAbsent(dcPoId(d), () => pickOr([dcPoNumber(d)], 'PO-${dcPoId(d)}'));
      await _loadPo(dcPoId(d));
    }
  }

  Future<void> _run(Future<void> Function() task) async {
    setState(() {
      _busy = true;
      _error = null;
      _dirty = true;
    });
    await task();
    if (mounted) {
      setState(() {
        _busy = false;
        _seed++;
      });
    }
  }

  Future<void> _addFiles() async {
    final files = await FileService.pickMultipleFilesWithSource(context: context);
    if (files.isEmpty || !mounted) return;
    await _run(() async {
      for (final f in files) {
        final res = await ApiClient.uploadMirReference(f);
        final path = uploadedPaths(res['data']).firstOrNull;
        if (res['success'] == true && path != null) {
          _docs.add({'file_name': fileNameOf(f.path), 'file_url': path});
        } else {
          _error = apiError(res, 'Could not upload ${fileNameOf(f.path)}.');
        }
      }
    });
  }

  Future<void> _save() async {
    String? problem;
    if (_format == 'rustomjee') problem = 'Rustomjee MIRs cannot be saved yet: the server does not support this format.';
    if (pickFirst([_f['mir_reference_no']]).isEmpty) problem ??= 'MIR Reference No is required.';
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
      '/api/mir/$_format${_isEdit ? '/${Uri.encodeComponent(widget.id!)}' : ''}',
      body: {
        ...mirBody(
          _format,
          _f,
          items: _items,
          disciplines: [for (final d in mirDisciplines) if (_disciplines.contains(d)) d],
          documents: _docs,
          projectId: context.projectIdText,
          poLabel: _pos[_f['po_id']] ?? '',
        ),
        ...context.auditFields,
      },
    );
    if (!mounted) return;
    if (res['success'] == true) {
      paritySnack(context, 'MIR ${_isEdit ? 'updated' : 'created'}.');
      Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _saving = false;
      _error = apiError(res, 'Unable to save MIR.');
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

  void _set(String key, String value) {
    _f[key] = value;
    _dirty = true;
  }

  Widget _field(MirField f) => switch (f.kind) {
        MirKind.date => ParityDateField(
            label: f.label, value: _f[f.key] ?? '', onChanged: (v) => setState(() => _set(f.key, v))),
        MirKind.yesNo => ParityDropdown(
            label: f.label,
            value: _f[f.key] ?? '',
            options: const [ParityOption('', 'Not set'), ParityOption('yes', 'Yes'), ParityOption('no', 'No')],
            onChanged: (v) => setState(() => _set(f.key, v ?? ''))),
        _ => ParityField(
            key: ValueKey('${f.key}-$_seed'),
            label: f.label,
            value: _f[f.key] ?? '',
            maxLines: f.kind == MirKind.long ? 3 : 1,
            onChanged: (v) => _set(f.key, v)),
      };

  Widget _text(String key, String label, {bool readOnly = false}) => ParityField(
        key: ValueKey('$key-$_seed'),
        label: label,
        value: _f[key] ?? '',
        readOnly: readOnly,
        onChanged: (v) => _set(key, v),
      );

  Widget _section(List<MirField> fields) => Column(children: [
        ParityFormRow(children: [for (final f in fields.where((f) => f.kind != MirKind.long)) _field(f)]),
        for (final f in fields.where((f) => f.kind == MirKind.long)) _field(f),
      ]);

  List<ParityOption> _options(Map<String, String> m) =>
      [const ParityOption('', 'None'), for (final e in m.entries) if (e.key.isNotEmpty) ParityOption(e.key, e.value)];

  @override
  Widget build(BuildContext context) {
    final title = '${_isEdit ? 'Edit' : widget.duplicate ? 'Duplicate' : 'Create'} MIR';
    final sections = mirSections.entries.toList();
    final results = {'', ...mirResultOptions, _f['inspection_result'] ?? ''};
    return PopScope(
      canPop: !_dirty,
      onPopInvokedWithResult: (popped, _) {
        if (!popped) _leave();
      },
      child: ProtectedRoute(
        title: title,
        route: '/mir',
        headerLeadingIcon: LucideIcons.arrowLeft,
        onHeaderLeadingPressed: _leave,
        child: _loading
            ? const ParityLoading(label: 'Loading MIR...')
            : ListView(children: [
                ParityHeader(
                  title: title,
                  description: 'Format: ${mirFormats[_format]}',
                ),
                if (_error != null) ParityMessage(message: _error!, error: true),
                ParityDropdown(
                  label: 'Challan No',
                  hint: 'Challans that already have an MIR are hidden',
                  value: _challanId,
                  enabled: !_busy,
                  options: _options(_challans),
                  onChanged: (v) => v == _challanId ? null : _run(() => _loadChallan(v ?? '')),
                ),
                ParityDropdown(
                  label: 'PO ID',
                  value: _pos.containsKey(_f['po_id']) ? _f['po_id'] : '',
                  enabled: !_busy,
                  options: _options(_pos),
                  onChanged: (v) => _run(() => _loadPo(v ?? '')),
                ),
                ParityFormRow(children: [
                  _text('sample_id', 'Sample ID', readOnly: true),
                  _text('mir_reference_no', 'MIR Reference No *'),
                  _text('project_name', 'Project Name'),
                  _text('project_code', 'Project Code'),
                  _text('client_name', 'Client Name', readOnly: true),
                  _text('pmc', 'PMC'),
                  _text('contractor', 'Contractor'),
                  _text('vendor_code', 'Vendor Code'),
                  _text('material_code', 'Material Code'),
                  _field((key: 'inspection_date', label: 'Inspection Date', kind: MirKind.date)),
                  _field((key: 'client_submission_date', label: 'Client Submission Date', kind: MirKind.date)),
                ]),
                const ParitySectionTitle('Request Submission'),
                _text('mir_submitted_to', 'MIR Submitted To'),
                Wrap(spacing: 8, runSpacing: 4, children: [
                  for (final d in mirDisciplines)
                    FilterChip(
                      label: Text(d),
                      selected: _disciplines.contains(d),
                      onSelected: (v) => setState(() {
                        v ? _disciplines.add(d) : _disciplines.remove(d);
                        _dirty = true;
                      }),
                    ),
                ]),
                for (final s in sections.take(2)) ...[ParitySectionTitle(s.key), _section(s.value)],
                const ParitySectionTitle('Inspection Result'),
                ParityDropdown(
                  label: 'Result',
                  value: _f['inspection_result'] ?? '',
                  options: [for (final r in results) ParityOption(r, r.isEmpty ? 'Not set' : r)],
                  onChanged: (v) => setState(() => _set('inspection_result', v ?? '')),
                ),
                ParityDropdown(
                  label: 'Distribution',
                  value: _f['distribution'] ?? '',
                  options: const [
                    ParityOption('', 'Not set'),
                    ParityOption('lodha', 'Lodha'),
                    ParityOption('contractor', 'Contractor'),
                  ],
                  onChanged: (v) => setState(() => _set('distribution', v ?? '')),
                ),
                _section(sections.last.value),
                ParitySectionTitle('Items (${_items.where((i) => i['print'] != false).length} of ${_items.length} printed)'),
                if (_busy)
                  const ParityLoading(label: 'Loading...')
                else
                  LineItemsEditor(
                    rows: _items,
                    canRemove: false,
                    emptyText: 'No challan items selected.',
                    onChanged: () => setState(() => _dirty = true),
                    titleOf: (i) => pickOr([i['description'], i['name']]),
                    summaryOf: (i) => 'Item ${pickOr([i['item_no'], i['item_code']])} · Qty ${i['qty']} ${i['uom']}',
                    footer: (i) => Row(children: [
                      Checkbox(
                        value: i['print'] != false,
                        onChanged: (v) => setState(() {
                          i['print'] = v ?? true;
                          _dirty = true;
                        }),
                      ),
                      const Text('Print in the MIR'),
                    ]),
                    fields: const [
                      LineField('description', 'Product', maxLines: 3),
                      LineField('item_code', 'Item Code'),
                      LineField('name', 'Name'),
                      LineField('specification', 'Specification'),
                      LineField('brand_name', 'Brand Name'),
                      LineField('uom', 'UOM'),
                    ],
                  ),
                ParitySectionTitle(
                  'Reference Files (${_docs.length})',
                  trailing: TextButton.icon(
                    onPressed: _busy ? null : _addFiles,
                    icon: const Icon(LucideIcons.upload, size: 16),
                    label: const Text('Add files'),
                  ),
                ),
                for (final d in _docs)
                  ParityCard(
                    padding: const EdgeInsets.fromLTRB(14, 4, 4, 4),
                    onTap: pickFirst([d['file_url']]).isEmpty
                        ? null
                        : () => launchUrl(Uri.parse(resolveFileUrl('${d['file_url']}')), mode: LaunchMode.externalApplication),
                    child: Row(children: [
                      const Icon(LucideIcons.paperclip, size: 16),
                      const SizedBox(width: 8),
                      Expanded(child: Text(pickOr([d['file_name'], d['file_url']]), overflow: TextOverflow.ellipsis)),
                      IconButton(
                        tooltip: 'Remove',
                        icon: const Icon(LucideIcons.x, size: 16),
                        onPressed: () => setState(() {
                          _docs.remove(d);
                          _dirty = true;
                        }),
                      ),
                    ]),
                  ),
                const SizedBox(height: 14),
                FilledButton.icon(
                  onPressed: _saving || _busy ? null : _save,
                  icon: const Icon(LucideIcons.save, size: 16),
                  label: Text(_saving ? 'Saving...' : _isEdit ? 'Update MIR' : 'Save MIR'),
                ),
                const SizedBox(height: 24),
              ]),
      ),
    );
  }
}
