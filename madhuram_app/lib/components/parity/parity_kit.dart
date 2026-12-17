// Shared building blocks for the screens ported from the React web app.
// They keep the new screens small and consistent with each other.
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../theme/app_theme.dart';
import '../../utils/responsive.dart';

// ---------------------------------------------------------------------------
// Value helpers (same fallbacks as the web app's normalisers)
// ---------------------------------------------------------------------------

/// First non-empty value as text, or '' when none.
String pickFirst(List<dynamic> values) {
  for (final value in values) {
    if (value == null) continue;
    if (value is Map || value is List) continue;
    final text = value.toString().trim();
    if (text.isNotEmpty && text != 'null') return text;
  }
  return '';
}

/// Like [pickFirst] but returns '-' when nothing is set.
String pickOr(List<dynamic> values, [String fallback = '-']) {
  final v = pickFirst(values);
  return v.isEmpty ? fallback : v;
}

Map<String, dynamic> asMap(dynamic value) =>
    value is Map ? Map<String, dynamic>.from(value) : <String, dynamic>{};

List<dynamic> asList(dynamic value) => value is List ? value : const [];

/// Extract a list from a payload that may be a list or wrap it under one of [keys].
List<Map<String, dynamic>> extractList(dynamic payload, [List<String> keys = const []]) {
  dynamic source = payload;
  if (source is! List && source is Map) {
    for (final key in [...keys, 'items', 'results', 'data']) {
      final candidate = source[key];
      if (candidate is List) {
        source = candidate;
        break;
      }
      if (candidate is Map) {
        for (final k in keys) {
          if (candidate[k] is List) {
            source = candidate[k];
            break;
          }
        }
        if (source is List) break;
      }
    }
  }
  if (source is! List) return const [];
  return source.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
}

/// Unwrap a single record nested under one of [keys].
Map<String, dynamic> extractRecord(dynamic payload, [List<String> keys = const []]) {
  final map = asMap(payload);
  for (final key in keys) {
    if (map[key] is Map) return asMap(map[key]);
  }
  return map;
}

/// Display name for a "created_by"-style value (string, number or user object).
String actorName(dynamic value) {
  if (value == null) return '-';
  if (value is String || value is num) {
    final text = value.toString().trim();
    return text.isEmpty ? '-' : text;
  }
  if (value is Map) {
    final name = pickFirst([
      value['name'],
      value['user_name'],
      value['full_name'],
      [value['first_name'], value['last_name']]
          .where((e) => e != null && e.toString().isNotEmpty)
          .join(' '),
      value['username'],
      value['email'],
      value['id'],
      value['user_id'],
    ]);
    return name.isEmpty ? '-' : name;
  }
  return value.toString();
}

String createdByOf(Map<String, dynamic> r) => actorName(
      r['created_by_name'] ?? asMap(r['created_by'])['name'] ?? r['created_by'] ?? r['createdBy'],
    );
String updatedByOf(Map<String, dynamic> r) => actorName(
      r['updated_by_name'] ?? asMap(r['updated_by'])['name'] ?? r['updated_by'] ?? r['updatedBy'],
    );

DateTime? parseDate(dynamic value) {
  if (value == null) return null;
  final text = value.toString().trim();
  if (text.isEmpty) return null;
  return DateTime.tryParse(text)?.toLocal();
}

String formatDate(dynamic value) {
  final d = parseDate(value);
  if (d == null) {
    final text = value?.toString() ?? '';
    return text.isEmpty ? '-' : text;
  }
  return DateFormat('dd/MM/yyyy').format(d);
}

String formatDateTime(dynamic value) {
  final d = parseDate(value);
  if (d == null) {
    final text = value?.toString() ?? '';
    return text.isEmpty ? '-' : text;
  }
  return DateFormat('d MMM yyyy, h:mm a').format(d);
}

num toNum(dynamic value) {
  if (value is num) return value;
  return num.tryParse(value?.toString().replaceAll(',', '') ?? '') ?? 0;
}

