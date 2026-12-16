// Create / edit project form, ported from the web app's Projects.jsx modal.
// Sends the same multipart fields as the web (POST /api/projects or PUT /api/projects/:id).
import 'dart:convert';
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:geolocator/geolocator.dart';
import 'package:intl/intl.dart';
import 'package:http/http.dart' as http;
import 'package:latlong2/latlong.dart';

import '../../services/api_client.dart';
import 'parity_kit.dart';

num? _locationNumber(String v) => v.trim().isEmpty ? null : num.tryParse(v.trim());

String _validateLocation(String lat, String lng, String radius) {
  final hasLat = lat.trim().isNotEmpty, hasLng = lng.trim().isNotEmpty, hasRadius = radius.trim().isNotEmpty;
  if (!hasLat && !hasLng && !hasRadius) return '';
  if (!hasLat || !hasLng) return 'Enter both latitude and longitude.';
  final a = _locationNumber(lat), b = _locationNumber(lng);
  if (a == null || b == null || a.abs() > 90 || b.abs() > 180) {
    return 'Latitude must be between -90 and 90, and longitude between -180 and 180.';
  }
  if (hasRadius && ((_locationNumber(radius) ?? 0) <= 0)) return 'Location radius must be greater than zero metres.';
  return '';
}

String _joinList(dynamic v) => v is List ? v.join(', ') : (v ?? '').toString();

/// Opens the project form. Pass [projectId] to edit. Returns true when saved.
Future<bool> showProjectFormSheet(BuildContext context, {String? projectId, String? userId}) async {
  final saved = await showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    builder: (_) => _ProjectForm(projectId: projectId, userId: userId),
  );
  return saved == true;
}

class _ProjectForm extends StatefulWidget {
  final String? projectId;
  final String? userId;
  const _ProjectForm({this.projectId, this.userId});

  @override
  State<_ProjectForm> createState() => _ProjectFormState();
}

class _ProjectFormState extends State<_ProjectForm> {
  final _c = <String, TextEditingController>{
    for (final k in [
      'project_name',
      'client_name',
      'location',
      'floor',
      'estimate_value',
      'wo_number',
      'flats',
      'refuge_flat',
      'toilets',
      'location_name',
      'location_latitude',
      'location_longitude',
      'location_radius',
      'pr_po_tracking',
      'samples',
      'ml_management',
    ])
      k: TextEditingController(),
  };
  String _startDate = DateFormat('yyyy-MM-dd').format(DateTime.now());
  File? _workOrder;
  File? _mas;
  bool _loading = false;
  bool _saving = false;
  String? _error;

  bool get _isEdit => widget.projectId != null;

  @override
  void initState() {
    super.initState();
    if (_isEdit) _load();
  }

  @override
  void dispose() {
    for (final c in _c.values) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final res = await ApiClient.getJson('/api/projects/${widget.projectId}');
    if (!mounted) return;
    if (res['success'] != true) {
      setState(() {
        _loading = false;
        _error = res['error']?.toString() ?? 'Unable to load project details.';
      });
      return;
    }
    final p = extractRecord(res['data'], ['project']);
    final map = asMap(p['map_location']).isNotEmpty ? asMap(p['map_location']) : asMap(p['location_data']);
    setState(() {
      _c['project_name']!.text = pickFirst([p['project_name'], p['name']]);
      _c['client_name']!.text = pickFirst([p['client_name'], p['client']]);
      for (final k in ['location', 'floor', 'estimate_value', 'wo_number', 'flats', 'refuge_flat', 'toilets']) {
        _c[k]!.text = pickFirst([p[k]]);
      }
      _c['location_name']!.text = pickFirst([p['location_name'], map['label'], map['name']]);
      _c['location_latitude']!.text = pickFirst([p['location_latitude'], map['lat'], map['latitude']]);
      _c['location_longitude']!.text = pickFirst([p['location_longitude'], map['lng'], map['longitude']]);
      _c['location_radius']!.text = pickFirst([p['location_radius'], map['radius']]);
      _c['pr_po_tracking']!.text = _joinList(p['pr_po_tracking']);
      _c['samples']!.text = _joinList(p['samples']);
      _c['ml_management']!.text = _joinList(p['ml_management']);
      final d = parseDate(pickFirst([p['project_startdate'], p['start_date'], p['started']]));
      if (d != null) _startDate = DateFormat('yyyy-MM-dd').format(d);
      _loading = false;
    });
  }

