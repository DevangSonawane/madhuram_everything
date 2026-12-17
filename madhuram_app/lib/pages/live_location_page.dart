// Live Location (admin), ported from the web app's LiveLocation.jsx:
// checked-in staff on an OpenStreetMap map, live socket updates and routes.
import 'dart:async';
import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:latlong2/latlong.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/parity_kit.dart';
import '../services/api_client.dart';
import '../services/auth_storage.dart';
import '../theme/app_theme.dart';
import '../utils/riverpod_context.dart';

const _defaultCenter = LatLng(19.076, 72.8777);

const _connectionColor = {
  'online': Color(0xFF16A34A),
  'stale': Color(0xFFD97706),
  'offline': Color(0xFF64748B),
  'no_signal': Color(0xFF64748B),
};
const _connectionLabel = {
  'online': 'Live',
  'stale': 'Delayed',
  'offline': 'Offline',
  'no_signal': 'Waiting for GPS',
};
const _statusProblem = {
  'permission_denied': 'Location permission turned off',
  'gps_off': 'GPS turned off',
  'paused': 'Tracking paused',
};

double? _d(dynamic v) {
  if (v is num) return v.toDouble();
  return double.tryParse(v?.toString() ?? '');
}

LatLng? _point(dynamic lat, dynamic lng) {
  final a = _d(lat), b = _d(lng);
  if (a == null || b == null || a.abs() > 90 || b.abs() > 180) return null;
  return LatLng(a, b);
}

double _distance(LatLng a, LatLng b) {
  double rad(double d) => d * math.pi / 180;
  final dLat = rad(b.latitude - a.latitude);
  final dLng = rad(b.longitude - a.longitude);
  final h = math.pow(math.sin(dLat / 2), 2) +
      math.cos(rad(a.latitude)) * math.cos(rad(b.latitude)) * math.pow(math.sin(dLng / 2), 2);
  return 2 * 6371000 * math.asin(math.sqrt(h));
}

String _formatDistance(num metres) =>
    metres >= 1000 ? '${(metres / 1000).toStringAsFixed(2)} km' : '${metres.round()} m';

String _initials(String name) {
  final parts = name.trim().split(RegExp(r'\s+')).where((p) => p.isNotEmpty).take(2);
  final text = parts.map((p) => p[0].toUpperCase()).join();
  return text.isEmpty ? '?' : text;
}

String _timeAgo(dynamic value) {
  final d = parseDate(value);
  if (d == null) return '—';
  final s = DateTime.now().difference(d).inSeconds.clamp(0, 1 << 31);
  if (s < 45) return 'just now';
  if (s < 3600) return '${(s / 60).round()} min ago';
  if (s < 86400) return '${s ~/ 3600} h ${((s % 3600) / 60).round()} min ago';
  return formatDateTime(value);
}

class LiveLocationPage extends StatefulWidget {
  const LiveLocationPage({super.key});

  @override
  State<LiveLocationPage> createState() => _LiveLocationPageState();
}

class _LiveLocationPageState extends State<LiveLocationPage> {
  final _map = MapController();
  final _search = TextEditingController();
  List<Map<String, dynamic>> _people = [];
  bool _loading = true;
  String? _error;
  String _projectFilter = '';
  String? _selectedId;
  int _onlineWindow = 120;
  int _offlineWindow = 600;
  String _socketState = 'connecting';
  WebSocketChannel? _socket;
  StreamSubscription? _socketSub;
  Timer? _poll;
  Timer? _tick;
  Timer? _ping;
  Timer? _retry;
  int _attempt = 0;
  bool _disposed = false;

