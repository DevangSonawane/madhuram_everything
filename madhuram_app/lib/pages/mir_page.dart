// MIR list and details, ported from the web app's MIR.jsx.
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../components/parity/record_history_panel.dart';
import '../components/parity/record_list.dart';
import '../services/api_client.dart';
import '../services/pdf/inspection_sheets.dart';
import '../utils/access_control.dart';
import '../utils/mir_payload.dart';
import '../utils/riverpod_context.dart';
import 'mir_form_page.dart';

List<Rec> _items(Rec r) => extractList(r['items'] ?? r['mir_items']);
String _label(Rec r) => pickOr([mirNumber(r)], 'MIR-${mirId(r)}');
String _material(Rec r) {
  final first = _items(r).firstOrNull ?? const {};
  return pickOr([r['material_code'], r['material_to_inspect'], first['description'], first['name']]);
}

dynamic _date(Rec r) =>
    r['inspection_date_time'] ?? r['inspection_date'] ?? r['client_submission_date'] ?? r['created_at'];
String _status(Rec r) => pickOr([r['status'], r['result_name'], r['approval_code']], 'Draft');
Widget _statusPill(Rec r) {
  final s = _status(r).toLowerCase();
  return ParityPill(_status(r),
      color: s.contains('approve') || s.contains('accepted') || s.contains('clear') ? successColor : const Color(0xFFD97706));
}

Future<Rec?> _fetch(BuildContext context, String id) async {
  final res = await ApiClient.getJson('/api/mir/${Uri.encodeComponent(id)}');
  if (res['success'] == true) return extractRecord(res['data'], ['mir']);
  if (context.mounted) paritySnack(context, apiError(res, 'Unable to load MIR.'), error: true);
  return null;
}

Future<void> _pdf(BuildContext context, String id, [Rec? loaded]) async {
  final r = loaded ?? await _fetch(context, id);
  if (r == null) return;
  try {
    await shareMirPdf(r);
  } catch (_) {
    if (context.mounted) paritySnack(context, 'Unable to create the MIR PDF.', error: true);
  }
}

class MIRPage extends StatelessWidget {
  const MIRPage({super.key});

  @override
  Widget build(BuildContext context) {
    final user = context.appAuth.user;
    Future<void> form(VoidCallback reload, MirFormPage page) async {
      final saved = await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => page));
      if (saved == true) reload();
    }

    void view(Rec r) =>
        Navigator.of(context).push(MaterialPageRoute(builder: (_) => MirDetailPage(id: mirId(r))));
    return RecordListPage(
      title: 'MIR',
      description: 'Create and manage material inspection reports.',
      route: '/mir',
      searchHint: 'Search MIR no, project, material, status...',
      noun: 'MIR',
      listPath: '/api/mir/project',
      listKeys: const ['mirs', 'mir'],
      deletePath: '/api/mir',
      allowDelete: canDelete(user, 'mir'),
      idOf: mirId,
      titleOf: _label,
      dateOf: _date,
      searchText: (r) => [_label(r), r['project_name'], _material(r), _status(r), mirFormat(r)].join(' '),
      subtitleOf: (r) => _material(r),
      pillsOf: (r) => [
        _statusPill(r),
        ParityPill(mirFormats[mirFormat(r)]!),
        ParityPill('${_items(r).length} item(s)'),
        if (mirChallanNo(r).isNotEmpty) ParityPill('Challan ${mirChallanNo(r)}'),
      ],
      stats: (all) => [
        ParityStat(label: 'Total MIRs', value: '${all.length}'),
        for (final f in ['lodha', 'hiranandani'])
          ParityStat(label: mirFormats[f]!, value: '${all.where((r) => mirFormat(r) == f).length}'),
      ],
      actions: (reload) => [
        if (canCreate(user, 'mir'))
          FilledButton.icon(
            onPressed: () async {
              final format = await pickMirFormat(context);
              if (format != null && context.mounted) form(reload, MirFormPage(format: format));
            },
            icon: const Icon(LucideIcons.plus, size: 16),
            label: const Text('Create MIR'),
          ),
      ],
      onOpen: (r, reload) => view(r),
      menuOf: (r, reload) => [
        ParityMenuAction('View', LucideIcons.eye, () => view(r)),
        if (canEdit(user, 'mir')) ParityMenuAction('Edit', LucideIcons.pencil, () => form(reload, MirFormPage(id: mirId(r)))),
        if (canCreate(user, 'mir'))
          ParityMenuAction('Duplicate', LucideIcons.copy, () => form(reload, MirFormPage(id: mirId(r), duplicate: true))),
        ParityMenuAction('Download PDF', LucideIcons.download, () => _pdf(context, mirId(r))),
      ],
    );
  }
}

class MirDetailPage extends StatefulWidget {
  final String id;
  const MirDetailPage({super.key, required this.id});

  @override
  State<MirDetailPage> createState() => _MirDetailPageState();
}

class _MirDetailPageState extends State<MirDetailPage> {
  late final _record = _fetch(context, widget.id);

  @override
  Widget build(BuildContext context) => ProtectedRoute(
        title: 'MIR Details',
        route: '/mir',
        headerLeadingIcon: LucideIcons.arrowLeft,
        onHeaderLeadingPressed: () => Navigator.of(context).pop(),
        child: FutureBuilder(
          future: _record,
          builder: (context, snap) {
            if (snap.connectionState != ConnectionState.done) return const ParityLoading(label: 'Loading MIR...');
            final r = snap.data;
            if (r == null) return const ParityMessage(message: 'Unable to load MIR.', error: true);
            return ListView(children: [
              ParityHeader(title: _label(r), description: 'MIR details from the current project record.', actions: [
                FilledButton.icon(
                  onPressed: () => _pdf(context, widget.id, r),
                  icon: const Icon(LucideIcons.download, size: 16),
                  label: const Text('PDF'),
                ),
              ]),
              ParityInfoGrid([
                MapEntry('Project', pickOr([r['project_name']])),
                MapEntry('Material', _material(r)),
                MapEntry('Inspection Date', formatDate(_date(r))),
                MapEntry('Format', mirFormats[mirFormat(r)]!),
                MapEntry('Status', _status(r)),
                MapEntry('Challan No', pickOr([mirChallanNo(r)])),
                MapEntry('PO ID', pickOr([r['po_id']])),
                MapEntry('Sample ID', pickOr([r['sample_id']])),
              ]),
              ParitySectionTitle('Items (${_items(r).length})'),
              ParityTable(rows: _items(r), emptyText: 'No MIR items found.', columns: [
                ParityColumn('Item No', (i) => pickOr([i['item_no'], i['item_code']])),
                ParityColumn('Description', (i) => pickOr([i['description'], i['name']])),
                ParityColumn('Specification', (i) => pickOr([i['specification'], i['spec']])),
                ParityColumn('Brand', (i) => pickOr([i['brand_name'], i['make'], i['brand']])),
                ParityColumn('Qty', (i) => pickOr([i['qty'], i['quantity']]), numeric: true),
                ParityColumn('UOM', (i) => pickOr([i['uom'], i['unit']])),
              ]),
              RecordHistoryPanel(
                entityType: 'mir',
                recordId: widget.id,
                projectId: pickOr([r['project_id']], context.projectIdText),
                source: r,
              ),
              const SizedBox(height: 24),
            ]);
          },
        ),
      );
}
