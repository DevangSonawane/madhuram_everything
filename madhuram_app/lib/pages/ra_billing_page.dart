// RA bills of a project, ported from the web app's Billing.jsx.
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../services/api_client.dart';
import '../services/billing/bill_excel.dart';
import '../services/billing/bill_grid.dart';
import '../services/billing/bill_workbook.dart';
import '../services/xlsx_reader.dart';
import '../utils/access_control.dart';
import '../utils/riverpod_context.dart';
import 'bill_editor_page.dart';

class RaBillingPage extends StatefulWidget {
  const RaBillingPage({super.key});

  @override
  State<RaBillingPage> createState() => _RaBillingPageState();
}

class _RaBillingPageState extends State<RaBillingPage> {
  bool _loading = true;
  bool _working = false;
  String? _error;
  Map<String, dynamic> _project = {};
  List<Map<String, dynamic>> _boq = [];
  List<Map<String, dynamic>> _bills = [];
  String _chosen = '';
  String _raNo = '1';

  // Bills keep the builder they were made in; before the first bill the project decides.
  String get _builder => [
        if (_bills.isNotEmpty) validBuilder(_bills.last['builder']),
        validBuilder(_project['builder']),
        detectBuilder(_project),
        _chosen,
      ].firstWhere((b) => b.isNotEmpty, orElse: () => '');

  bool _may(String action) =>
      canPerform(context.appAuth.user, [...actionKeys('bill', action), ...actionKeys('billing', action)]);

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  String get _memoryKey => 'billing_builder_${context.projectIdText}';

  Future<void> _load() async {
    final id = context.projectIdText, name = context.projectNameText, memory = _memoryKey;
    setState(() {
      _loading = true;
      _error = null;
    });
    final [project, boq, bills] = await Future.wait([
      ApiClient.getJson('/api/projects/$id'),
      ApiClient.getJson('/api/boq/project/$id'),
      ApiClient.getJson('/api/billing/project/$id'),
    ]);
    final saved = (await SharedPreferences.getInstance()).getString(memory);
    if (!mounted) return;
    setState(() {
      _loading = false;
      _chosen = validBuilder(saved);
      _project = {'name': name, if (project['success'] == true) ...extractRecord(project['data'], ['project'])};
      _boq = boq['success'] == true ? extractList(boq['data'], ['boqs']) : [];
      _bills = bills['success'] == true ? extractList(bills['data'], ['bills']) : [];
      _bills.sort((a, b) => toNum(b['ra_no']).compareTo(toNum(a['ra_no'])));
      if (bills['success'] != true) {
        _error = bills['status'] == 404
            ? 'Billing is not available on the server yet. Ask for the billing API to be deployed.'
            : apiError(bills, 'Unable to load the bills.');
      }
    });
  }

  void _fail(Object message) => paritySnack(context, '$message', error: true);

  Future<void> _setBuilder(String builder) async {
    final id = context.projectIdText, memory = _memoryKey, audit = context.auditFields;
    final prefs = await SharedPreferences.getInstance();
    builder.isEmpty ? await prefs.remove(memory) : await prefs.setString(memory, builder);
    final res =
        await ApiClient.sendJson('PATCH', '/api/projects/$id/billing-details', body: {'builder': builder, ...audit});
    if (!mounted) return;
    setState(() {
      _chosen = builder;
      if (res['success'] == true) _project = {..._project, 'builder': builder};
    });
    if (res['success'] != true && builder.isEmpty) _fail(apiError(res, 'Unable to change the builder.'));
  }

  List<SheetMap> _freshSheets() => builtInBills[_builder]!(_project, _boq);

  Future<void> _create(int raNo, List<SheetMap> sheets, {String fileName = ''}) async {
    final res = await ApiClient.sendJson('POST', '/api/billing', body: {
      'project_id': int.tryParse(context.projectIdText) ?? context.projectIdText,
      'builder': _builder,
      'bill_date': todayKey(),
      'copy_from_previous': false,
      'ra_no': raNo,
      'sheets': sheets,
      if (fileName.isNotEmpty) 'file_name': fileName,
      ...extractBillData(_builder, sheets, buildBoqIndex(_boq)),
      ...context.auditFields,
    });
    if (!mounted) return;
    if (res['success'] != true) {
      _fail(apiError(res, 'Unable to create the bill.'));
      return;
    }
    await _load();
    if (!mounted) return;
    final bill = extractRecord(res['data'], ['bill']);
    if (pickFirst([bill['bill_id']]).isNotEmpty) await _open(bill);
  }

