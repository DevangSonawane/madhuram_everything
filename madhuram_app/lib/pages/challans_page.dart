// Delivery challan list and details, ported from the web app's DeliveryChallans.jsx.
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../components/parity/record_history_panel.dart';
import '../components/parity/record_list.dart';
import '../services/api_client.dart';
import '../utils/access_control.dart';
import '../utils/app_navigation.dart';
import '../utils/boq_usage.dart';
import '../utils/dc_quantity.dart';
import '../utils/riverpod_context.dart';
import 'challan_form_page.dart';
import 'mir_form_page.dart';

String _status(Rec r) => pickOr([r['status']], 'Pending Verification');
bool _verified(Rec r) => _status(r).toLowerCase().contains('verified') || _status(r).toLowerCase() == 'completed';
dynamic _date(Rec r) => r['challan_date'] ?? r['date'] ?? r['created_at'] ?? r['updated_at'];
String _label(Rec r) => pickOr([dcNumber(r)], 'DC-${dcId(r)}');

class ChallansPageFull extends StatefulWidget {
  const ChallansPageFull({super.key});

  @override
  State<ChallansPageFull> createState() => _ChallansPageFullState();
}

class _ChallansPageFullState extends State<ChallansPageFull> {
  Set<String> _withMir = {};

  Future<void> _loadMirs(BuildContext context) async {
    final res = await ApiClient.getJson('/api/mir/project/${context.projectIdText}');
    _withMir = extractList(res['data'], ['mirs', 'mir']).map(mirChallanNo).toSet()..remove('');
  }

  Future<void> _form(VoidCallback reload, {String? id, bool duplicate = false}) async {
    final saved = await Navigator.of(context)
        .push<bool>(MaterialPageRoute(builder: (_) => ChallanFormPage(id: id, duplicate: duplicate)));
    if (saved == true) reload();
  }

  Future<void> _mir(Rec r, VoidCallback reload) async {
    final format = await pickMirFormat(context);
    if (format == null || !mounted) return;
    final saved = await Navigator.of(context)
        .push<bool>(MaterialPageRoute(builder: (_) => MirFormPage(format: format, challanId: dcId(r))));
    if (saved == true) reload();
  }

  @override
  Widget build(BuildContext context) {
    final user = context.appAuth.user;
    bool hasMir(Rec r) => _withMir.contains(dcNumber(r)) || pickFirst([r['mir_no'], r['mir']]).isNotEmpty;
    return RecordListPage(
      title: 'Delivery Challans',
      description: 'Create and track delivery challans.',
      route: '/challans',
      searchHint: 'Search challan no, PO no, status...',
      noun: 'delivery challan',
      listPath: '/api/dc/project',
      listKeys: const ['delivery_challans', 'dcs', 'dc'],
      deletePath: '/api/dc',
      allowDelete: canDelete(user, 'challan'),
      beforeLoad: _loadMirs,
      idOf: dcId,
      titleOf: _label,
      dateOf: _date,
      searchText: (r) => [_label(r), dcPoNumber(r), _status(r), r['mir_no']].join(' '),
      subtitleOf: (r) => 'PO ${pickOr([dcPoNumber(r)])} · Invoice ${pickOr([r['invoice_number'], r['invoice_no']])}',
      pillsOf: (r) => [
        ParityPill(_status(r), color: _verified(r) ? successColor : const Color(0xFFD97706)),
        ParityPill('${r['item_count'] ?? dcItemsOf(r).length} item(s)'),
        if (hasMir(r)) const ParityPill('MIR created', color: successColor),
      ],
      stats: (all) => [
        ParityStat(label: 'Pending Verification', value: '${all.where((r) => !_verified(r)).length}'),
        ParityStat(
          label: 'Verified Today',
          value: '${all.where((r) => _verified(r) && dateKey(_date(r)) == todayKey()).length}',
          color: successColor,
        ),
        ParityStat(label: 'Total Deliveries', value: '${all.length}'),
      ],
      actions: (reload) => [
        if (canCreate(user, 'challan'))
          FilledButton.icon(
            onPressed: () => _form(reload),
            icon: const Icon(LucideIcons.truck, size: 16),
            label: const Text('Record New Delivery'),
          ),
      ],
      onOpen: (r, reload) =>
          Navigator.of(context).push(MaterialPageRoute(builder: (_) => ChallanDetailPage(challanId: dcId(r)))),
      menuOf: (r, reload) => [
        ParityMenuAction('View', LucideIcons.eye,
            () => Navigator.of(context).push(MaterialPageRoute(builder: (_) => ChallanDetailPage(challanId: dcId(r))))),
        if (canCreate(user, 'mir') && !hasMir(r))
          ParityMenuAction('Create MIR', LucideIcons.clipboardCheck, () => _mir(r, reload)),
        if (canEdit(user, 'challan')) ParityMenuAction('Edit', LucideIcons.pencil, () => _form(reload, id: dcId(r))),
        if (canCreate(user, 'challan'))
          ParityMenuAction('Duplicate', LucideIcons.copy, () => _form(reload, id: dcId(r), duplicate: true)),
      ],
    );
  }
}

