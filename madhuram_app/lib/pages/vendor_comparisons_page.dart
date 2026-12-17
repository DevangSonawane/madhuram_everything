// Vendor Comparison + Selected Vendors, ported from the web app's
// VendorComparison.jsx and SelectedVendors.jsx.
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../components/parity/record_history_panel.dart';
import '../services/api_client.dart';
import '../services/vendor_comparison_sheet.dart';
import '../utils/access_control.dart';
import '../utils/app_navigation.dart';
import '../utils/riverpod_context.dart';
import 'vendor_comparison_form_page.dart';

List<Map<String, dynamic>> _pricelistOf(Map<String, dynamic> e) {
  for (final key in ['pricelist', 'price_list', 'items']) {
    if (e[key] is List) return extractList(e[key]);
  }
  return const [];
}

List<Map<String, dynamic>> _vendorListOf(Map<String, dynamic> e) {
  if (e['vendorlist'] is List) return extractList(e['vendorlist']);
  if (e['vendor_list'] is List) return extractList(e['vendor_list']);
  return const [];
}

/// All price rows, with the vendor name filled in from the vendor list.
List<Map<String, dynamic>> _allPriceRows(Map<String, dynamic> e) {
  final direct = _pricelistOf(e);
  if (direct.isNotEmpty) return direct;
  return [
    for (final vendor in _vendorListOf(e))
      for (final item in extractList(vendor['pricelist']))
        {...item, 'vendor_name': pickOr([item['vendor_name'], vendor['vendor_name']])},
  ];
}

class VendorComparisonRecord {
  final String id;
  final String projectId;
  final String prNo;
  final String approvedVendorId;
  final String approvedVendorName;
  final String approvedVendorContact;
  final String approvedVendorCompany;
  final int itemCount;
  final num totalAmount;
  final String status;
  final String createdAt;
  final String updatedAt;
  final Map<String, dynamic> raw;

  VendorComparisonRecord._(this.id, this.projectId, this.prNo, this.approvedVendorId, this.approvedVendorName,
      this.approvedVendorContact, this.approvedVendorCompany, this.itemCount, this.totalAmount, this.status,
      this.createdAt, this.updatedAt, this.raw);

  bool get isFinalized =>
      status.toLowerCase().contains('submit') ||
      approvedVendorId.isNotEmpty ||
      raw['approved_vendor'] != null ||
      raw['approved_vendor_id'] != null;

  factory VendorComparisonRecord.from(Map<String, dynamic> e, int index) {
    final pricelist = _pricelistOf(e);
    final pr = asMap(e['pr'] ?? e['purchase_request'] ?? e['purchaseRequest']);
    final vendorList = _vendorListOf(e);
    final approvedValue = e['approved_vendor'] ?? e['approved_vendor_id'] ?? e['vendor_id'];
    final approvedId =
        approvedValue is Map ? pickFirst([approvedValue['id'], approvedValue['vendor_id']]) : pickFirst([approvedValue]);
    final fromList = vendorList
        .where((v) => pickFirst([v['vendor_id'], v['id']]) == approvedId && approvedId.isNotEmpty)
        .firstOrNull;
    final approvedObject = approvedValue is Map ? asMap(approvedValue) : asMap(e['approved_vendor_details']);
    final vendorSource = approvedObject.isNotEmpty ? approvedObject : (fromList ?? asMap(e['vendor']));
    return VendorComparisonRecord._(
      pickOr([e['id'], e['comparison_id']], 'comparison-${index + 1}'),
      pickFirst([e['project_id'], e['projectId']]),
      pickOr([e['pr_no'], e['pr_number'], e['prNo'], pr['pr_number'], pr['pr_no'], pr['number']]),
      approvedId,
      pickOr([
        e['approved_vendor_name'],
        e['vendor_name'],
        approvedObject['vendor_name'],
        approvedObject['name'],
        fromList?['vendor_name'],
        fromList?['name'],
      ]),
      pickOr([
        e['contact_name'],
        e['contact_person'],
        vendorSource['contact_name'],
        vendorSource['contact_person'],
        vendorSource['vendor_name'],
        vendorSource['name'],
      ]),
      pickOr([
        e['vendor_company_name'],
        e['company_name'],
        vendorSource['vendor_company_name'],
        vendorSource['company_name'],
        vendorSource['company'],
      ]),
      pricelist.length,
      pricelist.fold<num>(0, (s, i) => s + toNum(i['amount'])),
      pickOr([e['status']], e['approved_vendor'] != null ? 'Submitted' : 'Draft'),
      pickFirst([e['created_at'], e['date'], e['updated_at']]),
      pickFirst([e['updated_at']]),
      e,
    );
  }
}

