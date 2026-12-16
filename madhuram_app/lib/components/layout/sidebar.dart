import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../../theme/app_theme.dart';
import '../../providers/legacy_session_providers.dart';
import '../../ui/menu_items.dart';
import '../../utils/responsive.dart';
import 'app_header.dart' show signOut;

/// Dark navigation panel, same look as the web's Sidebar.jsx.
class AppSidebar extends ConsumerWidget {
  final bool isCollapsed;
  final VoidCallback? onToggle;
  final String? currentRoute;
  final Function(String route, String title)? onNavigate;
  final String? projectId;

  const AppSidebar({
    super.key,
    this.isCollapsed = false,
    this.onToggle,
    this.currentRoute,
    this.onNavigate,
    this.projectId,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final isInDrawer = !Responsive(context).isDesktop;
    final collapsed = isInDrawer ? false : isCollapsed;
    final auth = ref.watch(authSessionProvider);
    final categories = getMenuCategories(user: auth.user);

    return AnimatedContainer(
      duration: const Duration(milliseconds: 300),
      width: collapsed ? 80 : (isInDrawer ? double.infinity : 280),
      height: double.infinity,
      color: AppTheme.sidebarBackground,
      child: SafeArea(
        child: Column(
          children: [
            _header(collapsed),
            Expanded(
              child: ListView(
                padding: const EdgeInsets.fromLTRB(12, 0, 12, 16),
                children: [
                  for (final category in categories) ...[
                    if (collapsed)
                      const SizedBox(height: 16)
                    else
                      Padding(
                        padding: const EdgeInsets.fromLTRB(12, 20, 12, 8),
                        child: Text(
                          category.name.toUpperCase(),
                          style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                            letterSpacing: 0.55,
                            color: Color(0xFF6F76A0),
                          ),
                        ),
                      ),
                    for (final item in category.items)
                      _SidebarLink(
                        icon: item.icon,
                        title: item.title,
                        active: currentRoute == item.route,
                        collapsed: collapsed,
                        onTap: () => onNavigate?.call(item.route, item.title),
                      ),
                  ],
                ],
              ),
            ),
            _footer(context, auth, collapsed),
          ],
        ),
      ),
    );
  }

  Widget _header(bool collapsed) => Padding(
    padding: const EdgeInsets.all(16),
    child: Row(
      mainAxisAlignment: collapsed ? MainAxisAlignment.center : MainAxisAlignment.start,
      children: [
        const BrandMark(),
        if (!collapsed) ...[
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text('Madhuram', style: AppTheme.display(size: 17, color: Colors.white)),
                const Text(
                  'Project & Vendor OS',
                  style: TextStyle(fontSize: 11, color: Color(0xFF6F76A0)),
                ),
              ],
            ),
          ),
        ],
      ],
    ),
  );

  Widget _footer(BuildContext context, AuthSessionView auth, bool collapsed) {
    final name = auth.userName ?? 'User';
    final initials = name
        .split(' ')
        .where((e) => e.isNotEmpty)
        .take(2)
        .map((e) => e[0])
        .join()
        .toUpperCase();
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: const BoxDecoration(
        border: Border(top: BorderSide(color: Color(0x1AFFFFFF))),
      ),
      child: Column(
        children: [
          if (!collapsed)
            Padding(
              padding: const EdgeInsets.fromLTRB(8, 8, 8, 12),
              child: Row(
                children: [
                  CircleAvatar(
                    radius: 16,
                    backgroundColor: AppTheme.primaryColor.withValues(alpha: 0.2),
                    child: Text(
                      initials.isEmpty ? 'U' : initials,
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: AppTheme.brand300,
                      ),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          name,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 14,
                            fontWeight: FontWeight.w500,
                            color: Colors.white,
                          ),
                        ),
                        Text(
                          auth.userRole ?? 'User',
                          style: const TextStyle(fontSize: 11, color: Color(0xFF6F76A0)),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          _SidebarLink(
            icon: LucideIcons.logOut,
            title: 'Logout',
            collapsed: collapsed,
            color: const Color(0xFFFDA4AF),
            onTap: () => signOut(context),
          ),
        ],
      ),
    );
  }
}

/// The indigo "boxes" logo tile.
class BrandMark extends StatelessWidget {
  final double size;
  const BrandMark({super.key, this.size = 36});

  @override
  Widget build(BuildContext context) => Container(
    width: size,
    height: size,
    decoration: BoxDecoration(
      color: AppTheme.primaryColor,
      borderRadius: BorderRadius.circular(8),
      boxShadow: [
        BoxShadow(
          color: AppTheme.primaryColor.withValues(alpha: 0.3),
          blurRadius: 15,
          offset: const Offset(0, 8),
          spreadRadius: -3,
        ),
      ],
    ),
    child: Icon(LucideIcons.boxes, color: Colors.white, size: size / 2),
  );
}

class _SidebarLink extends StatelessWidget {
  final IconData icon;
  final String title;
  final bool active;
  final bool collapsed;
  final Color? color;
  final VoidCallback onTap;

  const _SidebarLink({
    required this.icon,
    required this.title,
    required this.onTap,
    this.active = false,
    this.collapsed = false,
    this.color,
  });

  @override
  Widget build(BuildContext context) {
    final fg = color ?? (active ? Colors.white : AppTheme.ink300);
    return Padding(
      padding: const EdgeInsets.only(bottom: 2),
      child: Material(
        color: active ? AppTheme.primaryColor.withValues(alpha: 0.15) : Colors.transparent,
        borderRadius: BorderRadius.circular(8),
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(8),
          splashColor: Colors.white.withValues(alpha: 0.06),
          child: Tooltip(
            message: collapsed ? title : '',
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 11),
              child: Row(
                mainAxisAlignment: collapsed ? MainAxisAlignment.center : MainAxisAlignment.start,
                children: [
                  Icon(icon, size: 17, color: fg),
                  if (!collapsed) ...[
                    const SizedBox(width: 12),
                    Expanded(
                      child: Text(
                        title,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(fontSize: 14, fontWeight: FontWeight.w500, color: fg),
                      ),
                    ),
                  ],
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

/// Toggle button for sidebar
class SidebarToggleButton extends StatelessWidget {
  final bool isCollapsed;
  final VoidCallback onToggle;

  const SidebarToggleButton({
    super.key,
    required this.isCollapsed,
    required this.onToggle,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;

    return Positioned(
      right: -14,
      top: 28,
      child: Material(
        color: isDark ? AppTheme.darkCard : Colors.white,
        borderRadius: BorderRadius.circular(14),
        elevation: 2,
        child: InkWell(
          onTap: onToggle,
          borderRadius: BorderRadius.circular(14),
          child: Container(
            width: 28,
            height: 28,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: (isDark ? Colors.white : Colors.black).withOpacity(0.1),
              ),
            ),
            child: Icon(
              isCollapsed ? LucideIcons.chevronRight : LucideIcons.chevronLeft,
              size: 16,
              color: isDark
                  ? AppTheme.darkForeground
                  : AppTheme.lightForeground,
            ),
          ),
        ),
      ),
    );
  }
}
