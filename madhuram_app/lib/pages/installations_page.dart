// Installation details, ported from the web app's InstallationPreview.jsx.
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../components/parity/record_history_panel.dart';
import '../services/api_client.dart';
import '../services/file_service.dart';
import '../services/item_sheet.dart';
import '../services/pdf/material_sheets.dart';
import '../utils/access_control.dart';
import '../utils/boq_usage.dart';
import '../utils/riverpod_context.dart';
import 'quantity_form_page.dart';

class InstallationPreviewPage extends StatefulWidget {
  final String installationId;
  const InstallationPreviewPage({super.key, required this.installationId});

  @override
  State<InstallationPreviewPage> createState() => _InstallationPreviewPageState();
}

class _InstallationPreviewPageState extends State<InstallationPreviewPage> {
  bool _loading = true;
  String? _error;
  Map<String, dynamic> _data = {};

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final result = await ApiClient.getJson('/api/installation/${Uri.encodeComponent(widget.installationId)}');
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (result['success'] == true) {
        _error = null;
        _data = extractRecord(result['data'], ['installation']);
      } else {
        _error = result['error']?.toString() ?? 'Unable to load installation preview.';
      }
    });
  }

  Future<void> _excel(List<Map<String, dynamic>> items) async {
    final path = await FileService.saveFileAs(
      filename: 'installation-${pickOr([_data['installation_id'], _data['id']], 'items')}.xlsx',
      bytes: itemsToXlsx([
        for (final i in items) {...i, 'total_quantity': pickFirst([i['issued_qty'], i['boq_issued_qty']])},
      ], sheetName: 'Installation Items'),
    );
    if (mounted && path != null) paritySnack(context, 'Excel file saved.');
  }

  @override
  Widget build(BuildContext context) {
    final s = _data;
    final location = asMap(s['location']);
    final items = extractList(s['item_description'] is List ? s['item_description'] : s['items']);
    return ProtectedRoute(
      title: 'Installation Preview',
      route: '/installations',
      headerLeadingIcon: LucideIcons.arrowLeft,
      onHeaderLeadingPressed: () => Navigator.of(context).pop(),
      child: _loading
          ? const ParityLoading(label: 'Loading installation preview...')
          : _error != null
              ? ParityMessage(message: _error!, error: true, onRetry: _load)
              : ListView(
                  children: [
                    ParityHeader(
                      title: 'Installation Preview',
                      description: 'ID: ${pickOr([s['installation_id'], s['id']])}',
                      actions: [
                        if (canEdit(context.appAuth.user, 'installation'))
                          OutlinedButton.icon(
                            onPressed: () async {
                              final saved = await Navigator.of(context).push<bool>(MaterialPageRoute(
                                builder: (_) => QuantityFormPage.installation(
                                    id: pickFirst([s['installation_id'], widget.installationId])),
                              ));
                              if (saved == true && mounted) _load();
                            },
                            icon: const Icon(LucideIcons.pencil, size: 16),
                            label: const Text('Edit'),
                          ),
                        OutlinedButton.icon(
                          onPressed: () => _excel(items),
                          icon: const Icon(LucideIcons.fileSpreadsheet, size: 16),
                          label: const Text('Download Excel'),
                        ),
                        FilledButton.icon(
                          onPressed: () => shareInstallationPdf(s).catchError((_) {
                            if (context.mounted) paritySnack(context, 'Unable to create the PDF.', error: true);
                          }),
                          icon: const Icon(LucideIcons.download, size: 16),
                          label: const Text('Download PDF'),
                        ),
                      ],
                    ),
                    ParityInfoGrid([
                      MapEntry('Installation', pickOr([s['installation_no'], s['installation_id'], s['id']])),
                      MapEntry('Project ID', pickOr([s['project_id']])),
                      MapEntry('Sample ID', pickOr([s['sample_id']])),
                      MapEntry('Building',
                          pickOr([s['building_name'], s['project_name'], context.appProject.selectedProjectName])),
                      MapEntry('Site', pickOr([s['site_name'], s['location_name'], location['coordinates']])),
                      MapEntry('Flats', pickOr([s['flats'], location['flat_no']])),
                      MapEntry('Floors', pickOr([location['floor'], s['floor'], s['floors']])),
                      MapEntry('Block', pickOr([location['block']])),
                      MapEntry('Wing', pickOr([location['wing']])),
                      MapEntry('Coordinates', pickOr([location['coordinates']])),
                      MapEntry('Work Done', pickOr([s['work_done']])),
                      MapEntry('Created By', createdByOf(s)),
                      MapEntry('Created', formatDateTime(pickFirst([s['created_at'], s['date']]))),
                      MapEntry('Updated By', updatedByOf(s)),
                      MapEntry('Updated', formatDateTime(s['updated_at'])),
                    ]),
                    ParitySectionTitle('Items (${items.length})'),
                    ParityTable(
                      emptyText: 'No installation items found.',
                      rows: items,
                      columns: [
                        ParityColumn('Sr No', (r) => pickOr([r['sr_no']])),
                        ParityColumn('Item No', (r) => pickOr([r['item_no']])),
                        ParityColumn('Item Code', (r) => pickOr([r['item_code']])),
                        ParityColumn('Item Name', (r) => pickOr([r['item_name']])),
                        ParityColumn('Description', (r) => pickOr([r['description']])),
                        ParityColumn('Specification', (r) => pickOr([r['specification']])),
                        ParityColumn('Brand', (r) => pickOr([r['brand_name']])),
                        ParityColumn('Unit', (r) => pickOr([r['unit']])),
                        ParityColumn('Quantity', (r) => pickOr([r['quantity']]), numeric: true),
                        ParityColumn('Issued Qty', (r) => pickOr([r['issued_qty'], r['boq_issued_qty']]), numeric: true),
                        ParityColumn('Value', (r) => pickOr([r['value']]), numeric: true),
                        ParityColumn('Flats', (r) {
                          final flats = asList(r['flats']);
                          if (flats.isEmpty) return pickOr([r['flats']]);
                          return flats.map((f) {
                            if (f is! Map) return '$f';
                            return '${pickOr([f['flat_no']])}: C+K ${qtyText(toNum(f['C+K']))}, M ${qtyText(toNum(f['M']))}';
                          }).join('\n');
                        }),
                      ],
                    ),
                    RecordHistoryPanel(
                      entityType: 'installation',
                      recordId: pickFirst([s['id'], s['installation_id']]),
                      projectId: context.projectIdText,
                      source: s,
                    ),
                    const SizedBox(height: 24),
                  ],
                ),
    );
  }
}
