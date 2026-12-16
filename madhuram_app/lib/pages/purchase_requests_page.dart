// Purchase request list, details and email, ported from the web app's
// PurchaseRequests.jsx.
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../components/parity/record_history_panel.dart';
import '../services/api_client.dart';
import '../services/excel_service.dart';
import '../services/file_service.dart';
import '../services/pdf/material_sheets.dart';
import '../utils/access_control.dart';
import '../utils/app_navigation.dart';
import '../utils/boq_usage.dart';
import '../utils/pr_quantity.dart';
import '../utils/riverpod_context.dart';
import 'purchase_request_form_page.dart';

String _prId(Map<String, dynamic> r) => pickFirst([r['id'], r['pr_id'], r['uuid']]);
String _prNumber(Map<String, dynamic> r) =>
    pickOr([r['pr_number'], r['prNo'], r['pr_no'], r['id'], r['pr_id']]);
String _urgency(Map<String, dynamic> r) => pickOr([r['urgency'], r['priority']], 'Medium');
String _workOrder(Map<String, dynamic> r) => pickOr([r['workorder_no'], r['work_order'], r['wo_number']]);
dynamic _prDate(Map<String, dynamic> r) => r['date'] ?? r['created_at'] ?? r['createdAt'];

int _itemCount(Map<String, dynamic> r) =>
    r['items'] is List ? (r['items'] as List).length : toNum(r['items'] ?? r['item_count'] ?? r['line_items_count']).toInt();

int _fileCount(Map<String, dynamic> r) {
  final reported = toNum(r['files'] ?? r['file_count'] ?? r['attachments_count']).toInt();
  if (reported > 0) return reported;
  return ['pr_file_path', 'signature_file_path'].where((k) => pickFirst([r[k]]).isNotEmpty).length;
}

/// The request with its items in the order they were entered.
Future<Map<String, dynamic>?> _fetchPr(BuildContext context, String id) async {
  final res = await ApiClient.getJson('/api/pr/${Uri.encodeComponent(id)}');
  if (res['success'] == true) return extractRecord(res['data'], ['pr']);
  if (context.mounted) paritySnack(context, apiError(res, 'Unable to load purchase request details.'), error: true);
  return null;
}

Future<void> _downloadPdf(BuildContext context, Map<String, dynamic> pr) async {
  try {
    await sharePurchaseRequestPdf(pr);
  } catch (_) {
    if (context.mounted) paritySnack(context, 'Unable to create the PDF.', error: true);
  }
}

/// Same layout as the web's prExcel.js (Material Request sheet).
Future<void> _downloadExcel(Map<String, dynamic> pr) async {
  final items = prItemsOf(pr);
  final day = parseDate(_prDate(pr));
  final excel = ExcelService.createWorkbook();
  final sheet = excel['Material Request'];
  excel.delete('Sheet1');
  final rows = <List<String>>[
    ['Material Request', ''],
    [],
    ['Project Name', pickOr([pr['project_name'], pr['project'], pr['project_id']])],
    ['Date', day == null ? '-' : dateKey(day).split('-').reversed.join('.')],
    ['Work Order No.', _workOrder(pr)],
    ['Floor No.', pickOr([pr['floor_no'], pr['floor']])],
    ['Location', pickOr([pr['location']])],
    ['Flat No.', pickOr([pr['flat_no'], pr['flat']])],
    ['Sample ID', pickOr([pr['sample_id']])],
    ['Urgency', pickOr([pr['urgency']])],
    [],
    ['Sr no', 'BOQ No.', 'Description', 'Specification', 'Brand Name', 'Unit', 'Qty'],
    if (items.isEmpty) ['', '', 'No items found.', '', '', '', ''],
    for (var i = 0; i < items.length; i++)
      [
        '${i + 1}',
        pickOr([items[i]['item_no'], items[i]['boq_no'], items[i]['boq_item_no'], items[i]['item_code']]),
        pickOr([items[i]['material_description'], items[i]['description'], items[i]['item_name']]),
        pickOr([items[i]['specification'], items[i]['specifications'], items[i]['spec']]),
        pickOr([items[i]['brand_name'], items[i]['make'], items[i]['brand']]),
        pickOr([items[i]['unit'], items[i]['uom']]),
        pickOr([items[i]['req_qty'], items[i]['quantity'], items[i]['issued_qty']], '0'),
      ],
  ];
  for (var i = 0; i < rows.length; i++) {
    ExcelService.addDataRow(sheet, rows[i], i);
  }
  final name = pickOr([pr['pr_number'], pr['id']], 'pr').replaceAll(RegExp(r'[^\w.-]+'), '-');
  await ExcelService.shareExcel(excel, 'Material-Request-$name');
}

