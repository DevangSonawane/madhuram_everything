// Shared actions and form controls for the screens ported from the web app:
// audit fields, bulk delete, file uploads, date filters and labelled inputs.
import 'dart:io';

import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../services/api_client.dart';
import '../../theme/app_theme.dart';
import '../../utils/riverpod_context.dart';
import 'parity_kit.dart';

const dangerColor = Color(0xFFC43F58);
const successColor = Color(0xFF059669);

// ---------------------------------------------------------------------------
// Session
// ---------------------------------------------------------------------------

extension ParitySession on BuildContext {
  String get userIdText => pickFirst([appAuth.user?['id'], appAuth.user?['user_id'], appAuth.user?['uuid']]);
  String get userNameText => pickFirst([
        appAuth.user?['name'],
        [appAuth.user?['first_name'], appAuth.user?['last_name']].where((e) => e != null && '$e'.isNotEmpty).join(' '),
        appAuth.user?['full_name'],
        appAuth.user?['username'],
        appAuth.user?['email'],
      ]);
  String get projectIdText => appProject.selectedProjectId ?? '';
  String get projectNameText => appProject.selectedProjectName ?? 'Project';

  /// `user_id` / `user_name`, sent with every create and update like the web app.
  Map<String, String> get auditFields => {'user_id': userIdText, 'user_name': userNameText};
}

/// The API stores ids as numbers; the web sends them as numbers when they are.
Object apiId(dynamic value) {
  final text = value?.toString().trim() ?? '';
  return int.tryParse(text) ?? text;
}

String apiError(Map<String, dynamic> result, String fallback) {
  final error = result['error'];
  final text = error is String ? error.trim() : '';
  return text.isEmpty ? fallback : text;
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

/// Local calendar day ("yyyy-MM-dd"), or '' when [value] is not a date.
String dateKey(dynamic value) {
  if (value is DateTime) return DateFormat('yyyy-MM-dd').format(value.toLocal());
  final text = value?.toString().trim() ?? '';
  if (RegExp(r'^\d{4}-\d{2}-\d{2}$').hasMatch(text)) return text;
  final d = parseDate(text);
  return d == null ? '' : DateFormat('yyyy-MM-dd').format(d);
}

String todayKey() => dateKey(DateTime.now());

// ---------------------------------------------------------------------------
// Bulk delete
// ---------------------------------------------------------------------------

/// Confirms, then deletes `[path]/[id]` one by one like the web app. Returns the
/// ids that were really deleted; failures are reported and stay selected.
Future<Set<String>> bulkDeleteRecords(
  BuildContext context, {
  required Iterable<String> ids,
  required String path,
  required String label,
}) async {
  final targets = ids.toList();
  if (targets.isEmpty) return {};
  final ok = await confirmParity(
    context,
    title: 'Delete Selected',
    message: 'Delete ${targets.length} selected $label(s)? This cannot be undone.',
    confirmText: 'Delete',
    destructive: true,
  );
  if (!ok || !context.mounted) return {};
  final deleted = <String>{};
  String? firstError;
  await runWithProgress(context, 'Deleting...', () async {
    for (final id in targets) {
      final res = await ApiClient.sendJson('DELETE', '$path/${Uri.encodeComponent(id)}');
      if (res['success'] == true) {
        deleted.add(id);
      } else {
        firstError ??= apiError(res, 'Unable to delete $label.');
      }
    }
  });
  if (!context.mounted) return deleted;
  if (firstError == null) {
    paritySnack(context, 'Deleted ${deleted.length} $label(s).');
  } else {
    paritySnack(context, '${deleted.length} of ${targets.length} deleted. $firstError', error: true);
  }
  return deleted;
}

/// Blocks the screen with a small progress dialog while [task] runs.
Future<T> runWithProgress<T>(BuildContext context, String label, Future<T> Function() task) async {
  final navigator = Navigator.of(context, rootNavigator: true);
  showDialog<void>(
    context: context,
    barrierDismissible: false,
    builder: (_) => PopScope(
      canPop: false,
      child: AlertDialog(
        content: Row(children: [
          const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2.5)),
          const SizedBox(width: 16),
          Expanded(child: Text(label)),
        ]),
      ),
    ),
  );
  try {
    return await task();
  } finally {
    navigator.pop();
  }
}

// ---------------------------------------------------------------------------
// Files
// ---------------------------------------------------------------------------

Future<List<File>> pickAnyFiles({bool multiple = true, List<String>? extensions}) async {
  final picked = await FilePicker.platform.pickFiles(
    allowMultiple: multiple,
    type: extensions == null ? FileType.any : FileType.custom,
    allowedExtensions: extensions,
  );
  return [
    for (final f in picked?.files ?? const <PlatformFile>[])
      if (f.path != null) File(f.path!),
  ];
}

String fileNameOf(String path) {
  final parts = path.split(RegExp(r'[/\\]'));
  return parts.isEmpty || parts.last.isEmpty ? path : parts.last;
}

