import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../components/parity/parity_kit.dart';
import '../components/parity/permission_gate.dart';
import '../utils/riverpod_context.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:fl_chart/fl_chart.dart';
import 'package:web_socket_channel/web_socket_channel.dart';
import '../components/ui/location_sharing_status.dart';
import '../theme/app_theme.dart';
import '../services/api_client.dart';
import '../components/ui/mad_card.dart';
import '../components/ui/mad_button.dart';
import '../components/layout/main_layout.dart';
import '../utils/responsive.dart';
import '../utils/access_control.dart';
import '../utils/app_navigation.dart';
import '../providers/legacy_session_providers.dart';

/// Dashboard page aligned with React dashboard endpoints and metrics
class DashboardPage extends ConsumerStatefulWidget {
  const DashboardPage({super.key});

  @override
  ConsumerState<DashboardPage> createState() => _DashboardPageState();
}

class _DashboardPageState extends ConsumerState<DashboardPage> {
  static const bool _enableRealtimeSocket = bool.fromEnvironment(
    'ENABLE_DASHBOARD_SOCKET',
    defaultValue: false,
  );

  List<Map<String, dynamic>> _chartData = [];
  List<Map<String, dynamic>> _recentActivity = [];
  Map<String, dynamic> _stats = {};
  List<Map<String, dynamic>> _attendanceItems = [];
  bool _isLoading = false;
  bool _isRefreshing = false;
  bool _attendanceLoading = false;
  String? _error;

  String? _lastUserId;
  String? _lastProjectId;
  String? _lastSocketToken;
  String? _lastAttendanceUserId;
  String? _lastAttendanceProjectId;
  bool? _lastAttendanceAccess;

  WebSocketChannel? _activityChannel;
  StreamSubscription? _activitySocketSub;
  Timer? _activityHeartbeat;
  Timer? _activityReconnectTimer;

  void _syncSessionScope({
    required AuthSessionView auth,
    required ProjectSessionView project,
  }) {
    final user = auth.user;
    final selectedProject = project.selectedProject;
    final userId = _resolveUserId(user);
    final projectId = _resolveProjectId(selectedProject);
    final token = user?['token']?.toString();
    final canViewAttendance = hasPageAccess(user, '/attendance');
    final scopeChanged = _lastUserId != userId || _lastProjectId != projectId;
    final socketScopeChanged =
        _lastUserId != userId ||
        _lastProjectId != projectId ||
        _lastSocketToken != token;
    final attendanceScopeChanged =
        _lastAttendanceUserId != userId ||
        _lastAttendanceProjectId != projectId ||
        _lastAttendanceAccess != canViewAttendance;

    if (scopeChanged) {
      _lastUserId = userId;
      _lastProjectId = projectId;
      if (userId != null && userId.isNotEmpty) {
        _loadDashboardData(userId: userId, projectId: projectId);
      }
    }

    if (attendanceScopeChanged) {
      _lastAttendanceUserId = userId;
      _lastAttendanceProjectId = projectId;
      _lastAttendanceAccess = canViewAttendance;
      if (canViewAttendance && userId != null && userId.isNotEmpty) {
        _loadAttendance(userId: userId, projectId: projectId);
      } else {
        setState(() {
          _attendanceItems = [];
          _attendanceLoading = false;
        });
      }
    }

    if (socketScopeChanged) {
      _lastSocketToken = token;
      _configureActivitySocket(
        userId: userId,
        token: token,
        projectId: projectId,
      );
    }
  }

