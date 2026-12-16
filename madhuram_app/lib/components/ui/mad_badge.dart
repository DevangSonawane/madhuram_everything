import 'package:flutter/material.dart';
import '../../theme/app_theme.dart';

enum BadgeVariant { primary, secondary, destructive, outline, success, warning, default_ }

/// Badge component matching shadcn/ui Badge
class MadBadge extends StatelessWidget {
  final String text;
  final BadgeVariant variant;
  final EdgeInsetsGeometry? padding;
  final TextStyle? textStyle;
  final Widget? icon;

  const MadBadge({
    super.key,
    required this.text,
    this.variant = BadgeVariant.primary,
    this.padding,
    this.textStyle,
    this.icon,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;

    Color backgroundColor;
    Color textColor;
    Color? borderColor;

    switch (variant) {
      case BadgeVariant.primary:
        backgroundColor = AppTheme.primaryColor;
        textColor = Colors.white;
        break;
      case BadgeVariant.secondary:
        backgroundColor = isDark ? AppTheme.darkMuted : AppTheme.lightMuted;
        textColor = isDark ? AppTheme.darkForeground : AppTheme.lightForeground;
        break;
      case BadgeVariant.destructive:
        backgroundColor = const Color(0xFFE15C74);
        textColor = Colors.white;
        break;
      case BadgeVariant.outline:
        backgroundColor = Colors.transparent;
        textColor = isDark ? AppTheme.darkForeground : AppTheme.lightForeground;
        borderColor = isDark ? AppTheme.darkBorder : AppTheme.lightBorder;
        break;
      case BadgeVariant.success:
        backgroundColor = isDark ? const Color(0xFF065F46) : const Color(0xFFDCFCE7);
        textColor = isDark ? const Color(0xFF34D399) : const Color(0xFF166534);
        break;
      case BadgeVariant.warning:
        backgroundColor = isDark ? const Color(0xFF78350F) : const Color(0xFFFEF3C7);
        textColor = isDark ? const Color(0xFFFBBF24) : const Color(0xFFB45309);
        break;
      case BadgeVariant.default_:
        backgroundColor = isDark ? AppTheme.darkMuted : AppTheme.lightMuted;
        textColor = isDark ? AppTheme.darkForeground : AppTheme.lightForeground;
        break;
    }

    return Container(
      padding: padding ?? const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: backgroundColor,
        borderRadius: BorderRadius.circular(9999),
        border: borderColor != null ? Border.all(color: borderColor) : null,
      ),
      child: FittedBox(
        fit: BoxFit.scaleDown,
        alignment: Alignment.centerLeft,
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (icon != null) ...[
              icon!,
              const SizedBox(width: 4),
            ],
            Text(
              text,
              maxLines: 1,
              softWrap: false,
              overflow: TextOverflow.ellipsis,
              style: textStyle ?? TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w500,
                color: textColor,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Status badge with predefined colors
class StatusBadge extends StatelessWidget {
  final String status;

  const StatusBadge({super.key, required this.status});

  static const _brand = (AppTheme.brand50, AppTheme.brand700, AppTheme.brand200);
  static const _moss = (Color(0x267BC49A), Color(0xFF3A8560), Color(0x4D7BC49A));
  static const _clay = (Color(0x26F0A868), Color(0xFFC56F35), Color(0x4DF0A868));
  static const _rose = (Color(0x26F2879A), Color(0xFFC43F58), Color(0x4DF2879A));

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final (bg, fg, ring) = switch (status.trim().toLowerCase()) {
      'planning' || 'issued' || 'submitted' || 'in progress' => _brand,
      'active' ||
      'delivered' ||
      'present' ||
      'low' ||
      'approved' ||
      'completed' ||
      'paid' ||
      'received' => _moss,
      'on hold' || 'pending' || 'pending review' || 'medium' || 'draft' => _clay,
      'high' || 'rejected' || 'cancelled' || 'failed' => _rose,
      _ =>
        isDark
            ? (AppTheme.darkMuted, AppTheme.darkForeground, AppTheme.darkBorder)
            : (AppTheme.lightMuted, AppTheme.ink500, AppTheme.lightBorder),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(99),
        border: Border.all(color: ring),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            width: 6,
            height: 6,
            decoration: BoxDecoration(color: fg, shape: BoxShape.circle),
          ),
          const SizedBox(width: 6),
          Flexible(
            child: Text(
              status,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, color: fg),
            ),
          ),
        ],
      ),
    );
  }
}