String money(dynamic value, {bool symbol = true}) {
  if (value == null || value.toString().isEmpty) return '-';
  final n = toNum(value);
  return NumberFormat.currency(
    locale: 'en_IN',
    symbol: symbol ? '₹' : '',
    decimalDigits: 2,
  ).format(n);
}

String titleCase(String value) => value
    .split(RegExp(r'[_\s]+'))
    .where((p) => p.isNotEmpty)
    .map((p) => p[0].toUpperCase() + p.substring(1))
    .join(' ');

// ---------------------------------------------------------------------------
// Theme helpers
// ---------------------------------------------------------------------------

extension ParityTheme on BuildContext {
  bool get isDarkMode => Theme.of(this).brightness == Brightness.dark;
  Color get fg => isDarkMode ? AppTheme.darkForeground : AppTheme.lightForeground;
  Color get mutedFg =>
      isDarkMode ? AppTheme.darkMutedForeground : AppTheme.lightMutedForeground;
  Color get cardBg => isDarkMode ? AppTheme.darkCard : AppTheme.lightCard;
  Color get mutedBg => isDarkMode ? AppTheme.darkMuted : AppTheme.lightMuted;
  Color get parityBorder => isDarkMode ? AppTheme.darkBorder : AppTheme.lightBorder;
}

// ---------------------------------------------------------------------------
// Widgets
// ---------------------------------------------------------------------------

class ParityHeader extends StatelessWidget {
  final String title;
  final String? description;
  final List<Widget> actions;

  const ParityHeader({
    super.key,
    required this.title,
    this.description,
    this.actions = const [],
  });

  @override
  Widget build(BuildContext context) {
    final responsive = Responsive(context);
    final titleWidget = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          style: AppTheme.display(
            size: responsive.value(mobile: 24, tablet: 28, desktop: 28),
            color: context.fg,
          ),
        ),
        if (description != null) ...[
          const SizedBox(height: 4),
          Text(description!, style: TextStyle(color: context.mutedFg, fontSize: 15)),
        ],
      ],
    );
    final iconButtonTheme = IconButtonThemeData(
      style: IconButton.styleFrom(
        fixedSize: const Size(44, 44),
        tapTargetSize: MaterialTapTargetSize.shrinkWrap,
        backgroundColor: context.cardBg,
        foregroundColor: context.fg,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(8),
          side: BorderSide(color: context.parityBorder),
        ),
      ),
    );
    final iconActions = actions.whereType<IconButton>().toList();
    final primaryActions = actions.where((a) => a is! IconButton).toList();
    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: actions.isEmpty
          ? titleWidget
          : LayoutBuilder(
              builder: (context, constraints) {
                if (constraints.maxWidth < 600) {
                  return IconButtonTheme(
                    data: iconButtonTheme,
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Expanded(child: titleWidget),
                            if (iconActions.isNotEmpty) ...[
                              const SizedBox(width: 12),
                              Wrap(
                                spacing: 8,
                                runSpacing: 8,
                                children: iconActions,
                              ),
                            ],
                          ],
                        ),
                        if (primaryActions.isNotEmpty) ...[
                          const SizedBox(height: 12),
                          if (primaryActions.length == 1)
                            SizedBox(
                              width: double.infinity,
                              child: primaryActions.first,
                            )
                          else
                            Wrap(
                              spacing: 10,
                              runSpacing: 10,
                              crossAxisAlignment: WrapCrossAlignment.center,
                              children: primaryActions,
                            ),
                        ],
                      ],
                    ),
                  );
                }
                return IconButtonTheme(
                  data: iconButtonTheme,
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Expanded(child: titleWidget),
                      const SizedBox(width: 16),
                      Flexible(
                        child: Align(
                          alignment: Alignment.topRight,
                          child: Wrap(
                            spacing: 10,
                            runSpacing: 10,
                            crossAxisAlignment: WrapCrossAlignment.center,
                            alignment: WrapAlignment.end,
                            children: actions,
                          ),
                        ),
                      ),
                    ],
                  ),
                );
              },
            ),
    );
  }
}

