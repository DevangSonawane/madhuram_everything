// Notifications, ported from the web app's Notifications.jsx
// (GET /api/notifications/user/:id).
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/parity_kit.dart';
import '../services/api_client.dart';
import '../theme/app_theme.dart';
import '../utils/riverpod_context.dart';

class NotificationsPage extends StatefulWidget {
  const NotificationsPage({super.key});

  @override
  State<NotificationsPage> createState() => _NotificationsPageState();
}

class _NotificationsPageState extends State<NotificationsPage> {
  bool _loading = true;
  String? _error;
  List<Map<String, dynamic>> _items = [];
  int _unread = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  Future<void> _load() async {
    final userId = pickFirst([context.appAuth.user?['id'], context.appAuth.user?['user_id']]);
    if (userId.isEmpty) {
      setState(() {
        _loading = false;
        _error = 'Your user details are unavailable. Please sign in again.';
      });
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    final results = await Future.wait([
      ApiClient.getJson('/api/notifications/user/$userId', query: {'limit': '50', 'offset': '0'}),
      ApiClient.getJson('/api/notifications/user/$userId/unread-count'),
    ]);
    if (!mounted) return;
    final list = results[0];
    final count = asMap(results[1]['data']);
    setState(() {
      _loading = false;
      if (list['success'] == true) {
        _items = extractList(list['data'], ['notifications']);
      } else {
        _error = list['error']?.toString() ?? 'Unable to load notifications.';
      }
      _unread = results[1]['success'] == true
          ? toNum(count['count'] ?? count['unread_count'] ?? results[1]['data']).toInt()
          : _items.where((n) => !_isRead(n)).length;
    });
  }

  bool _isRead(Map<String, dynamic> n) {
    final v = n['is_read'] ?? n['read'];
    return v == true || v == 1 || '$v'.trim().toLowerCase() == 'true' || '$v'.trim() == '1';
  }

  @override
  Widget build(BuildContext context) {
    return ProtectedRoute(
      title: 'Notifications',
      route: '/notifications',
      requireProject: false,
      child: RefreshIndicator(
        onRefresh: _load,
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: [
            ParityHeader(
              title: 'Notifications',
              description: 'All workspace notifications in one place. $_unread unread.',
              actions: [
                IconButton(onPressed: _load, icon: const Icon(LucideIcons.refreshCw, size: 18), tooltip: 'Refresh'),
              ],
            ),
            if (_loading)
              const ParityLoading(label: 'Loading notifications...')
            else if (_error != null)
              ParityMessage(message: _error!, error: true, onRetry: _load)
            else if (_items.isEmpty)
              const ParityMessage(message: 'No notifications yet.')
            else
              for (final n in _items)
                ParityCard(
                  padding: EdgeInsets.zero,
                  child: Container(
                    decoration: BoxDecoration(
                      border: Border(
                        left: BorderSide(
                          color: _isRead(n)
                              ? Colors.transparent
                              : AppTheme.primaryColor,
                          width: _isRead(n) ? 0 : 4,
                        ),
                      ),
                    ),
                    padding: const EdgeInsets.all(14),
                    child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        padding: const EdgeInsets.all(8),
                        decoration: BoxDecoration(
                          color: AppTheme.primaryColor.withValues(alpha: 0.12),
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: const Icon(LucideIcons.bell, size: 18, color: AppTheme.primaryColor),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(children: [
                              Expanded(
                                child: Text(
                                  pickOr([n['title'], n['subject'], n['heading'], n['type']], 'Notification'),
                                  style: TextStyle(fontWeight: FontWeight.w700, color: context.fg),
                                ),
                              ),
                              if (!_isRead(n)) const ParityPill('Unread'),
                            ]),
                            const SizedBox(height: 4),
                            Text(
                              pickOr([n['message'], n['description'], n['body'], n['content']],
                                  'No additional details were provided for this notification.'),
                              style: TextStyle(fontSize: 13, color: context.fg),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              pickFirst([n['created_at'], n['createdAt'], n['timestamp'], n['updated_at'], n['date']])
                                      .isEmpty
                                  ? 'Just now'
                                  : formatDateTime(pickFirst(
                                      [n['created_at'], n['createdAt'], n['timestamp'], n['updated_at'], n['date']])),
                              style: TextStyle(fontSize: 11, color: context.mutedFg),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                  ),
                ),
          ],
        ),
      ),
    );
  }
}