  Future<void> _loadAttendance({
    required String userId,
    String? projectId,
  }) async {
    if (!mounted) return;
    setState(() {
      _attendanceLoading = true;
    });
    try {
      final result = await ApiClient.getAttendanceByUser(userId);

      if (!mounted) return;
      if (result['success'] == true) {
        final list = _normalizeAttendance(
          _extractAttendanceList(result['data']),
        ).where((item) {
          final itemUserId = item['user_id']?.toString();
          final matchesUser = itemUserId == null || itemUserId.isEmpty
              ? true
              : itemUserId == userId;
          final matchesProject = projectId == null || projectId.isEmpty
              ? true
              : item['project_id']?.toString() == projectId;
          return matchesUser && matchesProject;
        }).toList();
        setState(() {
          _attendanceItems = list.take(5).toList();
          _attendanceLoading = false;
        });
      } else {
        setState(() {
          _attendanceItems = [];
          _attendanceLoading = false;
        });
      }
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _attendanceItems = [];
        _attendanceLoading = false;
      });
    }
  }

  List<Map<String, dynamic>> _extractAttendanceList(dynamic data) {
    if (data is List) {
      return data.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
    }
    return [];
  }

  List<Map<String, dynamic>> _normalizeAttendance(
    List<Map<String, dynamic>> list,
  ) {
    list.sort((a, b) {
      final dateA = _parseDateTime(a['date'] ?? a['created_at']);
      final dateB = _parseDateTime(b['date'] ?? b['created_at']);
      final timeA = dateA?.millisecondsSinceEpoch ?? 0;
      final timeB = dateB?.millisecondsSinceEpoch ?? 0;
      if (timeA != timeB) return timeB.compareTo(timeA);
      final createdA = _parseDateTime(a['created_at']);
      final createdB = _parseDateTime(b['created_at']);
      return (createdB?.millisecondsSinceEpoch ?? 0)
          .compareTo(createdA?.millisecondsSinceEpoch ?? 0);
    });
    return list;
  }

  DateTime? _parseDateTime(dynamic value) {
    if (value == null) return null;
    if (value is DateTime) return value;
    final raw = value.toString();
    return DateTime.tryParse(raw);
  }

  String _formatAttendanceTime(Map<String, dynamic> item) {
    final dt = _parseDateTime(item['created_at'] ?? item['date']);
    if (dt == null) return '-';
    final hour = dt.hour.toString().padLeft(2, '0');
    final minute = dt.minute.toString().padLeft(2, '0');
    return '$hour:$minute';
  }

  @override
  void dispose() {
    _disconnectActivitySocket();
    super.dispose();
  }

  String? _resolveUserId(Map<String, dynamic>? user) {
    return user?['user_id']?.toString() ??
        user?['id']?.toString() ??
        user?['uid']?.toString();
  }

  String? _resolveProjectId(Map<String, dynamic>? selectedProject) {
    return selectedProject?['id']?.toString() ??
        selectedProject?['project_id']?.toString();
  }

  Future<void> _loadDashboardData({
    required String userId,
    String? projectId,
    bool silent = false,
  }) async {
    if (!mounted) return;

    setState(() {
      _error = null;
      if (silent) {
        _isRefreshing = true;
      } else {
        _isLoading = true;
      }
    });

    try {
      final statsResult = await ApiClient.getDashboardStats(
        projectId: projectId,
      );
      final activityResult = await ApiClient.getDashboardActivity(
        userId: userId,
        projectId: projectId,
        limit: 8,
        offset: 0,
      );

      if (!mounted) return;

      final resolvedStats = _extractStats(statsResult['data']);
      final activities = _extractActivities(activityResult['data']);
      final chartData = _buildChartData(resolvedStats);

      setState(() {
        _stats = resolvedStats;
        _recentActivity = activities;
        _chartData = chartData;

        if (statsResult['success'] != true ||
            activityResult['success'] != true) {
          _error = (statsResult['error'] ?? activityResult['error'])
              ?.toString();
        }

        _isLoading = false;
        _isRefreshing = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _isLoading = false;
        _isRefreshing = false;
        _error = 'Failed to load dashboard data';
      });
    }
  }

  Map<String, dynamic> _extractStats(dynamic rawData) {
    if (rawData is Map<String, dynamic>) {
      final nested = rawData['stats'];
      if (nested is Map<String, dynamic>) return nested;
      return rawData;
    }
    return <String, dynamic>{};
  }

  List<Map<String, dynamic>> _extractActivities(dynamic rawData) {
    dynamic payload = rawData;
    if (payload is Map<String, dynamic>) {
      payload = payload['activities'] ?? payload['data'];
    }

    if (payload is! List) return [];

    return payload
        .whereType<Map>()
        .map((entry) => Map<String, dynamic>.from(entry))
        .map(_normalizeActivity)
        .toList();
  }

  Map<String, dynamic> _normalizeActivity(Map<String, dynamic> raw) {
    final performer =
        raw['performed_by_name']?.toString() ??
        raw['user_name']?.toString() ??
        raw['user']?.toString() ??
        'System';
    final action = raw['action']?.toString() ?? 'updated';
    final entityType = raw['entity_type']?.toString() ?? 'item';
    final entityName = raw['entity_name']?.toString() ?? '';

    return {
      'id': raw['id']?.toString() ?? '',
      'user': performer,
      'action':
          '${_humanizeAction(action)} ${entityType.toUpperCase()}${entityName.isNotEmpty ? ' ($entityName)' : ''}',
      'time': _formatRelativeTime(
        raw['created_at']?.toString() ?? raw['createdAt']?.toString(),
      ),
      'initials': _activityInitials(performer),
    };
  }

  dynamic _statEntry(Map<String, dynamic> stats, List<String> keys) {
    for (final k in keys) {
      if (stats.containsKey(k) && stats[k] != null) return stats[k];
    }
    return null;
  }

  List<Map<String, dynamic>> _buildChartData(Map<String, dynamic> stats) {
    final poStat = _statEntry(stats, const ['pos', 'purchase_orders', 'purchase_order', 'purchaseorders', 'po']);
    return [
      {'name': 'Vendors', 'total': _metricTotal(stats['vendors'])},
      {'name': 'POs', 'total': _metricTotal(poStat)},
      {'name': 'Samples', 'total': _metricTotal(stats['samples'])},
      {'name': 'MIRs', 'total': _metricTotal(stats['mirs'])},
      {'name': 'ITRs', 'total': _metricTotal(stats['itrs'])},
    ];
  }

  int _metricTotal(dynamic value) {
    if (value is num) return value.toInt();
    if (value is Map) {
      for (final k in const ['total', 'count', 'value']) {
        final raw = value[k];
        if (raw is num) return raw.toInt();
        final parsed = int.tryParse(raw?.toString() ?? '');
        if (parsed != null) return parsed;
      }
    }
    return int.tryParse(value?.toString() ?? '') ?? 0;
  }

  double? _metricLast30(dynamic value) {
    if (value is Map && value['last_30_days'] != null) {
      final raw = value['last_30_days'];
      if (raw is num) return raw.toDouble();
      return double.tryParse(raw.toString());
    }
    return null;
  }

  String _humanizeAction(String action) {
    switch (action.toLowerCase()) {
      case 'created':
        return 'Created';
      case 'updated':
        return 'Updated';
      case 'deleted':
        return 'Deleted';
      default:
        return action;
    }
  }

  String _activityInitials(String name) {
    final value = name.trim();
    if (value.isEmpty) return 'NA';
    final parts = value
        .split(RegExp(r'\s+'))
        .where((e) => e.isNotEmpty)
        .toList();
    if (parts.length == 1) {
      final word = parts[0];
      return word.substring(0, word.length >= 2 ? 2 : 1).toUpperCase();
    }
    return '${parts[0][0]}${parts[1][0]}'.toUpperCase();
  }

  String _formatRelativeTime(String? value) {
    if (value == null || value.isEmpty) return '';
    final date = DateTime.tryParse(value)?.toLocal();
    if (date == null) return '';

    final diff = DateTime.now().difference(date);
    if (diff.inMinutes < 1) return 'Just now';
    if (diff.inMinutes < 60) return '${diff.inMinutes}m ago';
    if (diff.inHours < 24) return '${diff.inHours}h ago';
    if (diff.inDays < 7) return '${diff.inDays}d ago';
    return '${date.day.toString().padLeft(2, '0')}/${date.month.toString().padLeft(2, '0')}/${date.year}';
  }

  void _configureActivitySocket({
    required String? userId,
    required String? token,
    required String? projectId,
  }) {
    if (!_enableRealtimeSocket) {
      _disconnectActivitySocket();
      return;
    }
    if (userId == null || userId.isEmpty || token == null || token.isEmpty) {
      _disconnectActivitySocket();
      return;
    }
    _connectActivitySocket(userId: userId, token: token, projectId: projectId);
  }

  void _connectActivitySocket({
    required String userId,
    required String token,
    required String? projectId,
  }) {
    _disconnectActivitySocket();

    final socketUrl = ApiClient.getDashboardSocketUrl(
      userId: userId,
      token: token,
    );
    if (socketUrl == null || socketUrl.isEmpty) return;
    final socketUri = Uri.tryParse(socketUrl);
    if (socketUri == null ||
        socketUri.host.isEmpty ||
        !(socketUri.scheme == 'ws' || socketUri.scheme == 'wss') ||
        (socketUri.hasPort && socketUri.port == 0)) {
      return;
    }

    try {
      _activityChannel = WebSocketChannel.connect(socketUri);
      _activitySocketSub = _activityChannel!.stream.listen(
        (raw) => _handleActivitySocketMessage(raw, projectId: projectId),
        onDone: () => _scheduleActivityReconnect(
          userId: userId,
          token: token,
          projectId: projectId,
        ),
        onError: (_) => _scheduleActivityReconnect(
          userId: userId,
          token: token,
          projectId: projectId,
        ),
      );

      _activityHeartbeat = Timer.periodic(const Duration(seconds: 30), (_) {
        _activityChannel?.sink.add(jsonEncode({'type': 'ping'}));
      });
    } catch (_) {
      _scheduleActivityReconnect(
        userId: userId,
        token: token,
        projectId: projectId,
      );
    }
  }

  void _disconnectActivitySocket() {
    _activityReconnectTimer?.cancel();
    _activityReconnectTimer = null;

    _activityHeartbeat?.cancel();
    _activityHeartbeat = null;

    _activitySocketSub?.cancel();
    _activitySocketSub = null;

    _activityChannel?.sink.close();
    _activityChannel = null;
  }

  void _scheduleActivityReconnect({
    required String userId,
    required String token,
    required String? projectId,
  }) {
    if (!_enableRealtimeSocket) return;
    _activityHeartbeat?.cancel();
    _activityHeartbeat = null;
    _activitySocketSub?.cancel();
    _activitySocketSub = null;
    _activityChannel = null;

    _activityReconnectTimer?.cancel();
    _activityReconnectTimer = Timer(const Duration(seconds: 3), () {
      if (!mounted) return;

      final latestAuth = ref.read(authSessionProvider);
      final latestProject = ref.read(projectSessionProvider);
      final latestUserId = _resolveUserId(latestAuth.user);
      final latestToken = latestAuth.user?['token']?.toString();
      final latestProjectId = _resolveProjectId(latestProject.selectedProject);

      if (latestUserId != userId ||
          latestToken != token ||
          latestProjectId != projectId) {
        return;
      }

      _connectActivitySocket(
        userId: latestUserId ?? '',
        token: latestToken ?? '',
        projectId: latestProjectId,
      );
    });
  }

  void _handleActivitySocketMessage(dynamic raw, {required String? projectId}) {
    if (!mounted || raw == null) return;

    Map<String, dynamic>? msg;
    try {
      if (raw is String) {
        msg = jsonDecode(raw) as Map<String, dynamic>;
      } else if (raw is Map<String, dynamic>) {
        msg = raw;
      }
    } catch (_) {
      return;
    }
    if (msg == null) return;

    final type = msg['type']?.toString();
    if (type == 'INITIAL_ACTIVITIES' && projectId == null) {
      final data = msg['data'];
      if (data is List) {
        final normalized = data
            .whereType<Map>()
            .map((entry) => Map<String, dynamic>.from(entry))
            .map(_normalizeActivity)
            .take(8)
            .toList();
        if (mounted) {
          setState(() {
            _recentActivity = normalized;
          });
        }
      }
    }

    if (type == 'NEW_ACTIVITY') {
      final data = msg['data'];
      if (data is! Map) return;
      final activity = Map<String, dynamic>.from(data);
      if (projectId != null &&
          projectId.isNotEmpty &&
          activity['project_id']?.toString() != projectId) {
        return;
      }

      final activityId = activity['id']?.toString();
      final normalized = _normalizeActivity(activity);

      if (mounted) {
        setState(() {
          final filtered = _recentActivity.where((item) {
            if (activityId == null || activityId.isEmpty) return true;
            return item['id']?.toString() != activityId;
          }).toList();
          _recentActivity = [normalized, ...filtered].take(8).toList();
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authSessionProvider);
    final project = ref.watch(projectSessionProvider);
    if (mounted) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        _syncSessionScope(auth: auth, project: project);
      });
    }
    return _buildDashboard(context, auth, project);
  }

  Widget _buildDashboard(
    BuildContext context,
    AuthSessionView auth,
    ProjectSessionView project,
  ) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final responsive = Responsive(context);
    final user = auth.user;
    final canViewAttendance = hasPageAccess(user, '/attendance');

    final stats = _stats;
    final poStat = _statEntry(stats, const ['pos', 'purchase_orders', 'purchase_order', 'purchaseorders', 'po']);
    final cardData = [
      {
        'title': 'Vendors',
        'value': _metricTotal(stats['vendors']).toString(),
        'icon': LucideIcons.building2,
        'iconColor': AppTheme.brand600,
        'delta': _metricLast30(stats['vendors']),
      },
      {
        'title': 'Purchase Orders',
        'value': _metricTotal(poStat).toString(),
        'icon': LucideIcons.shoppingCart,
        'iconColor': AppTheme.brand600,
        'delta': _metricLast30(poStat),
      },
      {
        'title': 'Samples',
        'value': _metricTotal(stats['samples']).toString(),
        'icon': LucideIcons.flaskConical,
        'iconColor': AppTheme.brand600,
        'delta': _metricLast30(stats['samples']),
      },
      {
        'title': 'MIRs',
        'value': _metricTotal(stats['mirs']).toString(),
        'icon': LucideIcons.package,
        'iconColor': AppTheme.brand600,
        'delta': _metricLast30(stats['mirs']),
      },
      {
        'title': 'ITRs',
        'value': _metricTotal(stats['itrs']).toString(),
        'icon': LucideIcons.clipboardCheck,
        'iconColor': AppTheme.brand600,
        'delta': _metricLast30(stats['itrs']),
      },
    ];

    return ProtectedRoute(
      title: 'Dashboard',
      route: '/dashboard',
      child: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const LocationSharingStatus(),
            _buildHeader(context, auth, project, isDark, responsive),
            SizedBox(
              height: responsive.value(mobile: 16, tablet: 20, desktop: 24),
            ),

            if (_error != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 16),
                child: MadCard(
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Text(
                      _error!,
                      style: const TextStyle(color: Color(0xFFE15C74)),
                    ),
                  ),
                ),
              ),

            if (!_isLoading) _ProjectOverview(cards: cardData),
            _buildStatsGrid(cardData, responsive),
            SizedBox(
              height: responsive.value(mobile: 16, tablet: 20, desktop: 24),
            ),

            if (canViewAttendance)
              _buildAttendanceCard(
                context,
                isDark,
                responsive,
                project,
              ),

            if (canViewAttendance)
              SizedBox(
                height: responsive.value(mobile: 16, tablet: 20, desktop: 24),
              ),

            if (responsive.isMobile)
              Column(
                children: [
                  _buildConsumptionChart(isDark, _chartData, responsive),
                  SizedBox(
                    height: responsive.value(
                      mobile: 16,
                      tablet: 20,
                      desktop: 24,
                    ),
                  ),
                  _buildRecentActivity(isDark, _recentActivity, responsive),
                ],
              )
            else
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Expanded(
                    flex: responsive.isTablet ? 1 : 3,
                    child: _buildConsumptionChart(
                      isDark,
                      _chartData,
                      responsive,
                    ),
                  ),
                  SizedBox(width: responsive.spacing),
                  Expanded(
                    flex: responsive.isTablet ? 1 : 2,
                    child: _buildRecentActivity(
                      isDark,
                      _recentActivity,
                      responsive,
                    ),
                  ),
                ],
              ),
            if (!_isLoading) ...[
              const SizedBox(height: 16),
              _StatDetails(stats: stats),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildHeader(
    BuildContext context,
    AuthSessionView auth,
    ProjectSessionView project,
    bool isDark,
    Responsive responsive,
  ) {
    final userId = _resolveUserId(auth.user);
    final projectId = _resolveProjectId(project.selectedProject);
    final projectName = project.selectedProjectName ?? 'selected project';

    Future<void> refresh() async {
      if (userId == null || userId.isEmpty) return;
      await _loadDashboardData(
        userId: userId,
        projectId: projectId,
        silent: true,
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Dashboard',
                    style: AppTheme.display(
                      size: responsive.value(
                        mobile: 24,
                        tablet: 26,
                        desktop: 28,
                      ),
                      color: isDark
                          ? AppTheme.darkForeground
                          : AppTheme.lightForeground,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    projectId != null && projectId.isNotEmpty
                        ? 'Live project metrics for $projectName.'
                        : 'Live overall operational metrics.',
                    style: TextStyle(
                      fontSize: responsive.value(
                        mobile: 13,
                        tablet: 14,
                        desktop: 14,
                      ),
                      color: isDark
                          ? AppTheme.darkMutedForeground
                          : AppTheme.lightMutedForeground,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),
            if (responsive.isDesktop || responsive.isTablet)
              Row(
                children: [
                  MadButton(
                    text: 'Refresh',
                    icon: LucideIcons.refreshCw,
                    variant: ButtonVariant.outline,
                    loading: _isRefreshing,
                    disabled: _isLoading,
                    onPressed: refresh,
                  ),
                  const SizedBox(width: 12),
                  if (canCreate(context.appAuth.user, 'purchase_request')) MadButton(
                    text: 'New Request',
                    icon: LucideIcons.plus,
                    onPressed: () =>
                        context.appPush('/purchase-requests'),
                  ),
                ],
              ),
          ],
        ),
        if (responsive.isMobile) ...[
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: MadButton(
                  text: 'Refresh',
                  icon: LucideIcons.refreshCw,
                  variant: ButtonVariant.outline,
                  size: ButtonSize.sm,
                  loading: _isRefreshing,
                  disabled: _isLoading,
                  onPressed: refresh,
                ),
              ),
              if (canCreate(context.appAuth.user, 'purchase_request')) ...[
                const SizedBox(width: 8),
                Expanded(
                  child: MadButton(
                    text: 'New Request',
                    icon: LucideIcons.plus,
                    size: ButtonSize.sm,
                    onPressed: () =>
                        context.appPush('/purchase-requests'),
                  ),
                ),
              ],
            ],
          ),
        ],
      ],
    );
  }

  Widget _buildStatsGrid(
    List<Map<String, dynamic>> cards,
    Responsive responsive,
  ) {
    return ParityStatGrid(
      children: cards
          .map(
            (card) => ParityStat(
              label: card['title'] as String,
              value: _isLoading ? '...' : _statValue(card['value']),
              icon: card['icon'] as IconData?,
            ),
          )
          .toList(),
    );
  }

  Widget _buildConsumptionChart(
    bool isDark,
    List<Map<String, dynamic>> chartData,
    Responsive responsive,
  ) {
    double maxY = 100;
    if (chartData.isNotEmpty) {
      final values = chartData
          .map((e) => (e['total'] as num?)?.toDouble() ?? 0.0)
          .toList();
      maxY = values.reduce((a, b) => a > b ? a : b) * 1.2;
      if (maxY <= 0) maxY = 100;
    }

    final chartHeight = responsive.value(
      mobile: 220.0,
      tablet: 260.0,
      desktop: 300.0,
    );
    final barWidth = responsive.value(
      mobile: 20.0,
      tablet: 26.0,
      desktop: 32.0,
    );

    return MadCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const MadCardHeader(
            title: MadCardTitle('Entity Overview'),
            subtitle: MadCardDescription(
              'Totals by module based on current dashboard scope.',
            ),
          ),
          MadCardContent(
            child: _isLoading
                ? SizedBox(
                    height: chartHeight,
                    child: const Center(child: CircularProgressIndicator()),
                  )
                : chartData.isEmpty
                ? SizedBox(
                    height: chartHeight,
                    child: const Center(child: Text('No chart data available')),
                  )
                : SizedBox(
                    height: chartHeight,
                    child: BarChart(
                      BarChartData(
                        alignment: BarChartAlignment.spaceAround,
                        maxY: maxY,
                        barTouchData: BarTouchData(
                          enabled: true,
                          touchTooltipData: BarTouchTooltipData(
                            getTooltipItem: (group, groupIndex, rod, rodIndex) {
                              if (groupIndex < chartData.length) {
                                return BarTooltipItem(
                                  '${chartData[groupIndex]['name']}\n${rod.toY.toInt()}',
                                  const TextStyle(
                                    color: Colors.white,
                                    fontSize: 12,
                                  ),
                                );
                              }
                              return null;
                            },
                          ),
                        ),
                        titlesData: FlTitlesData(
                          show: true,
                          bottomTitles: AxisTitles(
                            sideTitles: SideTitles(
                              showTitles: true,
                              getTitlesWidget: (value, meta) {
                                if (value.toInt() < chartData.length) {
                                  return Padding(
                                    padding: const EdgeInsets.only(top: 8),
                                    child: Text(
                                      chartData[value.toInt()]['name']
                                              ?.toString() ??
                                          '',
                                      style: TextStyle(
                                        color: isDark
                                            ? AppTheme.darkMutedForeground
                                            : AppTheme.lightMutedForeground,
                                        fontSize: responsive.value(
                                          mobile: 10,
                                          tablet: 11,
                                          desktop: 12,
                                        ),
                                      ),
                                    ),
                                  );
                                }
                                return const Text('');
                              },
                            ),
                          ),
                          leftTitles: const AxisTitles(
                            sideTitles: SideTitles(showTitles: false),
                          ),
                          topTitles: const AxisTitles(
                            sideTitles: SideTitles(showTitles: false),
                          ),
                          rightTitles: const AxisTitles(
                            sideTitles: SideTitles(showTitles: false),
                          ),
                        ),
                        gridData: const FlGridData(show: false),
                        borderData: FlBorderData(show: false),
                        barGroups: chartData.asMap().entries.map((entry) {
                          return BarChartGroupData(
                            x: entry.key,
                            barRods: [
                              BarChartRodData(
                                toY:
                                    (entry.value['total'] as num?)
                                        ?.toDouble() ??
                                    0.0,
                                color: AppTheme.primaryColor,
                                width: barWidth,
                                borderRadius: const BorderRadius.vertical(
                                  top: Radius.circular(6),
                                ),
                              ),
                            ],
                          );
                        }).toList(),
                      ),
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildRecentActivity(
    bool isDark,
    List<Map<String, dynamic>> activityData,
    Responsive responsive,
  ) {
    final items = activityData.take(responsive.isMobile ? 4 : 6).toList();
    return MadCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisSize: MainAxisSize.min,
        children: [
          const MadCardHeader(
            title: MadCardTitle('Recent Activity'),
            subtitle: MadCardDescription('Latest actions across the system.'),
          ),
          MadCardContent(
            child: _isLoading
                ? const Padding(
                    padding: EdgeInsets.all(16),
                    child: Center(child: CircularProgressIndicator()),
                  )
                : activityData.isEmpty
                ? Padding(
                    padding: const EdgeInsets.all(16),
                    child: Center(
                      child: Text(
                        'No recent activity',
                        style: TextStyle(
                          color: isDark
                              ? AppTheme.darkMutedForeground
                              : AppTheme.lightMutedForeground,
                        ),
                      ),
                    ),
                  )
                : Column(
                    children: items
                        .map(
                          (activity) =>
                              _buildActivityCard(activity, isDark, responsive),
                        )
                        .toList(),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildActivityCard(
    Map<String, dynamic> activity,
    bool isDark,
    Responsive responsive,
  ) {
    final initials = (activity['initials'] as String? ?? 'U').toUpperCase();
    final avatarSize = responsive.value(mobile: 36.0, tablet: 38.0, desktop: 40.0);
    return Container(
      margin: EdgeInsets.only(
        bottom: responsive.value(mobile: 10, tablet: 12, desktop: 12),
      ),
      padding: EdgeInsets.all(
        responsive.value(mobile: 10, tablet: 12, desktop: 12),
      ),
      decoration: BoxDecoration(
        color: isDark ? AppTheme.darkCard : AppTheme.lightCard,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: (isDark ? AppTheme.darkBorder : AppTheme.lightBorder)
              .withValues(alpha: 0.5),
        ),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: avatarSize,
            height: avatarSize,
            decoration: BoxDecoration(
              color: (isDark ? AppTheme.darkBorder : AppTheme.lightBorder)
                  .withValues(alpha: 0.4),
              borderRadius: BorderRadius.circular(avatarSize / 2),
            ),
            child: Center(
              child: Text(
                initials.length >= 2 ? initials.substring(0, 2) : initials,
                style: TextStyle(
                  fontSize: responsive.value(mobile: 12, tablet: 12, desktop: 13),
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
          ),
          SizedBox(width: responsive.value(mobile: 10, tablet: 12, desktop: 12)),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        activity['user'] ?? 'System',
                        style: TextStyle(
                          fontSize: responsive.value(
                            mobile: 13,
                            tablet: 13,
                            desktop: 14,
                          ),
                          fontWeight: FontWeight.w600,
                        ),
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                    Text(
                      activity['time'] ?? '',
                      style: TextStyle(
                        fontSize: responsive.value(
                          mobile: 11,
                          tablet: 11,
                          desktop: 12,
                        ),
                        color: isDark
                            ? AppTheme.darkMutedForeground
                            : AppTheme.lightMutedForeground,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                Text(
                  activity['action'] ?? '',
                  style: TextStyle(
                    fontSize: responsive.value(
                      mobile: 12,
                      tablet: 12,
                      desktop: 13,
                    ),
                    color: isDark
                        ? AppTheme.darkMutedForeground
                        : AppTheme.lightMutedForeground,
                  ),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildAttendanceCard(
    BuildContext context,
    bool isDark,
    Responsive responsive,
    ProjectSessionView project,
  ) {
    final projectName = project.selectedProjectName ?? 'selected project';
    return MadCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          MadCardHeader(
            title: const MadCardTitle('Attendance'),
            subtitle: const MadCardDescription(
              'Your latest attendance submissions for this project.',
            ),
            action: GestureDetector(
              onTap: () => context.appPush('/attendance/my'),
              child: Text(
                'View all',
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: AppTheme.primaryColor,
                ),
              ),
            ),
          ),
          MadCardContent(
            child: _attendanceLoading
                ? const Padding(
                    padding: EdgeInsets.all(12),
                    child: Center(child: CircularProgressIndicator()),
                  )
                : _attendanceItems.isEmpty
                ? Padding(
                    padding: const EdgeInsets.all(12),
                    child: Text(
                      'No attendance records found for $projectName.',
                      style: TextStyle(
                        color: isDark
                            ? AppTheme.darkMutedForeground
                            : AppTheme.lightMutedForeground,
                      ),
                    ),
                  )
                : Column(
                    children: _attendanceItems
                        .map(
                          (item) => Container(
                            margin: EdgeInsets.only(
                              bottom: responsive.value(
                                mobile: 10,
                                tablet: 12,
                                desktop: 12,
                              ),
                            ),
                            padding: EdgeInsets.all(
                              responsive.value(
                                mobile: 10,
                                tablet: 12,
                                desktop: 12,
                              ),
                            ),
                            decoration: BoxDecoration(
                              color:
                                  isDark ? AppTheme.darkCard : AppTheme.lightCard,
                              borderRadius: BorderRadius.circular(12),
                              border: Border.all(
                                color: (isDark
                                        ? AppTheme.darkBorder
                                        : AppTheme.lightBorder)
                                    .withValues(alpha: 0.5),
                              ),
                            ),
                            child: Row(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Expanded(
                                  child: Column(
                                    crossAxisAlignment:
                                        CrossAxisAlignment.start,
                                    children: [
                                      Text(
                                        item['user_name']?.toString() ??
                                            'My attendance',
                                        style: TextStyle(
                                          fontSize: responsive.value(
                                            mobile: 13,
                                            tablet: 13,
                                            desktop: 14,
                                          ),
                                          fontWeight: FontWeight.w600,
                                        ),
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                      const SizedBox(height: 4),
                                      Text(
                                        '${formatDate(item['date'])} • ${_formatAttendanceTime(item)}',
                                        style: TextStyle(
                                          fontSize: responsive.value(
                                            mobile: 11,
                                            tablet: 11,
                                            desktop: 12,
                                          ),
                                          color: isDark
                                              ? AppTheme.darkMutedForeground
                                              : AppTheme.lightMutedForeground,
                                        ),
                                      ),
                                      const SizedBox(height: 4),
                                      Text(
                                        item['location']?.toString() ?? '-',
                                        style: TextStyle(
                                          fontSize: responsive.value(
                                            mobile: 11,
                                            tablet: 11,
                                            desktop: 12,
                                          ),
                                          color: isDark
                                              ? AppTheme.darkMutedForeground
                                              : AppTheme.lightMutedForeground,
                                        ),
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                    ],
                                  ),
                                ),
                                const SizedBox(width: 8),
                                MadButton(
                                  text: 'Preview',
                                  icon: LucideIcons.eye,
                                  variant: ButtonVariant.outline,
                                  size: ButtonSize.sm,
                                  onPressed: () {
                                    _showAttendancePreview(context, item);
                                  },
                                ),
                              ],
                            ),
                          ),
                        )
                        .toList(),
                  ),
          ),
        ],
      ),
    );
  }

  void _showAttendancePreview(
    BuildContext context,
    Map<String, dynamic> item,
  ) {
    showDialog<void>(
      context: context,
      builder: (dialogContext) {
        return AlertDialog(
          title: const Text('Attendance Preview'),
          content: SizedBox(
            width: double.maxFinite,
            child: SingleChildScrollView(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  _buildAttendancePhoto(
                    item['photo_selfie'],
                    'Selfie',
                  ),
                  const SizedBox(height: 12),
                  _buildAttendancePhoto(
                    item['photo_site'],
                    'Site Photo',
                  ),
                  const SizedBox(height: 16),
                  _buildPreviewField('Name', item['user_name']),
                  _buildPreviewField('Phone', item['phone_number']),
                  _buildPreviewField('Date', item['date']),
                  _buildPreviewField('Location', item['location']),
                ],
              ),
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(),
              child: const Text('Close'),
            ),
          ],
        );
      },
    );
  }

  Widget _buildAttendancePhoto(dynamic path, String label) {
    final url = path == null ? null : ApiClient.getApiFileUrl(path.toString());
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(fontWeight: FontWeight.w600),
        ),
        const SizedBox(height: 6),
        Container(
          height: 160,
          width: double.infinity,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: const Color(0xFFE5E7EB)),
            color: const Color(0xFFF9FAFB),
          ),
          child: url == null || url.isEmpty
              ? const Center(child: Text('No photo uploaded'))
              : ClipRRect(
                  borderRadius: BorderRadius.circular(12),
                  child: Image.network(
                    url,
                    fit: BoxFit.cover,
                    errorBuilder: (context, error, stackTrace) => const Center(
                      child: Text('Failed to load image'),
                    ),
                  ),
                ),
        ),
      ],
    );
  }

  Widget _buildPreviewField(String label, dynamic value) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 80,
            child: Text(
              '$label:',
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
          ),
          Expanded(
            child: Text(value?.toString() ?? '-'),
          ),
        ],
      ),
    );
  }
}