Future<VendorComparisonRecord> _fetchComparison(String id) async {
  final result = await ApiClient.getJson('/api/vendor-comparison/$id');
  if (result['success'] != true) {
    throw Exception(result['error']?.toString() ?? 'Failed to load vendor comparison.');
  }
  return VendorComparisonRecord.from(extractRecord(result['data'], ['vendor_comparison']), 0);
}

final _priceColumns = <ParityColumn>[
  ParityColumn('Vendor', (r) => pickOr([r['vendor_name'], r['vendorName']])),
  ParityColumn('Item No', (r) => pickOr([r['item_no']])),
  ParityColumn('Description', (r) => pickOr([r['item_description'], r['description']])),
  ParityColumn('Specification', (r) => pickOr([r['specification'], r['specifications'], r['spec']])),
  ParityColumn('Brand', (r) => pickOr([r['brand_name'], r['make'], r['brand']])),
  ParityColumn('Qty', (r) => pickOr([r['total_qty'], r['quantity']]), numeric: true),
  ParityColumn('Rate', (r) => money(r['rate'], symbol: false), numeric: true),
  ParityColumn('Amount', (r) => money(r['amount'], symbol: false), numeric: true),
  ParityColumn('Payment Terms', (r) => pickOr([r['payment_terms'], r['paymentTerms']])),
];

class _VendorChoice {
  final String id;
  final String name;
  final List<Map<String, dynamic>> pricelist;
  final String terms;
  _VendorChoice(this.id, this.name, this.pricelist, {this.terms = ''});
}

List<_VendorChoice> _vendorChoices(Map<String, dynamic> raw) {
  final vendorList = _vendorListOf(raw);
  if (vendorList.isNotEmpty) {
    return [
      for (var i = 0; i < vendorList.length; i++)
        _VendorChoice(
          pickOr([vendorList[i]['vendor_id'], vendorList[i]['id']], 'vendor-${i + 1}'),
          pickOr([vendorList[i]['vendor_name'], vendorList[i]['name']], 'Vendor ${i + 1}'),
          extractList(vendorList[i]['pricelist']),
          terms: pickFirst([vendorList[i]['payment_terms'], vendorList[i]['paymentTerms']]),
        ),
    ].where((v) => v.pricelist.isNotEmpty).toList();
  }
  final grouped = <String, _VendorChoice>{};
  final rows = _pricelistOf(raw);
  for (var i = 0; i < rows.length; i++) {
    final item = rows[i];
    final id = pickOr([item['vendor_id'], item['vendorId'], item['vendor_name'], item['vendorName']], 'vendor-${i + 1}');
    grouped.putIfAbsent(id, () => _VendorChoice(id, pickOr([item['vendor_name'], item['vendorName']], 'Vendor ${i + 1}'), []));
    grouped[id]!.pricelist.add(item);
  }
  return grouped.values.where((v) => v.pricelist.isNotEmpty).toList();
}

class VendorComparisonsPage extends StatefulWidget {
  const VendorComparisonsPage({super.key});

  @override
  State<VendorComparisonsPage> createState() => _VendorComparisonsPageState();
}

class _VendorComparisonsPageState extends State<VendorComparisonsPage> {
  bool _loading = true;
  String? _error;
  List<VendorComparisonRecord> _items = [];
  final _search = TextEditingController();
  String _date = '';

  Future<void> _form([String? id]) async {
    final saved = await Navigator.of(context)
        .push<bool>(MaterialPageRoute(builder: (_) => VendorComparisonFormPage(id: id)));
    if (saved == true && mounted) _load();
  }