class ChallanDetailPage extends StatefulWidget {
  final String challanId;
  const ChallanDetailPage({super.key, required this.challanId});

  @override
  State<ChallanDetailPage> createState() => _ChallanDetailPageState();
}

class _ChallanDetailPageState extends State<ChallanDetailPage> {
  Rec? _dc;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final res = await ApiClient.getJson('/api/dc/${Uri.encodeComponent(widget.challanId)}');
    if (!mounted) return;
    setState(() {
      _dc = res['success'] == true ? extractRecord(res['data'], ['delivery_challan', 'dc']) : null;
      _error = res['success'] == true ? null : apiError(res, 'Unable to load delivery challan details.');
    });
  }

  Future<void> _openInvoice(String path) async {
    final ok = await launchUrl(Uri.parse(resolveFileUrl(path)), mode: LaunchMode.externalApplication).catchError((_) => false);
    if (!ok && mounted) paritySnack(context, 'Could not open the invoice.', error: true);
  }

  @override
  Widget build(BuildContext context) {
    final dc = _dc;
    final invoice = dc == null ? '' : challanInvoice(dc);
    final items = dc == null ? const <Rec>[] : dcItemsOf(dc);
    return ProtectedRoute(
      title: 'Challan Details',
      route: '/challans',
      headerLeadingIcon: LucideIcons.arrowLeft,
      onHeaderLeadingPressed: () => Navigator.of(context).pop(),
      child: dc == null
          ? (_error == null
              ? const ParityLoading(label: 'Loading delivery challan...')
              : ParityMessage(message: _error!, error: true, onRetry: _load))
          : ListView(children: [
              ParityHeader(title: _label(dc), description: 'Delivery challan details.', actions: [
                OutlinedButton.icon(
                  onPressed: () => context.appPush('/itr', extra: {'challan_number': dcNumber(dc)}),
                  icon: const Icon(LucideIcons.fileCheck, size: 16),
                  label: const Text('ITRs'),
                ),
                if (canEdit(context.appAuth.user, 'challan'))
                  FilledButton.icon(
                    onPressed: () async {
                      final saved = await Navigator.of(context)
                          .push<bool>(MaterialPageRoute(builder: (_) => ChallanFormPage(id: widget.challanId)));
                      if (saved == true) _load();
                    },
                    icon: const Icon(LucideIcons.pencil, size: 16),
                    label: const Text('Edit'),
                  ),
              ]),
              ParityInfoGrid([
                MapEntry('Date', formatDate(_date(dc))),
                MapEntry('Status', _status(dc)),
                MapEntry('PO ID', pickOr([dcPoId(dc)])),
                MapEntry('PO Number', pickOr([dcPoNumber(dc)])),
                MapEntry('Work Order No', pickOr([dc['work_order_number'], dc['workorder_no']])),
                MapEntry('Order Date', formatDate(dc['order_date'])),
                MapEntry('Invoice Number', pickOr([dc['invoice_number'], dc['invoice_no']])),
                MapEntry('MIR', pickOr([dc['mir_no'], dc['mir']])),
                MapEntry('Items', '${items.length}'),
              ]),
              if (invoice.isNotEmpty)
                Padding(
                  padding: const EdgeInsets.only(top: 10),
                  child: OutlinedButton.icon(
                    onPressed: () => _openInvoice(invoice),
                    icon: const Icon(LucideIcons.paperclip, size: 16),
                    label: Text(fileNameOf(invoice), overflow: TextOverflow.ellipsis),
                  ),
                ),
              ParitySectionTitle('Items (${items.length})'),
              ParityTable(rows: items, emptyText: 'No items found in this challan.', columns: [
                ParityColumn('Item No', (r) => pickOr([r['item_no'], r['boq_item_code']])),
                ParityColumn('Name', (r) => pickOr([r['name'], r['item_name'], r['material_name']])),
                ParityColumn('Description', (r) => pickOr([r['description'], r['material_description']])),
                ParityColumn('Specification', (r) => pickOr([r['specification'], r['spec']])),
                ParityColumn('Brand', (r) => pickOr([r['brand_name'], r['make'], r['brand']])),
                ParityColumn('Qty', (r) => qtyText(dcQty(r)), numeric: true),
                ParityColumn('Unit', (r) => pickOr([r['unit'], r['uom'], r['UOM']])),
              ]),
              RecordHistoryPanel(
                entityType: 'dc',
                recordId: widget.challanId,
                projectId: pickOr([dc['project_id']], context.projectIdText),
                source: dc,
              ),
              const SizedBox(height: 24),
            ]),
    );
  }
}