/// Absolute URL for a stored file path.
String resolveFileUrl(String path) {
  if (path.isEmpty || RegExp(r'^https?://', caseSensitive: false).hasMatch(path)) return path;
  return '${ApiClient.baseUrl}${path.startsWith('/') ? path : '/$path'}';
}

/// Every stored path in an upload response (`filePaths`, `filePath`, `file_url`...).
List<String> uploadedPaths(dynamic data) {
  if (data is String && data.trim().isNotEmpty && !data.trimLeft().startsWith('<')) return [data.trim()];
  if (data is List) return data.expand(uploadedPaths).toList();
  if (data is Map) {
    for (final key in const [
      'filePaths',
      'file_paths',
      'files',
      'filePath',
      'file_path',
      'file_url',
      'url',
      'path',
      'filename',
    ]) {
      final found = uploadedPaths(data[key]);
      if (found.isNotEmpty) return found;
    }
  }
  return const [];
}

// ---------------------------------------------------------------------------
// Form controls
// ---------------------------------------------------------------------------

InputDecoration _decoration(BuildContext context, {String? hint, Widget? suffix}) => InputDecoration(
      hintText: hint,
      hintStyle: TextStyle(fontSize: 14, color: context.mutedFg.withValues(alpha: 0.75)),
      isDense: true,
      constraints: const BoxConstraints(minHeight: 48),
      suffixIconConstraints: const BoxConstraints(minWidth: 40, minHeight: 44),
      filled: true,
      fillColor: context.cardBg,
      suffixIcon: suffix,
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 13),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: BorderSide(color: context.parityBorder),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(8),
        borderSide: BorderSide(color: context.parityBorder),
      ),
    );

class _Labelled extends StatelessWidget {
  final String label;
  final Widget child;
  const _Labelled({required this.label, required this.child});

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (label.isNotEmpty) ...[
              Text(label.toUpperCase(), style: AppTheme.label(context.isDarkMode)),
              const SizedBox(height: 6),
            ],
            child,
          ],
        ),
      );
}

/// Labelled text input that keeps its own controller, seeded from [value].
/// Give it a new [key] to reseed it from outside.
class ParityField extends StatefulWidget {
  final String label;
  final String value;
  final ValueChanged<String> onChanged;
  final String? hint;
  final bool number;
  final bool readOnly;
  final int maxLines;

  const ParityField({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.hint,
    this.number = false,
    this.readOnly = false,
    this.maxLines = 1,
  });

  @override
  State<ParityField> createState() => _ParityFieldState();
}

class _ParityFieldState extends State<ParityField> {
  late final _controller = TextEditingController(text: widget.value);

  @override
  void didUpdateWidget(ParityField old) {
    super.didUpdateWidget(old);
    // Follow values changed elsewhere (for example a recalculated amount).
    if (widget.value != old.value && widget.value != _controller.text) {
      _controller.text = widget.value;
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => _Labelled(
        label: widget.label,
        child: TextField(
          controller: _controller,
          readOnly: widget.readOnly,
          maxLines: widget.maxLines,
          keyboardType: widget.number
              ? const TextInputType.numberWithOptions(decimal: true)
              : (widget.maxLines > 1 ? TextInputType.multiline : TextInputType.text),
          style: TextStyle(fontSize: 14, color: widget.readOnly ? context.mutedFg : context.fg),
          decoration: _decoration(context, hint: widget.hint),
          onChanged: widget.onChanged,
        ),
      );
}

class ParityOption {
  final String value;
  final String label;
  const ParityOption(this.value, this.label);
}

class ParityDropdown extends StatelessWidget {
  final String label;
  final String? value;
  final List<ParityOption> options;
  final ValueChanged<String?> onChanged;
  final String hint;
  final bool enabled;

  const ParityDropdown({
    super.key,
    required this.label,
    required this.value,
    required this.options,
    required this.onChanged,
    this.hint = 'Select',
    this.enabled = true,
  });

  @override
  Widget build(BuildContext context) {
    final known = options.any((o) => o.value == value);
    return _Labelled(
      label: label,
      child: InputDecorator(
        decoration: _decoration(context).copyWith(
          contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 0),
        ),
        child: DropdownButtonHideUnderline(
          child: DropdownButton<String>(
            isExpanded: true,
            itemHeight: 48,
            icon: Icon(LucideIcons.chevronDown, size: 16, color: context.mutedFg),
            value: known ? value : null,
            hint: Text(
              hint,
              style: DefaultTextStyle.of(context).style.copyWith(
                    fontSize: 14,
                    color: context.mutedFg,
                  ),
            ),
            style: DefaultTextStyle.of(context).style.copyWith(
                  fontSize: 14,
                  color: context.fg,
                ),
            dropdownColor: context.cardBg,
            items: [
              for (final o in options)
                DropdownMenuItem(value: o.value, child: Text(o.label, overflow: TextOverflow.ellipsis)),
            ],
            onChanged: enabled ? onChanged : null,
          ),
        ),
      ),
    );
  }
}

/// Date input holding a "yyyy-MM-dd" string ('' when empty).
class ParityDateField extends StatelessWidget {
  final String label;
  final String value;
  final ValueChanged<String> onChanged;
  final String hint;