  Future<void> _excel(String id) async {
    try {
      await shareVendorComparisonExcel((await _fetchComparison(id)).raw);
    } catch (e) {
      if (mounted) paritySnack(context, e.toString().replaceFirst('Exception: ', ''), error: true);
    }
  }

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
    final result = await ApiClient.getJson('/api/vendor-comparison');
    if (!mounted) return;
    if (result['success'] == true) {
      final list = extractList(result['data'], ['vendor_comparisons']);
      final projectId = context.appProject.selectedProjectId ?? '';
      final items = [for (var i = 0; i < list.length; i++) VendorComparisonRecord.from(list[i], i)]
          .where((e) => e.projectId.isEmpty || e.projectId == projectId)
          .toList()
        ..sort((a, b) {
          final ad = parseDate(a.createdAt.isEmpty ? a.updatedAt : a.createdAt);
          final bd = parseDate(b.createdAt.isEmpty ? b.updatedAt : b.createdAt);
          return (bd?.millisecondsSinceEpoch ?? 0).compareTo(ad?.millisecondsSinceEpoch ?? 0);
        });
      setState(() {
        _items = items;
        _loading = false;
      });
    } else {
      setState(() {
        _error = result['error']?.toString() ?? 'Unable to load vendor comparisons.';
        _loading = false;
      });
    }
  }

  Future<void> _view(VendorComparisonRecord record) async {
    await showParitySheet(
      context,
      title: 'Comparison #${record.id}',
      builder: (ctx) => FutureBuilder<VendorComparisonRecord>(
        future: _fetchComparison(record.id),
        builder: (ctx, snap) {
          if (snap.connectionState != ConnectionState.done) {
            return const ParityLoading(label: 'Loading vendor comparison details...');
          }
          if (snap.hasError) {
            return ParityMessage(message: snap.error.toString().replaceFirst('Exception: ', ''), error: true);
          }
          final d = snap.data!;
          final rows = _allPriceRows(d.raw);
          return Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              ParityInfoGrid([
                MapEntry('Comparison ID', d.id),
                MapEntry('PR No', d.prNo),
                MapEntry('Status', d.status),
                MapEntry('Approved Vendor', d.approvedVendorName),
                MapEntry('Items', '${rows.length}'),
                MapEntry('Total', money(rows.fold<num>(0, (s, r) => s + toNum(r['amount'])))),
                MapEntry('Date', formatDate(d.createdAt)),
                MapEntry('Created By', createdByOf(d.raw)),
                MapEntry('Updated By', updatedByOf(d.raw)),
              ]),
              if (vendorTerms(d.raw).isNotEmpty) ...[
                const ParitySectionTitle('Vendor Terms'),
                ParityTable(rows: vendorTerms(d.raw), columns: [
                  ParityColumn('Vendor', (r) => '${r['vendor']}'),
                  ParityColumn('Payment Terms / Notes', (r) => '${r['terms']}'),
                ]),
              ],
              ParitySectionTitle(
                'Pricelist',
                trailing: TextButton.icon(
                  onPressed: () => shareVendorComparisonExcel(d.raw),
                  icon: const Icon(LucideIcons.download, size: 16),
                  label: const Text('Download Excel'),
                ),
              ),
              ParityTable(columns: _priceColumns, rows: rows),
              RecordHistoryPanel(entityType: 'vendor-comparison', recordId: d.id, source: d.raw),
            ],
          );
        },
      ),
    );
  }

  Future<void> _approve(VendorComparisonRecord record) async {
    VendorComparisonRecord detail;
    try {
      detail = await _fetchComparison(record.id);
    } catch (e) {
      if (mounted) paritySnack(context, e.toString().replaceFirst('Exception: ', ''), error: true);
      return;
    }
    final choices = _vendorChoices(detail.raw);
    if (!mounted) return;
    if (choices.isEmpty) {
      paritySnack(context, 'No vendor data found in this comparison.', error: true);
      return;
    }
    final chosen = await showDialog<_VendorChoice>(
      context: context,
      builder: (ctx) {
        var selected = choices.first;
        return StatefulBuilder(
          builder: (ctx, setLocal) => Dialog(
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
            child: ConstrainedBox(
              constraints: BoxConstraints(
                maxWidth: 460,
                maxHeight: MediaQuery.sizeOf(ctx).height * 0.82,
              ),
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      'Choose Approved Vendor',
                      style: Theme.of(ctx).textTheme.titleLarge,
                    ),
                    const SizedBox(height: 12),
                    Flexible(
                      child: SingleChildScrollView(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text('Comparison #${detail.id} · PR ${detail.prNo} · ${choices.length} vendors'),
                            for (final c in choices)
                              ListTile(
                                contentPadding: EdgeInsets.zero,
                                leading: Icon(
                                  selected.id == c.id ? Icons.radio_button_checked : Icons.radio_button_unchecked,
                                  color: selected.id == c.id ? Theme.of(ctx).colorScheme.primary : null,
                                ),
                                title: Text(c.name),
                                subtitle: Text(
                                  '${c.pricelist.length} items · ${money(c.pricelist.fold<num>(0, (s, r) => s + toNum(r['amount'])))}',
                                ),
                                onTap: () => setLocal(() => selected = c),
                              ),
                            const SizedBox(height: 8),
                            // The first column is the vendor, which is already chosen above.
                            ParityTable(columns: _priceColumns.sublist(1), rows: selected.pricelist),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 16),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        TextButton(onPressed: () => Navigator.of(ctx).pop(), child: const Text('Cancel')),
                        const SizedBox(width: 8),
                        FilledButton(onPressed: () => Navigator.of(ctx).pop(selected), child: const Text('Finalize')),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );
    if (chosen == null || !mounted) return;
    final raw = detail.raw;
    final uploadDocument = raw['upload_document'] is List
        ? raw['upload_document']
        : (raw['uploadDocument'] is List ? raw['uploadDocument'] : []);
    int asInt(dynamic v) => toNum(v).toInt();
    final body = {
      'project_id': asInt(detail.projectId.isNotEmpty ? detail.projectId : context.appProject.selectedProjectId),
      'pr_no': asInt(detail.prNo),
      if (asInt(raw['comparison_id'] ?? detail.id) != 0) 'comparison_id': asInt(raw['comparison_id'] ?? detail.id),
      'approved_vendor': asInt(chosen.id),
      'pricelist': [
        for (final item in chosen.pricelist)
          {
            'vendor_id': asInt(item['vendor_id'] ?? chosen.id),
            'vendor_name': pickOr([item['vendor_name']], chosen.name),
            'item_no': pickFirst([item['item_no']]),
            'item_code': pickFirst([item['item_code']]),
            'item_description': pickFirst([item['item_description']]),
            'specification': pickFirst([item['specification'], item['specifications'], item['spec']]),
            'brand_name': pickFirst([item['brand_name'], item['make'], item['brand']]),
            'total_qty': toNum(item['total_qty']),
            'rate': toNum(item['rate']),
            'amount': toNum(item['amount']),
            'discount': toNum(item['discount']),
            'sgst': toNum(item['sgst']),
            'cgst': toNum(item['cgst']),
            'payment_terms': pickFirst([item['payment_terms'], item['paymentTerms'], chosen.terms]),
          },
      ],
      'upload_document': uploadDocument,
    };
    final result = await ApiClient.sendJson('POST', '/api/vendor-comparison-finalize', body: body);
    if (!mounted) return;
    if (result['success'] == true) {
      paritySnack(context, '${chosen.name} approved');
      _load();
    } else {
      paritySnack(context, result['error']?.toString() ?? 'Unable to finalize approved vendor.', error: true);
    }
  }

  Future<void> _delete(VendorComparisonRecord record) async {
    final ok = await confirmParity(context,
        title: 'Delete Vendor Comparison',
        message: 'Delete comparison #${record.id}? This cannot be undone.',
        confirmText: 'Delete',
        destructive: true);
    if (!ok || !mounted) return;
    final result = await ApiClient.sendJson('DELETE', '/api/vendor-comparison/${record.id}');
    if (!mounted) return;
    if (result['success'] == true) {
      paritySnack(context, 'Vendor comparison deleted');
      _load();
    } else {
      paritySnack(context, result['error']?.toString() ?? 'Unable to delete vendor comparison.', error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = context.appAuth.user;
    final allowApprove = canPerform(user, [
      ...actionKeys('vendor_comparison', 'approve'),
      ...actionKeys('vendor_comparison', 'edit'),
    ]);
    final allowDelete = canDelete(user, 'vendor_comparison');
    final q = _search.text.trim().toLowerCase();
    final visible = _items
        .where((e) => _date.isEmpty || dateKey(e.createdAt) == _date)
        .where((e) => q.isEmpty || '${e.id} ${e.prNo} ${e.approvedVendorName} ${e.status}'.toLowerCase().contains(q))
        .toList();
    final approved = _items.where((e) => e.status.toLowerCase().contains('submit')).length;

    return ProtectedRoute(
      title: 'Vendor Comparison',
      route: '/vendor-comparison',
      child: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            ParityHeader(
              title: 'Vendor Comparison',
              description: 'Compare vendor quotations and pick the approved vendor.',
              actions: [
                IconButton(onPressed: _load, icon: const Icon(LucideIcons.refreshCw, size: 18), tooltip: 'Refresh'),
                if (canCreate(user, 'vendor_comparison'))
                  FilledButton.icon(
                    onPressed: _form,
                    icon: const Icon(LucideIcons.plus, size: 16),
                    label: const Text('New Comparison'),
                  ),
              ],
            ),
            ParityStatGrid(children: [
              ParityStat(label: 'Total Comparisons', value: '${_items.length}', icon: LucideIcons.arrowLeftRight),
              ParityStat(
                  label: 'Approved / Submitted',
                  value: '$approved',
                  icon: LucideIcons.circleCheck,
                  color: const Color(0xFF059669)),
              ParityStat(
                  label: 'Draft / Other',
                  value: '${_items.length - approved}',
                  icon: LucideIcons.clock,
                  color: const Color(0xFFD97706)),
            ]),
            ParitySearchField(
              controller: _search,
              hint: 'Search by comparison, PR no, vendor...',
              onChanged: (_) => setState(() {}),
            ),
            ParityDateField(
              label: '',
              hint: 'Filter by date',
              value: _date,
              onChanged: (v) => setState(() => _date = v),
            ),
            if (_loading)
              const ParityLoading(label: 'Loading vendor comparisons...')
            else if (_error != null)
              ParityMessage(message: _error!, error: true, onRetry: _load)
            else if (visible.isEmpty)
              const ParityMessage(message: 'No vendor comparisons yet.')
            else
              for (final item in visible)
                ParityCard(
                  onTap: () => _view(item),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Expanded(
                            child: Text('Comparison #${item.id}',
                                style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15, color: context.fg)),
                          ),
                          ParityPill.status(item.status),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text('PR ${item.prNo} · ${item.itemCount} items · ${money(item.totalAmount)}',
                          style: TextStyle(fontSize: 12, color: context.mutedFg)),
                      Text('Approved vendor: ${item.approvedVendorName}',
                          style: TextStyle(fontSize: 12, color: context.mutedFg)),
                      Text('${formatDate(item.createdAt)} · by ${createdByOf(item.raw)}',
                          style: TextStyle(fontSize: 12, color: context.mutedFg)),
                        Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            children: [
                            if (canEdit(user, 'vendor_comparison'))
                              OutlinedButton.icon(
                                onPressed: () => _form(item.id),
                                icon: const Icon(LucideIcons.pencil, size: 16),
                                label: const Text('Edit'),
                              ),
                            OutlinedButton.icon(
                              onPressed: () => _excel(item.id),
                              icon: const Icon(LucideIcons.download, size: 16),
                              label: const Text('Excel'),
                            ),
                            if (allowApprove && !item.isFinalized)
                              OutlinedButton.icon(
                                onPressed: () => _approve(item),
                                icon: const Icon(LucideIcons.circleCheck, size: 16),
                                label: const Text('Approve Vendor'),
                              ),
                            if (allowDelete)
                              TextButton.icon(
                                onPressed: () => _delete(item),
                                icon: const Icon(LucideIcons.trash2, size: 16, color: Color(0xFFC43F58)),
                                label: const Text('Delete', style: TextStyle(color: Color(0xFFC43F58))),
                              ),
                          ]),
                        ),
                    ],
                  ),
                ),
          ],
        ),
      ),
    );
  }
}

