// Sample and installation lists, ported from the web app's SampleManagement.jsx
// and InstallationManagement.jsx.
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../services/api_client.dart';
import '../services/file_service.dart';
import '../services/pdf/material_sheets.dart';
import '../utils/access_control.dart';
import '../utils/app_navigation.dart';
import '../utils/riverpod_context.dart';
import 'installations_page.dart' show InstallationPreviewPage;
import 'quantity_form_page.dart';

/// The fields the API expects back when a sample is saved from another screen
/// (attachments, duplicate). Location details and item rows pass through as is.
Map<String, dynamic> sampleUpdateBody(
  BuildContext context,
  Map<String, dynamic> r, {
  required String sampleId,
  required List<String> files,
}) {
  final loc = asMap(r['location']);
  return {
    'sample_id': sampleId,
    'project_id': int.tryParse(pickFirst([r['project_id'], context.projectIdText])) ?? 0,
    'flats': pickFirst([r['flats'], loc['flat_no']]),
    'building_name': pickFirst([r['building_name'], r['project_name'], context.projectNameText]),
    'site_name': pickFirst([r['site_name'], r['location_name']]),
    'location': {
      'floor': pickFirst([loc['floor'], r['floor'], r['floors']]),
      'flat_no': pickFirst([loc['flat_no'], r['flats']]),
      'block': pickFirst([loc['block']]),
      'wing': pickFirst([loc['wing']]),
      'coordinates': pickFirst([loc['coordinates']]),
    },
    'work_done': pickFirst([r['work_done']]),
    'item_description': r['item_description'] is List ? r['item_description'] : asList(r['items']),
    'sample_file': files,
    'add_fields': asList(r['add_fields']),
    ...context.auditFields,
    'project_name': pickFirst([r['project_name'], context.projectNameText]),
  };
}

/// Pick files, upload them and return the stored paths (empty when cancelled).
Future<List<String>> pickAndUploadSampleFiles(BuildContext context) async {
  final files = await FileService.pickMultipleFilesWithSource(context: context);
  if (files.isEmpty || !context.mounted) return const [];
  final paths = <String>[];
  String? failed;
  await runWithProgress(context, 'Uploading...', () async {
    for (final file in files) {
      final res = await ApiClient.sendForm('POST', '/api/sample/upload', const {}, files: {
        'file': [file],
      });
      final stored = uploadedPaths(res['data']);
      if (res['success'] == true && stored.isNotEmpty) {
        paths.add(stored.first);
      } else {
        failed ??= apiError(res, 'Failed to upload ${fileNameOf(file.path)}.');
      }
    }
  });
  if (failed != null && context.mounted) paritySnack(context, failed!, error: true);
  return paths;
}

class QuantityListPage extends StatefulWidget {
  final QuantityRecord record;
  const QuantityListPage.samples({super.key}) : record = QuantityRecord.sample;
  const QuantityListPage.installations({super.key}) : record = QuantityRecord.installation;

  @override
  State<QuantityListPage> createState() => _QuantityListPageState();
}

class _QuantityListPageState extends State<QuantityListPage> {
  bool get _isSample => widget.record == QuantityRecord.sample;
  String get _noun => _isSample ? 'Sample' : 'Installation';
  String get _path => _isSample ? 'sample' : 'installation';

  final _search = TextEditingController();
  final Set<String> _selected = {};
  List<Map<String, dynamic>> _items = [];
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

  String _id(Map<String, dynamic> r) => pickFirst([r['${_path}_id'], r['id'], r['uuid']]);
  String _name(Map<String, dynamic> r) =>
      pickOr([r['${_path}_name'], r['${_path}_id'], r['name'], r['title'], r['building_name']]);
  String _building(Map<String, dynamic> r) =>
      pickOr([r['building'], r['project_name'], r['building_name']], context.projectNameText);
  String _site(Map<String, dynamic> r) {
    final loc = r['location'];
    return pickOr([
      r['site'],
      r['site_name'],
      if (loc is Map)
        [loc['coordinates'], loc['wing'], loc['block'], loc['floor'], loc['flat_no']]
            .where((e) => e != null && '$e'.isNotEmpty)
            .join(', ')
      else
        loc,
    ]);
  }

