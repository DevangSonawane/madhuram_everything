import 'dart:async';
import 'dart:io';

import 'package:battery_plus/battery_plus.dart';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:geolocator/geolocator.dart';
import 'package:permission_handler/permission_handler.dart' hide ServiceStatus;

import '../providers/legacy_session_providers.dart';
import 'api_client.dart';
import 'auth_storage.dart';
import 'location_queue.dart';

/// Server-tunable tracker settings (from `GET /api/location/session`).
class TrackerConfig {
  final int intervalSeconds;
  final int distanceMeters;
  final int maxBatchPoints;

  const TrackerConfig({
    this.intervalSeconds = 20,
    this.distanceMeters = 25,
    this.maxBatchPoints = 500,
  });

  factory TrackerConfig.fromJson(dynamic json) {
    if (json is! Map) return const TrackerConfig();
    int read(String key, int fallback, {int min = 1, int max = 100000}) {
      final v = json[key];
      final parsed = v is num ? v.toInt() : int.tryParse('${v ?? ''}');
      if (parsed == null) return fallback;
      return parsed.clamp(min, max);
    }

    return TrackerConfig(
      intervalSeconds: read('interval_seconds', 20, min: 5, max: 600),
      distanceMeters: read('distance_filter_meters', 25, min: 0, max: 1000),
      maxBatchPoints: read('max_batch_points', 500, max: 500),
    );
  }
}

enum LocationTrackingStatus { idle, tracking, permissionDenied, gpsOff }

/// Shares the user's location while they are checked in.
///
/// See `live-location-mobile.md`. Lifecycle:
/// - check-in / app start / resume / login → [syncWithServer]
/// - check-out → [flush] before the request, [stop] after it
/// - logout → [handleLogout]
class LocationTrackingService with WidgetsBindingObserver {
  LocationTrackingService._();
  static final LocationTrackingService instance = LocationTrackingService._();

  /// Drives the "Location sharing on" chip and the permission / GPS banner.
  final ValueNotifier<LocationTrackingStatus> status = ValueNotifier(
    LocationTrackingStatus.idle,
  );

  static const _backoffSteps = [
    Duration(seconds: 30),
    Duration(minutes: 1),
    Duration(minutes: 2),
    Duration(minutes: 5),
  ];

  final _battery = Battery();
  final _queue = LocationQueue.instance;

  ProviderContainer? _container;
  ProviderSubscription<AuthSessionView>? _authSub;
  StreamSubscription<List<ConnectivityResult>>? _connectivitySub;
  String? _activeToken;

  StreamSubscription<Position>? _positions;
  Future<bool>? _startingStream;
  StreamSubscription<ServiceStatus>? _gps;
  Timer? _flushTimer;
  Timer? _heartbeat;

  /// True between a successful start and stop (even while GPS / permission
  /// is temporarily unavailable).
  bool _active = false;
  int? _attendanceId;
  TrackerConfig _config = const TrackerConfig();
  DateTime? _lastKeptAt;
  double? _lastKeptLat;
  double? _lastKeptLng;

  bool _flushing = false;
  int _backoffIndex = -1;
  DateTime? _nextFlushAt;
  bool _syncing = false;
  bool _syncAgain = false;
  int? _syncAgainFallbackId;
  bool _handlingExpiredSession = false;
  String? _lastReportedStatus;

  bool get isTracking => _active;
  int? get attendanceId => _attendanceId;

  // ---------------------------------------------------------------------------
  // Wiring
  // ---------------------------------------------------------------------------

  static bool get _isSupportedPlatform =>
      !kIsWeb && (Platform.isAndroid || Platform.isIOS);

  Future<void> initialize(ProviderContainer container) async {
    if (!_isSupportedPlatform) return;
    _container = container;
    WidgetsBinding.instance.removeObserver(this);
    WidgetsBinding.instance.addObserver(this);

    _authSub?.close();
    _authSub = container.listen<AuthSessionView>(
      authSessionProvider,
      (_, next) => _onAuthChanged(next),
    );

    _connectivitySub?.cancel();
    _connectivitySub = Connectivity().onConnectivityChanged.listen((results) {
      final online = results.any((r) => r != ConnectivityResult.none);
      if (online && _active) {
        _resetBackoff();
        unawaited(flush());
      }
    });

    _onAuthChanged(container.read(authSessionProvider));
  }