// ---------------------------------------------------------------------------
// Selected Vendors
// ---------------------------------------------------------------------------

class SelectedVendorsPage extends StatefulWidget {
  const SelectedVendorsPage({super.key});

  @override
  State<SelectedVendorsPage> createState() => _SelectedVendorsPageState();
}

class _SelectedVendorsPageState extends State<SelectedVendorsPage> {
  bool _loading = true;
  String? _error;
  List<VendorComparisonRecord> _items = [];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final projectId = context.appProject.selectedProjectId ?? '';
    setState(() {
      _loading = true;
      _error = null;
    });
    final result = await ApiClient.getJson('/api/vendor-comparison-finalize/project/$projectId');
    if (!mounted) return;
    if (result['success'] == true) {
      final list = extractList(result['data'], ['vendor_comparisons', 'finalized_vendor_comparisons']);
      setState(() {
        _items = [for (var i = 0; i < list.length; i++) VendorComparisonRecord.from(list[i], i)];
        _loading = false;
      });
    } else if (result['status'] == 404) {
      setState(() {
        _items = [];
        _loading = false;
      });
    } else {
      setState(() {
        _error = result['error']?.toString() ?? 'Unable to load selected vendors.';
        _loading = false;
      });
    }
  }

  void _view(VendorComparisonRecord record) {
    final rows = _pricelistOf(record.raw);
    showParitySheet(
      context,
      title: 'Vendor Details',
      builder: (ctx) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          ParityInfoGrid([
            MapEntry('PR No', record.prNo),
            MapEntry('Vendor', record.approvedVendorName),
            MapEntry('Contact', record.approvedVendorContact),
            MapEntry('Company', record.approvedVendorCompany),
            MapEntry('Status', record.status),
            MapEntry('Total', money(record.totalAmount)),
            MapEntry('Date', formatDate(record.createdAt)),
            MapEntry('Updated', formatDate(record.updatedAt)),
          ]),
          const ParitySectionTitle('Items'),
          ParityTable(
            rows: rows,
            columns: [
              ParityColumn('Item No', (r) => pickOr([r['item_no']])),
              ParityColumn('Item Code', (r) => pickOr([r['item_code']])),
              ParityColumn('Description', (r) => pickOr([r['item_description']])),
              ParityColumn('Qty', (r) => pickOr([r['total_qty']]), numeric: true),
              ParityColumn('Rate', (r) => money(r['rate'], symbol: false), numeric: true),
              ParityColumn('Discount %', (r) => pickOr([r['discount']], '0'), numeric: true),
              ParityColumn('SGST %', (r) => pickOr([r['sgst']], '0'), numeric: true),
              ParityColumn('CGST %', (r) => pickOr([r['cgst']], '0'), numeric: true),
              ParityColumn('Total', (r) => money(r['amount'], symbol: false), numeric: true),
            ],
          ),
          RecordHistoryPanel(
            entityType: 'vendor-comparison-finalize',
            recordId: record.id,
            source: record.raw,
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    return ProtectedRoute(
      title: 'Selected Vendors',
      route: '/vendor-comparison/selected-vendors',
      child: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            ParityHeader(
              title: 'Selected Vendors',
              description: 'Vendors finalized from vendor comparisons.',
              actions: [
                IconButton(onPressed: _load, icon: const Icon(LucideIcons.refreshCw, size: 18), tooltip: 'Refresh'),
                OutlinedButton.icon(
                  onPressed: () => context.appGo('/vendor-comparison'),
                  icon: const Icon(LucideIcons.arrowLeft, size: 16),
                  label: const Text('Comparisons'),
                ),
              ],
            ),
            if (_loading)
              const ParityLoading(label: 'Loading selected vendors...')
            else if (_error != null)
              ParityMessage(message: _error!, error: true, onRetry: _load)
            else if (_items.isEmpty)
              const ParityMessage(message: 'No selected vendors yet.')
            else
              for (final item in _items)
                ParityCard(
                  onTap: () => _view(item),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(item.approvedVendorName,
                                style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15, color: context.fg)),
                            const SizedBox(height: 4),
                            Text('${item.approvedVendorCompany} · ${item.approvedVendorContact}',
                                style: TextStyle(fontSize: 12, color: context.mutedFg)),
                            Text('PR ${item.prNo} · ${item.itemCount} items · ${money(item.totalAmount)}',
                                style: TextStyle(fontSize: 12, color: context.mutedFg)),
                          ],
                        ),
                      ),
                      ParityPill.status(item.status),
                      if (canEdit(context.appAuth.user, 'selected_vendor', actionKeys('vendor_comparison', 'edit')))
                        IconButton(
                          tooltip: 'Edit selected vendor',
                          icon: const Icon(LucideIcons.pencil, size: 18),
                          onPressed: () => _edit(item),
                        ),
                    ],
                  ),
                ),
          ],
        ),
      ),
    );
  }

  Future<void> _edit(VendorComparisonRecord record) async {
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      builder: (_) => _SelectedVendorEditor(
        comparisonId: record.id,
        projectId: context.appProject.selectedProjectId ?? '',
      ),
    );
    if (saved == true && mounted) {
      paritySnack(context, 'Selected vendor updated');
      _load();
    }
  }
}