class ParityCard extends StatelessWidget {
  final Widget child;
  final EdgeInsetsGeometry padding;
  final VoidCallback? onTap;
  final EdgeInsetsGeometry margin;

  const ParityCard({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(14),
    this.onTap,
    this.margin = const EdgeInsets.only(bottom: 10),
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: margin,
      child: Material(
        color: context.cardBg,
        borderRadius: BorderRadius.circular(14),
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: onTap,
          child: Container(
            padding: padding,
            decoration: BoxDecoration(
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: context.parityBorder),
            ),
            child: child,
          ),
        ),
      ),
    );
  }
}

class ParityStat extends StatelessWidget {
  final String label;
  final String value;
  final IconData? icon;
  final Color? color;

  const ParityStat({super.key, required this.label, required this.value, this.icon, this.color});

  @override
  Widget build(BuildContext context) {
    final c = color ?? AppTheme.primaryColor;
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: context.cardBg,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: context.parityBorder),
        boxShadow: AppTheme.cardShadow,
      ),
      child: Row(
        children: [
          if (icon != null) ...[
            Container(
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: c.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Icon(icon, size: 16, color: c),
            ),
            const SizedBox(width: 10),
          ],
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  label.toUpperCase(),
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(fontSize: 11, height: 1.25, fontWeight: FontWeight.w600, color: context.mutedFg, letterSpacing: 0.4),
                ),
                const SizedBox(height: 4),
                FittedBox(
                  fit: BoxFit.scaleDown,
                  alignment: Alignment.centerLeft,
                  child: Text(
                    value,
                    maxLines: 1,
                    style: AppTheme.number(size: 22, color: context.fg),
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// A responsive grid of [ParityStat]s (2 per row on phones).
class ParityStatGrid extends StatelessWidget {
  final List<Widget> children;
  const ParityStatGrid({super.key, required this.children});

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(builder: (context, c) {
      final perRow = c.maxWidth > 900 ? 4 : (c.maxWidth > 560 ? 3 : 2);
      // Rows of equal-height cards; a short last row stretches to fill the
      // width, so there is never an empty half next to a lone card.
      return Padding(
        padding: const EdgeInsets.only(bottom: 16),
        child: Column(
          children: [
            for (var i = 0; i < children.length; i += perRow) ...[
              if (i > 0) const SizedBox(height: 10),
              IntrinsicHeight(
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    for (final (n, child) in children.skip(i).take(perRow).indexed) ...[
                      if (n > 0) const SizedBox(width: 10),
                      Expanded(child: child),
                    ],
                  ],
                ),
              ),
            ],
          ],
        ),
      );
    });
  }
}

class ParitySearchField extends StatelessWidget {
  final TextEditingController controller;
  final String hint;
  final ValueChanged<String>? onChanged;

  const ParitySearchField({super.key, required this.controller, required this.hint, this.onChanged});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: TextField(
        controller: controller,
        onChanged: onChanged,
        style: TextStyle(fontSize: 14, color: context.fg),
        decoration: InputDecoration(
          hintText: hint,
          hintStyle: TextStyle(fontSize: 14, color: context.mutedFg.withValues(alpha: 0.75)),
          prefixIcon: Icon(LucideIcons.search, size: 16, color: context.mutedFg),
          prefixIconConstraints: const BoxConstraints(minWidth: 40, minHeight: 46),
          contentPadding: const EdgeInsets.only(right: 12, top: 13, bottom: 13),
          isDense: true,
          filled: true,
          fillColor: context.cardBg,
          border: OutlineInputBorder(
            borderRadius: BorderRadius.circular(8),
            borderSide: BorderSide(color: context.parityBorder),
          ),
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(8),
            borderSide: BorderSide(color: context.parityBorder),
          ),
        ),
      ),
    );
  }
}

class ParityMessage extends StatelessWidget {
  final String message;
  final bool error;
  final VoidCallback? onRetry;

  const ParityMessage({super.key, required this.message, this.error = false, this.onRetry});