  Future<void> _run(Future<void> Function() task) async {
    setState(() => _working = true);
    try {
      await task();
    } on FormatException catch (e) {
      if (mounted) _fail(e.message);
    } catch (_) {
      if (mounted) _fail('Something went wrong. Please try again.');
    }
    if (mounted) setState(() => _working = false);
  }

  int get _firstRa => int.tryParse(_raNo.trim()) ?? 0;

  Future<void> _startFirst() => _run(() async {
        await _create(_firstRa, applyPreviousQuantities(_builder, _freshSheets(), const [], _firstRa));
      });

  Future<void> _uploadFirst() async {
    final file = (await pickAnyFiles(multiple: false, extensions: ['xlsx', 'csv'])).firstOrNull;
    if (file == null || !mounted) return;
    await _run(() async {
      final bytes = await file.readAsBytes();
      final sheets = file.path.toLowerCase().endsWith('.csv')
          ? sheetsFromCsv(utf8.decode(bytes, allowMalformed: true).replaceAll('\r', ''))
          : sheetsFromExcel(readXlsx(bytes));
      if (!mounted) return;
      await _create(_firstRa, sheets, fileName: fileNameOf(file.path));
    });
  }

  Future<void> _startNext() async {
    final latest = _bills.first;
    final ra = toNum(latest['ra_no']).toInt();
    if (latest['status'] == 'draft' &&
        !await confirmParity(context,
            title: 'Start RA ${ra + 1}', message: 'RA $ra is still a draft. Start RA ${ra + 1} anyway?', confirmText: 'Start')) {
      return;
    }
    await _run(() async {
      final res = await ApiClient.getJson('/api/billing/${latest['bill_id']}');
      if (!mounted) return;
      if (res['success'] != true) {
        _fail(apiError(res, 'Unable to start the next bill.'));
        return;
      }
      final previous = extractRecord(res['data'], ['bill']);
      await _create(ra + 1, rollBillForward(_builder, previous['sheets'], ra + 1),
          fileName: pickFirst([previous['file_name']]));
    });
  }

  Future<void> _delete(Map<String, dynamic> bill) async {
    final ra = pickOr([bill['ra_no']]);
    if (!await confirmParity(context,
            title: 'Delete bill', message: 'Delete RA $ra? This cannot be undone.', confirmText: 'Delete', destructive: true) ||
        !mounted) {
      return;
    }
    final res = await ApiClient.sendJson('DELETE', '/api/billing/${bill['bill_id']}', body: context.auditFields);
    if (!mounted) return;
    if (res['success'] == true) {
      paritySnack(context, 'RA $ra deleted');
      _load();
    } else {
      _fail(apiError(res, 'Unable to delete the bill.'));
    }
  }

  Future<void> _open(Map<String, dynamic> bill) async {
    await Navigator.of(context).push(MaterialPageRoute(
      builder: (_) => BillEditorPage(
        billId: '${bill['bill_id']}',
        builder: _builder,
        allowEdit: _may('edit') || _may('create'),
        allowStatus: _may('approve') || _may('edit'),
        findBoqId: buildBoqIndex(_boq),
        rebuild: builtInBills.containsKey(_builder) ? () async => _freshSheets() : null,
      ),
    ));
    if (mounted) _load();
  }