/// Editable price row, recalculated the same way as the web's SelectedVendors page.
class _EditRow {
  final Map<String, dynamic> raw;
  final TextEditingController qtyCtrl;
  final TextEditingController rate;
  final TextEditingController discount;
  final TextEditingController sgst;
  final TextEditingController cgst;
  _EditRow(this.raw)
      : qtyCtrl = TextEditingController(text: toNum(raw['total_qty']).toString()),
        rate = TextEditingController(text: toNum(raw['rate']).toString()),
        discount = TextEditingController(text: toNum(raw['discount']).toString()),
        sgst = TextEditingController(text: toNum(raw['sgst']).toString()),
        cgst = TextEditingController(text: toNum(raw['cgst']).toString());

  num get qty => toNum(qtyCtrl.text);
  num get _base => qty * toNum(rate.text);
  num get discountAmount => _base * toNum(discount.text) / 100;
  num get taxable => (_base - discountAmount) < 0 ? 0 : _base - discountAmount;
  num get total => taxable + taxable * toNum(sgst.text) / 100 + taxable * toNum(cgst.text) / 100;

  void dispose() {
    qtyCtrl.dispose();
    rate.dispose();
    discount.dispose();
    sgst.dispose();
    cgst.dispose();
  }
}

class _SelectedVendorEditor extends StatefulWidget {
  final String comparisonId;
  final String projectId;
  const _SelectedVendorEditor({required this.comparisonId, required this.projectId});

