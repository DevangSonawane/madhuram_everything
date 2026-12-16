// Purchase order list, details, email and price change logs, ported from the web
// app's PurchaseOrders.jsx.
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/email_sheet.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../components/parity/record_history_panel.dart';
import '../services/api_client.dart';
import '../services/excel_service.dart';
import '../services/pdf/material_sheets.dart';
import '../utils/access_control.dart';
import '../utils/boq_usage.dart';
import '../utils/po_math.dart';
import '../utils/riverpod_context.dart';
import 'purchase_order_form_page.dart';

String _poId(Map<String, dynamic> r) => pickFirst([r['id'], r['po_id'], r['purchase_order_id']]);
String _orderNo(Map<String, dynamic> r) => pickOr([r['order_no'], r['order_number'], r['po_number'], r['orderNo']]);
String _sampleOf(Map<String, dynamic> r) =>
    pickFirst([r['sample_id'], r['sampleId'], asMap(r['sample'])['sample_id'], asMap(r['sample'])['id']]);
String _vendorOf(Map<String, dynamic> r) =>
    pickOr([r['vendor_name'], asMap(r['vendor'])['vendor_name'], asMap(r['vendor'])['name'], r['approved_vendor_name']]);
String _statusOf(Map<String, dynamic> r) => pickOr([r['status'], r['po_status']], 'Draft');
dynamic _poDate(Map<String, dynamic> r) => r['date'] ?? r['created_at'] ?? r['po_date'] ?? r['updated_at'];
num _totalOf(Map<String, dynamic> r) => toNum(r['total_amount'] ??
    r['grand_total'] ??
    r['amount'] ??
    poItemsOf(r).fold<num>(0, (s, i) => s + toNum(i['amount'] ?? i['Amount'])));
int _countOf(Map<String, dynamic> r) => r['item_count'] == null ? poItemsOf(r).length : toNum(r['item_count']).toInt();

Future<Map<String, dynamic>?> _fetchPo(BuildContext context, String id) async {
  final res = await ApiClient.getJson('/api/po/${Uri.encodeComponent(id)}');
  if (res['success'] == true) return extractRecord(res['data'], ['purchase_order', 'po']);
  if (context.mounted) paritySnack(context, apiError(res, 'Unable to load purchase order details.'), error: true);
  return null;
}

Future<void> _downloadPdf(BuildContext context, Map<String, dynamic> po) async {
  try {
    await sharePurchaseOrderPdf(po);
  } catch (_) {
    if (context.mounted) paritySnack(context, 'Unable to create the PDF.', error: true);
  }
}

Future<void> _downloadExcel(Map<String, dynamic> po) async {
  final excel = ExcelService.createWorkbook();
  final sheet = excel['Purchase Order'];
  excel.delete('Sheet1');
  final rows = <List<dynamic>>[
    ['Purchase Order', 'PO-${_poId(po)}'],
    ['Order No', _orderNo(po), 'Date', formatDate(po['po_date'] ?? _poDate(po))],
    ['Vendor', _vendorOf(po), 'Indent No', pickOr([po['indent_no']])],
    ['Site', pickOr([po['site'], po['company_name']]), 'Status', _statusOf(po)],
    [],
    ['Sr No', 'Item No', 'HSN', 'Description', 'Specification', 'Brand Name', 'Unit', 'Qty', 'Rate', 'Amount', 'Discount %', 'SGST %', 'CGST %', 'Total'],
    for (final (n, i) in poItemsOf(po).map(PoLine.new).indexed)
      [
        n + 1,
        pickOr([i.raw['item_no'], i.raw['boq_item_code']]),
        pickOr([i.raw['hsn'], i.raw['item_code']]),
        pickOr([i.raw['description'], i.raw['item_description']]),
        pickOr([i.raw['specification']]),
        pickOr([i.raw['brand_name'], i.raw['make']]),
        pickOr([i.raw['UOM'], i.raw['unit'], i.raw['uom']]),
        poQtyOf(i.raw),
        toNum(i.raw['Rate'] ?? i.raw['rate']),
        i.base,
        i.discountPercent,
        i.sgstPercent,
        i.cgstPercent,
        i.total,
      ],
    [],
    ['Discount', toNum(po['discount_amount'])],
    ['CGST', toNum(po['cgst_amount'])],
    ['SGST', toNum(po['sgst_amount'])],
    ['Total Amount', _totalOf(po)],
  ];
  for (var i = 0; i < rows.length; i++) {
    ExcelService.addDataRow(sheet, rows[i], i);
  }
  await ExcelService.shareExcel(excel, 'Purchase-Order-${_poId(po)}');
}