String _statValue(dynamic v) {
  if (v is num) return NumberFormat.decimalPattern('en_IN').format(v);
  if (v is bool) return v ? 'Yes' : 'No';
  final text = v?.toString() ?? '';
  return text.isEmpty ? '—' : text;
}

/// "Project Overview": total, active modules and the busiest module.
class _ProjectOverview extends StatelessWidget {
  final List<Map<String, dynamic>> cards;
  const _ProjectOverview({required this.cards});

  @override
  Widget build(BuildContext context) {
    final values = [for (final c in cards) (c['title'].toString(), num.tryParse(c['value'].toString()) ?? 0)];
    final total = values.fold<num>(0, (sum, e) => sum + e.$2);
    var top = values.first;
    for (final v in values) {
      if (v.$2 > top.$2) top = v;
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const ParitySectionTitle('Project Overview'),
        ParityStatGrid(children: [
          ParityStat(
            label: 'Tracked Total',
            value: NumberFormat.compact(locale: 'en_IN').format(total),
            icon: LucideIcons.activity,
          ),
          ParityStat(
            label: 'Active Modules',
            value: '${values.where((v) => v.$2 > 0).length}',
            icon: LucideIcons.layoutGrid,
          ),
        ]),
        Container(
          margin: const EdgeInsets.only(bottom: 16),
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: AppTheme.primaryColor.withValues(alpha: 0.1),
            borderRadius: BorderRadius.circular(14),
          ),
          child: Text(
            'Highest activity currently in ${top.$1} with ${_statValue(top.$2)}.',
            style: TextStyle(fontSize: 14, color: context.isDarkMode ? context.fg : AppTheme.brand700),
          ),
        ),
      ],
    );
  }
}