  Future<File?> _pick() async {
    final r = await FilePicker.platform.pickFiles();
    final path = r?.files.single.path;
    return path == null ? null : File(path);
  }

  Future<void> _submit() async {
    if (_saving || _c['project_name']!.text.trim().isEmpty) {
      setState(() => _error = 'Project name is required.');
      return;
    }
    final lat = _c['location_latitude']!.text, lng = _c['location_longitude']!.text;
    final locError = _validateLocation(lat, lng, _c['location_radius']!.text);
    if (locError.isNotEmpty) {
      setState(() => _error = locError);
      return;
    }
    setState(() {
      _saving = true;
      _error = null;
    });
    try {
      final uri = Uri.parse(
          '${ApiClient.baseUrl}/api/projects${_isEdit ? '/${widget.projectId}' : ''}');
      final req = http.MultipartRequest(_isEdit ? 'PUT' : 'POST', uri);
      final headers = await ApiClient.getAuthHeadersForFile();
      headers.remove('Content-Type');
      req.headers.addAll(headers);
      String v(String k) => _c[k]!.text.trim();
      req.fields.addAll({
        'project_name': v('project_name'),
        'project_startdate': _startDate,
        'client_name': v('client_name'),
        'location': v('location'),
        'floor': v('floor'),
        'estimate_value': v('estimate_value'),
        'wo_number': v('wo_number'),
        'flats': v('flats'),
        'refuge_flat': v('refuge_flat'),
        'toilets': v('toilets'),
        'user_id': widget.userId ?? '',
        'location_latitude': v('location_latitude'),
        'location_longitude': v('location_longitude'),
        'location_radius':
            v('location_radius').isEmpty && lat.trim().isNotEmpty && lng.trim().isNotEmpty ? '300' : v('location_radius'),
        'location_name': v('location_name'),
      });
      // The web appends one field per list entry, using the same key each time.
      for (final key in ['pr_po_tracking', 'samples', 'ml_management']) {
        for (final item in v(key).split(',').map((e) => e.trim()).where((e) => e.isNotEmpty)) {
          req.files.add(http.MultipartFile.fromString(key, item));
        }
      }
      if (_workOrder != null) req.files.add(await http.MultipartFile.fromPath('work_order_file', _workOrder!.path));
      if (_mas != null) req.files.add(await http.MultipartFile.fromPath('mas_file', _mas!.path));
      final res = await http.Response.fromStream(await req.send().timeout(const Duration(seconds: 60)));
      if (res.statusCode < 200 || res.statusCode >= 300) {
        String message = 'Failed to ${_isEdit ? 'update' : 'create'} project (${res.statusCode}).';
        try {
          final body = jsonDecode(res.body);
          message = pickOr([body['message'], body['detail'], body['error']], message);
        } catch (_) {}
        throw Exception(message);
      }
      if (mounted) Navigator.of(context).pop(true);
    } catch (e) {
      if (mounted) setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Widget _field(String key, String label, {TextInputType? keyboard, String? hint}) => Padding(
        padding: const EdgeInsets.only(bottom: 10),
        child: TextField(
          controller: _c[key],
          keyboardType: keyboard,
          decoration: InputDecoration(labelText: label, hintText: hint, isDense: true, border: const OutlineInputBorder()),
        ),
      );

  @override
  Widget build(BuildContext context) {
    const numKb = TextInputType.numberWithOptions(decimal: true, signed: true);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.of(context).viewInsets.bottom),
      child: DraggableScrollableSheet(
        expand: false,
        initialChildSize: 0.92,
        maxChildSize: 0.95,
        builder: (context, scroll) => _loading
            ? const ParityLoading(label: 'Loading project...')
            : ListView(
                controller: scroll,
                padding: const EdgeInsets.all(16),
                children: [
                  Text(_isEdit ? 'Edit Project' : 'New Project',
                      style: TextStyle(fontSize: 18, fontWeight: FontWeight.w700, color: context.fg)),
                  const SizedBox(height: 14),
                  if (_error != null) ParityMessage(message: _error!, error: true),
                  _field('project_name', 'Project Name', hint: 'e.g. Lodha Park'),
                  _field('client_name', 'Client Name', hint: 'e.g. Lodha Group'),
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Start Date'),
                    trailing: Text(formatDate(_startDate)),
                    onTap: () async {
                      final d = await showDatePicker(
                        context: context,
                        initialDate: DateTime.tryParse(_startDate) ?? DateTime.now(),
                        firstDate: DateTime(2000),
                        lastDate: DateTime(2100),
                      );
                      if (d != null) setState(() => _startDate = DateFormat('yyyy-MM-dd').format(d));
                    },
                  ),
                  _field('location', 'Location'),
                  Row(children: [
                    Expanded(child: _field('floor', 'Floors')),
                    const SizedBox(width: 10),
                    Expanded(child: _field('estimate_value', 'Estimate Value', keyboard: numKb)),
                  ]),
                  _field('wo_number', 'WO Number'),
                  Row(children: [
                    Expanded(child: _field('flats', 'Flats', keyboard: TextInputType.number)),
                    const SizedBox(width: 10),
                    Expanded(child: _field('toilets', 'Toilets / flat', keyboard: TextInputType.number)),
                    const SizedBox(width: 10),
                    Expanded(child: _field('refuge_flat', 'Refuge / flat', keyboard: TextInputType.number)),
                  ]),
                  const ParitySectionTitle('Site location (attendance fence)'),
                  _SitePicker(
                    latitude: _c['location_latitude']!,
                    longitude: _c['location_longitude']!,
                    radius: _c['location_radius']!,
                    enabled: !_saving,
                  ),
                  _field('location_name', 'Location name'),
                  Row(children: [
                    Expanded(child: _field('location_latitude', 'Latitude', keyboard: numKb)),
                    const SizedBox(width: 10),
                    Expanded(child: _field('location_longitude', 'Longitude', keyboard: numKb)),
                  ]),
                  _field('location_radius', 'Radius (metres)', keyboard: TextInputType.number, hint: '300'),
                  const ParitySectionTitle('Modules'),
                  _field('pr_po_tracking', 'PR / PO Tracking', hint: 'Comma separated'),
                  _field('samples', 'Samples', hint: 'Comma separated'),
                  _field('ml_management', 'ML Management', hint: 'Comma separated'),
                  const ParitySectionTitle('Files'),
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('Work order file'),
                    subtitle: Text(_workOrder?.path.split('/').last ?? (_isEdit ? 'Keep current file' : 'None')),
                    trailing: const Icon(Icons.upload_file),
                    onTap: () async {
                      final f = await _pick();
                      if (f != null) setState(() => _workOrder = f);
                    },
                  ),
                  ListTile(
                    contentPadding: EdgeInsets.zero,
                    title: const Text('MAS file'),
                    subtitle: Text(_mas?.path.split('/').last ?? (_isEdit ? 'Keep current file' : 'None')),
                    trailing: const Icon(Icons.upload_file),
                    onTap: () async {
                      final f = await _pick();
                      if (f != null) setState(() => _mas = f);
                    },
                  ),
                  const SizedBox(height: 12),
                  FilledButton(
                    onPressed: _saving ? null : _submit,
                    child: Text(_saving ? 'Saving...' : (_isEdit ? 'Save Changes' : 'Create Project')),
                  ),
                ],
              ),
      ),
    );
  }
}