Future<void> _email(BuildContext context, Map<String, dynamic> po) => showEmailSheet(
      context,
      title: 'Email Purchase Order',
      intro: 'Send PO-${_poId(po)} to the vendor.',
      to: pickFirst([
        po['vendor_email'],
        asMap(po['vendor'])['vendor_email'],
        asMap(po['vendor'])['email'],
        asMap(po['approved_vendor_details'])['vendor_email'],
      ]),
      contacts: vendorEmailOptions,
      onDownload: () => _downloadPdf(context, po),
      onSend: (to, cc, message, files) =>
          ApiClient.sendPoEmail(poId: _poId(po), to: to, cc: cc, message: message, attachmentFiles: files),
    );

/// Every vendor contact that has an email address.
Future<List<ParityOption>> vendorEmailOptions() async {
  final res = await ApiClient.getJson('/api/vendors');
  final out = <String, String>{};
  for (final v in extractList(res['data'], ['vendors'])) {
    final name = pickOr([v['vendor_company_name'], v['vendor_name'], v['name']], 'Vendor');
    for (final c in [v, ...extractList(v['vendor_details'])]) {
      final email = pickFirst([c['vendor_email'], c['email']]);
      if (email.isNotEmpty) out.putIfAbsent(email, () => '$name ($email)');
    }
  }
  return [for (final e in out.entries) ParityOption(e.key, e.value)];
}

/// GET /api/po/price-change-logs; null when they could not be loaded.
Future<List<Map<String, dynamic>>?> _fetchPriceLogs(String projectId, String poId) async {
  final res = await ApiClient.getJson('/api/po/price-change-logs',
      query: {'project_id': projectId, 'po_id': poId, 'limit': '100', 'offset': '0'});
  if (res['success'] != true) return res['status'] == 404 ? [] : null;
  return [
    for (final log in extractList(res['data'], ['price_change_logs', 'logs']))
      if (extractList(asMap(log['meta'])['changes']) case final changes when changes.isNotEmpty)
        for (final c in changes)
          {...log, ...c, 'performed_by_name': log['performed_by_name'], 'created_at': log['created_at']}
      else
        log,
  ];
}

class _PriceLogs extends StatelessWidget {
  final Future<List<Map<String, dynamic>>?> logs;
  const _PriceLogs(this.logs);

  static dynamic _was(Map<String, dynamic> r) => [
        'vendor_rate', 'old_price', 'previous_price', 'old_rate', 'previous_rate', 'comparison_price', //
        'vendor_comparison_price', 'vendor_comparison_rate', 'comparison_rate',
      ].map((k) => r[k]).nonNulls.firstOrNull;
  static dynamic _now(Map<String, dynamic> r) =>
      ['po_rate', 'new_price', 'current_price', 'new_rate', 'current_rate', 'po_price', 'rate'].map((k) => r[k]).nonNulls.firstOrNull;

  @override
  Widget build(BuildContext context) => FutureBuilder(
        future: logs,
        builder: (context, snap) {
          if (snap.connectionState != ConnectionState.done) return const ParityLoading(label: 'Loading price change logs...');
          if (snap.data == null) return const ParityMessage(message: 'Unable to load price change logs.', error: true);
          return ParityTable(
            rows: snap.data!,
            emptyText: 'No price changes recorded for this purchase order.',
            columns: [
              ParityColumn('Item', (r) => pickOr([r['item_no'], r['item_code'], r['boq_item_code']])),
              ParityColumn('Description', (r) => pickOr([r['description'], r['item_description']])),
              ParityColumn('Vendor price', (r) => money(_was(r)), numeric: true),
              ParityColumn('PO price', (r) => money(_now(r)), numeric: true),
              ParityColumn('Difference', (r) => money(r['difference'] ?? toNum(_now(r)) - toNum(_was(r))), numeric: true),
              ParityColumn('Vendor', (r) => pickOr([r['vendor_name']])),
              ParityColumn('Changed by', (r) => pickOr([r['performed_by_name'], r['changed_by_name'], r['user_name'], r['created_by_name']])),
              ParityColumn('Date', (r) => formatDate(r['created_at'] ?? r['changed_at'] ?? r['updated_at'])),
            ],
          );
        },
      );
}