  @override
  Widget build(BuildContext context) {
    final builder = _builder;
    final ready = !_loading && _error == null;
    return ProtectedRoute(
      title: 'Billing',
      route: '/billing',
      child: RefreshIndicator(
        onRefresh: _load,
        child: ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
          ParityHeader(
            title: builder.isEmpty ? 'Billing' : 'Billing · ${billBuilders[builder]}',
            description: 'RA bills built from the project details and BOQ.',
            actions: [
              IconButton(onPressed: _load, icon: const Icon(LucideIcons.refreshCw, size: 18), tooltip: 'Refresh'),
              if (ready && _bills.isEmpty && builder.isNotEmpty && _may('create'))
                OutlinedButton(onPressed: () => _setBuilder(''), child: const Text('Change builder')),
              if (ready && _bills.isNotEmpty && _may('create'))
                FilledButton.icon(
                  onPressed: _working ? null : _startNext,
                  icon: const Icon(LucideIcons.plus, size: 16),
                  label: Text(_working ? 'Starting...' : 'Start RA ${toNum(_bills.first['ra_no']).toInt() + 1}'),
                ),
            ],
          ),
          if (_loading)
            const ParityLoading(label: 'Loading bills...')
          else if (_error != null)
            ParityMessage(message: _error!, error: true, onRetry: _load)
          else if (_bills.isNotEmpty)
            ..._list()
          else if (!_may('create'))
            const ParityMessage(message: 'No RA bills yet for this project.')
          else if (builder.isEmpty)
            ..._picker()
          else
            _start(builder),
          const SizedBox(height: 24),
        ]),
      ),
    );
  }

  List<Widget> _picker() => [
        const ParitySectionTitle('Which builder is this project for?'),
        Text("The project details don't name the developer, so pick it once and the bills open in that builder's format.",
            style: TextStyle(color: context.mutedFg)),
        const SizedBox(height: 12),
        for (final b in billBuilders.entries)
          ParityCard(
            onTap: () => _setBuilder(b.key),
            child: Text(b.value, style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: context.fg)),
          ),
      ];

  Widget _start(String builder) {
    final title = billBuilders[builder]!, builtIn = builtInBills.containsKey(builder), ok = _firstRa > 0;
    return ParityCard(
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text('Start billing', style: TextStyle(fontSize: 17, fontWeight: FontWeight.w700, color: context.fg)),
        const SizedBox(height: 6),
        Text(
            'No bills yet for this project. If earlier RA bills were sent outside the app, start from the next RA number '
            'and enter the previous quantities in its sheet. Later bills carry them forward.',
            style: TextStyle(color: context.mutedFg)),
        const SizedBox(height: 14),
        ParityField(
            label: 'First RA number', value: _raNo, number: true, onChanged: (v) => setState(() => _raNo = v)),
        if (!ok) const Text('Enter a whole number, 1 or more.', style: TextStyle(color: dangerColor, fontSize: 12)),
        const SizedBox(height: 8),
        FilledButton.icon(
          onPressed: _working || !ok ? null : builtIn ? _startFirst : _uploadFirst,
          icon: Icon(builtIn ? LucideIcons.plus : LucideIcons.upload, size: 16),
          label: Text(_working
              ? 'Creating...'
              : builtIn
                  ? 'Create RA $_firstRa in $title format'
                  : 'Upload the $title billing Excel'),
        ),
        const SizedBox(height: 6),
        Text(builtIn ? 'Built from the project details and BOQ.' : 'An .xlsx or .csv file. It becomes RA $_firstRa.',
            style: TextStyle(fontSize: 12, color: context.mutedFg)),
      ]),
    );
  }

  List<Widget> _list() {
    final latest = _bills.first;
    final muted = TextStyle(fontSize: 12, color: context.mutedFg);
    return [
      ParityStatGrid(children: [
        ParityStat(label: 'RA bills', value: '${_bills.length}', icon: LucideIcons.receipt),
        ParityStat(
            label: 'Cumulative billed',
            value: money(latest['cumulative_amount']),
            icon: LucideIcons.trendingUp,
            color: successColor),
      ]),
      for (final bill in _bills)
        ParityCard(
          onTap: () => _open(bill),
          child: Row(children: [
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Row(children: [
                  Text('RA ${pickOr([bill['ra_no']])}',
                      style: TextStyle(fontWeight: FontWeight.w700, fontSize: 15, color: context.fg)),
                  if (bill['is_final'] == true) Text('  Final', style: muted),
                  const Spacer(),
                  ParityPill.status(billStatusLabels['${bill['status']}'] ?? 'Draft'),
                ]),
                const SizedBox(height: 6),
                Text('This bill ${money(bill['this_bill_amount'])} · With GST ${money(bill['total_with_gst'])}', style: muted),
                Text('Cumulative ${money(bill['cumulative_amount'])} · ${formatDate(bill['bill_date'])}', style: muted),
                if (pickFirst([bill['updated_at']]).isNotEmpty)
                  Text('Saved ${formatDateTime(bill['updated_at'])} by ${pickOr([bill['updated_by_name'], bill['created_by_name']])}',
                      style: muted),
              ]),
            ),
            if (identical(bill, latest) && bill['status'] == 'draft' && _may('delete'))
              IconButton(
                tooltip: 'Delete',
                onPressed: _working ? null : () => _delete(bill),
                icon: const Icon(LucideIcons.trash2, size: 18, color: dangerColor),
              ),
          ]),
        ),
    ];
  }
}