  const ParityDateField({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.hint = 'Select date',
  });

  @override
  Widget build(BuildContext context) => _Labelled(
        label: label,
        child: InkWell(
          borderRadius: BorderRadius.circular(10),
          onTap: () async {
            final picked = await showDatePicker(
              context: context,
              initialDate: parseDate(value) ?? DateTime.now(),
              firstDate: DateTime(2000),
              lastDate: DateTime(2100),
            );
            if (picked != null) onChanged(dateKey(picked));
          },
          child: InputDecorator(
            decoration: _decoration(
              context,
              suffix: value.isEmpty
                  ? const Icon(LucideIcons.calendar, size: 16)
                  : IconButton(
                      tooltip: 'Clear date',
                      padding: EdgeInsets.zero,
                      constraints: const BoxConstraints.tightFor(width: 32, height: 32),
                      visualDensity: VisualDensity.compact,
                      icon: const Icon(LucideIcons.x, size: 16),
                      onPressed: () => onChanged(''),
                    ),
            ),
            child: Text(
              value.isEmpty ? hint : formatDate(value),
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(fontSize: 14, color: value.isEmpty ? context.mutedFg : context.fg),
            ),
          ),
        ),
      );
}

/// Places [children] side by side, dropping to fewer per row on phones.
class ParityFormRow extends StatelessWidget {
  final List<Widget> children;
  final double minWidth;
  const ParityFormRow({super.key, required this.children, this.minWidth = 170});

  @override
  Widget build(BuildContext context) => LayoutBuilder(builder: (context, c) {
        const gap = 10.0;
        final fit = ((c.maxWidth + gap) / (minWidth + gap)).floor().clamp(1, children.length);
        final width = (c.maxWidth - gap * (fit - 1)) / fit;
        return Wrap(
          spacing: gap,
          children: [for (final child in children) SizedBox(width: width, child: child)],
        );
      });
}

/// "3 selected" bar with select-all and delete, shown above selectable lists.
class ParitySelectionBar extends StatelessWidget {
  final int selected;
  final int total;
  final ValueChanged<bool> onSelectAll;
  final VoidCallback onDelete;
  final List<Widget> extra;

  const ParitySelectionBar({
    super.key,
    required this.selected,
    required this.total,
    required this.onSelectAll,
    required this.onDelete,
    this.extra = const [],
  });

  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.only(bottom: 8),
        child: Wrap(
          crossAxisAlignment: WrapCrossAlignment.center,
          spacing: 8,
          children: [
            Row(mainAxisSize: MainAxisSize.min, children: [
              Checkbox(
                value: total > 0 && selected >= total ? true : (selected == 0 ? false : null),
                tristate: true,
                onChanged: total == 0 ? null : (_) => onSelectAll(selected < total),
              ),
              Text(selected == 0 ? 'Select all' : '$selected selected',
                  style: TextStyle(fontSize: 13, color: context.mutedFg)),
            ]),
            if (selected > 0)
              TextButton.icon(
                style: TextButton.styleFrom(foregroundColor: dangerColor),
                onPressed: onDelete,
                icon: const Icon(LucideIcons.trash2, size: 16),
                label: Text('Delete Selected ($selected)'),
              ),
            ...extra,
          ],
        ),
      );
}

class ParityMenuAction {
  final String label;
  final IconData icon;
  final VoidCallback onTap;
  final bool destructive;
  const ParityMenuAction(this.label, this.icon, this.onTap, {this.destructive = false});
}

/// Bottom sheet with the row actions of a list item (the web's "..." menu).
Future<void> showParityMenu(BuildContext context, String title, List<ParityMenuAction> actions) async {
  final picked = await showModalBottomSheet<ParityMenuAction>(
    context: context,
    useSafeArea: true,
    isScrollControlled: true,
    backgroundColor: context.cardBg,
    builder: (ctx) => SafeArea(
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 16, 20, 8),
              child: Align(
                alignment: Alignment.centerLeft,
                child: Text(title,
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700, color: ctx.fg)),
              ),
            ),
            for (final a in actions)
              ListTile(
                leading: Icon(a.icon, size: 18, color: a.destructive ? dangerColor : ctx.fg),
                title: Text(a.label, style: TextStyle(fontSize: 14, color: a.destructive ? dangerColor : ctx.fg)),
                onTap: () => Navigator.of(ctx).pop(a),
              ),
            const SizedBox(height: 8),
          ],
        ),
      ),
    ),
  );
  picked?.onTap();
}