class PurchaseRequestsPageFull extends StatefulWidget {
  const PurchaseRequestsPageFull({super.key});

  @override
  State<PurchaseRequestsPageFull> createState() => _PurchaseRequestsPageFullState();
}

class _PurchaseRequestsPageFullState extends State<PurchaseRequestsPageFull> {
  final _search = TextEditingController();
  final Set<String> _selected = {};
  List<Map<String, dynamic>> _items = [];
  String _urgencyFilter = '';
  String _sampleFilter = '';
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
    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await ApiClient.getJson('/api/pr/project/${context.projectIdText}');
    if (!mounted) return;
    setState(() {
      _loading = false;
      _selected.clear();
      _items = res['success'] == true ? extractList(res['data'], ['prs']) : [];
      if (res['success'] != true && res['status'] != 404) _error = apiError(res, 'Unable to load purchase requests.');
      final t = DateTime.fromMillisecondsSinceEpoch(0);
      _items.sort((a, b) => (parseDate(_prDate(b)) ?? t).compareTo(parseDate(_prDate(a)) ?? t));
    });
  }

  Future<void> _form({String? id, bool duplicate = false}) async {
    final dynamic saved = id == null
        ? await context.appPush('/purchase-requests/create')
        : await Navigator.of(context).push<bool>(MaterialPageRoute(
            builder: (_) => PurchaseRequestFormPage(id: id, duplicate: duplicate),
          ));
    if (saved == true && mounted) _load();
  }

  Future<void> _withDetail(String id, Future<void> Function(Map<String, dynamic>) action) async {
    final pr = await _fetchPr(context, id);
    if (pr != null && mounted) await action(pr);
  }

  Future<void> _delete(List<String> ids) async {
    final deleted = await bulkDeleteRecords(context, ids: ids, path: '/api/pr', label: 'purchase request');
    if (deleted.isNotEmpty && mounted) _load();
  }

  void _view(String id) => Navigator.of(context).push(
        MaterialPageRoute(builder: (_) => PurchaseRequestDetailPage(id: id)),
      );

  void _menu(Map<String, dynamic> r) {
    final user = context.appAuth.user;
    final id = _prId(r);
    showParityMenu(context, _prNumber(r), [
      ParityMenuAction('View', LucideIcons.eye, () => _view(id)),
      if (canEdit(user, 'purchase_request')) ParityMenuAction('Edit', LucideIcons.pencil, () => _form(id: id)),
      if (canCreate(user, 'purchase_request'))
        ParityMenuAction('Duplicate', LucideIcons.copy, () => _form(id: id, duplicate: true)),
      ParityMenuAction('Email', LucideIcons.mail, () => _withDetail(id, (pr) => _showEmailSheet(context, pr))),
      ParityMenuAction('Download PDF', LucideIcons.download, () => _withDetail(id, (pr) => _downloadPdf(context, pr))),
      ParityMenuAction('Download Excel', LucideIcons.fileSpreadsheet, () => _withDetail(id, _downloadExcel)),
      if (canDelete(user, 'purchase_request'))
        ParityMenuAction('Delete', LucideIcons.trash2, () => _delete([id]), destructive: true),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final user = context.appAuth.user;
    final allowDelete = canDelete(user, 'purchase_request');
    final q = _search.text.trim().toLowerCase();
    final samples = {for (final r in _items) pickFirst([r['sample_id'], r['sampleId']])}..remove('');
    final visible = _items
        .where((r) => _urgencyFilter.isEmpty || _urgency(r) == _urgencyFilter)
        .where((r) => _sampleFilter.isEmpty || pickFirst([r['sample_id'], r['sampleId']]) == _sampleFilter)
        .where((r) => _date.isEmpty || dateKey(_prDate(r)) == _date)
        .where((r) =>
            q.isEmpty ||
            [_prNumber(r), _prId(r), r['sample_id'], r['project_name'], _workOrder(r), r['location'], r['mirno']]
                .join(' ')
                .toLowerCase()
                .contains(q))
        .toList();
    return ProtectedRoute(
      title: 'Purchase Requests',
      route: '/purchase-requests',
      child: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            ParityHeader(
              title: 'Purchase Requests',
              description: 'Manage purchase requests for ${context.projectNameText}.',
              actions: [
                IconButton(onPressed: _load, icon: const Icon(LucideIcons.refreshCw, size: 18), tooltip: 'Refresh'),
                if (canCreate(user, 'purchase_request'))
                  FilledButton.icon(
                    onPressed: _form,
                    icon: const Icon(LucideIcons.plus, size: 16),
                    label: const Text('Create PR'),
                  ),
              ],
            ),
            ParityStatGrid(children: [
              ParityStat(label: 'Total PRs', value: '${_items.length}'),
              ParityStat(
                  label: 'High Urgency',
                  value: '${_items.where((r) => _urgency(r) == 'High').length}',
                  color: dangerColor),
              ParityStat(label: 'Total Items', value: '${_items.fold<int>(0, (s, r) => s + _itemCount(r))}'),
            ]),
            ParitySearchField(
              controller: _search,
              hint: 'Search by PR no, sample, WO, location, MIR...',
              onChanged: (_) => setState(() => _limit = 50),
            ),
            ParityFormRow(children: [
              ParityDropdown(
                label: '',
                value: _urgencyFilter,
                options: const [
                  ParityOption('', 'All Urgency'),
                  ParityOption('Low', 'Low'),
                  ParityOption('Medium', 'Medium'),
                  ParityOption('High', 'High'),
                ],
                onChanged: (v) => setState(() => _urgencyFilter = v ?? ''),
              ),
              ParityDropdown(
                label: '',
                value: samples.contains(_sampleFilter) ? _sampleFilter : '',
                options: [
                  const ParityOption('', 'All Samples'),
                  for (final s in samples.toList()..sort()) ParityOption(s, s),
                ],
                onChanged: (v) => setState(() => _sampleFilter = v ?? ''),
              ),
            ]),
            ParityDateField(
              label: '',
              hint: 'Filter by date',
              value: _date,
              onChanged: (v) => setState(() => _date = v),
            ),
            if (_loading)
              const ParityLoading(label: 'Loading purchase requests...')
            else if (_error != null)
              ParityMessage(message: _error!, error: true, onRetry: _load)
            else if (visible.isEmpty)
              ParityMessage(
                message: _items.isEmpty
                    ? "No purchase requests yet. Create a PR to request material against this project's BOQ."
                    : 'No purchase requests match the current filters.',
              )
            else ...[
              if (allowDelete)
                ParitySelectionBar(
                  selected: visible.where((r) => _selected.contains(_prId(r))).length,
                  total: visible.length,
                  onSelectAll: (all) => setState(() {
                    final ids = visible.map(_prId);
                    all ? _selected.addAll(ids) : _selected.removeAll(ids);
                  }),
                  onDelete: () => _delete(visible.map(_prId).where(_selected.contains).toList()),
                ),
              for (final r in visible.take(_limit)) _card(r, allowDelete),
              if (visible.length > _limit)
                Center(
                  child: TextButton(
                    onPressed: () => setState(() => _limit += 50),
                    child: Text('Show more (${visible.length - _limit} left)'),
                  ),
                ),
            ],
            const SizedBox(height: 24),
          ],
        ),
      ),
    );
  }

  Widget _card(Map<String, dynamic> r, bool selectable) {
    final id = _prId(r);
    final muted = TextStyle(fontSize: 12, color: context.mutedFg);
    return ParityCard(
      key: ValueKey(id),
      padding: EdgeInsets.fromLTRB(selectable ? 2 : 14, 10, 2, 12),
      onTap: () => _view(id),
      child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
        if (selectable)
          Checkbox(
            value: _selected.contains(id),
            onChanged: (v) => setState(() => v == true ? _selected.add(id) : _selected.remove(id)),
          ),
        Expanded(
          child: Padding(
            padding: const EdgeInsets.only(top: 4),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Text(_prNumber(r), style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: context.fg)),
              const SizedBox(height: 3),
              Text('Sample ${pickOr([r['sample_id'], r['sampleId']])} · WO ${_workOrder(r)}', style: muted),
              const SizedBox(height: 7),
              Wrap(spacing: 6, runSpacing: 6, children: [
                ParityPill(_urgency(r), color: _urgencyColor(_urgency(r))),
                ParityPill('${_itemCount(r)} item(s)'),
                if (_fileCount(r) > 0) ParityPill('${_fileCount(r)} file(s)'),
              ]),
              const SizedBox(height: 7),
              Text('${formatDate(_prDate(r))} by ${createdByOf(r)}', style: muted),
              if (pickFirst([r['updated_at']]).isNotEmpty)
                Text('Updated ${formatDate(r['updated_at'])} by ${updatedByOf(r)}', style: muted),
            ]),
          ),
        ),
        IconButton(
          tooltip: 'Actions',
          icon: const Icon(LucideIcons.ellipsisVertical, size: 18),
          onPressed: () => _menu(r),
        ),
      ]),
    );
  }
}