class PurchaseOrdersPage extends StatefulWidget {
  const PurchaseOrdersPage({super.key});

  @override
  State<PurchaseOrdersPage> createState() => _PurchaseOrdersPageState();
}

class _PurchaseOrdersPageState extends State<PurchaseOrdersPage> {
  final _search = TextEditingController();
  final Set<String> _selected = {};
  final Map<String, Future<List<Map<String, dynamic>>?>> _logs = {};
  List<Map<String, dynamic>> _items = [];
  String _sample = '';
  String _date = '';
  String? _error;
  bool _loading = true;
  int _limit = 30;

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
    final res = await ApiClient.getJson('/api/po/project/${context.projectIdText}');
    if (!mounted) return;
    setState(() {
      _loading = false;
      _selected.clear();
      _logs.clear();
      _items = res['success'] == true ? extractList(res['data'], ['purchase_orders', 'pos', 'po']) : [];
      if (res['success'] != true && res['status'] != 404) _error = apiError(res, 'Unable to load purchase orders.');
      final t = DateTime.fromMillisecondsSinceEpoch(0);
      _items.sort((a, b) => (parseDate(_poDate(b)) ?? t).compareTo(parseDate(_poDate(a)) ?? t));
    });
  }

  Future<List<Map<String, dynamic>>?> _logsOf(String id) =>
      _logs.putIfAbsent(id, () => _fetchPriceLogs(context.projectIdText, id));

  Future<void> _form({String? id, bool duplicate = false}) async {
    final saved = await Navigator.of(context)
        .push<bool>(MaterialPageRoute(builder: (_) => PurchaseOrderFormPage(id: id, duplicate: duplicate)));
    if (saved == true && mounted) _load();
  }

  Future<void> _withDetail(String id, Future<void> Function(Map<String, dynamic>) action) async {
    final po = await _fetchPo(context, id);
    if (po != null && mounted) await action(po);
  }

  Future<void> _submit(Map<String, dynamic> po) async {
    final ok = await confirmParity(context,
        title: 'Submit purchase order', message: 'Submit PO-${_poId(po)}? It will no longer be a draft.', confirmText: 'Submit');
    if (!ok || !mounted) return;
    final res = await ApiClient.sendJson('PUT', '/api/po/${_poId(po)}', body: {
      ...poBody(poFormValues(po)..['status'] = 'Submitted', poItemsOf(po).map(poFormItem).toList(),
          saved: po, usedForMir: po['used_for_mir'] != false),
      'project_id': int.tryParse(context.projectIdText) ?? 0,
      ...context.auditFields,
    });
    if (!mounted) return;
    if (res['success'] == true) {
      paritySnack(context, 'Purchase order submitted.');
      _load();
    } else {
      paritySnack(context, apiError(res, 'Unable to submit purchase order.'), error: true);
    }
  }

  Future<void> _delete(List<String> ids) async {
    final deleted = await bulkDeleteRecords(context, ids: ids, path: '/api/po', label: 'purchase order');
    if (deleted.isNotEmpty && mounted) _load();
  }

  Future<void> _view(String id) =>
      Navigator.of(context).push(MaterialPageRoute(builder: (_) => PurchaseOrderDetailPage(id: id)));

  void _menu(Map<String, dynamic> r) {
    final user = context.appAuth.user;
    final id = _poId(r);
    final draft = ['draft', 'created'].contains(_statusOf(r).toLowerCase());
    showParityMenu(context, 'PO-$id', [
      ParityMenuAction('View', LucideIcons.eye, () => _view(id)),
      ParityMenuAction('Price change logs', LucideIcons.history,
          () => showParitySheet<void>(context, title: 'PO-$id price logs', builder: (_) => _PriceLogs(_logsOf(id)))),
      if (canEdit(user, 'purchase_order')) ParityMenuAction('Edit', LucideIcons.pencil, () => _form(id: id)),
      if (canCreate(user, 'purchase_order'))
        ParityMenuAction('Duplicate', LucideIcons.copy, () => _form(id: id, duplicate: true)),
      if (draft && canEdit(user, 'purchase_order'))
        ParityMenuAction('Submit', LucideIcons.send, () => _withDetail(id, _submit)),
      ParityMenuAction('Email', LucideIcons.mail, () => _withDetail(id, (po) => _email(context, po))),
      ParityMenuAction('Download PDF', LucideIcons.download, () => _withDetail(id, (po) => _downloadPdf(context, po))),
      ParityMenuAction('Download Excel', LucideIcons.fileSpreadsheet, () => _withDetail(id, _downloadExcel)),
      if (canDelete(user, 'purchase_order'))
        ParityMenuAction('Delete', LucideIcons.trash2, () => _delete([id]), destructive: true),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final user = context.appAuth.user;
    final allowDelete = canDelete(user, 'purchase_order');
    final q = _search.text.trim().toLowerCase();
    final samples = _items.map(_sampleOf).toSet()..remove('');
    final visible = _items
        .where((r) => _sample.isEmpty || _sampleOf(r) == _sample)
        .where((r) => _date.isEmpty || dateKey(_poDate(r)) == _date)
        .where((r) =>
            q.isEmpty ||
            ['PO-${_poId(r)}', _orderNo(r), _vendorOf(r), _sampleOf(r), r['indent_no'], _statusOf(r)]
                .join(' ')
                .toLowerCase()
                .contains(q))
        .toList();
    return ProtectedRoute(
      title: 'Purchase Orders',
      route: '/purchase-orders',
      child: RefreshIndicator(
        onRefresh: _load,
        child: ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
          ParityHeader(
            title: 'Purchase Orders',
            description: 'Manage purchase orders for ${context.projectNameText}.',
            actions: [
              IconButton(onPressed: _load, icon: const Icon(LucideIcons.refreshCw, size: 18), tooltip: 'Refresh'),
              if (canCreate(user, 'purchase_order'))
                FilledButton.icon(
                  onPressed: _form,
                  icon: const Icon(LucideIcons.plus, size: 16),
                  label: const Text('Create PO'),
                ),
            ],
          ),
          ParityStatGrid(children: [
            ParityStat(label: 'Total POs', value: '${_items.length}'),
            ParityStat(label: 'Total Items', value: '${_items.fold<int>(0, (s, r) => s + _countOf(r))}'),
            ParityStat(label: 'Total Amount', value: money(_items.fold<num>(0, (s, r) => s + _totalOf(r)))),
          ]),
          ParitySearchField(
            controller: _search,
            hint: 'Search by PO, order no, vendor...',
            onChanged: (_) => setState(() => _limit = 30),
          ),
          ParityFormRow(children: [
            ParityDropdown(
              label: '',
              value: samples.contains(_sample) ? _sample : '',
              options: [
                const ParityOption('', 'All Samples'),
                for (final s in samples.toList()..sort()) ParityOption(s, s),
              ],
              onChanged: (v) => setState(() => _sample = v ?? ''),
            ),
            ParityDateField(label: '', hint: 'Filter by date', value: _date, onChanged: (v) => setState(() => _date = v)),
          ]),
          if (_loading)
            const ParityLoading(label: 'Loading purchase orders...')
          else if (_error != null)
            ParityMessage(message: _error!, error: true, onRetry: _load)
          else if (visible.isEmpty)
            ParityMessage(
              message: _items.isEmpty
                  ? 'No purchase orders yet. Create a purchase order to start tracking vendor purchases.'
                  : 'No purchase orders match the current filters.',
            )
          else ...[
            if (allowDelete)
              ParitySelectionBar(
                selected: visible.where((r) => _selected.contains(_poId(r))).length,
                total: visible.length,
                onSelectAll: (all) => setState(() {
                  final ids = visible.map(_poId);
                  all ? _selected.addAll(ids) : _selected.removeAll(ids);
                }),
                onDelete: () => _delete(visible.map(_poId).where(_selected.contains).toList()),
              ),
            for (final r in visible.take(_limit)) _card(r, allowDelete),
            if (visible.length > _limit)
              Center(
                child: TextButton(
                  onPressed: () => setState(() => _limit += 30),
                  child: Text('Show more (${visible.length - _limit} left)'),
                ),
              ),
          ],
          const SizedBox(height: 24),
        ]),
      ),
    );
  }

  Widget _card(Map<String, dynamic> r, bool selectable) {
    final id = _poId(r);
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
              Text('PO-$id', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: context.fg)),
              const SizedBox(height: 3),
              Text('${_vendorOf(r)} · Order ${_orderNo(r)}', style: muted),
              const SizedBox(height: 7),
              Wrap(spacing: 6, runSpacing: 6, children: [
                ParityPill.status(_statusOf(r)),
                ParityPill('${_countOf(r)} item(s)'),
                if (_sampleOf(r).isNotEmpty) ParityPill('Sample ${_sampleOf(r)}'),
                _PriceChangePill(load: () => _logsOf(id)),
              ]),
              const SizedBox(height: 7),
              Text(money(_totalOf(r)), style: TextStyle(fontWeight: FontWeight.w700, color: context.fg)),
              Text('${formatDate(_poDate(r))} by ${createdByOf(r)}', style: muted),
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