  @override
  Widget build(BuildContext context) {
    final color = error ? const Color(0xFFC43F58) : context.mutedFg;
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: error ? const Color(0xFFFFF1F2) : context.mutedBg.withValues(alpha: 0.5),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: error ? const Color(0xFFFECDD3) : context.parityBorder),
      ),
      child: Row(
        children: [
          Expanded(child: Text(message, style: TextStyle(color: color, fontSize: 13))),
          if (onRetry != null)
            TextButton.icon(
              onPressed: onRetry,
              icon: const Icon(LucideIcons.refreshCw, size: 14),
              label: const Text('Retry'),
            ),
        ],
      ),
    );
  }
}

class ParityLoading extends StatelessWidget {
  final String label;
  const ParityLoading({super.key, this.label = 'Loading...'});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 40),
      child: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const SizedBox(width: 26, height: 26, child: CircularProgressIndicator(strokeWidth: 2.5)),
            const SizedBox(height: 10),
            Text(label, style: TextStyle(color: context.mutedFg, fontSize: 13)),
          ],
        ),
      ),
    );
  }
}

class ParityPill extends StatelessWidget {
  final String text;
  final Color color;
  final bool solid;

  const ParityPill(this.text, {super.key, this.color = AppTheme.primaryColor, this.solid = false});

  /// Pill coloured by a status word (approved / submitted / paid → green, etc).
  factory ParityPill.status(String status) {
    final s = status.toLowerCase();
    Color c;
    if (s.contains('reject') || s.contains('cancel') || s.contains('block') || s.contains('absent')) {
      c = const Color(0xFFC43F58);
    } else if (s.contains('approv') ||
        s.contains('submit') ||
        s.contains('paid') ||
        s.contains('certif') ||
        s.contains('complete') ||
        s.contains('verified') ||
        s.contains('active') ||
        s.contains('present') ||
        s.contains('live')) {
      c = const Color(0xFF059669);
    } else if (s.contains('pend') || s.contains('draft') || s.contains('delay') || s.contains('review')) {
      c = const Color(0xFFD97706);
    } else {
      c = const Color(0xFF64748B);
    }
    return ParityPill(status.isEmpty ? '-' : titleCase(status), color: c);
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
      decoration: BoxDecoration(
        color: solid ? color : color.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(99),
        border: Border.all(color: color.withValues(alpha: solid ? 1 : 0.3)),
      ),
      child: Text(
        text,
        style: TextStyle(fontSize: 11, fontWeight: FontWeight.w600, color: solid ? Colors.white : color),
      ),
    );
  }
}

/// Label / value pairs laid out two per row (one per row on narrow phones).
class ParityInfoGrid extends StatelessWidget {
  final List<MapEntry<String, String>> entries;
  const ParityInfoGrid(this.entries, {super.key});

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(builder: (context, c) {
      final perRow = c.maxWidth > 700 ? 3 : (c.maxWidth > 340 ? 2 : 1);
      final width = (c.maxWidth - (perRow - 1) * 10) / perRow;
      return Wrap(
        spacing: 10,
        runSpacing: 10,
        children: [
          for (final e in entries)
            SizedBox(
              width: width,
              child: Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: context.mutedBg.withValues(alpha: 0.35),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(e.key.toUpperCase(),
                        style: TextStyle(fontSize: 10, fontWeight: FontWeight.w600, color: context.mutedFg, letterSpacing: 0.5)),
                    const SizedBox(height: 3),
                    SelectableText(e.value.isEmpty ? '-' : e.value,
                        style: TextStyle(fontSize: 13, fontWeight: FontWeight.w600, color: context.fg)),
                  ],
                ),
              ),
            ),
        ],
      );
    });
  }
}

class ParityColumn {
  final String label;
  final String Function(Map<String, dynamic> row) value;
  final bool numeric;
  const ParityColumn(this.label, this.value, {this.numeric = false});
}

/// Horizontally scrollable table for line items.
class ParityTable extends StatelessWidget {
  final List<ParityColumn> columns;
  final List<Map<String, dynamic>> rows;
  final String emptyText;

  const ParityTable({super.key, required this.columns, required this.rows, this.emptyText = 'No items found.'});