  @override
  State<_SelectedVendorEditor> createState() => _SelectedVendorEditorState();
}

class _SelectedVendorEditorState extends State<_SelectedVendorEditor> {
  bool _loading = true;
  bool _saving = false;
  String? _error;
  Map<String, dynamic> _source = {};
  List<_EditRow> _rows = [];

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    for (final r in _rows) {
      r.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    final res = await ApiClient.getJson('/api/vendor-comparison/${widget.comparisonId}');
    if (!mounted) return;
    if (res['success'] != true) {
      setState(() {
        _loading = false;
        _error = res['error']?.toString() ?? 'Unable to load vendor comparison for editing.';
      });
      return;
    }
    final raw = extractRecord(res['data'], ['vendor_comparison']);
    setState(() {
      _source = raw;
      _rows = [for (final item in asList(raw['pricelist'])) _EditRow(asMap(item))];
      _loading = false;
    });
  }

  Future<void> _save() async {
    setState(() {
      _saving = true;
      _error = null;
    });
    final vendorId = toNum(pickFirst([_source['approved_vendor'], _source['approved_vendor_id'], _source['vendor_id']]));
    final payload = <String, dynamic>{
      ..._source,
      'project_id': toNum(pickFirst([_source['project_id'], widget.projectId])),
      'pr_no': toNum(_source['pr_no']),
      'approved_vendor': vendorId,
      'pricelist': [
        for (final r in _rows)
          {
            'vendor_id': toNum(r.raw['vendor_id']) == 0 ? vendorId : toNum(r.raw['vendor_id']),
            'vendor_name': pickFirst([r.raw['vendor_name'], _source['approved_vendor_name']]),
            'item_no': pickFirst([r.raw['item_no']]),
            'item_code': pickFirst([r.raw['item_code']]),
            'item_description': pickFirst([r.raw['item_description']]),
            'total_qty': r.qty,
            'rate': toNum(r.rate.text),
            'amount': r.total,
            'discount': toNum(r.discount.text),
            'sgst': toNum(r.sgst.text),
            'cgst': toNum(r.cgst.text),
          },
      ],
    };
    final res = await ApiClient.sendJson('PUT', '/api/vendor-comparison/${widget.comparisonId}', body: payload);
    if (!mounted) return;
    if (res['success'] == true) {
      Navigator.of(context).pop(true);
    } else {
      setState(() {
        _saving = false;
        _error = res['error']?.toString() ?? 'Unable to update selected vendor.';
      });
    }
  }

