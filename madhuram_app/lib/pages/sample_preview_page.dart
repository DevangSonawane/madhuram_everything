// Sample details, BOQ usage summary and attachments, ported from the web app's
// SamplePreview.jsx.
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:url_launcher/url_launcher.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/line_items.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../components/parity/record_history_panel.dart';
import '../services/api_client.dart';
import '../services/pdf/material_sheets.dart';
import '../utils/access_control.dart';
import '../utils/app_navigation.dart';
import '../utils/boq_usage.dart';
import '../utils/riverpod_context.dart';
import 'quantity_form_page.dart' show sampleFilesOf;
import 'quantity_list_page.dart' show pickAndUploadSampleFiles, sampleUpdateBody;

class SamplePreviewPage extends StatefulWidget {
  final String sampleId;
  const SamplePreviewPage({super.key, required this.sampleId});

  @override
  State<SamplePreviewPage> createState() => _SamplePreviewPageState();
}

class _SamplePreviewPageState extends State<SamplePreviewPage> {
  Map<String, dynamic>? _sample;
  List<SampleUsageRow> _usage = const [];
  List<String> _files = [];
  String? _error;
  String? _usageError;
  bool _loading = true;
  bool _usageLoading = true;
  bool _filesChanged = false;
  bool _savingFiles = false;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _usageLoading = true;
      _error = null;
      _usageError = null;
    });
    final res = await ApiClient.getJson('/api/sample/${Uri.encodeComponent(widget.sampleId)}');
    if (!mounted) return;
    if (res['success'] != true) {
      setState(() {
        _loading = false;
        _error = apiError(res, 'Unable to load sample preview.');
      });
      return;
    }
    final sample = extractRecord(res['data'], ['sample']);
    setState(() {
      _loading = false;
      _sample = sample;
      _files = sampleFilesOf(sample);
      _filesChanged = false;
    });
    await _loadUsage(sample);
  }

  Future<void> _loadUsage(Map<String, dynamic> sample) async {
    final id = Uri.encodeComponent(widget.sampleId);
    final failed = <String>[];

    Future<List<Map<String, dynamic>>> linked(String path, List<String> keys) async {
      final res = await ApiClient.getJson('/api/$path/sample/$id');
      if (res['success'] == true) {
        final list = extractList(res['data'], keys);
        // A single linked record may come back as an object instead of a list.
        final single = list.isEmpty ? asMap(asMap(res['data'])[path]) : const <String, dynamic>{};
        return single.isNotEmpty ? [single] : list;
      }
      if (res['status'] != 404) failed.add(path.toUpperCase());
      return const [];
    }

    final results = await Future.wait([
      linked('pr', ['purchase_requests', 'prs', 'pr']),
      linked('po', ['purchase_orders', 'pos', 'po']),
      linked('dc', ['delivery_challans', 'dcs', 'dc']),
      linked('mir', ['mirs', 'mir']),
      linked('itr', ['itrs', 'itr', 'inventory_items']),
      linked('installation', ['installations', 'installation']),
      fetchProjectBoq(context.projectIdText).catchError((_) => <Map<String, dynamic>>[]),
    ]);
    if (!mounted) return;
    setState(() {
      _usageLoading = false;
      _usage = buildSampleUsage(
        extractList(sample['item_description'] is List ? sample['item_description'] : sample['items']),
        SampleDownstream(
          prs: results[0],
          pos: results[1],
          dcs: results[2],
          mirs: results[3],
          itrs: results[4],
          installations: results[5],
        ),
        results[6],
      );
      // Zeros would look like "nothing used", so say which counts are missing.
      if (failed.isNotEmpty) _usageError = 'Could not load ${failed.join(', ')} records, so those columns may be low.';
    });
  }

  Future<void> _exportUsage({required bool print}) async {
    final s = {..._sample!, 'project_name': pickFirst([_sample!['project_name'], context.projectNameText])};
    try {
      final doc = await buildUsageSummaryPdf(s, _usage);
      print ? await doc.print('BOQ Usage Summary') : await doc.share(usageSummaryName(s));
    } catch (_) {
      if (mounted) paritySnack(context, 'Unable to create the PDF.', error: true);
    }
  }

  Future<void> _saveFiles() async {
    setState(() => _savingFiles = true);
    final s = _sample!;
    final res = await ApiClient.sendJson(
      'PUT',
      '/api/sample/${Uri.encodeComponent(widget.sampleId)}',
      body: sampleUpdateBody(context, s, sampleId: pickFirst([s['sample_id'], s['id'], widget.sampleId]), files: _files),
    );
    if (!mounted) return;
    setState(() => _savingFiles = false);
    if (res['success'] == true) {
      paritySnack(context, 'Attachments updated.');
      _load();
    } else {
      paritySnack(context, apiError(res, 'Unable to update attachments.'), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = context.appAuth.user;
    final allowEdit = canEdit(user, 'sample');
    final allowFiles = canEdit(user, 'sample', const ['sample_attach_documents']);
    return ProtectedRoute(
      title: 'Sample Preview',
      route: '/samples',
      headerLeadingIcon: LucideIcons.arrowLeft,
      onHeaderLeadingPressed: () async {
        if (!await Navigator.maybePop(context) && context.mounted) context.appGo('/samples');
      },
      child: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            ParityHeader(
              title: 'Sample Preview',
              description: 'ID: ${pickOr([_sample?['sample_id'], widget.sampleId])}',
              actions: [
                if (allowEdit)
                  OutlinedButton.icon(
                    onPressed: _sample == null
                        ? null
                        : () async {
                            final saved = await context.appPush('/samples/edit', extra: widget.sampleId);
                            if (saved == true && mounted) _load();
                          },
                    icon: const Icon(LucideIcons.pencil, size: 16),
                    label: const Text('Edit'),
                  ),
                FilledButton.icon(
                  onPressed: _sample == null
                      ? null
                      : () => shareSamplePdf(_sample!).catchError((_) {
                            if (context.mounted) paritySnack(context, 'Unable to create the PDF.', error: true);
                          }),
                  icon: const Icon(LucideIcons.download, size: 16),
                  label: const Text('Download PDF'),
                ),
              ],
            ),
            if (_loading)
              const ParityLoading(label: 'Loading sample preview...')
            else if (_error != null)
              ParityMessage(message: _error!, error: true, onRetry: _load)
            else ...[
              _info(_sample!),
              _usageSection(),
              _attachments(allowFiles),
              RecordHistoryPanel(
                entityType: 'sample',
                recordId: pickFirst([_sample!['id'], _sample!['sample_id']]),
                projectId: context.projectIdText,
                source: _sample!,
              ),
            ],
            const SizedBox(height: 24),
          ],
        ),
      ),
    );
  }

  Widget _info(Map<String, dynamic> s) {
    final loc = asMap(s['location']);
    return ParityInfoGrid([
      MapEntry('Project ID', pickOr([s['project_id']])),
      MapEntry('Building', pickOr([s['building_name'], s['project_name'], context.projectNameText])),
      MapEntry('Site', pickOr([s['site_name'], s['location_name'], loc['coordinates']])),
      MapEntry('Flats', pickOr([s['flats'], loc['flat_no']])),
      MapEntry('Floors', pickOr([loc['floor'], s['floor'], s['floors']])),
      MapEntry('Block', pickOr([loc['block']])),
      MapEntry('Wing', pickOr([loc['wing']])),
      MapEntry('Coordinates', pickOr([loc['coordinates']])),
      MapEntry('Work Done', pickOr([s['work_done']])),
    ]);
  }

  Widget _usageSection() => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        ParitySectionTitle('BOQ Usage Summary (${_usage.length})'),
        Wrap(spacing: 8, children: [
          OutlinedButton.icon(
            onPressed: _usageLoading ? null : () => _exportUsage(print: true),
            icon: const Icon(LucideIcons.printer, size: 16),
            label: const Text('Print'),
          ),
          OutlinedButton.icon(
            onPressed: _usageLoading ? null : () => _exportUsage(print: false),
            icon: const Icon(LucideIcons.download, size: 16),
            label: const Text('Download PDF'),
          ),
        ]),
        const SizedBox(height: 10),
        if (_usageError != null) ParityMessage(message: _usageError!, error: true, onRetry: _load),
        if (_usageLoading)
          const ParityLoading(label: 'Working out usage...')
        else
          ParityTable(
            emptyText: 'No BOQ usage items found.',
            rows: [for (final u in _usage) u.toMap()],
            columns: [
              ParityColumn('Item No', (r) => '${r['itemNo']}'),
              ParityColumn('Item Code', (r) => '${r['itemCode']}'),
              ParityColumn('Description', (r) => '${r['description']}'),
              for (final (key, label) in const [
                ('samples', 'Samples'),
                ('pr', 'PR'),
                ('po', 'PO'),
                ('dc', 'DC'),
                ('mir', 'MIR'),
                ('itr', 'ITR'),
                ('installation', 'Installation'),
              ])
                ParityColumn(label, (r) => qtyText(toNum(r[key])), numeric: true),
            ],
          ),
      ]);

  Widget _attachments(bool allowed) => Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        ParitySectionTitle(
          'Attachments (${_files.length})',
          trailing: !allowed
              ? null
              : TextButton.icon(
                  onPressed: () async {
                    final added = await pickAndUploadSampleFiles(context);
                    if (added.isEmpty || !mounted) return;
                    setState(() {
                      _files.addAll(added);
                      _filesChanged = true;
                    });
                  },
                  icon: const Icon(LucideIcons.plus, size: 16),
                  label: const Text('Add'),
                ),
        ),
        if (_files.isEmpty) const ParityMessage(message: 'No attachment found'),
        for (final path in _files)
          ParityCard(
            padding: const EdgeInsets.only(left: 14),
            onTap: () => _openFile(path),
            child: Row(children: [
              const Icon(LucideIcons.paperclip, size: 16),
              const SizedBox(width: 10),
              Expanded(child: Text(fileNameOf(path), overflow: TextOverflow.ellipsis)),
              IconButton(
                tooltip: 'Download',
                icon: const Icon(LucideIcons.download, size: 17),
                onPressed: () => _openFile(path),
              ),
              if (allowed)
                IconButton(
                  tooltip: 'Remove',
                  icon: const Icon(LucideIcons.trash2, size: 17, color: dangerColor),
                  onPressed: () => setState(() {
                    _files.remove(path);
                    _filesChanged = true;
                  }),
                ),
            ]),
          ),
        if (_filesChanged)
          FilledButton(
            onPressed: _savingFiles ? null : _saveFiles,
            child: Text(_savingFiles ? 'Saving...' : 'Save Attachments'),
          ),
      ]);

  Future<void> _openFile(String path) async {
    final ok = await launchUrl(Uri.parse(resolveFileUrl(path)), mode: LaunchMode.externalApplication)
        .catchError((_) => false);
    if (!ok && mounted) paritySnack(context, 'Could not open the attachment.', error: true);
  }
}
