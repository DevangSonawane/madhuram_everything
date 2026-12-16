// Vendor directory, ported from the web app's Vendors.jsx. Price lists are kept from mobile.
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../components/parity/record_history_panel.dart';
import '../services/api_client.dart';
import '../utils/access_control.dart';
import '../utils/app_navigation.dart';
import '../utils/riverpod_context.dart';

typedef _Json = Map<String, dynamic>;

String _id(_Json v) => pickFirst([v['id'], v['vendor_id']]);
String _company(_Json v) =>
    pickOr([v['vendor_company_name'], v['company_name'], v['company'], v['vendor_name'], v['name']], 'Vendor');
String _location(_Json v) {
  final place = v['location'] is Map ? v['location'] : v['address'];
  if (place is Map) {
    return ['address', 'line1', 'line2', 'area', 'city', 'state', 'country', 'pincode']
        .map((k) => pickFirst([place[k]]))
        .where((s) => s.isNotEmpty)
        .join(', ');
  }
  return pickFirst([v['location'], v['address'], v['full_address'], v['registered_address'], v['billing_address'], v['city']]);
}

bool _blocked(_Json v) =>
    pickFirst([v['status'], v['vendor_status']]).toLowerCase().contains('block') || v['is_blocked'] == true;

List<_Json> vendorContacts(_Json v) {
  final saved = asList(v['vendor_details']).whereType<Map>().map(asMap).toList();
  return [
    for (final c in saved.isEmpty ? [v] : saved)
      {
        'vendor_name': pickFirst([c['vendor_name'], c['name']]),
        'vendor_email': pickFirst([c['vendor_email'], c['email'], c['email_address']]),
        'mobile_number': pickFirst([c['mobile_number'], c['phone'], c['phone_number'], c['mobile']]),
      },
  ];
}

Widget _pill(_Json v) => ParityPill(_blocked(v) ? 'Blocked' : 'Active', color: _blocked(v) ? dangerColor : successColor);

class VendorsPage extends StatefulWidget {
  const VendorsPage({super.key});

  @override
  State<VendorsPage> createState() => _VendorsPageState();
}