/// Every stat the dashboard API returned, like the web's "Detailed Payload".
class _StatDetails extends StatelessWidget {
  final Map<String, dynamic> stats;
  const _StatDetails({required this.stats});

  static List<(String, dynamic)> _flatten(Map<dynamic, dynamic> value, [String prefix = '']) => [
        for (final e in value.entries)
          ...() {
            final name = titleCase(e.key.toString().replaceAll('_', ' '));
            final label = prefix.isEmpty ? name : '$prefix $name';
            final v = e.value;
            if (v is Map) {
              return v['value'] is num || v['value'] is String
                  ? <(String, dynamic)>[(label, v['value'])]
                  : _flatten(v, label);
            }
            if (v is List) return <(String, dynamic)>[(label, v.length)];
            if (v == null || v == '') return const <(String, dynamic)>[];
            return <(String, dynamic)>[(label, v)];
          }(),
      ];

  @override
  Widget build(BuildContext context) {
    final rows = _flatten(stats);
    return ParityCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text('Detailed Payload', style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16, color: context.fg)),
          const SizedBox(height: 2),
          Text('Every stat returned by the current dashboard API.',
              style: TextStyle(fontSize: 12, color: context.mutedFg)),
          const SizedBox(height: 8),
          if (rows.isEmpty)
            Text('No stats were returned for this project.', style: TextStyle(color: context.mutedFg)),
          for (final row in rows)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 7),
              child: Row(children: [
                Expanded(child: Text(row.$1, style: TextStyle(color: context.mutedFg))),
                const SizedBox(width: 12),
                Flexible(
                  child: Text(_statValue(row.$2),
                      textAlign: TextAlign.right,
                      style: TextStyle(fontWeight: FontWeight.w600, color: context.fg)),
                ),
              ]),
            ),
        ],
      ),
    );
  }
}