  String _floors(Map<String, dynamic> r) => pickOr([asMap(r['location'])['floor'], r['floor'], r['floors']]);
  String _flats(Map<String, dynamic> r) => pickOr([r['flats'], r['flat_count'], asMap(r['location'])['flat_no']]);
  dynamic _created(Map<String, dynamic> r) => pickFirst([r['date'], r['created_at'], r['updated_at']]);

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await ApiClient.getJson('/api/$_path/project/${context.projectIdText}');
    if (!mounted) return;
    setState(() {
      _loading = false;
      _selected.clear();
      if (res['success'] == true) {
        _items = extractList(res['data'], ['${_path}s']);
      } else {
        _items = [];
        if (res['status'] != 404) _error = apiError(res, 'Unable to load ${_path}s.');
      }
    });
  }

  Future<Map<String, dynamic>?> _fetch(String id) async {
    final res = await ApiClient.getJson('/api/$_path/${Uri.encodeComponent(id)}');
    if (res['success'] == true) return extractRecord(res['data'], [_path]);
    if (mounted) paritySnack(context, apiError(res, 'Failed to load $_path.'), error: true);
    return null;
  }

  Future<void> _open(String id) async {
    if (_isSample) {
      await context.appPush('/samples/preview', extra: id);
    } else {
      await Navigator.of(context).push(MaterialPageRoute(builder: (_) => InstallationPreviewPage(installationId: id)));
    }
    if (mounted) _load();
  }

  Future<void> _create() async {
    if (_isSample) {
      final saved = await context.appPush('/samples/create');
      if (saved == true && mounted) _load();
      return;
    }
    final choice = await showParitySheet<(InstallationSource, File?)>(
      context,
      title: 'Create Installation',
      builder: (_) => const _SourcePicker(),
    );
    if (choice == null || !mounted) return;
    final saved = await Navigator.of(context).push<bool>(MaterialPageRoute(
      builder: (_) => QuantityFormPage.installation(source: choice.$1, excelFile: choice.$2),
    ));
    if (saved == true && mounted) _load();
  }

  Future<void> _delete(Iterable<String> ids) async {
    final deleted = await bulkDeleteRecords(context, ids: ids, path: '/api/$_path', label: _path);
    if (deleted.isNotEmpty && mounted) _load();
  }

  Future<void> _pdf(String id) async {
    final record = await _fetch(id);
    if (record == null) return;
    try {
      await (_isSample ? shareSamplePdf(record) : shareInstallationPdf(record));
    } catch (e) {
      if (mounted) paritySnack(context, 'Unable to create the PDF.', error: true);
    }
  }

  Future<void> _duplicate(String id) async {
    final r = await _fetch(id);
    if (r == null || !mounted) return;
    final copyId = '${_id(r).isEmpty ? id : _id(r)} (copy)';
    Map<String, dynamic> res;
    if (_isSample) {
      res = await ApiClient.sendJson('POST', '/api/sample/create-sample',
          body: sampleUpdateBody(context, r, sampleId: copyId, files: sampleFilesOf(r)));
    } else {
      final loc = asMap(r['location']);
      final body = {
        'installation_id': copyId,
        'project_id': int.tryParse(pickFirst([r['project_id'], context.projectIdText])) ?? 0,
        'sample_id': pickFirst([r['sample_id']]),
        'flats': pickFirst([r['flats'], loc['flat_no']]),
        'building_name': pickFirst([r['building_name'], r['project_name'], context.projectNameText]),
        'site_name': pickFirst([r['site_name'], r['location_name']]),
        'location': loc.isNotEmpty
            ? loc
            : {
                'floor': pickFirst([r['floor'], r['floors']]),
                'flat_no': pickFirst([r['flats']]),
                'block': '',
                'wing': '',
                'coordinates': '',
              },
        'work_done': pickFirst([r['work_done']]),
        'item_description': r['item_description'] is List ? r['item_description'] : asList(r['items']),
        'add_fields': asList(r['add_fields']),
        ...context.auditFields,
        'project_name': pickFirst([r['project_name'], context.projectNameText]),
      };
      res = await ApiClient.sendJson('POST', '/api/installation', body: body);
    }
    if (!mounted) return;
    if (res['success'] == true) {
      paritySnack(context, '$_noun duplicated.');
      _load();
    } else {
      paritySnack(context, apiError(res, 'Unable to duplicate $_path.'), error: true);
    }
  }

  Future<void> _attach(String id) async {
    final paths = await pickAndUploadSampleFiles(context);
    if (paths.isEmpty || !mounted) return;
    final r = await _fetch(id);
    if (r == null || !mounted) return;
    final res = await ApiClient.sendJson(
      'PUT',
      '/api/sample/${Uri.encodeComponent(id)}',
      body: sampleUpdateBody(context, r, sampleId: _id(r).isEmpty ? id : _id(r), files: [...sampleFilesOf(r), ...paths]),
    );
    if (!mounted) return;
    paritySnack(
      context,
      res['success'] == true ? '${paths.length} document(s) attached.' : apiError(res, 'Unable to attach documents.'),
      error: res['success'] != true,
    );
  }

  void _menu(Map<String, dynamic> r) {
    final user = context.appAuth.user;
    final id = _id(r);
    showParityMenu(context, _name(r), [
      ParityMenuAction('Preview', LucideIcons.eye, () => _open(id)),
      ParityMenuAction('Link to Inventory', LucideIcons.link2, () => context.appPush('/inventory')),
      if (_isSample && canEdit(user, 'sample', const ['sample_attach_documents']))
        ParityMenuAction('Attach documents', LucideIcons.paperclip, () => _attach(id)),
      ParityMenuAction('Download PDF', LucideIcons.download, () => _pdf(id)),
      if (canCreate(user, _path)) ParityMenuAction('Duplicate', LucideIcons.copy, () => _duplicate(id)),
      if (canDelete(user, _path))
        ParityMenuAction('Delete', LucideIcons.trash2, () => _delete([id]), destructive: true),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final user = context.appAuth.user;
    final allowDelete = canDelete(user, _path);
    final q = _search.text.trim().toLowerCase();
    final visible = _items
        .where((r) => _date.isEmpty || dateKey(_created(r)) == _date)
        .where((r) => q.isEmpty || '${_name(r)} ${_id(r)} ${_building(r)} ${_site(r)}'.toLowerCase().contains(q))
        .toList();
    return ProtectedRoute(
      title: '${_noun}s',
      route: '/${_path}s',
      child: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            ParityHeader(
              title: '${_noun}s',
              description: 'Manage ${_path}s for ${context.projectNameText}.',
              actions: [
                IconButton(onPressed: _load, icon: const Icon(LucideIcons.refreshCw, size: 18), tooltip: 'Refresh'),
                if (canCreate(user, _path))
                  FilledButton.icon(
                    onPressed: _create,
                    icon: const Icon(LucideIcons.plus, size: 16),
                    label: Text('Create $_noun'),
                  ),
              ],
            ),
            ParitySearchField(
              controller: _search,
              hint: 'Search ID, building, site...',
              onChanged: (_) => setState(() => _limit = 50),
            ),
            ParityDateField(
              label: '',
              hint: 'Filter by created date',
              value: _date,
              onChanged: (v) => setState(() => _date = v),
            ),
            if (_loading)
              ParityLoading(label: 'Loading ${_path}s...')
            else if (_error != null)
              ParityMessage(message: _error!, error: true, onRetry: _load)
            else if (visible.isEmpty)
              ParityMessage(message: _items.isEmpty ? 'No ${_path}s yet.' : 'No ${_path}s match these filters.')
            else ...[
              if (allowDelete)
                ParitySelectionBar(
                  selected: visible.where((r) => _selected.contains(_id(r))).length,
                  total: visible.length,
                  onSelectAll: (all) => setState(() {
                    final ids = visible.map(_id);
                    all ? _selected.addAll(ids) : _selected.removeAll(ids);
                  }),
                  onDelete: () => _delete(visible.map(_id).where(_selected.contains).toList()),
                )
              else
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Text('${visible.length} record(s)', style: TextStyle(fontSize: 12, color: context.mutedFg)),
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
    final id = _id(r);
    final muted = TextStyle(fontSize: 12, color: context.mutedFg);
    return ParityCard(
      key: ValueKey(id),
      padding: EdgeInsets.fromLTRB(selectable ? 2 : 14, 10, 2, 12),
      onTap: () => _open(id),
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
              Text(_name(r), style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: context.fg)),
              const SizedBox(height: 3),
              Text('${_building(r)} · ${_site(r)}', style: muted),
              const SizedBox(height: 7),
              Wrap(spacing: 6, runSpacing: 6, children: [
                ParityPill('Floors ${_floors(r)}'),
                ParityPill('Flats ${_flats(r)}', color: successColor),
              ]),
              const SizedBox(height: 7),
              Text('Created ${formatDate(_created(r))} by ${createdByOf(r)}', style: muted),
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

/// The web's "Create Installation" popup: start from Excel or a client format.
class _SourcePicker extends StatelessWidget {
  const _SourcePicker();

  @override
  Widget build(BuildContext context) {
    Widget option(IconData icon, String title, String text, VoidCallback onTap) => ParityCard(
          onTap: onTap,
          child: Row(children: [
            Icon(icon, size: 22),
            const SizedBox(width: 14),
            Expanded(
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(title, style: TextStyle(fontWeight: FontWeight.w700, color: context.fg)),
                const SizedBox(height: 2),
                Text(text, style: TextStyle(fontSize: 12, color: context.mutedFg)),
              ]),
            ),
            const Icon(LucideIcons.chevronRight, size: 18),
          ]),
        );
    void pick(InstallationSource s, [File? f]) => Navigator.of(context).pop((s, f));
    return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
      const ParitySectionTitle('Use an Excel sheet'),
      option(LucideIcons.upload, 'Upload Excel', 'Read the items from an .xlsx or .csv file.', () async {
        final files = await pickAnyFiles(multiple: false, extensions: const ['xlsx', 'csv']);
        if (files.isNotEmpty && context.mounted) pick(InstallationSource.excel, files.first);
      }),
      option(LucideIcons.fileSpreadsheet, 'Start with blank sheet', 'Type rows, or add them from the BOQ or a sample.',
          () => pick(InstallationSource.excel)),
      const ParitySectionTitle('Or choose a client format'),
      option(LucideIcons.layers, 'Hiranandani', 'Load installation items from the project BOQ.',
          () => pick(InstallationSource.boq)),
      option(LucideIcons.flaskConical, 'Lodha', 'Select a sample to load installation details and items.',
          () => pick(InstallationSource.sample)),
      option(LucideIcons.building2, 'Rustomjee', 'Select a sample and enter the quantity used in each flat.',
          () => pick(InstallationSource.rustomjee)),
    ]);
  }
}