/// Map for choosing the site: tap to place the pin, or use the phone's location.
/// The circle shows the attendance radius, 300 m unless one is entered.
class _SitePicker extends StatefulWidget {
  final TextEditingController latitude;
  final TextEditingController longitude;
  final TextEditingController radius;
  final bool enabled;
  const _SitePicker({required this.latitude, required this.longitude, required this.radius, required this.enabled});

  @override
  State<_SitePicker> createState() => _SitePickerState();
}

class _SitePickerState extends State<_SitePicker> {
  static const _mumbai = LatLng(19.076, 72.8777);
  final _map = MapController();
  bool _open = false;
  bool _locating = false;
  String? _error;

  late final _fields = Listenable.merge([widget.latitude, widget.longitude, widget.radius]);

  LatLng? get _point {
    final lat = _locationNumber(widget.latitude.text), lng = _locationNumber(widget.longitude.text);
    if (lat == null || lng == null || lat.abs() > 90 || lng.abs() > 180) return null;
    return LatLng(lat.toDouble(), lng.toDouble());
  }

  void _pick(double lat, double lng) {
    if (!widget.enabled) return;
    widget.latitude.text = lat.clamp(-90, 90).toStringAsFixed(6);
    widget.longitude.text = lng.toStringAsFixed(6);
    if (widget.radius.text.trim().isEmpty) widget.radius.text = '300';
    if (_error != null) setState(() => _error = null);
  }