class _VendorsPageState extends State<VendorsPage> {
  final _search = TextEditingController();
  List<_Json> _vendors = [];
  String _status = 'All';
  String? _error;
  bool _loading = true;
  int _limit = 50;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final res = await ApiClient.getJson('/api/vendors');
    if (!mounted) return;
    setState(() {
      _loading = false;
      _vendors = res['success'] == true ? extractList(res['data'], ['vendors']) : [];
      _error = res['success'] == true || res['status'] == 404 ? null : apiError(res, 'Unable to load vendors.');
    });
  }

  Future<void> _form([String? id]) async {
    final saved =
        await Navigator.of(context).push<bool>(MaterialPageRoute(builder: (_) => VendorFormPage(id: id)));
    if (saved == true) _load();
  }

  Future<void> _delete(_Json v) async {
    if (!await confirmParity(context,
        title: 'Delete Vendor', message: 'Delete ${_company(v)}? This cannot be undone.', confirmText: 'Delete', destructive: true)) {
      return;
    }
    final res = await ApiClient.sendJson('DELETE', '/api/vendors/${_id(v)}');
    if (!mounted) return;
    if (res['success'] == true) {
      paritySnack(context, 'Vendor deleted.');
      _load();
    } else {
      paritySnack(context, apiError(res, 'Unable to delete vendor.'), error: true);
    }
  }

  void _view(_Json v) => showParitySheet(
        context,
        title: _company(v),
        builder: (sheet) => FutureBuilder(
          future: ApiClient.getJson('/api/vendors/${_id(v)}'),
          builder: (_, snap) {
            if (!snap.hasData) return const ParityLoading(label: 'Loading vendor...');
            final res = snap.data!;
            if (res['success'] != true) {
              return ParityMessage(message: apiError(res, 'Unable to load vendor details.'), error: true);
            }
            final d = extractRecord(res['data'], ['vendor']);
            return Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              ParityInfoGrid([
                MapEntry('Company Name', _company(d)),
                MapEntry('Location', pickOr([_location(d)])),
                MapEntry('Status', _blocked(d) ? 'Blocked' : 'Active'),
              ]),
              const ParitySectionTitle('Vendor Contacts'),
              ParityTable(rows: vendorContacts(d), columns: [
                ParityColumn('Name', (c) => pickOr([c['vendor_name']])),
                ParityColumn('Email', (c) => pickOr([c['vendor_email']])),
                ParityColumn('Mobile', (c) => pickOr([c['mobile_number']])),
              ]),
              RecordHistoryPanel(
                  entityType: 'vendors', recordId: _id(v), projectId: context.projectIdText, source: d),
            ]);
          },
        ),
      );

  void _prices(_Json v, {bool latest = false}) =>
      context.appPush(latest ? '/vendors/view-price' : '/vendors/price-lists', extra: {
        'vendorId': _id(v),
        'projectId': pickOr([v['project_id']], context.projectIdText),
        'openLatest': latest,
      });

  @override
  Widget build(BuildContext context) {
    final user = context.appAuth.user;
    final blocked = _vendors.where(_blocked).length;
    final q = _search.text.trim().toLowerCase();
    final visible = _vendors
        .where((v) => _status == 'All' || _blocked(v) == (_status == 'Blocked'))
        .where((v) => [
              _company(v),
              _location(v),
              for (final c in vendorContacts(v)) ...c.values,
            ].join(' ').toLowerCase().contains(q))
        .toList();
    final muted = TextStyle(fontSize: 12, color: context.mutedFg);
    return ProtectedRoute(
      title: 'Vendors',
      route: '/vendors',
      child: RefreshIndicator(
        onRefresh: _load,
        child: ListView(physics: const AlwaysScrollableScrollPhysics(), children: [
          ParityHeader(title: 'Vendors', description: 'Manage vendors in one place.', actions: [
            if (canCreate(user, 'vendor'))
              FilledButton.icon(onPressed: _form, icon: const Icon(LucideIcons.plus, size: 16), label: const Text('Add Vendor')),
          ]),
          ParityStatGrid(children: [
            ParityStat(label: 'Total Vendors', value: '${_vendors.length}'),
            ParityStat(label: 'Active', value: '${_vendors.length - blocked}', color: successColor),
            ParityStat(label: 'Blocked', value: '$blocked', color: dangerColor),
          ]),
          ParitySearchField(
              controller: _search, hint: 'Search vendor, contact, location...', onChanged: (_) => setState(() => _limit = 50)),
          Wrap(spacing: 8, children: [
            for (final s in ['All', 'Active', 'Blocked'])
              ChoiceChip(label: Text(s), selected: _status == s, onSelected: (_) => setState(() => _status = s)),
          ]),
          const SizedBox(height: 10),
          if (_loading)
            const ParityLoading(label: 'Loading vendors...')
          else if (_error != null)
            ParityMessage(message: _error!, error: true, onRetry: _load)
          else if (visible.isEmpty)
            ParityMessage(message: _vendors.isEmpty ? 'No vendors yet.' : 'No vendors match the current filters.')
          else
            for (final v in visible.take(_limit))
              () {
                final contacts = vendorContacts(v);
                return ParityCard(
                  padding: const EdgeInsets.fromLTRB(14, 12, 2, 12),
                  onTap: () => _view(v),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    Expanded(
                      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                        Text(_company(v), style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700, color: context.fg)),
                        Text(
                            [
                              '${contacts.length} contact${contacts.length == 1 ? '' : 's'}',
                              pickFirst([contacts.first['vendor_email'], v['vendor_email']]),
                              pickFirst([contacts.first['mobile_number']]),
                            ].where((s) => s.isNotEmpty).join(' · '),
                            style: muted),
                        if (_location(v).isNotEmpty) Text(_location(v), style: muted),
                        const SizedBox(height: 6),
                        _pill(v),
                      ]),
                    ),
                    IconButton(
                      tooltip: 'Actions',
                      icon: const Icon(LucideIcons.ellipsisVertical, size: 18),
                      onPressed: () => showParityMenu(context, _company(v), [
                        ParityMenuAction('View', LucideIcons.eye, () => _view(v)),
                        if (canEdit(user, 'vendor')) ParityMenuAction('Edit', LucideIcons.pencil, () => _form(_id(v))),
                        ParityMenuAction('Price lists', LucideIcons.fileText, () => _prices(v)),
                        ParityMenuAction('Latest price', LucideIcons.indianRupee, () => _prices(v, latest: true)),
                        if (canDelete(user, 'vendor'))
                          ParityMenuAction('Delete', LucideIcons.trash2, () => _delete(v), destructive: true),
                      ]),
                    ),
                  ]),
                );
              }(),
          if (visible.length > _limit)
            TextButton(
                onPressed: () => setState(() => _limit += 50), child: Text('Show more (${visible.length - _limit} left)')),
          const SizedBox(height: 24),
        ]),
      ),
    );
  }
}

class VendorFormPage extends StatefulWidget {
  final String? id;
  const VendorFormPage({super.key, this.id});

  @override
  State<VendorFormPage> createState() => _VendorFormPageState();
}