class _PriceChangePill extends StatefulWidget {
  final Future<List<Map<String, dynamic>>?> Function() load;
  const _PriceChangePill({required this.load});

  @override
  State<_PriceChangePill> createState() => _PriceChangePillState();
}

class _PriceChangePillState extends State<_PriceChangePill> {
  late final _future = widget.load();

  @override
  Widget build(BuildContext context) => FutureBuilder(
        future: _future,
        builder: (_, snap) {
          if (snap.connectionState != ConnectionState.done) return const ParityPill('Checking price...');
          if (snap.data == null) return const ParityPill('Price status unavailable');
          return snap.data!.isEmpty
              ? const ParityPill('No price change', color: successColor)
              : const ParityPill('Price changed', color: Color(0xFFD97706));
        },
      );
}

class PurchaseOrderDetailPage extends StatefulWidget {
  final String id;
  const PurchaseOrderDetailPage({super.key, required this.id});

  @override
  State<PurchaseOrderDetailPage> createState() => _PurchaseOrderDetailPageState();
}

class _PurchaseOrderDetailPageState extends State<PurchaseOrderDetailPage> {
  Map<String, dynamic>? _po;
  Future<List<Map<String, dynamic>>?>? _logs;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    _logs = _fetchPriceLogs(context.projectIdText, widget.id);
    final po = await _fetchPo(context, widget.id);
    if (!mounted) return;
    setState(() {
      _po = po;
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    final po = _po;
    final lines = po == null ? <PoLine>[] : poItemsOf(po).map(PoLine.new).toList();
    final rows = [for (final l in lines) {...l.raw, '_line': l}];
    PoLine line(Map<String, dynamic> r) => r['_line'] as PoLine;
    String tax(dynamic percent, dynamic amount) => '${qtyText(toNum(percent))}% / ${money(amount)}';
    return ProtectedRoute(
      title: 'PO Details',
      route: '/purchase-orders',
      headerLeadingIcon: LucideIcons.arrowLeft,
      onHeaderLeadingPressed: () => Navigator.of(context).pop(),
      child: _loading
          ? const ParityLoading(label: 'Loading purchase order...')
          : po == null
              ? ParityMessage(message: 'Unable to load purchase order details.', error: true, onRetry: _load)
              : ListView(children: [
                  ParityHeader(title: 'PO-${_poId(po)}', description: _vendorOf(po), actions: [
                    OutlinedButton.icon(
                      onPressed: () => _email(context, po),
                      icon: const Icon(LucideIcons.mail, size: 16),
                      label: const Text('Email'),
                    ),
                    OutlinedButton.icon(
                      onPressed: () => _downloadExcel(po),
                      icon: const Icon(LucideIcons.fileSpreadsheet, size: 16),
                      label: const Text('Excel'),
                    ),
                    FilledButton.icon(
                      onPressed: () => _downloadPdf(context, po),
                      icon: const Icon(LucideIcons.download, size: 16),
                      label: const Text('PDF'),
                    ),
                  ]),
                  ParityInfoGrid([
                    MapEntry('Order No', _orderNo(po)),
                    MapEntry('Status', _statusOf(po)),
                    MapEntry('Vendor', _vendorOf(po)),
                    MapEntry('Sample ID', pickOr([_sampleOf(po)])),
                    MapEntry('Indent No', pickOr([po['indent_no']])),
                    MapEntry('Indent Date', formatDate(po['indent_date'])),
                    MapEntry('PO Date', formatDate(po['po_date'] ?? _poDate(po))),
                    MapEntry('Site', pickOr([po['site'], po['company_name']])),
                    MapEntry('Site Address', pickOr([po['site_address'], po['vendor_address']])),
                    MapEntry('Primary Contact',
                        pickOr(['${po['primary_contact_name'] ?? ''} ${po['primary_contact_number'] ?? ''}'.trim()])),
                    MapEntry('Secondary Contact',
                        pickOr(['${po['secondary_contact_name'] ?? ''} ${po['secondary_contact_number'] ?? ''}'.trim()])),
                    MapEntry('Use for MIR', po['used_for_mir'] == false ? 'No' : 'Yes'),
                    MapEntry('Delivery', pickOr([po['delivery']])),
                    MapEntry('Payment Terms', pickOr([po['payment']])),
                    MapEntry('Notes', pickOr([po['notes'] is List ? (po['notes'] as List).join('\n') : po['notes']])),
                  ]),
                  const ParitySectionTitle('Financials'),
                  ParityInfoGrid([
                    MapEntry('Subtotal', money(po['subtotal'] ?? po['subtotal_amount'] ?? lines.fold<num>(0, (s, l) => s + l.base))),
                    MapEntry('Discount', tax(po['discount'], po['discount_amount'])),
                    MapEntry('CGST', tax(po['cgst'], po['cgst_amount'])),
                    MapEntry('SGST', tax(po['sgst'], po['sgst_amount'])),
                    MapEntry('Total Amount', money(_totalOf(po))),
                  ]),
                  ParitySectionTitle('PO Items (${rows.length})'),
                  ParityTable(rows: rows, emptyText: 'No PO items found for this purchase order.', columns: [
                    ParityColumn('Item No', (r) => pickOr([r['item_no'], r['item_code']])),
                    ParityColumn('Description', (r) => pickOr([r['description'], r['material_description']])),
                    ParityColumn('Specification', (r) => pickOr([r['specification'], r['spec']])),
                    ParityColumn('Brand', (r) => pickOr([r['brand_name'], r['make']])),
                    ParityColumn('Unit', (r) => pickOr([r['unit'], r['uom'], r['UOM']])),
                    ParityColumn('Qty', (r) => qtyText(poQtyOf(r)), numeric: true),
                    ParityColumn('Rate', (r) => money(r['rate'] ?? r['Rate'], symbol: false), numeric: true),
                    ParityColumn('Amount', (r) => money(line(r).base, symbol: false), numeric: true),
                    ParityColumn('Discount', (r) => '${qtyText(line(r).discountPercent)}%', numeric: true),
                    ParityColumn('GST', (r) => '${qtyText(line(r).gstPercent)}%', numeric: true),
                    ParityColumn('Total', (r) => money(line(r).total, symbol: false), numeric: true),
                  ]),
                  const ParitySectionTitle('Price Change Logs'),
                  _PriceLogs(_logs!),
                  RecordHistoryPanel(
                    entityType: 'po',
                    recordId: _poId(po),
                    projectId: pickOr([po['project_id']], context.projectIdText),
                    source: po,
                  ),
                  const SizedBox(height: 24),
                ]),
    );
  }
}