Color _urgencyColor(String urgency) => switch (urgency) {
      'High' => dangerColor,
      'Low' => successColor,
      _ => const Color(0xFFD97706),
    };

// ---------------------------------------------------------------------------
// Details
// ---------------------------------------------------------------------------

class PurchaseRequestDetailPage extends StatefulWidget {
  final String id;
  const PurchaseRequestDetailPage({super.key, required this.id});

  @override
  State<PurchaseRequestDetailPage> createState() => _PurchaseRequestDetailPageState();
}

class _PurchaseRequestDetailPageState extends State<PurchaseRequestDetailPage> {
  Map<String, dynamic>? _pr;
  List<Map<String, dynamic>> _pos = [];
  List<Map<String, dynamic>> _dcs = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final pr = await _fetchPr(context, widget.id);
    if (!mounted) return;
    var pos = <Map<String, dynamic>>[];
    var dcs = <Map<String, dynamic>>[];
    if (pr != null) {
      pos = extractList(pr['purchase_orders'] ?? pr['linked_purchase_orders'] ?? pr['pos']);
      dcs = extractList(pr['delivery_challans'] ?? pr['linked_delivery_challans'] ?? pr['dcs']);
      if (pos.isEmpty || dcs.isEmpty) {
        final res = await ApiClient.getBackpathByPr(widget.id, params: const {'page': 1, 'limit': 200});
        if (!mounted) return;
        if (res['success'] == true) {
          if (pos.isEmpty) pos = _extractBackpathRecords(res['data'], 'pos', 'po');
          if (dcs.isEmpty) dcs = _extractBackpathRecords(res['data'], 'dcs', 'dc');
        }
      }
    }
    setState(() {
      _pr = pr;
      _pos = pos;
      _dcs = dcs;
      _loading = false;
    });
  }

  Future<void> _open(String path) async {
    final ok = await launchUrl(Uri.parse(resolveFileUrl(path)), mode: LaunchMode.externalApplication)
        .catchError((_) => false);
    if (!ok && mounted) paritySnack(context, 'Could not open the attachment.', error: true);
  }

  @override
  Widget build(BuildContext context) {
    final pr = _pr;
    final items = pr == null ? const <Map<String, dynamic>>[] : prItemsOf(pr);
    final files = {
      'View PR File': pickFirst([pr?['pr_file_path']]),
      'View Signature': pickFirst([pr?['signature_file_path']]),
    }..removeWhere((_, v) => v.isEmpty);
    return ProtectedRoute(
      title: 'PR Details',
      route: '/purchase-requests',
      headerLeadingIcon: LucideIcons.arrowLeft,
      onHeaderLeadingPressed: () => Navigator.of(context).pop(),
      child: _loading
          ? const ParityLoading(label: 'Loading purchase request...')
          : pr == null
              ? ParityMessage(message: 'Unable to load purchase request details.', error: true, onRetry: _load)
              : ListView(children: [
                  ParityHeader(
                    title: _prNumber(pr),
                    description: 'Request details and uploaded documents.',
                    actions: [
                      OutlinedButton.icon(
                        onPressed: () => _showEmailSheet(context, pr),
                        icon: const Icon(LucideIcons.mail, size: 16),
                        label: const Text('Email'),
                      ),
                      OutlinedButton.icon(
                        onPressed: () => _downloadExcel(pr),
                        icon: const Icon(LucideIcons.fileSpreadsheet, size: 16),
                        label: const Text('Excel'),
                      ),
                      FilledButton.icon(
                        onPressed: () => _downloadPdf(context, pr),
                        icon: const Icon(LucideIcons.download, size: 16),
                        label: const Text('PDF'),
                      ),
                    ],
                  ),
                  ParityInfoGrid([
                    MapEntry('Project', pickOr([pr['project_name']], context.projectNameText)),
                    MapEntry('Sample ID', pickOr([pr['sample_id']])),
                    MapEntry('Work Order', _workOrder(pr)),
                    MapEntry('Floor No', pickOr([pr['floor_no'], pr['floor']])),
                    MapEntry('Flat No', pickOr([pr['flat_no'], pr['flat']])),
                    MapEntry('MIR No', pickOr([pr['mirno'], pr['mir_no']])),
                    MapEntry('Date', formatDate(_prDate(pr))),
                    MapEntry('Urgency', _urgency(pr)),
                    MapEntry('Approved By', pickOr([pr['approved_by'], pr['approvedBy']])),
                    MapEntry('Location', pickOr([pr['location']])),
                    MapEntry('Remarks', pickOr([pr['remarks']])),
                  ]),
                  if (files.isNotEmpty)
                    Padding(
                      padding: const EdgeInsets.only(top: 10),
                      child: Wrap(spacing: 8, children: [
                        for (final f in files.entries)
                          OutlinedButton.icon(
                            onPressed: () => _open(f.value),
                            icon: const Icon(LucideIcons.paperclip, size: 16),
                            label: Text(f.key),
                          ),
                      ]),
                    ),
                  ParitySectionTitle('Items (${items.length})'),
                  ParityTable(
                    rows: items,
                    emptyText: 'No items found in this PR.',
                    columns: [
                      ParityColumn('Item No', (r) => pickOr([r['item_no'], r['boq_no'], r['item_code']])),
                      ParityColumn('Description', (r) => pickOr([r['material_description'], r['description'], r['item_name']])),
                      ParityColumn('Specification', (r) => pickOr([r['specification']])),
                      ParityColumn('Unit', (r) => pickOr([r['unit'], r['uom']])),
                      ParityColumn('Qty', (r) => qtyText(toNum(r['req_qty'] ?? r['quantity'] ?? r['issued_qty'])), numeric: true),
                      ParityColumn('Brand', (r) => pickOr([r['make'], r['brand_name']])),
                      ParityColumn('Place', (r) => pickOr([r['place_of_utilisation'], r['place']])),
                    ],
                  ),
                  _linked('Linked Purchase Orders', _pos, 'No PO linked to this PR.',
                      const ['order_no', 'orderNo', 'po_number', 'po_no', 'poNo', 'po_id', 'id']),
                  _linked('Linked Delivery Challans', _dcs, 'No DC linked to this PR.',
                      const ['challan_number', 'challanNumber', 'dc_number', 'dc_no', 'dc_id', 'id']),
                  RecordHistoryPanel(
                    entityType: 'pr',
                    recordId: _prId(pr),
                    projectId: pickOr([pr['project_id']], context.projectIdText),
                    source: pr,
                  ),
                  const SizedBox(height: 24),
                ]),
    );
  }

  Widget _linked(String title, List<Map<String, dynamic>> rows, String empty, List<String> numberKeys) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ParitySectionTitle('$title (${rows.length})'),
          ParityTable(rows: rows, emptyText: empty, columns: [
            ParityColumn('Number', (r) => pickOr([for (final k in numberKeys) r[k]])),
            ParityColumn(
                'Date', (r) => formatDate(r['date'] ?? r['po_date'] ?? r['challan_date'] ?? r['created_at'])),
            ParityColumn('Status', (r) => pickOr([r['status']])),
          ]),
        ],
      );
}