  // Route
  String _range = 'session';
  bool _routeLoading = false;
  String? _routeError;
  List<LatLng> _route = [];
  num _routeDistance = 0;
  String? _routeUserId;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _load();
      _connect();
    });
    _poll = Timer.periodic(const Duration(seconds: 60), (_) => _load(silent: true));
    _tick = Timer.periodic(const Duration(seconds: 15), (_) {
      if (mounted) setState(() {});
    });
  }

  @override
  void dispose() {
    _disposed = true;
    _poll?.cancel();
    _tick?.cancel();
    _ping?.cancel();
    _retry?.cancel();
    _socketSub?.cancel();
    _socket?.sink.close();
    _search.dispose();
    super.dispose();
  }

  Future<void> _load({bool silent = false}) async {
    if (!silent) setState(() => _loading = true);
    final result = await ApiClient.getJson(
      '/api/location/live',
      query: _projectFilter.isEmpty ? null : {'project_id': _projectFilter},
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (result['success'] == true) {
        final data = asMap(result['data']);
        _people = extractList(data['users']);
        if (data['online_window_seconds'] != null) {
          _onlineWindow = toNum(data['online_window_seconds']).toInt();
          _offlineWindow = toNum(data['offline_window_seconds'] ?? 600).toInt();
        }
        _error = null;
      } else {
        _error = result['status'] == 404
            ? 'Live location is not available on the server yet. Ask for the location API to be deployed.'
            : result['error']?.toString() ?? 'Unable to load live locations.';
      }
    });
  }

  Future<void> _connect() async {
    if (_disposed) return;
    final token = await AuthStorage.getToken();
    if (token == null || token.isEmpty || _disposed) return;
    setState(() => _socketState = _attempt == 0 ? 'connecting' : 'reconnecting');
    final base = Uri.parse(ApiClient.baseUrl);
    final wsUrl = '${base.scheme == 'https' ? 'wss' : 'ws'}://${base.authority}/ws/location';
    try {
      final socket = WebSocketChannel.connect(Uri.parse(wsUrl));
      _socket = socket;
      socket.sink.add(jsonEncode({'type': 'auth', 'token': token}));
      _socketSub = socket.stream.listen(
        (message) => _onSocketMessage(message),
        onDone: _scheduleReconnect,
        onError: (_) => _scheduleReconnect(),
      );
      _ping?.cancel();
      _ping = Timer.periodic(const Duration(seconds: 30), (_) {
        try {
          socket.sink.add(jsonEncode({'type': 'ping'}));
        } catch (_) {}
      });
    } catch (_) {
      _scheduleReconnect();
    }
  }

  void _scheduleReconnect() {
    _ping?.cancel();
    if (_disposed || _socketState == 'denied') return;
    _attempt += 1;
    if (mounted) setState(() => _socketState = 'reconnecting');
    _retry?.cancel();
    _retry = Timer(Duration(seconds: math.min(30, 2 * _attempt)), _connect);
  }

  void _onSocketMessage(dynamic message) {
    Map<String, dynamic> event;
    try {
      event = asMap(jsonDecode(message.toString()));
    } catch (_) {
      return;
    }
    final type = event['type']?.toString();
    if (type == 'auth_ok' || type == 'pong') {
      _attempt = 0;
      if (mounted && _socketState != 'live') setState(() => _socketState = 'live');
      return;
    }
    if (type == 'auth_error') {
      if (mounted) setState(() => _socketState = 'denied');
      return;
    }
    if (_projectFilter.isNotEmpty && pickFirst([event['project_id']]) != _projectFilter) return;
    if (mounted && _socketState != 'live') setState(() => _socketState = 'live');
    final userId = pickFirst([event['user_id']]);
    if (type == 'location_update') {
      final index = _people.indexWhere((p) => pickFirst([p['user_id']]) == userId);
      if (index == -1) {
        _load(silent: true);
        return;
      }
      setState(() {
        _people[index] = {
          ..._people[index],
          'lat': event['lat'],
          'lng': event['lng'],
          'accuracy': event['accuracy'],
          'speed': event['speed'],
          'heading': event['heading'] ?? _people[index]['heading'],
          'is_mocked': event['is_mocked'] ?? _people[index]['is_mocked'],
          'battery': event['battery'],
          'recorded_at': event['recorded_at'],
          'status': event['status'] ?? _people[index]['status'],
        };
        final p = _point(event['lat'], event['lng']);
        if (p != null && _routeUserId == userId && _range != 'custom' && _route.isNotEmpty) {
          final acc = _d(event['accuracy']);
          if (acc == null || acc <= 100) _routeDistance += _distance(_route.last, p);
          _route = [..._route, p];
        }
      });
    } else if (type == 'tracking_status') {
      final status = event['status']?.toString();
      if (status == 'started') {
        _load(silent: true);
      } else if (status == 'stopped') {
        setState(() => _people.removeWhere((p) => pickFirst([p['user_id']]) == userId));
      } else {
        setState(() {
          _people = [
            for (final p in _people)
              pickFirst([p['user_id']]) == userId ? {...p, 'status': status, 'status_at': event['at']} : p,
          ];
        });
      }
    }
  }

  String _connection(Map<String, dynamic> p) {
    final d = parseDate(p['recorded_at']);
    if (d == null) return 'no_signal';
    final age = DateTime.now().difference(d).inSeconds;
    if (age <= _onlineWindow) return 'online';
    if (age <= _offlineWindow) return 'stale';
    return 'offline';
  }

  LatLng? _personPoint(Map<String, dynamic> p) =>
      _point(p['lat'], p['lng']) ?? _point(p['check_in_lat'], p['check_in_lng']);

  List<({String name, LatLng point, double radius})> _sites() {
    final out = <({String name, LatLng point, double radius})>[];
    for (final project in context.appProject.projects) {
      final id = pickFirst([project['id'], project['project_id']]);
      if (_projectFilter.isNotEmpty && id != _projectFilter) continue;
      final loc = asMap(project['location_data']);
      final point = _point(project['location_latitude'] ?? loc['latitude'] ?? loc['lat'],
          project['location_longitude'] ?? loc['longitude'] ?? loc['lng']);
      if (point == null) continue;
      out.add((
        name: pickOr([project['name'], project['project_name']], 'Site'),
        point: point,
        radius: (_d(project['location_radius'] ?? loc['radius']) ?? 0),
      ));
    }
    return out;
  }

  Future<void> _loadRoute(Map<String, dynamic> person) async {
    final userId = pickFirst([person['user_id']]);
    final query = <String, String>{};
    final now = DateTime.now();
    if (_range == 'session') {
      final attendanceId = pickFirst([person['attendance_id']]);
      if (attendanceId.isNotEmpty) query['attendance_id'] = attendanceId;
    } else if (_range == '2h') {
      query['from'] = now.subtract(const Duration(hours: 2)).toUtc().toIso8601String();
      query['to'] = now.toUtc().toIso8601String();
    } else {
      query['from'] = DateTime(now.year, now.month, now.day).toUtc().toIso8601String();
      query['to'] = now.toUtc().toIso8601String();
    }
    setState(() {
      _routeLoading = true;
      _routeError = null;
    });
    final result = await ApiClient.getJson('/api/location/history/${Uri.encodeComponent(userId)}', query: query);
    if (!mounted) return;
    setState(() {
      _routeLoading = false;
      if (result['success'] == true) {
        final data = asMap(result['data']);
        _route = [
          for (final p in extractList(data['points'])) ?_point(p['lat'], p['lng']),
        ];
        _routeDistance = toNum(data['distance_m']);
        _routeUserId = userId;
        if (_route.isEmpty) _routeError = 'No location points in this time range.';
      } else {
        _routeError = result['error']?.toString() ?? 'Unable to load the route.';
      }
    });
    if (_route.length > 1) {
      _map.fitCamera(CameraFit.coordinates(coordinates: _route, padding: const EdgeInsets.all(40)));
    }
  }

  void _focus(Map<String, dynamic> person) {
    final id = pickFirst([person['user_id']]);
    setState(() {
      _selectedId = id;
      if (_routeUserId != id) {
        _route = [];
        _routeUserId = null;
        _routeError = null;
      }
    });
    final p = _personPoint(person);
    if (p != null) _map.move(p, math.max(_map.camera.zoom, 16));
  }

  @override
  Widget build(BuildContext context) {
    final q = _search.text.trim().toLowerCase();
    const order = {'online': 0, 'stale': 1, 'no_signal': 2, 'offline': 3};
    final visible = _people
        .where((p) => q.isEmpty ||
            '${p['name']} ${p['project_name'] ?? ''} ${p['phone_number'] ?? ''}'.toLowerCase().contains(q))
        .toList()
      ..sort((a, b) {
        final c = (order[_connection(a)] ?? 9).compareTo(order[_connection(b)] ?? 9);
        return c != 0 ? c : pickFirst([a['name']]).compareTo(pickFirst([b['name']]));
      });
    final counts = {'online': 0, 'stale': 0, 'offline': 0, 'problem': 0};
    for (final p in _people) {
      final c = _connection(p);
      counts[c == 'online' || c == 'stale' ? c : 'offline'] = counts[c == 'online' || c == 'stale' ? c : 'offline']! + 1;
      if (_statusProblem.containsKey(p['status'])) counts['problem'] = counts['problem']! + 1;
    }
    final selected = _people.where((p) => pickFirst([p['user_id']]) == _selectedId).firstOrNull;
    final sites = _sites();
    final socketColor = _socketState == 'live'
        ? const Color(0xFF059669)
        : (_socketState == 'denied' ? const Color(0xFFC43F58) : const Color(0xFFD97706));
    final socketText = switch (_socketState) {
      'live' => 'Live updates on',
      'denied' => 'Live updates not allowed',
      'connecting' => 'Connecting…',
      _ => 'Reconnecting…',
    };

    return ProtectedRoute(
      title: 'Live Location',
      route: '/live-location',
      requireProject: false,
      child: ListView(
        children: [
          ParityHeader(
            title: 'Live Location',
            description: 'Staff who are checked in, on a live map. Locations are shared only between check-in and check-out.',
            actions: [
              ParityPill(socketText, color: socketColor),
              IconButton(
                  onPressed: () => _load(), icon: const Icon(LucideIcons.refreshCw, size: 18), tooltip: 'Refresh'),
            ],
          ),
          DropdownButtonFormField<String>(
            initialValue: _projectFilter,
            isExpanded: true,
            decoration: const InputDecoration(labelText: 'Project', isDense: true, border: OutlineInputBorder()),
            items: [
              const DropdownMenuItem(value: '', child: Text('All projects')),
              for (final p in context.appProject.projects)
                DropdownMenuItem(
                  value: pickFirst([p['id'], p['project_id']]),
                  child: Text(pickOr([p['name'], p['project_name']]), overflow: TextOverflow.ellipsis),
                ),
            ],
            onChanged: (v) {
              setState(() => _projectFilter = v ?? '');
              _load();
            },
          ),
          const SizedBox(height: 12),
          ParityStatGrid(children: [
            ParityStat(label: 'Live', value: '${counts['online']}', icon: LucideIcons.radio, color: _connectionColor['online']),
            ParityStat(label: 'Delayed', value: '${counts['stale']}', icon: LucideIcons.clock, color: _connectionColor['stale']),
            ParityStat(label: 'Offline', value: '${counts['offline']}', icon: LucideIcons.wifiOff, color: _connectionColor['offline']),
            ParityStat(label: 'Needs attention', value: '${counts['problem']}', icon: LucideIcons.triangleAlert, color: const Color(0xFFC43F58)),
          ]),
          if (_error != null) ParityMessage(message: _error!, error: true, onRetry: () => _load()),
          ClipRRect(
            borderRadius: BorderRadius.circular(14),
            child: SizedBox(
              height: (MediaQuery.sizeOf(context).height * 0.45).clamp(200.0, 360.0),
              child: FlutterMap(
                mapController: _map,
                options: const MapOptions(initialCenter: _defaultCenter, initialZoom: 11),
                children: [
                  TileLayer(
                    urlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
                    userAgentPackageName: 'com.example.madhuram_app',
                  ),
                  CircleLayer(circles: [
                    for (final s in sites)
                      if (s.radius > 0)
                        CircleMarker(
                          point: s.point,
                          radius: s.radius,
                          useRadiusInMeter: true,
                          color: AppTheme.primaryColor.withValues(alpha: 0.06),
                          borderColor: AppTheme.primaryColor,
                          borderStrokeWidth: 1.5,
                        ),
                    if (selected != null && _personPoint(selected) != null && (_d(selected['accuracy']) ?? 0) > 0)
                      CircleMarker(
                        point: _personPoint(selected)!,
                        radius: _d(selected['accuracy'])!,
                        useRadiusInMeter: true,
                        color: AppTheme.primaryColor.withValues(alpha: 0.1),
                        borderColor: AppTheme.primaryColor.withValues(alpha: 0.5),
                        borderStrokeWidth: 1,
                      ),
                  ]),
                  if (_route.length > 1)
                    PolylineLayer(polylines: [
                      Polyline(points: _route, color: AppTheme.primaryColor, strokeWidth: 4),
                    ]),
                  MarkerLayer(markers: [
                    for (final s in sites)
                      Marker(
                        point: s.point,
                        width: 14,
                        height: 14,
                        child: Container(
                          decoration: BoxDecoration(
                            color: AppTheme.primaryColor,
                            borderRadius: BorderRadius.circular(3),
                            border: Border.all(color: Colors.white, width: 2),
                          ),
                        ),
                      ),
                    if (_route.isNotEmpty) _endpoint(_route.first, const Color(0xFF16A34A), 'S'),
                    if (_route.length > 1) _endpoint(_route.last, const Color(0xFFC43F58), 'E'),
                    for (final p in visible)
                      if (_personPoint(p) != null) _personMarker(p, pickFirst([p['user_id']]) == _selectedId),
                  ]),
                  const RichAttributionWidget(attributions: [TextSourceAttribution('OpenStreetMap contributors')]),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),
          if (selected != null) _selectedPanel(selected),
          ParitySearchField(controller: _search, hint: 'Search name or project', onChanged: (_) => setState(() {})),
          if (_loading)
            const ParityLoading(label: 'Loading live locations...')
          else if (visible.isEmpty)
            const ParityMessage(message: 'Nobody is checked in right now.')
          else
            for (final p in visible) _personTile(p),
        ],
      ),
    );
  }

  Marker _endpoint(LatLng point, Color color, String label) => Marker(
        point: point,
        width: 22,
        height: 22,
        child: Container(
          alignment: Alignment.center,
          decoration: BoxDecoration(color: color, shape: BoxShape.circle, border: Border.all(color: Colors.white, width: 2)),
          child: Text(label, style: const TextStyle(color: Colors.white, fontSize: 10, fontWeight: FontWeight.bold)),
        ),
      );

  Marker _personMarker(Map<String, dynamic> p, bool selected) {
    final size = selected ? 38.0 : 32.0;
    final problem = _statusProblem.containsKey(p['status']);
    return Marker(
      point: _personPoint(p)!,
      width: size,
      height: size,
      child: GestureDetector(
        onTap: () => _focus(p),
        child: Container(
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: _connectionColor[_connection(p)],
            shape: BoxShape.circle,
            border: Border.all(
              color: problem ? const Color(0xFFC43F58) : (selected ? AppTheme.primaryColor : Colors.white),
              width: 3,
            ),
            boxShadow: const [BoxShadow(color: Color(0x59000000), blurRadius: 6, offset: Offset(0, 2))],
          ),
          child: Text(_initials(pickFirst([p['name']])),
              style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 12)),
        ),
      ),
    );
  }

  Widget _personTile(Map<String, dynamic> p) {
    final c = _connection(p);
    final problem = _statusProblem[p['status']];
    final battery = p['battery'];
    return ParityCard(
      onTap: () => _focus(p),
      child: Row(
        children: [
          CircleAvatar(
            radius: 18,
            backgroundColor: _connectionColor[c],
            child: Text(_initials(pickFirst([p['name']])),
                style: const TextStyle(color: Colors.white, fontSize: 12, fontWeight: FontWeight.bold)),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(pickOr([p['name']]), style: TextStyle(fontWeight: FontWeight.w700, color: context.fg)),
                Text(pickOr([p['project_name']], ''), style: TextStyle(fontSize: 12, color: context.mutedFg)),
                Text(
                  p['recorded_at'] == null &&
                          (p['check_in_time'] ?? p['checked_in_at']) != null
                      ? 'Checked in ${formatDateTime(p['check_in_time'] ?? p['checked_in_at'])}${battery != null ? ' · Battery $battery%' : ''}'
                      : 'Last update ${_timeAgo(p['recorded_at'])}${battery != null ? ' · Battery $battery%' : ''}',
                  style: TextStyle(
                    fontSize: 12,
                    color: (battery is num && battery <= 15)
                        ? const Color(0xFFC43F58)
                        : context.mutedFg,
                  ),
                ),
                if (problem != null)
                  Text(problem, style: const TextStyle(fontSize: 12, color: Color(0xFFC43F58), fontWeight: FontWeight.w600)),
              ],
            ),
          ),
          ParityPill(_connectionLabel[c]!, color: _connectionColor[c]!),
        ],
      ),
    );
  }

  Widget _selectedPanel(Map<String, dynamic> p) {
    final acc = _d(p['accuracy']);
    final problem = _statusProblem[p['status']];
    final isMocked = p['is_mocked'] == true;
    return ParityCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(children: [
            Expanded(
              child: Text(pickOr([p['name']]),
                  style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16, color: context.fg)),
            ),
            IconButton(
              icon: const Icon(LucideIcons.x, size: 18),
              onPressed: () => setState(() {
                _selectedId = null;
                _route = [];
                _routeUserId = null;
              }),
            ),
          ]),
          if (problem != null || isMocked)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(
                [if (problem != null) problem, if (isMocked) 'Mock location detected'].join(' · '),
                style: const TextStyle(fontSize: 12, color: Color(0xFFC43F58), fontWeight: FontWeight.w600),
              ),
            ),
          ParityInfoGrid([
            MapEntry('Project', pickOr([p['project_name']])),
            MapEntry('Phone', pickOr([p['phone_number']])),
            MapEntry('Checked in', formatDateTime(p['check_in_time'] ?? p['checked_in_at'])),
            MapEntry('Last update', _timeAgo(p['recorded_at'])),
            MapEntry('Accuracy', acc != null ? '± ${acc.round()} m' : '—'),
            MapEntry('Battery', p['battery'] != null ? '${p['battery']}%' : '—'),
          ]),
          const ParitySectionTitle('Route'),
          Wrap(spacing: 6, runSpacing: 6, children: [
            for (final r in const [('session', 'This session'), ('2h', 'Last 2 hours'), ('today', 'Today')])
              ChoiceChip(
                label: Text(r.$2),
                selected: _range == r.$1,
                onSelected: (_) => setState(() => _range = r.$1),
              ),
          ]),
          const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 8, crossAxisAlignment: WrapCrossAlignment.center, children: [
            FilledButton.icon(
              onPressed: _routeLoading ? null : () => _loadRoute(p),
              icon: const Icon(LucideIcons.route, size: 16),
              label: Text(_routeLoading ? 'Loading…' : 'Show route'),
            ),
            if (_route.isNotEmpty)
              OutlinedButton.icon(
                onPressed: () => setState(() {
                  _route = [];
                  _routeUserId = null;
                  _routeError = null;
                }),
                icon: const Icon(LucideIcons.x, size: 16),
                label: const Text('Clear'),
              ),
            if (_routeUserId == pickFirst([p['user_id']]) && _route.isNotEmpty)
              Text('${_route.length} points · ${_formatDistance(_routeDistance)}',
                  style: TextStyle(fontSize: 12, color: context.mutedFg)),
          ]),
          if (_routeError != null) Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(_routeError!, style: const TextStyle(fontSize: 12, color: Color(0xFFC43F58))),
          ),
        ],
      ),
    );
  }
}
