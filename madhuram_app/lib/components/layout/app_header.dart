import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../theme/app_theme.dart';
import '../../services/auth_storage.dart';
import '../../services/notification_service.dart';
import '../../services/push_notification_service.dart';
import '../../services/location_tracking_service.dart';
import '../../providers/legacy_session_providers.dart';
import '../../utils/app_navigation.dart';
import '../../utils/riverpod_context.dart';
import '../../utils/responsive.dart';

/// Header matching React's Header.jsx - Responsive version
class AppHeader extends StatelessWidget {
  final String title;
  final List<String>? breadcrumbs;
  final VoidCallback? onMenuPressed;
  final IconData? leadingIcon;
  final VoidCallback? onLeadingPressed;
  final VoidCallback? onNotificationPressed;
  final VoidCallback? onProfilePressed;
  final bool showMenuButton;

  const AppHeader({
    super.key,
    required this.title,
    this.breadcrumbs,
    this.onMenuPressed,
    this.leadingIcon,
    this.onLeadingPressed,
    this.onNotificationPressed,
    this.onProfilePressed,
    this.showMenuButton = true,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final responsive = Responsive(context);

    return SafeArea(
      top: true,
      bottom: false,
      child: Container(
        height: 64,
        padding: EdgeInsets.only(
          left: responsive.value(mobile: 12, tablet: 20, desktop: 32),
          right: responsive.value(mobile: 12, tablet: 20, desktop: 32),
        ),
        decoration: BoxDecoration(
          color: (isDark ? AppTheme.darkBackground : AppTheme.lightBackground)
              .withValues(alpha: 0.85),
          border: Border(
            bottom: BorderSide(
              color: isDark ? AppTheme.darkBorder : AppTheme.lightBorder,
            ),
          ),
        ),
        child: Row(
          children: [
            // Mobile/Tablet menu button
            if (!responsive.isDesktop && showMenuButton)
              IconButton(
                onPressed: onLeadingPressed ?? onMenuPressed,
                padding: EdgeInsets.zero,
                constraints: BoxConstraints(
                  minWidth: responsive.value(
                    mobile: 44,
                    tablet: 48,
                    desktop: 52,
                  ),
                  minHeight: responsive.value(
                    mobile: 44,
                    tablet: 48,
                    desktop: 52,
                  ),
                ),
                icon: Icon(
                  leadingIcon ?? LucideIcons.menu,
                  color: isDark
                      ? AppTheme.darkMutedForeground
                      : AppTheme.lightMutedForeground,
                  size: 22,
                ),
              ),

            // Breadcrumbs (desktop and tablet only)
            if (!responsive.isMobile)
              Expanded(child: _buildBreadcrumbs(context, isDark, responsive))
            else
              const Spacer(),

            // Notifications + profile (right aligned)
            Row(
              mainAxisSize: MainAxisSize.min,
              children: [
                _buildNotificationButton(context, isDark, responsive),
                SizedBox(
                  width: responsive.value(mobile: 4, tablet: 6, desktop: 8),
                ),
                _buildUserAvatar(context, isDark, responsive),
              ],
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildBreadcrumbs(
    BuildContext context,
    bool isDark,
    Responsive responsive,
  ) {
    final items = breadcrumbs ?? [title];

    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          InkWell(
            onTap: () => context.appGo('/dashboard'),
            child: Text(
              'Dashboard',
              style: TextStyle(
                fontSize: responsive.value(mobile: 12, tablet: 13, desktop: 14),
                fontWeight: FontWeight.w500,
                color: isDark
                    ? AppTheme.darkMutedForeground
                    : AppTheme.lightMutedForeground,
              ),
            ),
          ),
          for (int i = 0; i < items.length; i++) ...[
            Padding(
              padding: EdgeInsets.symmetric(
                horizontal: responsive.value(mobile: 4, tablet: 6, desktop: 8),
              ),
              child: Icon(
                Icons.chevron_right,
                size: responsive.value(mobile: 14, tablet: 15, desktop: 16),
                color:
                    (isDark
                            ? AppTheme.darkMutedForeground
                            : AppTheme.lightMutedForeground)
                        .withOpacity(0.4),
              ),
            ),
            if (i == items.length - 1)
              Text(
                items[i],
                style: TextStyle(
                  fontSize: responsive.value(
                    mobile: 12,
                    tablet: 13,
                    desktop: 14,
                  ),
                  fontWeight: FontWeight.w600,
                  color: isDark
                      ? AppTheme.darkForeground
                      : AppTheme.lightForeground,
                ),
              )
            else
              InkWell(
                onTap: () {
                  // Navigate to breadcrumb item
                },
                child: Text(
                  items[i],
                  style: TextStyle(
                    fontSize: responsive.value(
                      mobile: 12,
                      tablet: 13,
                      desktop: 14,
                    ),
                    fontWeight: FontWeight.w500,
                    color: isDark
                        ? AppTheme.darkMutedForeground
                        : AppTheme.lightMutedForeground,
                  ),
                ),
              ),
          ],
        ],
      ),
    );
  }

  Widget _buildNotificationButton(
    BuildContext context,
    bool isDark,
    Responsive responsive,
  ) {
    return Consumer(
      builder: (context, ref, _) {
        final unreadCount = ref.watch(notificationSessionProvider).unreadCount;
        return IconButton(
          onPressed: onNotificationPressed ?? () => _showNotifications(context),
          padding: EdgeInsets.zero,
          constraints: BoxConstraints(
            minWidth: responsive.value(mobile: 36, tablet: 40, desktop: 44),
            minHeight: responsive.value(mobile: 36, tablet: 40, desktop: 44),
          ),
          icon: Stack(
            clipBehavior: Clip.none,
            children: [
              Icon(
                LucideIcons.bell,
                size: responsive.value(mobile: 18, tablet: 19, desktop: 20),
                color: isDark
                    ? AppTheme.darkMutedForeground
                    : AppTheme.lightMutedForeground,
              ),
              if (unreadCount > 0)
                Positioned(
                  right: -10,
                  top: -8,
                  child: Container(
                    constraints: const BoxConstraints(minWidth: 18),
                    padding: const EdgeInsets.symmetric(horizontal: 5, vertical: 2),
                    decoration: BoxDecoration(
                      color: AppTheme.lightDestructive,
                      borderRadius: BorderRadius.circular(9),
                    ),
                    child: Text(
                      unreadCount > 99 ? '99+' : '$unreadCount',
                      textAlign: TextAlign.center,
                      style: const TextStyle(
                        fontSize: 10,
                        fontWeight: FontWeight.w600,
                        color: Colors.white,
                      ),
                    ),
                  ),
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _buildUserAvatar(
    BuildContext context,
    bool isDark,
    Responsive responsive,
  ) {
    return Consumer(
      builder: (context, ref, _) {
        final auth = ref.watch(authSessionProvider);
        final userName = auth.userName ?? 'User';
        final userEmail = auth.userEmail ?? '';
        final initials = userName
            .split(' ')
            .map((e) => e.isNotEmpty ? e[0] : '')
            .take(2)
            .join()
            .toUpperCase();

        const avatarSize = 36.0;

        return PopupMenuButton<String>(
          offset: Offset(
            0,
            responsive.value(mobile: 40, tablet: 45, desktop: 50),
          ),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
          child: Container(
            width: avatarSize,
            height: avatarSize,
            decoration: BoxDecoration(
              color: isDark ? AppTheme.brand600 : AppTheme.lightForeground,
              shape: BoxShape.circle,
            ),
            child: Center(
              child: Text(
                initials,
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: Colors.white,
                ),
              ),
            ),
          ),
          itemBuilder: (context) => [
            PopupMenuItem(
              enabled: false,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    userName,
                    style: const TextStyle(fontWeight: FontWeight.w500),
                  ),
                  Text(
                    userEmail,
                    style: TextStyle(
                      fontSize: 12,
                      color: isDark
                          ? AppTheme.darkMutedForeground
                          : AppTheme.lightMutedForeground,
                    ),
                  ),
                ],
              ),
            ),
            const PopupMenuDivider(),
            PopupMenuItem(
              value: 'profile',
              child: Row(
                children: [
                  Icon(
                    LucideIcons.user,
                    size: 16,
                    color: isDark
                        ? AppTheme.darkForeground
                        : AppTheme.lightForeground,
                  ),
                  const SizedBox(width: 8),
                  const Text('Profile'),
                ],
              ),
            ),
            PopupMenuItem(
              value: 'settings',
              child: Row(
                children: [
                  Icon(
                    LucideIcons.settings,
                    size: 16,
                    color: isDark
                        ? AppTheme.darkForeground
                        : AppTheme.lightForeground,
                  ),
                  const SizedBox(width: 8),
                  const Text('Settings'),
                ],
              ),
            ),
            PopupMenuItem(
              value: 'support',
              child: Row(
                children: [
                  Icon(
                    LucideIcons.info,
                    size: 16,
                    color: isDark
                        ? AppTheme.darkForeground
                        : AppTheme.lightForeground,
                  ),
                  const SizedBox(width: 8),
                  const Text('Support'),
                ],
              ),
            ),
            const PopupMenuDivider(),
            PopupMenuItem(
              value: 'logout',
              child: Row(
                children: [
                  const Icon(LucideIcons.logOut, size: 16, color: Colors.red),
                  const SizedBox(width: 8),
                  const Text('Logout', style: TextStyle(color: Colors.red)),
                ],
              ),
            ),
          ],
          onSelected: (value) async {
            if (value == 'logout') {
              await signOut(context);
            } else if (value == 'profile' || value == 'settings') {
              context.appPush('/profile');
            } else if (value == 'support') {
              showDialog(
                context: context,
                builder: (ctx) => AlertDialog(
                  title: const Text('Support & Workspace Help'),
                  content: const Text(
                    'Need help with permissions, projects, or sync? Contact your workspace administrator or check your Profile settings.',
                  ),
                  actions: [
                    TextButton(
                      onPressed: () => Navigator.of(ctx).pop(),
                      child: const Text('Close'),
                    ),
                  ],
                ),
              );
            }
          },
        );
      },
    );
  }

  void _showNotifications(BuildContext context) {
    final responsive = Responsive(context);
    NotificationService.instance.refreshNotifications();

    showModalBottomSheet(
      context: context,
      isScrollControlled: responsive.isMobile,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      builder: (ctx) {
        final isDark = Theme.of(ctx).brightness == Brightness.dark;

        return Consumer(
          builder: (ctx, ref, _) {
            final notifState = ref.watch(notificationSessionProvider);
            final notifications = notifState.notifications;

            final maxSheetH = math.min(
              responsive.isMobile ? responsive.screenHeight * 0.72 : 420.0,
              MediaQuery.sizeOf(ctx).height * 0.82,
            );
            return ConstrainedBox(
              constraints: BoxConstraints(maxHeight: maxSheetH),
              child: Padding(
                padding: EdgeInsets.all(
                  responsive.value(mobile: 16, tablet: 20, desktop: 24),
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Notifications',
                            style: TextStyle(
                              fontSize: responsive.value(
                                mobile: 16,
                                tablet: 17,
                                desktop: 18,
                              ),
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ),
                        TextButton(
                          onPressed: () {
                            Navigator.of(ctx).pop();
                            context.appGo('/notifications');
                          },
                          child: const Text('View all'),
                        ),
                        TextButton(
                          onPressed: () async {
                            await NotificationService.instance.markAllAsRead();
                          },
                          child: const Text('Mark all read'),
                        ),
                      ],
                    ),
                  const SizedBox(height: 8),
                  Expanded(
                    child: notifications.isEmpty
                        ? Center(
                            child: Column(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                Icon(
                                  LucideIcons.bell,
                                  size: responsive.value(
                                    mobile: 40,
                                    tablet: 44,
                                    desktop: 48,
                                  ),
                                  color:
                                      (isDark
                                              ? AppTheme.darkMutedForeground
                                              : AppTheme.lightMutedForeground)
                                          .withOpacity(0.2),
                                ),
                                const SizedBox(height: 16),
                                Text(
                                  'No notifications',
                                  style: TextStyle(
                                    color: isDark
                                        ? AppTheme.darkMutedForeground
                                        : AppTheme.lightMutedForeground,
                                  ),
                                ),
                              ],
                            ),
                          )
                        : ListView.separated(
                            itemCount: notifications.length,
                            separatorBuilder: (_, __) => Divider(
                              height: 1,
                              color:
                                  (isDark
                                          ? AppTheme.darkBorder
                                          : AppTheme.lightBorder)
                                      .withOpacity(0.5),
                            ),
                            itemBuilder: (ctx, index) {
                              final n = notifications[index];
                              return ListTile(
                                leading: Container(
                                  width: 8,
                                  height: 8,
                                  decoration: BoxDecoration(
                                    color: n.read
                                        ? Colors.transparent
                                        : AppTheme.primaryColor,
                                    shape: BoxShape.circle,
                                  ),
                                ),
                                title: Text(
                                  n.title,
                                  style: TextStyle(
                                    fontSize: 14,
                                    fontWeight: n.read
                                        ? FontWeight.normal
                                        : FontWeight.w600,
                                  ),
                                ),
                                subtitle: Text(
                                  n.message,
                                  style: TextStyle(
                                    fontSize: 12,
                                    color: isDark
                                        ? AppTheme.darkMutedForeground
                                        : AppTheme.lightMutedForeground,
                                  ),
                                  maxLines: 2,
                                  overflow: TextOverflow.ellipsis,
                                ),
                                trailing: Row(
                                  mainAxisSize: MainAxisSize.min,
                                  children: [
                                    ConstrainedBox(
                                      constraints: const BoxConstraints(maxWidth: 72),
                                      child: Text(
                                        n.time,
                                        maxLines: 1,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          fontSize: 11,
                                          color: isDark
                                              ? AppTheme.darkMutedForeground
                                              : AppTheme.lightMutedForeground,
                                        ),
                                      ),
                                    ),
                                    IconButton(
                                      icon: const Icon(Icons.close, size: 16),
                                      constraints: const BoxConstraints.tightFor(width: 34, height: 34),
                                      padding: EdgeInsets.zero,
                                      onPressed: () => NotificationService
                                          .instance
                                          .deleteNotification(n.id),
                                    ),
                                  ],
                                ),
                                onTap: () => NotificationService.instance
                                    .markAsRead(n.id),
                                onLongPress: () => NotificationService.instance
                                    .deleteNotification(n.id),
                              );
                            },
                          ),
                  ),
                ],
              ),
              ),
            );
          },
        );
      },
    );
  }
}

/// Ends the session on this device and returns to the sign-in page.
Future<void> signOut(BuildContext context) async {
  // The drawer that asked for this may close first, so keep what is needed.
  final container = context.riverpodContainer;
  await PushNotificationService.instance.handleLogout();
  await LocationTrackingService.instance.handleLogout();
  await AuthStorage.clear();
  container.read(authSessionProvider.notifier).clear();
  container.read(projectSessionProvider.notifier).clear();
  container.read(themeSessionProvider.notifier).clear();
  container.read(notificationSessionProvider.notifier).clear();
  if (context.mounted) context.appGo('/login');
}