  Widget _num(TextEditingController c, String label) => TextField(
        controller: c,
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        onChanged: (_) => setState(() {}),
        decoration: InputDecoration(labelText: label, isDense: true, border: const OutlineInputBorder()),
      );

  @override
  Widget build(BuildContext context) {
    final grand = _rows.fold<num>(0, (sum, r) => sum + r.total);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.92,
        maxChildSize: 0.95,
        builder: (context, scroll) => _loading
            ? const ParityLoading(label: 'Loading vendor...')
            : ListView(
                controller: scroll,
                padding: const EdgeInsets.all(16),
                children: [
                  Text('Edit Selected Vendor', style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: context.fg)),
                  Text(pickOr([_source['approved_vendor_name'], _source['vendor_name']], ''),
                      style: TextStyle(color: context.mutedFg)),
                  const SizedBox(height: 12),
                  if (_error != null) ParityMessage(message: _error!, error: true),
                  if (_rows.isEmpty) const ParityMessage(message: 'This comparison has no price rows.'),
                  for (final r in _rows)
                    ParityCard(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text('${pickOr([r.raw['item_no']], '')} ${pickOr([r.raw['item_code']], '')}'.trim(),
                            style: TextStyle(fontWeight: FontWeight.w700, color: context.fg)),
                        Text(pickOr([r.raw['item_description']], ''),
                            maxLines: 2, overflow: TextOverflow.ellipsis, style: TextStyle(fontSize: 12, color: context.mutedFg)),
                        const SizedBox(height: 8),
                        ParityFormRow(
                          minWidth: 110,
                          children: [
                            _num(r.qtyCtrl, 'Qty'),
                            _num(r.rate, 'Rate'),
                            _num(r.discount, 'Disc %'),
                            _num(r.sgst, 'SGST %'),
                            _num(r.cgst, 'CGST %'),
                          ],
                        ),
                        const SizedBox(height: 6),
                        Text('Qty ${r.qty} · Total ${money(r.total)}', style: TextStyle(fontSize: 12, color: context.mutedFg)),
                      ]),
                    ),
                  const SizedBox(height: 8),
                  Text('Grand total: ${money(grand)}', style: TextStyle(fontWeight: FontWeight.w700, color: context.fg)),
                  const SizedBox(height: 12),
                  FilledButton(
                    onPressed: _saving || _rows.isEmpty ? null : _save,
                    child: Text(_saving ? 'Saving...' : 'Save Changes'),
                  ),
                ],
              ),
      ),
    );
  }
}