  @override
  Widget build(BuildContext context) {
    if (rows.isEmpty) return ParityMessage(message: emptyText);
    return Container(
      decoration: BoxDecoration(
        border: Border.all(color: context.parityBorder),
        borderRadius: BorderRadius.circular(12),
      ),
      clipBehavior: Clip.antiAlias,
      child: SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: DataTable(
          headingRowHeight: 38,
          dataRowMinHeight: 36,
          dataRowMaxHeight: 64,
          columnSpacing: 18,
          headingRowColor: WidgetStatePropertyAll(context.mutedBg.withValues(alpha: 0.5)),
          columns: [
            for (final c in columns)
              DataColumn(
                numeric: c.numeric,
                label: Text(c.label.toUpperCase(),
                    style: TextStyle(fontSize: 12, fontWeight: FontWeight.w600, letterSpacing: 0.3, color: context.mutedFg)),
              ),
          ],
          rows: [
            for (final row in rows)
              DataRow(cells: [
                for (final c in columns)
                  DataCell(ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 260),
                    child: Text(c.value(row),
                        style: c.numeric
                            ? AppTheme.number(size: 12, weight: FontWeight.w500, color: context.fg)
                            : TextStyle(fontSize: 13, color: context.fg)),
                  )),
              ]),
          ],
        ),
      ),
    );
  }
}

class ParitySectionTitle extends StatelessWidget {
  final String title;
  final Widget? trailing;
  const ParitySectionTitle(this.title, {super.key, this.trailing});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(top: 14, bottom: 8),
      child: Row(
        children: [
          Expanded(
            child: Text(title, style: AppTheme.display(size: 18, color: context.fg)),
          ),
          if (trailing != null) trailing!,
        ],
      ),
    );
  }
}

/// Opens a full-height bottom sheet with a title and scrollable body.
Future<T?> showParitySheet<T>(
  BuildContext context, {
  required String title,
  required Widget Function(BuildContext context) builder,
  List<Widget> Function(BuildContext context)? actions,
}) {
  return showModalBottomSheet<T>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    backgroundColor: context.cardBg,
    shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(20))),
    builder: (sheetContext) => DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.9,
      minChildSize: 0.4,
      maxChildSize: 0.97,
      builder: (ctx, controller) => Column(
        children: [
          const SizedBox(height: 8),
          Container(
            width: 40,
            height: 4,
            decoration: BoxDecoration(color: ctx.parityBorder, borderRadius: BorderRadius.circular(4)),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 10, 8, 4),
            child: Row(
              children: [
                Expanded(
                  child: Text(title, style: AppTheme.display(size: 18, color: ctx.fg)),
                ),
                ...?actions?.call(ctx),
                IconButton(
                  tooltip: 'Close',
                  icon: const Icon(LucideIcons.x, size: 20),
                  onPressed: () => Navigator.of(ctx).pop(),
                ),
              ],
            ),
          ),
          const Divider(height: 1),
          Expanded(
            child: SingleChildScrollView(
              controller: controller,
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
              child: builder(ctx),
            ),
          ),
        ],
      ),
    ),
  );
}

Future<bool> confirmParity(
  BuildContext context, {
  required String title,
  required String message,
  String confirmText = 'Confirm',
  bool destructive = false,
}) async {
  final result = await showDialog<bool>(
    context: context,
    builder: (ctx) => AlertDialog(
      title: Text(title),
      content: Text(message),
      actions: [
        TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Cancel')),
        FilledButton(
          style: destructive ? FilledButton.styleFrom(backgroundColor: const Color(0xFFC43F58)) : null,
          onPressed: () => Navigator.of(ctx).pop(true),
          child: Text(confirmText),
        ),
      ],
    ),
  );
  return result == true;
}

void paritySnack(BuildContext context, String message, {bool error = false}) {
  ScaffoldMessenger.maybeOf(context)?.showSnackBar(
    SnackBar(
      content: Text(message),
      backgroundColor: error ? const Color(0xFFC43F58) : null,
    ),
  );
}