  void _onAuthChanged(AuthSessionView auth) {
    final String? token =
        auth.isAuthenticated ? (auth.user?['token'])?.toString() : null;
    if (token == _activeToken) return;
    final hadToken = _activeToken != null && _activeToken!.isNotEmpty;
    _activeToken = token;

    if (token == null || token.isEmpty) {
      if (hadToken) {
        // Expired token (401): keep the queue so it is sent after re-login.
        unawaited(stop(clearQueue: !_handlingExpiredSession));
      }
      return;
    }
    _handlingExpiredSession = false;
    unawaited(syncWithServer());
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state != AppLifecycleState.resumed) return;
    if (_activeToken == null || _activeToken!.isEmpty) return;
    unawaited(_recheckPermission());
    unawaited(syncWithServer());
  }

  // ---------------------------------------------------------------------------
  // Session
  // ---------------------------------------------------------------------------

  /// Asks the backend whether we should be tracking, and starts / stops.
  /// Call on app start, resume, login and after a check-in.
  Future<void> syncWithServer({int? fallbackAttendanceId}) async {
    // Deliberately not gated on initialize(): a check-in must start tracking
    // even if app bootstrap is still running (or failed part-way).
    if (!_isSupportedPlatform) return;
    if (_syncing) {
      // A check-in can land while a resume-sync is in flight; run again after.
      _syncAgain = true;
      _syncAgainFallbackId = fallbackAttendanceId ?? _syncAgainFallbackId;
      return;
    }
    _syncing = true;
    try {
      final res = await ApiClient.getLocationSession();
      if (res['success'] != true) {
        if (res['status'] == 401) await _handleUnauthorized();
        // Network / server error: keep whatever we are doing. If this was
        // right after a check-in, start with the id we already know.
        if (!_active && fallbackAttendanceId != null) {
          await start(attendanceId: fallbackAttendanceId);
        }
        return;
      }
      final data = res['data'];
      if (data is! Map) return;
      if (data['tracking'] == true) {
        final id = _toInt(data['attendance_id']) ?? fallbackAttendanceId;
        if (id == null) return;
        await start(
          attendanceId: id,
          config: TrackerConfig.fromJson(data['config']),
        );
      } else {
        await stop(clearQueue: true);
      }
    } catch (e) {
      debugPrint('[LocationTracker] session sync failed: $e');
    } finally {
      _syncing = false;
      if (_syncAgain) {
        _syncAgain = false;
        final id = _syncAgainFallbackId;
        _syncAgainFallbackId = null;
        unawaited(syncWithServer(fallbackAttendanceId: id));
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Start / stop
  // ---------------------------------------------------------------------------

  Future<void> start({
    required int attendanceId,
    TrackerConfig config = const TrackerConfig(),
  }) async {
    if (_active && _attendanceId == attendanceId) {
      _config = config;
      if (_positions == null) await _startPositionStream();
      return;
    }
    if (_active) await stop(clearQueue: true);

    _active = true;
    _attendanceId = attendanceId;
    _config = config;
    _lastReportedStatus = null;
    _resetBackoff();
    await _queue.removeOtherAttendances(attendanceId);

    if (Platform.isAndroid) {
      // Android 13+: without this the foreground-service notification is hidden.
      try {
        if (await Permission.notification.isDenied) {
          await Permission.notification.request();
        }
      } catch (_) {}
    }

    _gps = Geolocator.getServiceStatusStream().listen((s) {
      if (s == ServiceStatus.disabled) {
        _setStatus(LocationTrackingStatus.gpsOff);
        unawaited(_reportStatus('gps_off'));
        unawaited(_stopPositionStream());
      } else {
        unawaited(_startPositionStream());
      }
    });

    // iOS delivers nothing while standing still with a distance filter, so take
    // a reading at least once a minute to keep the person "Live" on the map.
    _heartbeat = Timer.periodic(const Duration(seconds: 60), (_) async {
      final last = _lastKeptAt;
      if (last != null && DateTime.now().difference(last).inSeconds < 55) {
        return;
      }
      try {
        final p = await Geolocator.getCurrentPosition(
          desiredAccuracy: LocationAccuracy.high,
          timeLimit: const Duration(seconds: 30),
        );
        await _onPosition(p, force: true);
      } catch (e) {
        await _handleLocationError(e);
      }
    });

    _flushTimer = Timer.periodic(const Duration(seconds: 30), (_) => flush());

    final started = await _startPositionStream();
    if (started) await _reportStatus('started');
    unawaited(flush());
  }

  /// Stops the tracker. Pass [clearQueue] when the session is over (check-out,
  /// logout, 409) so leftover points are discarded.
  Future<void> stop({bool clearQueue = false, bool reportStopped = false}) async {
    final wasActive = _active;
    final id = _attendanceId;
    _active = false;
    await _stopPositionStream();
    await _gps?.cancel();
    _gps = null;
    _flushTimer?.cancel();
    _flushTimer = null;
    _heartbeat?.cancel();
    _heartbeat = null;
    _lastKeptAt = null;
    _lastKeptLat = null;
    _lastKeptLng = null;
    _setStatus(LocationTrackingStatus.idle);

    if (wasActive && reportStopped) {
      try {
        await ApiClient.postLocationStatus('stopped', attendanceId: id);
      } catch (_) {}
    }
    if (clearQueue) {
      await _queue.clear();
      _attendanceId = null;
    }
  }

  /// Call before clearing the auth token on logout.
  Future<void> handleLogout() async {
    if (_active) {
      // Send what we have while the token is still valid.
      await flush(ignoreBackoff: true);
    }
    await stop(clearQueue: true, reportStopped: true);
  }

  // ---------------------------------------------------------------------------
  // Position stream
  // ---------------------------------------------------------------------------

  LocationSettings _settings() {
    if (Platform.isAndroid) {
      return AndroidSettings(
        accuracy: LocationAccuracy.high,
        distanceFilter: 0, // time-based; _onPosition applies the distance rule
        intervalDuration: Duration(seconds: _config.intervalSeconds),
        foregroundNotificationConfig: const ForegroundNotificationConfig(
          notificationTitle: 'Location sharing on',
          notificationText:
              'Your location is shared with your admins while you are checked in.',
          notificationChannelName: 'Location sharing',
          enableWakeLock: true,
          setOngoing: true,
        ),
      );
    }
    return AppleSettings(
      accuracy: LocationAccuracy.high,
      activityType: ActivityType.otherNavigation,
      distanceFilter: _config.distanceMeters,
      pauseLocationUpdatesAutomatically: false,
      allowBackgroundLocationUpdates: true,
      showBackgroundLocationIndicator: true,
    );
  }

  /// Returns true when the stream is running.
  Future<bool> _startPositionStream() async {
    if (!_active) return false;
    if (_positions != null) return true;
    // start(), the GPS-status listener and app-resume can all call this at
    // once; without this guard each would open its own stream.
    final pending = _startingStream;
    if (pending != null) return pending;
    final future = _doStartPositionStream();
    _startingStream = future;
    try {
      return await future;
    } finally {
      _startingStream = null;
    }
  }

  Future<bool> _doStartPositionStream() async {
    final permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied ||
        permission == LocationPermission.deniedForever) {
      _setStatus(LocationTrackingStatus.permissionDenied);
      await _reportStatus('permission_denied');
      return false;
    }
    if (!await Geolocator.isLocationServiceEnabled()) {
      _setStatus(LocationTrackingStatus.gpsOff);
      await _reportStatus('gps_off');
      return false;
    }

    // stop() may have run while we awaited the checks above.
    if (!_active) return false;
    _positions = Geolocator.getPositionStream(
      locationSettings: _settings(),
    ).listen((p) => _onPosition(p), onError: _handleLocationError);
    // Location is back: allow gps_off / permission_denied to be reported again.
    _lastReportedStatus = null;
    _setStatus(LocationTrackingStatus.tracking);
    return true;
  }

  Future<void> _stopPositionStream() async {
    await _positions?.cancel();
    _positions = null;
  }

  Future<void> _handleLocationError(Object e) async {
    if (!_active) return;
    debugPrint('[LocationTracker] location error: $e');
    if (e is PermissionDeniedException) {
      _setStatus(LocationTrackingStatus.permissionDenied);
      await _reportStatus('permission_denied');
      await _stopPositionStream();
    } else if (e is LocationServiceDisabledException) {
      _setStatus(LocationTrackingStatus.gpsOff);
      await _reportStatus('gps_off');
      await _stopPositionStream();
    }
  }

  Future<void> _recheckPermission() async {
    if (!_active) return;
    final permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied ||
        permission == LocationPermission.deniedForever) {
      await _stopPositionStream();
      _setStatus(LocationTrackingStatus.permissionDenied);
      await _reportStatus('permission_denied');
    } else {
      await _startPositionStream();
    }
  }

  /// Keep a point every `interval` seconds, or sooner if the person moved
  /// `distance` metres.
  Future<void> _onPosition(Position p, {bool force = false}) async {
    if (!_active) return;
    if (p.latitude == 0 && p.longitude == 0) return;
    final lastAt = _lastKeptAt;
    if (!force && lastAt != null) {
      final seconds = p.timestamp.difference(lastAt).inSeconds;
      final metres = Geolocator.distanceBetween(
        _lastKeptLat!,
        _lastKeptLng!,
        p.latitude,
        p.longitude,
      );
      if (seconds < _config.intervalSeconds && metres < _config.distanceMeters) {
        return;
      }
    }
    _lastKeptAt = p.timestamp;
    _lastKeptLat = p.latitude;
    _lastKeptLng = p.longitude;
    if (status.value != LocationTrackingStatus.tracking) {
      _setStatus(LocationTrackingStatus.tracking);
    }

    int? battery;
    try {
      battery = await _battery.batteryLevel;
    } catch (_) {}

    await _queue.add(_attendanceId, {
      'lat': p.latitude,
      'lng': p.longitude,
      'accuracy': p.accuracy,
      'speed': p.speed,
      'heading': p.heading,
      'altitude': p.altitude,
      'battery': ?battery,
      'is_mocked': p.isMocked,
      'recorded_at': p.timestamp.toUtc().toIso8601String(),
    });
  }

  // ---------------------------------------------------------------------------
  // Upload
  // ---------------------------------------------------------------------------

  /// Sends queued points, oldest first, until the queue is empty or a request
  /// fails. Safe to call any time; re-sending a batch is deduped server-side.
  Future<void> flush({bool ignoreBackoff = false}) async {
    if (_flushing || _attendanceId == null) return;
    final next = _nextFlushAt;
    if (!ignoreBackoff && next != null && DateTime.now().isBefore(next)) {
      return;
    }
    _flushing = true;
    try {
      // Read the stored token rather than the auth listener's copy, so
      // uploads work even if initialize() has not run yet.
      final token = await AuthStorage.getToken();
      if (token == null || token.isEmpty) return;
      while (true) {
        final attendanceId = _attendanceId;
        if (attendanceId == null) return;
        final batch = await _queue.peek(
          attendanceId: attendanceId,
          limit: _config.maxBatchPoints,
        );
        if (batch.isEmpty) return;

        final res = await ApiClient.trackLocation(
          attendanceId: attendanceId,
          points: batch.map((e) => e.payload).toList(),
        );
        final code = res['status'] as int? ?? 0;
        debugPrint(
          '[LocationTracker] sent ${batch.length} point(s) → $code ${res['body']}',
        );

        if (code >= 200 && code < 300) {
          await _queue.remove(batch);
          _resetBackoff();
          _lastReportedStatus = null; // server resets status when points arrive
          if (batch.length < _config.maxBatchPoints) return;
          continue;
        }
        if (code == 400) {
          debugPrint('[LocationTracker] 400, dropping batch: ${res['body']}');
          await _queue.remove(batch);
          continue;
        }
        if (code == 401) {
          await _handleUnauthorized();
          return;
        }
        if (code == 409) {
          // Checked out elsewhere (another device / admin).
          await stop(clearQueue: true);
          return;
        }
        _scheduleBackoff();
        return;
      }
    } catch (e) {
      debugPrint('[LocationTracker] flush failed: $e');
      _scheduleBackoff();
    } finally {
      _flushing = false;
    }
  }

  void _resetBackoff() {
    _backoffIndex = -1;
    _nextFlushAt = null;
  }

  void _scheduleBackoff() {
    if (_backoffIndex < _backoffSteps.length - 1) _backoffIndex++;
    _nextFlushAt = DateTime.now().add(_backoffSteps[_backoffIndex]);
  }

  /// Token expired: keep the queue and send the user to login.
  Future<void> _handleUnauthorized() async {
    final container = _container;
    if (container == null || _handlingExpiredSession) return;
    _handlingExpiredSession = true;
    debugPrint('[LocationTracker] 401 — session expired, sending to login');
    await AuthStorage.clear();
    container.read(authSessionProvider.notifier).clear();
    container.read(projectSessionProvider.notifier).clear();
  }

  // ---------------------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------------------

  Future<void> _reportStatus(String value) async {
    if (!_active || _lastReportedStatus == value) return;
    _lastReportedStatus = value;
    try {
      await ApiClient.postLocationStatus(value, attendanceId: _attendanceId);
    } catch (e) {
      debugPrint('[LocationTracker] status "$value" failed: $e');
    }
  }

  void _setStatus(LocationTrackingStatus value) {
    if (status.value != value) status.value = value;
  }

  static int? _toInt(dynamic v) {
    if (v is int) return v;
    if (v is num) return v.toInt();
    return int.tryParse('${v ?? ''}');
  }
}