// ---------------------------------------------------------------------------
// Email
// ---------------------------------------------------------------------------

Future<void> _showEmailSheet(BuildContext context, Map<String, dynamic> pr) => showParitySheet<void>(
      context,
      title: 'Email Purchase Request',
      builder: (_) => _EmailForm(pr: pr),
    );

class _EmailForm extends StatefulWidget {
  final Map<String, dynamic> pr;
  const _EmailForm({required this.pr});

  @override
  State<_EmailForm> createState() => _EmailFormState();
}

class _EmailFormState extends State<_EmailForm> {
  List<Map<String, dynamic>> _officers = [];
  final List<File> _files = [];
  String _to = '';
  String _cc = '';
  String _message = '';
  String? _error;
  bool _sending = false;

  @override
  void initState() {
    super.initState();
    ApiClient.getJson('/api/auth/users').then((res) {
      if (!mounted || res['success'] != true) return;
      setState(() => _officers = extractList(res['data'], ['users'])
          .where((u) => '${u['role']}' == 'po_officer' && pickFirst([u['email']]).isNotEmpty)
          .toList());
    });
  }

  Future<void> _send() async {
    if (_to.trim().isEmpty) {
      setState(() => _error = 'PO officer email is required.');
      return;
    }
    setState(() {
      _sending = true;
      _error = null;
    });
    final res = await ApiClient.sendPrEmail(
      prId: _prId(widget.pr),
      to: _to,
      cc: _cc.split(RegExp(r'[,\n]')).map((e) => e.trim()).where((e) => e.isNotEmpty).toList(),
      message: _message,
      attachmentFiles: _files,
    );
    if (!mounted) return;
    if (res['success'] == true) {
      paritySnack(context, 'Email sent.');
      Navigator.of(context).pop();
    } else {
      setState(() {
        _sending = false;
        _error = apiError(res, 'Unable to send purchase request email.');
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final emails = {for (final u in _officers) pickFirst([u['email']]): u};
    return Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
      Text('Send ${_prNumber(widget.pr)} to the PO officer.', style: TextStyle(color: context.mutedFg)),
      const SizedBox(height: 12),
      if (_error != null) ParityMessage(message: _error!, error: true),
      if (emails.isNotEmpty)
        ParityDropdown(
          label: 'PO officer',
          value: _to,
          hint: 'Choose an officer or type an email below',
          options: [
            for (final e in emails.entries) ParityOption(e.key, '${pickOr([e.value['name'], e.value['username']], e.key)} (${e.key})'),
          ],
          onChanged: (v) => setState(() => _to = v ?? ''),
        ),
      ParityField(
        label: 'To *',
        value: _to,
        hint: 'Enter PO officer email',
        onChanged: (v) => setState(() => _to = v),
      ),
      ParityField(label: 'CC', value: _cc, hint: 'Comma-separated emails', onChanged: (v) => _cc = v),
      ParityField(
        label: 'Message',
        value: _message,
        maxLines: 4,
        hint: 'Add any note for the PO officer...',
        onChanged: (v) => _message = v,
      ),
      for (final f in _files)
        Row(children: [
          const Icon(LucideIcons.paperclip, size: 16),
          const SizedBox(width: 8),
          Expanded(child: Text(fileNameOf(f.path), overflow: TextOverflow.ellipsis)),
          IconButton(
            tooltip: 'Remove',
            icon: const Icon(LucideIcons.x, size: 16),
            onPressed: () => setState(() => _files.remove(f)),
          ),
        ]),
      Align(
        alignment: Alignment.centerLeft,
        child: TextButton.icon(
          onPressed: () async {
            final files = await FileService.pickMultipleFilesWithSource(context: context);
            if (mounted) setState(() => _files.addAll(files));
          },
          icon: const Icon(LucideIcons.upload, size: 16),
          label: const Text('Add attachments'),
        ),
      ),
      const SizedBox(height: 8),
      Row(children: [
        Expanded(
          child: OutlinedButton.icon(
            onPressed: () => _downloadPdf(context, widget.pr),
            icon: const Icon(LucideIcons.download, size: 16),
            label: const Text('Download'),
          ),
        ),
        const SizedBox(width: 10),
        Expanded(
          child: FilledButton.icon(
            onPressed: _sending ? null : _send,
            icon: const Icon(LucideIcons.mail, size: 16),
            label: Text(_sending ? 'Sending...' : 'Send Email'),
          ),
        ),
      ]),
    ]);
  }
}

// ---------------------------------------------------------------------------
// Linked records
// ---------------------------------------------------------------------------

Iterable<Map<String, dynamic>> _asMapIterable(dynamic value) {
  if (value is Map) {
    return [Map<String, dynamic>.from(value)];
  }
  if (value is List) {
    return value.whereType<Map>().map((e) => Map<String, dynamic>.from(e));
  }
  return const <Map<String, dynamic>>[];
}

List<Map<String, dynamic>> _extractBackpathRecords(
  dynamic payload,
  String key,
  String chainKey,
) {
  final candidates = <dynamic>[
    if (payload is Map) payload[key],
    if (payload is Map) payload['data'] is Map ? payload['data'][key] : null,
    if (payload is Map)
      payload['upstream_chain'] is Map
          ? payload['upstream_chain'][chainKey] ??
                payload['upstream_chain'][key] ??
                payload['upstream_chain'][key.endsWith('s')
                    ? key.substring(0, key.length - 1)
                    : key]
          : null,
    if (payload is Map)
      payload['data'] is Map && payload['data']['upstream_chain'] is Map
          ? payload['data']['upstream_chain'][chainKey] ??
                payload['data']['upstream_chain'][key] ??
                payload['data']['upstream_chain'][key.endsWith('s')
                    ? key.substring(0, key.length - 1)
                    : key]
          : null,
    if (payload is Map) payload['chain'] is Map ? payload['chain'][key] : null,
    if (payload is Map)
      payload['data'] is Map && payload['data']['chain'] is Map
          ? payload['data']['chain'][key]
          : null,
  ];

  final records = <Map<String, dynamic>>[];
  for (final candidate in candidates) {
    if (candidate == null) continue;
    records.addAll(_asMapIterable(candidate));
  }

  final deduped = <String, Map<String, dynamic>>{};
  for (final record in records) {
    final key = _recordIdentity(record) ?? record.toString();
    deduped.putIfAbsent(key, () => record);
  }
  return deduped.values.toList();
}

String? _recordIdentity(Map<String, dynamic> record) {
  final candidates = [
    'id',
    'po_id',
    'poId',
    'dc_id',
    'dcId',
    'challan_id',
    'challanId',
    'order_no',
    'orderNo',
    'challan_number',
    'challanNumber',
    'challan_no',
    'dc_number',
    'dc_no',
  ];
  for (final field in candidates) {
    final value = record[field];
    final text = value?.toString().trim() ?? '';
    if (text.isNotEmpty) return text;
  }
  return null;
}