class _VendorFormPageState extends State<VendorFormPage> {
  List<_Json> _contacts = [vendorContacts({}).first];
  String _company = '', _place = '', _status = 'active';
  String? _error;
  bool _saving = false;
  late bool _loading = widget.id != null;

  @override
  void initState() {
    super.initState();
    if (widget.id != null) _load();
  }

  Future<void> _load() async {
    final res = await ApiClient.getJson('/api/vendors/${Uri.encodeComponent(widget.id!)}');
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res['success'] != true) {
        _error = apiError(res, 'Unable to load vendor details.');
        return;
      }
      final d = extractRecord(res['data'], ['vendor']);
      _contacts = vendorContacts(d);
      _company = pickFirst([d['vendor_company_name'], d['company_name'], d['company']]);
      _place = _location(d);
      _status = _blocked(d) ? 'blocked' : 'active';
    });
  }

  Future<void> _save() async {
    final named = _contacts.where((c) => '${c['vendor_name']}'.trim().isNotEmpty).toList();
    final problem = _company.trim().isEmpty
        ? 'Vendor company name is required.'
        : named.isEmpty
            ? 'At least one vendor name is required.'
            : null;
    if (problem != null) {
      setState(() => _error = problem);
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    final editing = widget.id != null;
    final res = await ApiClient.sendJson(
      editing ? 'PUT' : 'POST',
      '/api/vendors${editing ? '/${Uri.encodeComponent(widget.id!)}' : ''}',
      body: {
        'vendor_details': [for (final c in named) c.map((k, v) => MapEntry(k, '$v'.trim()))],
        'vendor_company_name': _company.trim(),
        'location': _place.trim(),
        'status': _status,
        ...context.auditFields,
      },
    );
    if (!mounted) return;
    if (res['success'] == true) {
      paritySnack(context, 'Vendor ${editing ? 'updated' : 'created'}.');
      Navigator.of(context).pop(true);
      return;
    }
    setState(() {
      _saving = false;
      _error = apiError(res, 'Unable to save vendor.');
    });
  }

  @override
  Widget build(BuildContext context) {
    final title = widget.id == null ? 'Create Vendor' : 'Edit Vendor';
    Widget field(_Json c, String key, String label) =>
        ParityField(label: label, value: '${c[key]}', onChanged: (v) => c[key] = v);
    return ProtectedRoute(
      title: title,
      route: '/vendors',
      headerLeadingIcon: LucideIcons.arrowLeft,
      onHeaderLeadingPressed: () => Navigator.of(context).pop(),
      child: _loading
          ? const ParityLoading(label: 'Loading vendor...')
          : ListView(children: [
              ParityHeader(title: title, description: 'Company details and its contacts.'),
              if (_error != null) ParityMessage(message: _error!, error: true),
              ParityField(label: 'Company Name *', value: _company, onChanged: (v) => _company = v),
              ParityField(label: 'Location', value: _place, onChanged: (v) => _place = v),
              ParityDropdown(
                label: 'Status',
                value: _status,
                options: const [ParityOption('active', 'Active'), ParityOption('blocked', 'Blocked')],
                onChanged: (v) => setState(() => _status = v ?? 'active'),
              ),
              ParitySectionTitle('Vendor Contacts',
                  trailing: TextButton.icon(
                      onPressed: () => setState(() => _contacts.add(vendorContacts({}).first)),
                      icon: const Icon(LucideIcons.userPlus, size: 16),
                      label: const Text('Add contact'))),
              for (final (i, c) in _contacts.indexed)
                ParityCard(
                  key: ObjectKey(c),
                  child: Column(children: [
                    Row(children: [
                      Expanded(child: Text('Contact ${i + 1}', style: TextStyle(fontWeight: FontWeight.w700, color: context.fg))),
                      if (_contacts.length > 1)
                        IconButton(
                            tooltip: 'Remove contact',
                            icon: const Icon(LucideIcons.x, size: 16),
                            onPressed: () => setState(() => _contacts.remove(c))),
                    ]),
                    field(c, 'vendor_name', i == 0 ? 'Vendor Name *' : 'Vendor Name'),
                    field(c, 'vendor_email', 'Email'),
                    field(c, 'mobile_number', 'Mobile Number'),
                  ]),
                ),
              const SizedBox(height: 10),
              FilledButton.icon(
                  onPressed: _saving ? null : _save,
                  icon: const Icon(LucideIcons.save, size: 16),
                  label: Text(_saving ? 'Saving...' : 'Save Vendor')),
              const SizedBox(height: 24),
            ]),
    );
  }
}