  Future<void> _locate() async {
    setState(() {
      _locating = true;
      _error = null;
    });
    try {
      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) permission = await Geolocator.requestPermission();
      if (permission == LocationPermission.denied || permission == LocationPermission.deniedForever) {
        throw Exception('denied');
      }
      final p = await Geolocator.getCurrentPosition(
        desiredAccuracy: LocationAccuracy.high,
        timeLimit: const Duration(seconds: 15),
      );
      if (!mounted) return;
      _pick(p.latitude, p.longitude);
      if (_open) {
        _map.move(LatLng(p.latitude, p.longitude), 16);
      } else {
        setState(() => _open = true);
      }
    } catch (_) {
      if (mounted) {
        setState(() =>
            _error = 'Could not get your location. Allow location access, or select the site on the map.');
      }
    } finally {
      if (mounted) setState(() => _locating = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: _fields,
      builder: (context, _) {
        final point = _point;
        final metres = _locationNumber(widget.radius.text) ?? 300;
        return Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Wrap(spacing: 8, children: [
              OutlinedButton.icon(
                onPressed: widget.enabled ? () => setState(() => _open = !_open) : null,
                icon: const Icon(Icons.place_outlined, size: 18),
                label: Text(_open ? 'Hide map' : 'Select on map'),
              ),
              OutlinedButton.icon(
                onPressed: widget.enabled && !_locating ? _locate : null,
                icon: const Icon(Icons.my_location, size: 18),
                label: Text(_locating ? 'Locating…' : 'Use my location'),
              ),
              if (widget.latitude.text.isNotEmpty || widget.longitude.text.isNotEmpty)
                TextButton(
                  onPressed: widget.enabled
                      ? () {
                          widget.latitude.clear();
                          widget.longitude.clear();
                          widget.radius.clear();
                        }
                      : null,
                  child: const Text('Clear'),
                ),
            ]),
            if (_error != null) ParityMessage(message: _error!, error: true),
            if (_open) ...[
              const SizedBox(height: 8),
              ClipRRect(
                borderRadius: BorderRadius.circular(12),
                child: SizedBox(
                  height: 280,
                  child: FlutterMap(
                    mapController: _map,
                    options: MapOptions(
                      initialCenter: point ?? _mumbai,
                      initialZoom: point == null ? 12 : 16,
                      onTap: (_, p) => _pick(p.latitude, p.longitude),
                    ),
                    children: [
                      TileLayer(
                        urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                        userAgentPackageName: 'com.example.madhuram_app',
                      ),
                      if (point != null && metres > 0)
                        CircleLayer(circles: [
                          CircleMarker(
                            point: point,
                            radius: metres.toDouble(),
                            useRadiusInMeter: true,
                            color: const Color(0x1F4A5FE0),
                            borderColor: const Color(0xFF4A5FE0),
                            borderStrokeWidth: 2,
                          ),
                        ]),
                      if (point != null)
                        MarkerLayer(markers: [
                          Marker(
                            point: point,
                            alignment: Alignment.topCenter,
                            child: const Icon(Icons.location_on, color: Color(0xFFC43F58), size: 32),
                          ),
                        ]),
                      const SimpleAttributionWidget(source: Text('OpenStreetMap contributors')),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 4),
              Text('Tap the map to place the pin. The circle shows the attendance radius.',
                  style: TextStyle(fontSize: 12, color: context.mutedFg)),
            ],
            const SizedBox(height: 10),
          ],
        );
      },
    );
  }
}
