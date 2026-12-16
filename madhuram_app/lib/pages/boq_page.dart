import 'dart:convert';
import 'dart:io';
import 'package:flutter/material.dart';
import '../utils/access_control.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import '../theme/app_theme.dart';
import '../services/api_client.dart';
import '../services/file_service.dart';
import '../services/excel_service.dart';
import '../services/item_sheet.dart';
import '../services/boq_extractor.dart';
import '../models/boq.dart';
import '../components/ui/mad_card.dart';
import '../components/ui/mad_button.dart';
import '../components/ui/mad_badge.dart';
import '../components/ui/mad_input.dart';
import '../components/layout/main_layout.dart';
import '../utils/error_handler.dart';
import '../components/ui/mad_skeleton.dart';
import '../utils/responsive.dart';
import '../utils/formatters.dart';
import '../utils/riverpod_context.dart';
import '../components/parity/boq_sheets.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../utils/boq_usage.dart';
import 'boq_bulk_edit_page.dart';

/// BOQ Management page matching React's BOQ.jsx
class BOQPage extends StatefulWidget {
  const BOQPage({super.key});

  @override
  State<BOQPage> createState() => _BOQPageState();
}

class _BOQPageState extends State<BOQPage> {
  static const String _lodhaFormat = 'lodha';
  static const String _hiranandaniFormat = 'hiranandani';
  static const String _rustomjeeFormat = 'rustomjee';
  static const List<int> _pageSizes = [10, 20, 30, 100, 200, 500];

  bool _isLoading = true;
  String? _error;
  List<BOQItem> _items = [];
  String _searchQuery = '';
  int _currentPage = 1;
  int _itemsPerPage = 10;
  Map<String, num> _installationUsage = {};
  final _searchController = TextEditingController();
  final Set<String> _selectedIds = {};
  bool _bulkDeleting = false;
  String _activeClient = '';
  File? _selectedFile;
  bool _extracting = false;
  bool _savingImport = false;
  bool _loadingProjectSamples = false;
  List<Map<String, dynamic>> _extractedItems = [];
  List<Map<String, dynamic>> _projectSamples = [];
  String? _extractError;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _restoreClientSelection();
      _loadBOQItems();
    });
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  String _clientStorageKey(String projectId) => 'boqClient:$projectId';

  String _selectedFileLabel() =>
      _selectedFile?.path.split(Platform.pathSeparator).last ?? '';

  static double _toFiniteNumber(dynamic value) {
    if (value == null || value == '') return 0;
    final cleaned = value.toString().replaceAll(',', '').trim();
    if (cleaned.isEmpty) return 0;
    return double.tryParse(cleaned) ?? 0;
  }

  static List<Map<String, dynamic>> _extractMapList(dynamic payload) {
    if (payload is List) {
      return payload
          .whereType<Map>()
          .map((item) => Map<String, dynamic>.from(item))
          .toList();
    }
    if (payload is String) {
      final trimmed = payload.trim();
      if (trimmed.isEmpty) return const [];
      try {
        return _extractMapList(jsonDecode(trimmed));
      } catch (_) {
        return const [];
      }
    }
    if (payload is Map<String, dynamic>) {
      for (final key in [
        'data',
        'rows',
        'result',
        'results',
        'samples',
        'sample',
        'items',
        'boqs',
        'boq',
      ]) {
        final candidate = payload[key];
        if (candidate is List) {
          return candidate
              .whereType<Map>()
              .map((item) => Map<String, dynamic>.from(item))
              .toList();
        }
      }
    }
    return const [];
  }

  static String _normalizeMatchKey(dynamic value) {
    return value.toString().trim().toLowerCase().replaceAll(
      RegExp(r'[^a-z0-9]+'),
      '',
    );
  }

  static String _boqExactKey(BOQItem item) {
    final rawExact = _normalizeMatchKey(
      item.client ?? item.code ?? item.itemNo ?? item.itemCode,
    );
    if (rawExact.isNotEmpty) return rawExact;
    final rawId = _normalizeMatchKey(item.id);
    return rawId.isNotEmpty ? 'id$rawId' : '';
  }

  static dynamic _rowFieldValue(Map<String, dynamic> row, String key) {
    final fields = row['add_fields'];
    final list = fields is List
        ? fields
        : fields is String
        ? _extractMapList(fields)
        : const <Map<String, dynamic>>[];
    for (final field in list.whereType<Map>()) {
      final mapped = Map<String, dynamic>.from(field);
      if (_normalizeMatchKey(mapped['key']) == _normalizeMatchKey(key)) {
        return mapped['value'];
      }
    }
    return null;
  }

  static String _rowBoqId(Map<String, dynamic> row) {
    final direct = row['boq_id'] ?? row['boqId'];
    if (direct != null && direct.toString().trim().isNotEmpty) {
      return direct.toString().trim();
    }
    final field = _rowFieldValue(row, 'boq_id');
    return field == null ? '' : field.toString().trim();
  }

  static double _sampleRowMultiplier(Map<String, dynamic> row) {
    final flatCount = _toFiniteNumber(_rowFieldValue(row, 'flat_count'));
    final flatFallback = _toFiniteNumber(row['flat_count']);
    final flats = _toFiniteNumber(row['flats']);
    final floorCount = _toFiniteNumber(_rowFieldValue(row, 'floors'));
    final floorFallback = _toFiniteNumber(row['floor_count']);
    final floors = _toFiniteNumber(row['floors']);
    final safeFlat = flatCount > 0
        ? flatCount
        : (flatFallback > 0 ? flatFallback : flats);
    final safeFloor = floorCount > 0
        ? floorCount
        : (floorFallback > 0 ? floorFallback : floors);
    return (safeFlat > 0 ? safeFlat : 1) * (safeFloor > 0 ? safeFloor : 1);
  }

  static double _sampleRowTotalQty(Map<String, dynamic> row) {
    final explicitCandidates = [
      row['total_qty'],
      row['quantity'],
      row['qty'],
      row['issued_qty'],
      _rowFieldValue(row, 'total_qty'),
      _rowFieldValue(row, 'selected_qty'),
      _rowFieldValue(row, 'boq_base_qty'),
      row['boq_issued_qty'],
    ];
    for (final candidate in explicitCandidates) {
      final value = _toFiniteNumber(candidate);
      if (value > 0) return value;
    }

    final perFlatCandidates = [
      row['qty_per_flat'],
      row['quantity_per_flat'],
      row['per_flat_qty'],
      _rowFieldValue(row, 'qty_per_flat'),
      _rowFieldValue(row, 'boq_qty_per_flat'),
    ];
    for (final candidate in perFlatCandidates) {
      final value = _toFiniteNumber(candidate);
      if (value > 0) return value * _sampleRowMultiplier(row);
    }

    return 0;
  }

  double _usedQtyForBoqItem(BOQItem item) {
    final boqExactKey = _boqExactKey(item);
    final boqId = _normalizeMatchKey(item.id);
    return _projectSamples.fold<double>(0, (sum, sample) {
      final rows = _extractMapList(
        sample['item_description'] ??
            sample['items'] ??
            sample['item_descriptions'],
      );
      return sum +
          rows.fold<double>(0, (rowSum, row) {
            final rowExactKey = _normalizeMatchKey(
              row['boq_match_key'] ?? row['boqMatchKey'],
            );
            if (boqExactKey.isNotEmpty &&
                rowExactKey.isNotEmpty &&
                boqExactKey == rowExactKey) {
              return rowSum + _sampleRowTotalQty(row);
            }
            final rowBoqId = _normalizeMatchKey(_rowBoqId(row));
            if (rowBoqId.isNotEmpty && boqId.isNotEmpty && rowBoqId == boqId) {
              return rowSum + _sampleRowTotalQty(row);
            }
            return rowSum;
          });
    });
  }

  Map<String, double> _boqQuantityBreakdown(BOQItem item) {
    final originalQty = item.quantity;
    final usedFromSamples = _usedQtyForBoqItem(item);
    final usedFromApi = item.usedQuantity;
    final remainingFromApi = item.remainingQuantity;
    final used = usedFromSamples > 0
        ? usedFromSamples
        : (usedFromApi ??
              (remainingFromApi != null
                  ? (originalQty - remainingFromApi)
                        .clamp(0.0, double.infinity)
                        .toDouble()
                  : 0));
    final remaining = originalQty - used;
    return {'total': originalQty, 'used': used, 'remaining': remaining};
  }

  String _formatQty(double value) {
    final rounded = value.toStringAsFixed(3);
    return rounded.replaceFirst(RegExp(r'\.?0+$'), '');
  }

  String _clientDisplayName(String client) {
    switch (client) {
      case _lodhaFormat:
        return 'Lodha Format';
      case _hiranandaniFormat:
        return 'Hiranandani Format';
      case _rustomjeeFormat:
        return 'Rustomjee Format';
      default:
        return '';
    }
  }

  Future<void> _restoreClientSelection() async {
    final projectId = context.appProject.selectedProjectId ?? '';
    if (projectId.isEmpty) return;

    final prefs = await SharedPreferences.getInstance();
    final stored =
        prefs.getString(_clientStorageKey(projectId))?.trim().toLowerCase() ??
        '';
    if (!mounted) return;
    setState(() {
      _activeClient = stored;
    });
  }

  Future<void> _persistClientSelection(String client) async {
    final projectId = context.appProject.selectedProjectId ?? '';
    if (projectId.isEmpty) return;

    final prefs = await SharedPreferences.getInstance();
    if (client.isEmpty) {
      await prefs.remove(_clientStorageKey(projectId));
    } else {
      await prefs.setString(_clientStorageKey(projectId), client);
    }
  }

  bool get _canImportPdf =>
      _currentProjectId.isNotEmpty && _activeClient.isNotEmpty;

  String get _currentProjectId {
    return context.appProject.selectedProjectId ?? '';
  }

  Future<void> _loadInstallationUsage(String projectId) async {
    final result = await ApiClient.getJson(
      '/api/installation/project/$projectId',
    );
    if (!mounted) return;
    setState(() {
      _installationUsage = result['success'] == true
          ? buildInstallationUsage(
              extractList(result['data'], ['installations']),
            )
          : {};
    });
  }

  Future<void> _loadBOQItems() async {
    setState(() {
      _isLoading = true;
      _loadingProjectSamples = true;
      _error = null;
    });
    final projectId = _currentProjectId;

    if (projectId.isEmpty) {
      if (mounted) {
        setState(() {
          _isLoading = false;
          _loadingProjectSamples = false;
          _items = [];
          _error = 'No project selected';
        });
      }
      return;
    }

    _loadInstallationUsage(projectId);
    try {
      final result = await ApiClient.getBOQsByProject(projectId);
      Map<String, dynamic> samplesResult = const <String, dynamic>{
        'success': false,
      };
      try {
        samplesResult = await ApiClient.getSamplesByProject(projectId);
      } catch (_) {
        samplesResult = const <String, dynamic>{'success': false};
      }
      if (!mounted) return;
      setState(() => _loadingProjectSamples = false);
      if (result['success'] == true) {
        final data = result['data'];
        final List<dynamic> rows;
        if (data is List) {
          rows = data;
        } else if (data is Map && data['boqs'] is List) {
          rows = List<dynamic>.from(data['boqs'] as List);
        } else {
          rows = const [];
        }
        final loaded = rows
            .whereType<Map>()
            .map((e) => BOQItem.fromJson(Map<String, dynamic>.from(e)))
            .toList();
        final sampleRows = samplesResult['success'] == true
            ? _extractMapList(samplesResult['data'])
            : const <Map<String, dynamic>>[];
        setState(() {
          _items = loaded;
          _projectSamples = sampleRows;
          _isLoading = false;
          _selectedIds.removeWhere(
            (id) => !_items.any((item) => item.id == id),
          );
          if (_currentPage > _totalPages && _totalPages > 0) {
            _currentPage = 1;
          }
        });
      } else {
        setState(() {
          _items = [];
          _projectSamples = [];
          _isLoading = false;
          _loadingProjectSamples = false;
          _error = result['status'] == 404
              ? null
              : result['error']?.toString() ?? 'Failed to load BOQ items';
        });
      }
    } catch (e) {
      debugPrint('[BOQ] API error: $e');
      if (!mounted) return;
      setState(() {
        _items = [];
        _projectSamples = [];
        _isLoading = false;
        _loadingProjectSamples = false;
        _error = 'Failed to load BOQ items';
      });
    }
  }

  /// Newest first, like the web app.
  List<BOQItem> get _scopedItems {
    final indexed = _items.asMap().entries.toList()
      ..sort((a, b) {
        final byDate = (b.value.createdAt?.millisecondsSinceEpoch ?? 0)
            .compareTo(a.value.createdAt?.millisecondsSinceEpoch ?? 0);
        return byDate != 0 ? byDate : a.key.compareTo(b.key);
      });
    return [for (final entry in indexed) entry.value];
  }

  List<BOQItem> get _filteredItems {
    if (_searchQuery.isEmpty) return _scopedItems;
    final query = _searchQuery.toLowerCase();
    return _scopedItems.where((item) {
      return item.description.toLowerCase().contains(query) ||
          (item.itemCode?.toLowerCase().contains(query) ?? false) ||
          (item.code?.toLowerCase().contains(query) ?? false) ||
          (item.itemNo?.toLowerCase().contains(query) ?? false) ||
          (item.hsn?.toLowerCase().contains(query) ?? false) ||
          (item.sacCode?.toLowerCase().contains(query) ?? false) ||
          item.category.toLowerCase().contains(query);
    }).toList();
  }

  List<BOQItem> get _paginatedItems {
    final start = (_currentPage - 1) * _itemsPerPage;
    final end = start + _itemsPerPage;
    final filtered = _filteredItems;
    if (start >= filtered.length) return [];
    return filtered.sublist(
      start,
      end > filtered.length ? filtered.length : end,
    );
  }

  int get _totalPages => (_filteredItems.length / _itemsPerPage).ceil();

  double get _totalAmount => _filteredItems.fold<double>(
    0,
    (sum, item) => sum + (item.amount ?? (item.quantity * (item.rate ?? 0))),
  );

  bool get _hasSelection => _selectedIds.isNotEmpty;

  bool get _isPageFullySelected {
    if (_paginatedItems.isEmpty) return false;
    return _paginatedItems.every((item) => _selectedIds.contains(item.id));
  }

  bool get _isPagePartiallySelected {
    if (_paginatedItems.isEmpty) return false;
    final anySelected = _paginatedItems.any(
      (item) => _selectedIds.contains(item.id),
    );
    return anySelected && !_isPageFullySelected;
  }

  void _toggleItemSelection(String id, bool selected) {
    setState(() {
      if (selected) {
        _selectedIds.add(id);
      } else {
        _selectedIds.remove(id);
      }
    });
  }

  void _togglePageSelection(bool selected) {
    setState(() {
      if (selected) {
        _selectedIds.addAll(_paginatedItems.map((item) => item.id));
      } else {
        for (final item in _paginatedItems) {
          _selectedIds.remove(item.id);
        }
      }
    });
  }

  Future<void> _confirmDeleteSelected() async {
    if (_selectedIds.isEmpty) return;
    final count = _selectedIds.length;
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (context) => AlertDialog(
        title: const Text('Delete selected BOQ items'),
        content: Text(
          'Delete $count selected item(s)? This action cannot be undone.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context, true),
            style: TextButton.styleFrom(foregroundColor: Colors.red),
            child: const Text('Delete'),
          ),
        ],
      ),
    );
    if (confirmed != true) return;
    await _deleteSelected();
  }

  Future<void> _deleteSelected() async {
    if (_bulkDeleting || _selectedIds.isEmpty) return;
    setState(() => _bulkDeleting = true);
    int deleted = 0;
    int failed = 0;
    final ids = _selectedIds.toList();

    for (final id in ids) {
      final result = await ApiClient.deleteBOQ(id);
      if (result['success'] == true) {
        deleted++;
      } else {
        failed++;
      }
    }

    if (!mounted) return;
    setState(() {
      _bulkDeleting = false;
      _selectedIds.clear();
    });
    await _loadBOQItems();
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          failed > 0
              ? '$deleted deleted, $failed failed.'
              : '$deleted item(s) deleted.',
        ),
        backgroundColor: failed > 0 ? Colors.red : null,
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final responsive = Responsive(context);
    final selectedProjectId = _currentProjectId;
    final hasProjectSelected = selectedProjectId.isNotEmpty;
    final activeClientLabel = _clientDisplayName(_activeClient);

    return ProtectedRoute(
      title: 'BOQ Management',
      route: '/boq',
      child: SingleChildScrollView(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Wrap(
                        spacing: 8,
                        runSpacing: 8,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Text(
                            'BOQ',
                            style: AppTheme.display(
                              size: responsive.value(
                                mobile: 22,
                                tablet: 26,
                                desktop: 28,
                              ),
                              color: isDark
                                  ? AppTheme.darkForeground
                                  : AppTheme.lightForeground,
                            ),
                          ),
                          if (activeClientLabel.isNotEmpty)
                            MadBadge(
                              text: activeClientLabel,
                              variant: _activeClient == _lodhaFormat
                                  ? BadgeVariant.primary
                                  : BadgeVariant.secondary,
                            ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        selectedProjectId.isNotEmpty
                            ? 'Manage BOQ items for the selected project.'
                            : 'Select a project to view and manage BOQ items.',
                        style: TextStyle(
                          color: isDark
                              ? AppTheme.darkMutedForeground
                              : AppTheme.lightMutedForeground,
                        ),
                        overflow: TextOverflow.ellipsis,
                        maxLines: 2,
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 20),
            _buildQuickActions(isDark, responsive, hasProjectSelected),
            const SizedBox(height: 16),
            _isLoading
                ? MadCard(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: MadTableSkeleton(rows: 8, columns: 11),
                    ),
                  )
                : _error != null
                ? _buildErrorState(isDark, _error!)
                : _filteredItems.isEmpty
                ? _buildEmptyState(isDark, hasProjectSelected)
                : _buildResponsiveTable(isDark, responsive),
            const SizedBox(height: 12),
          ],
        ),
      ),
    );
  }

  Widget _buildQuickActions(
    bool isDark,
    Responsive responsive,
    bool hasProjectSelected,
  ) {
    final isMobile = responsive.isMobile;
    final formatButtonLabel = _activeClient.isEmpty
        ? 'Select BOQ Format'
        : _clientDisplayName(_activeClient);
    final fileLabel = !_canImportPdf
        ? (!hasProjectSelected
              ? 'Select project first'
              : 'Select BOQ format first')
        : _selectedFile != null
        ? (_extracting ? 'Extracting…' : _selectedFileLabel())
        : 'Import BOQ PDF';

    final actions = <Widget>[
      if (canCreate(context.appAuth.user, 'boq'))
        MadButton(
          text: formatButtonLabel,
          icon: _activeClient.isEmpty ? LucideIcons.plus : LucideIcons.pencil,
          variant: _activeClient.isEmpty
              ? ButtonVariant.primary
              : ButtonVariant.outline,
          disabled: !hasProjectSelected,
          onPressed: hasProjectSelected ? _showFormatDialog : null,
        ),
      if (canCreate(context.appAuth.user, 'boq'))
        Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            InkWell(
              onTap: _canImportPdf ? _pickPdfFile : null,
              borderRadius: BorderRadius.circular(10),
              child: Container(
                constraints: const BoxConstraints(minHeight: 40),
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(10),
                  border: Border.all(
                    color: isDark ? AppTheme.darkBorder : AppTheme.lightBorder,
                  ),
                  color: _canImportPdf
                      ? (isDark
                            ? AppTheme.darkMuted.withValues(alpha: 0.25)
                            : AppTheme.lightMuted.withValues(alpha: 0.35))
                      : (isDark
                            ? AppTheme.darkMuted.withValues(alpha: 0.12)
                            : AppTheme.lightMuted.withValues(alpha: 0.2)),
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.max,
                  children: [
                    if (_extracting)
                      const SizedBox(
                        width: 16,
                        height: 16,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    else
                      Icon(
                        LucideIcons.upload,
                        size: 16,
                        color: _canImportPdf
                            ? (isDark
                                  ? AppTheme.darkForeground
                                  : AppTheme.lightForeground)
                            : (isDark
                                  ? AppTheme.darkMutedForeground
                                  : AppTheme.lightMutedForeground),
                      ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        fileLabel,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          fontSize: 13,
                          color: _canImportPdf
                              ? (isDark
                                    ? AppTheme.darkForeground
                                    : AppTheme.lightForeground)
                              : (isDark
                                    ? AppTheme.darkMutedForeground
                                    : AppTheme.lightMutedForeground),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            if (_extractError != null) ...[
              const SizedBox(height: 4),
              Text(
                _extractError!,
                style: const TextStyle(fontSize: 12, color: Colors.red),
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
              ),
            ],
          ],
        ),
      if (canCreate(context.appAuth.user, 'boq'))
        MadButton(
          text: 'Add Item',
          icon: LucideIcons.plus,
          disabled: !hasProjectSelected,
          onPressed: hasProjectSelected ? () => _openItemForm() : null,
        ),
      MadButton(
        text: (_isLoading || _loadingProjectSamples) ? 'Loading…' : 'Refresh',
        icon: LucideIcons.refreshCw,
        variant: ButtonVariant.outline,
        disabled: _isLoading || _loadingProjectSamples,
        onPressed: _loadBOQItems,
      ),
      if (canEdit(context.appAuth.user, 'boq'))
        MadButton(
          text: 'Bulk Edit',
          icon: LucideIcons.pencil,
          variant: ButtonVariant.outline,
          disabled: _filteredItems.isEmpty,
          onPressed: _openBulkEdit,
        ),
      if (_selectedIds.length > 1 && canEdit(context.appAuth.user, 'boq'))
        MadButton(
          text: 'Merge Selected (${_selectedIds.length})',
          icon: LucideIcons.merge,
          variant: ButtonVariant.outline,
          onPressed: _mergeSelected,
        ),
      if (_hasSelection)
        if (canDelete(context.appAuth.user, 'boq'))
          MadButton(
            text: 'Delete Selected (${_selectedIds.length})',
            icon: LucideIcons.trash2,
            variant: ButtonVariant.destructive,
            disabled: !hasProjectSelected || _bulkDeleting,
            onPressed: _confirmDeleteSelected,
          ),
    ];

    return MadCard(
      child: Padding(
        padding: EdgeInsets.all(isMobile ? 12 : 14),
        child: isMobile
            ? Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  for (final action in actions) ...[
                    SizedBox(width: double.infinity, child: action),
                    const SizedBox(height: 8),
                  ],
                ],
              )
            : Wrap(spacing: 10, runSpacing: 10, children: actions),
      ),
    );
  }

  Future<void> _showFormatDialog() async {
    if (_currentProjectId.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please select a project first')),
      );
      return;
    }

    final client = await showModalBottomSheet<String>(
      context: context,
      builder: (sheetContext) {
        final isDark = Theme.of(sheetContext).brightness == Brightness.dark;
        final options = const [
          ('Lodha', _lodhaFormat, 'Lodha BOQ format'),
          ('Hiranandani', _hiranandaniFormat, 'Hiranandani BOQ format'),
          ('Rustomjee', _rustomjeeFormat, 'Rustomjee table-row format'),
        ];
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Align(
                  alignment: Alignment.centerLeft,
                  child: Text(
                    'Select BOQ Format',
                    style: AppTheme.display(
                      size: 18,
                      color: isDark
                          ? AppTheme.darkForeground
                          : AppTheme.lightForeground,
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                Align(
                  alignment: Alignment.centerLeft,
                  child: Text(
                    'Choose the client format before creating the BOQ.',
                    style: TextStyle(
                      color: isDark
                          ? AppTheme.darkMutedForeground
                          : AppTheme.lightMutedForeground,
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                for (final option in options) ...[
                  InkWell(
                    onTap: () => Navigator.of(sheetContext).pop(option.$2),
                    borderRadius: BorderRadius.circular(12),
                    child: Container(
                      width: double.infinity,
                      margin: const EdgeInsets.only(bottom: 12),
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: isDark
                              ? AppTheme.darkBorder
                              : AppTheme.lightBorder,
                        ),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            option.$1,
                            style: AppTheme.display(
                              size: 16,
                              color: isDark
                                  ? AppTheme.darkForeground
                                  : AppTheme.lightForeground,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            option.$3,
                            style: TextStyle(
                              fontSize: 13,
                              color: isDark
                                  ? AppTheme.darkMutedForeground
                                  : AppTheme.lightMutedForeground,
                            ),
                          ),
                          if (_activeClient == option.$2) ...[
                            const SizedBox(height: 10),
                            const MadBadge(
                              text: 'Selected',
                              variant: BadgeVariant.secondary,
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ],
              ],
            ),
          ),
        );
      },
    );

    if (client == null || client.isEmpty) return;
    setState(() {
      _activeClient = client;
      _selectedFile = null;
      _extractedItems = [];
      _extractError = null;
    });
    await _persistClientSelection(client);
  }

  Future<void> _pickPdfFile() async {
    if (_currentProjectId.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please select a project first')),
      );
      return;
    }
    if (_activeClient.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please select BOQ format first')),
      );
      return;
    }

    final file = await FileService.pickPdfFile();
    if (file == null) return;
    setState(() {
      _selectedFile = file;
      _extractError = null;
    });
    await _startPdfImport(file);
  }

  Future<void> _startPdfImport(File file) async {
    setState(() {
      _extracting = true;
      _extractError = null;
    });

    try {
      final result = await BOQExtractor.extractFromFile(
        file,
        client: _activeClient,
        projectId: _currentProjectId,
      );
      if (!mounted) return;
      if (result.error != null) {
        setState(() {
          _extracting = false;
          _extractError = result.error;
        });
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(result.error!), backgroundColor: Colors.red),
        );
        return;
      }

      final mapped = _mapExtractedItems(result.items);
      setState(() {
        _extracting = false;
        _extractedItems = mapped;
      });
      _showPdfImportPreview(result.projectName);
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _extracting = false;
        _extractError = e.toString();
      });
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(ErrorHandler.getMessage(e)),
          backgroundColor: Colors.red,
        ),
      );
    }
  }

  List<Map<String, dynamic>> _mapExtractedItems(List<ExtractedBOQItem> items) {
    return items.asMap().entries.map((entry) {
      final item = entry.value;
      final quantity = double.tryParse(item.quantity.replaceAll(',', '')) ?? 0;
      final code = item.itemNo.isNotEmpty
          ? item.itemNo
          : 'BOQ-${entry.key + 1}';
      final base = <String, dynamic>{
        'id': entry.key + 1,
        'category': item.category.isNotEmpty ? item.category : 'General',
        'code': code,
        'item_no': code,
        'description': item.description,
        'unit': item.unit.isNotEmpty ? item.unit : 'Nos',
        'quantity': quantity,
        'rate': item.rate ?? 0.0,
        'amount': item.amount ?? 0.0,
        'floor': '',
        'rate_text': item.rateText,
        'amount_text': item.amountText,
        'qty_text': item.qtyText,
      };

      if (_activeClient == _lodhaFormat) {
        return {...base, 'item_code': item.hsn ?? '', 'hsn': item.hsn ?? ''};
      }

      if (_activeClient == _hiranandaniFormat) {
        return {
          ...base,
          'item_code': item.sacCode ?? '',
          'sac_code': item.sacCode ?? '',
        };
      }

      return {...base, 'item_code': item.hsn ?? item.sacCode ?? ''};
    }).toList();
  }

  Widget _buildResponsiveTable(bool isDark, Responsive responsive) {
    final isMobile = responsive.isMobile;
    const checkboxWidth = 48.0;
    const descriptionWidth = 320.0;
    const sectionWidth = 140.0;
    const itemCodeWidth = 120.0;
    const floorWidth = 100.0;
    const unitWidth = 90.0;
    const orgQtyWidth = 110.0;
    const usedWidth = 110.0;
    const installationWidth = 130.0;
    const actorWidth = 130.0;
    const remainingWidth = 120.0;
    const rateWidth = 130.0;
    const amountWidth = 140.0;
    const actionsWidth = 150.0;
    const horizontalCellPadding = 24.0;
    const tableWidth =
        checkboxWidth +
        descriptionWidth +
        sectionWidth +
        itemCodeWidth +
        floorWidth +
        unitWidth +
        orgQtyWidth +
        usedWidth +
        installationWidth +
        actorWidth * 2 +
        remainingWidth +
        rateWidth +
        amountWidth +
        actionsWidth +
        horizontalCellPadding;

    return MadCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                if (isMobile) ...[
                  Text(
                    'BOQ Items',
                    style: AppTheme.display(
                      size: 18,
                      color: isDark
                          ? AppTheme.darkForeground
                          : AppTheme.lightForeground,
                    ),
                  ),
                  const SizedBox(height: 10),
                  MadSearchInput(
                    controller: _searchController,
                    hintText: 'Search by section, code, description...',
                    onChanged: (value) => setState(() {
                      _searchQuery = value;
                      _currentPage = 1;
                    }),
                    onClear: () => setState(() {
                      _searchQuery = '';
                      _currentPage = 1;
                    }),
                  ),
                ] else
                  Row(
                    crossAxisAlignment: CrossAxisAlignment.center,
                    children: [
                      Expanded(
                        child: Text(
                          'BOQ Items',
                          style: AppTheme.display(
                            size: 18,
                            color: isDark
                                ? AppTheme.darkForeground
                                : AppTheme.lightForeground,
                          ),
                        ),
                      ),
                      SizedBox(
                        width: 280,
                        child: MadSearchInput(
                          controller: _searchController,
                          hintText: 'Search by section, code, description...',
                          onChanged: (value) => setState(() {
                            _searchQuery = value;
                            _currentPage = 1;
                          }),
                          onClear: () => setState(() {
                            _searchQuery = '';
                            _currentPage = 1;
                          }),
                        ),
                      ),
                    ],
                  ),
                if (_searchQuery.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Text(
                    'Showing ${_filteredItems.length} of ${_items.length} item(s)',
                    style: TextStyle(
                      fontSize: 12,
                      color: isDark
                          ? AppTheme.darkMutedForeground
                          : AppTheme.lightMutedForeground,
                    ),
                  ),
                ],
              ],
            ),
          ),
          if (isMobile)
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
              decoration: BoxDecoration(
                color: (isDark ? AppTheme.darkMuted : AppTheme.lightMuted)
                    .withOpacity(0.35),
                border: Border(
                  bottom: BorderSide(
                    color: (isDark ? Colors.white : Colors.black).withOpacity(
                      0.08,
                    ),
                  ),
                ),
              ),
              child: Row(
                children: [
                  Icon(
                    Icons.swipe,
                    size: 16,
                    color: isDark
                        ? AppTheme.darkMutedForeground
                        : AppTheme.lightMutedForeground,
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      'Swipe horizontally to view all columns',
                      style: TextStyle(
                        fontSize: 12,
                        color: isDark
                            ? AppTheme.darkMutedForeground
                            : AppTheme.lightMutedForeground,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          SizedBox(
            height: responsive.value(
              mobile: 420.0,
              tablet: 470.0,
              desktop: 520.0,
            ),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: SizedBox(
                width: tableWidth,
                child: Column(
                  children: [
                    _buildTableHeader(isDark),
                    Expanded(
                      child: ListView.separated(
                        itemCount: _paginatedItems.length,
                        separatorBuilder: (context, _) => Divider(
                          height: 1,
                          color: (isDark ? Colors.white : Colors.black)
                              .withOpacity(0.06),
                        ),
                        itemBuilder: (context, index) {
                          final item = _paginatedItems[index];
                          return _buildTableDataRow(item, isDark);
                        },
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          _buildTotals(),
          _buildTablePagination(isDark, isMobile),
          Padding(
            padding: const EdgeInsets.fromLTRB(12, 0, 12, 12),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Text(
                  'Show',
                  style: TextStyle(fontSize: 13, color: context.mutedFg),
                ),
                const SizedBox(width: 8),
                DropdownButton<int>(
                  value: _itemsPerPage,
                  items: [
                    for (final size in _pageSizes)
                      DropdownMenuItem(value: size, child: Text('$size')),
                  ],
                  onChanged: (size) => setState(() {
                    _itemsPerPage = size ?? _itemsPerPage;
                    _currentPage = 1;
                  }),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildTableHeader(bool isDark) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
      decoration: BoxDecoration(
        color: (isDark ? AppTheme.darkMuted : AppTheme.lightMuted).withOpacity(
          0.5,
        ),
        border: Border(
          bottom: BorderSide(
            color: (isDark ? Colors.white : Colors.black).withOpacity(0.1),
          ),
        ),
      ),
      child: Row(
        children: [
          SizedBox(
            width: 48,
            child: Checkbox(
              value: _isPageFullySelected
                  ? true
                  : _isPagePartiallySelected
                  ? null
                  : false,
              tristate: true,
              onChanged: _paginatedItems.isEmpty
                  ? null
                  : (value) => _togglePageSelection(value == true),
            ),
          ),
          _buildSizedHeaderCell('Description', 320, isDark),
          _buildSizedHeaderCell('Section', 140, isDark),
          _buildSizedHeaderCell('Item No', 120, isDark),
          _buildSizedHeaderCell('Floor', 100, isDark),
          _buildSizedHeaderCell('Unit', 90, isDark),
          _buildSizedHeaderCell('Org Qty', 110, isDark, align: TextAlign.right),
          _buildSizedHeaderCell('Used', 110, isDark, align: TextAlign.right),
          _buildSizedHeaderCell(
            'Installation Used',
            130,
            isDark,
            align: TextAlign.right,
          ),
          _buildSizedHeaderCell(
            'Remaining',
            120,
            isDark,
            align: TextAlign.right,
          ),
          _buildSizedHeaderCell('Rate', 130, isDark, align: TextAlign.right),
          _buildSizedHeaderCell('Amount', 140, isDark, align: TextAlign.right),
          const SizedBox(width: 24),
          _buildSizedHeaderCell('Created By', 106, isDark),
          _buildSizedHeaderCell('Updated By', 130, isDark),
          _buildSizedHeaderCell('Action', 150, isDark, align: TextAlign.center),
        ],
      ),
    );
  }

  Widget _buildSizedHeaderCell(
    String label,
    double width,
    bool isDark, {
    TextAlign align = TextAlign.left,
  }) {
    return SizedBox(
      width: width,
      child: Text(
        label,
        textAlign: align,
        style: TextStyle(
          fontSize: 12,
          fontWeight: FontWeight.w600,
          color: isDark
              ? AppTheme.darkMutedForeground
              : AppTheme.lightMutedForeground,
        ),
      ),
    );
  }

  Widget _buildTableDataRow(BOQItem item, bool isDark) {
    final breakdown = _boqQuantityBreakdown(item);
    final rateText = (item.rate == null || item.rate == 0)
        ? null
        : Formatters.currency(item.rate);
    final amountText = (item.amount == null || item.amount == 0)
        ? null
        : Formatters.currency(item.amount);
    final code = item.code?.trim().isNotEmpty == true
        ? item.code!.trim()
        : (item.itemNo?.trim().isNotEmpty == true
              ? item.itemNo!.trim()
              : (item.itemCode?.trim().isNotEmpty == true
                    ? item.itemCode!.trim()
                    : '-'));
    final floor = item.floor?.trim().isNotEmpty == true
        ? item.floor!.trim()
        : '-';

    return InkWell(
      onTap: () => _openDetails(item),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
        child: Row(
          children: [
            SizedBox(
              width: 48,
              child: Checkbox(
                value: _selectedIds.contains(item.id),
                onChanged: (value) =>
                    _toggleItemSelection(item.id, value == true),
              ),
            ),
            SizedBox(
              width: 320,
              child: Text(
                item.description,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontWeight: FontWeight.w500,
                  color: isDark
                      ? AppTheme.darkForeground
                      : AppTheme.lightForeground,
                ),
              ),
            ),
            _buildSizedValueCell(
              item.category.isNotEmpty ? item.category : '-',
              140,
            ),
            _buildSizedValueCell(code, 120),
            _buildSizedValueCell(floor, 100),
            _buildSizedValueCell(item.unit.isNotEmpty ? item.unit : '-', 90),
            _buildSizedValueCell(
              _formatQty(breakdown['total'] ?? item.quantity),
              110,
              align: TextAlign.right,
            ),
            _buildSizedValueCell(
              _formatQty(breakdown['used'] ?? 0),
              110,
              align: TextAlign.right,
            ),
            _buildSizedValueCell(
              qtyText(_installationUsed(item)),
              130,
              align: TextAlign.right,
            ),
            _buildSizedValueCell(
              _formatQty(breakdown['remaining'] ?? 0),
              120,
              align: TextAlign.right,
            ),
            _buildSizedValueCell(rateText ?? '–', 130, align: TextAlign.right),
            _buildSizedValueCell(
              amountText ?? '–',
              140,
              align: TextAlign.right,
            ),
            const SizedBox(width: 24),
            _buildSizedValueCell(createdByOf(item.raw), 106),
            _buildSizedValueCell(updatedByOf(item.raw), 130),
            SizedBox(
              width: 150,
              child: Align(
                alignment: Alignment.center,
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    MadButton(
                      icon: LucideIcons.eye,
                      variant: ButtonVariant.ghost,
                      size: ButtonSize.icon,
                      onPressed: () => _openDetails(item),
                    ),
                    if (canEdit(context.appAuth.user, 'boq'))
                      MadButton(
                        icon: LucideIcons.pencil,
                        variant: ButtonVariant.ghost,
                        size: ButtonSize.icon,
                        onPressed: () => _openItemForm(item),
                      ),
                    const SizedBox(width: 8),
                    if (canDelete(context.appAuth.user, 'boq'))
                      MadButton(
                        icon: LucideIcons.trash2,
                        variant: ButtonVariant.destructive,
                        size: ButtonSize.icon,
                        onPressed: () => _showDeleteConfirmDialog(item),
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

  Widget _buildSizedValueCell(
    String value,
    double width, {
    int maxLines = 1,
    TextAlign align = TextAlign.left,
  }) {
    return SizedBox(
      width: width,
      child: Text(
        value,
        textAlign: align,
        maxLines: maxLines,
        overflow: TextOverflow.ellipsis,
      ),
    );
  }

  /// Total, CGST, SGST and final amount of the listed items. Kept outside the
  /// scrolling table so it is always visible on phones.
  Widget _buildTotals() {
    final total = _totalAmount;
    Widget line(String label, double value, {bool strong = false}) => Padding(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(
            label,
            style: TextStyle(
              fontWeight: strong ? FontWeight.w700 : FontWeight.w500,
              color: context.fg,
            ),
          ),
          Text(
            Formatters.currency(value),
            style: TextStyle(
              fontSize: strong ? 16 : 14,
              fontWeight: strong ? FontWeight.w700 : FontWeight.w600,
              color: context.fg,
            ),
          ),
        ],
      ),
    );
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      decoration: BoxDecoration(
        color: context.mutedBg.withValues(alpha: 0.35),
        border: Border(top: BorderSide(color: context.parityBorder)),
      ),
      child: Column(
        children: [
          line('Total', total),
          line('CGST 9%', total * 0.09),
          line('SGST 9%', total * 0.09),
          line('Final Amount', total * 1.18, strong: true),
        ],
      ),
    );
  }

  Widget _buildTablePagination(bool isDark, bool isMobile) {
    final summary =
        'Showing ${(_currentPage - 1) * _itemsPerPage + 1}-'
        '${_currentPage * _itemsPerPage > _filteredItems.length ? _filteredItems.length : _currentPage * _itemsPerPage} '
        'of ${_filteredItems.length}';

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        border: Border(
          top: BorderSide(
            color: (isDark ? Colors.white : Colors.black).withOpacity(0.1),
          ),
        ),
      ),
      child: isMobile
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(
                  summary,
                  style: TextStyle(
                    fontSize: 12,
                    color: isDark
                        ? AppTheme.darkMutedForeground
                        : AppTheme.lightMutedForeground,
                  ),
                ),
                const SizedBox(height: 8),
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    MadButton(
                      icon: LucideIcons.chevronLeft,
                      variant: ButtonVariant.outline,
                      size: ButtonSize.icon,
                      disabled: _currentPage == 1,
                      onPressed: () => setState(() => _currentPage--),
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      child: Text(
                        '$_currentPage / $_totalPages',
                        style: const TextStyle(fontSize: 14),
                      ),
                    ),
                    MadButton(
                      icon: LucideIcons.chevronRight,
                      variant: ButtonVariant.outline,
                      size: ButtonSize.icon,
                      disabled: _currentPage == _totalPages,
                      onPressed: () => setState(() => _currentPage++),
                    ),
                  ],
                ),
              ],
            )
          : Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  summary,
                  style: TextStyle(
                    fontSize: 13,
                    color: isDark
                        ? AppTheme.darkMutedForeground
                        : AppTheme.lightMutedForeground,
                  ),
                ),
                Row(
                  children: [
                    MadButton(
                      icon: LucideIcons.chevronLeft,
                      variant: ButtonVariant.outline,
                      size: ButtonSize.icon,
                      disabled: _currentPage == 1,
                      onPressed: () => setState(() => _currentPage--),
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 12),
                      child: Text(
                        '$_currentPage of $_totalPages',
                        style: const TextStyle(fontSize: 14),
                      ),
                    ),
                    MadButton(
                      icon: LucideIcons.chevronRight,
                      variant: ButtonVariant.outline,
                      size: ButtonSize.icon,
                      disabled: _currentPage == _totalPages,
                      onPressed: () => setState(() => _currentPage++),
                    ),
                  ],
                ),
              ],
            ),
    );
  }

  Widget _buildEmptyState(bool isDark, bool hasProjectSelected) {
    String title;
    String subtitle;

    if (!hasProjectSelected) {
      title = 'Select a project to load BOQ items.';
      subtitle = 'Choose a project to view and manage BOQ items.';
    } else if (_searchQuery.isNotEmpty) {
      title = 'No items found matching your search.';
      subtitle = 'Try a different search term.';
    } else {
      title = 'No BOQ items. Import a PDF or add items manually.';
      subtitle = 'Start by importing a BOQ PDF or adding a new item.';
    }

    return Center(
      child: Padding(
        padding: const EdgeInsets.all(48),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              LucideIcons.clipboardList,
              size: 64,
              color:
                  (isDark
                          ? AppTheme.darkMutedForeground
                          : AppTheme.lightMutedForeground)
                      .withOpacity(0.3),
            ),
            const SizedBox(height: 24),
            Text(
              title,
              style: AppTheme.display(
                size: 18,
                color: isDark
                    ? AppTheme.darkForeground
                    : AppTheme.lightForeground,
              ),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 8),
            Text(
              subtitle,
              style: TextStyle(
                color: isDark
                    ? AppTheme.darkMutedForeground
                    : AppTheme.lightMutedForeground,
              ),
              textAlign: TextAlign.center,
            ),
            if (_searchQuery.isEmpty && hasProjectSelected) ...[
              const SizedBox(height: 24),
              Row(
                mainAxisAlignment: MainAxisAlignment.center,
                children: [
                  if (canCreate(context.appAuth.user, 'boq'))
                    MadButton(
                      text: 'Import PDF',
                      icon: LucideIcons.fileUp,
                      variant: ButtonVariant.outline,
                      onPressed: () => _showImportDialog(),
                    ),
                  const SizedBox(width: 12),
                  if (canCreate(context.appAuth.user, 'boq'))
                    MadButton(
                      text: 'Add Item',
                      icon: LucideIcons.plus,
                      onPressed: () => _openItemForm(),
                    ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildErrorState(bool isDark, String message) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(48),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              Icons.error_outline,
              size: 64,
              color: Colors.red.withOpacity(0.5),
            ),
            const SizedBox(height: 16),
            Text(
              'Failed to load BOQ items',
              style: AppTheme.display(
                size: 18,
                color: isDark
                    ? AppTheme.darkForeground
                    : AppTheme.lightForeground,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              message,
              style: TextStyle(
                color: isDark
                    ? AppTheme.darkMutedForeground
                    : AppTheme.lightMutedForeground,
              ),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 24),
            MadButton(
              text: 'Retry',
              icon: LucideIcons.refreshCw,
              onPressed: _loadBOQItems,
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _importFromExcel() async {
    try {
      final file = await FileService.pickExcelFile();
      if (file == null) return;

      final tables = readSheetTables(file);
      final items = tables.isEmpty ? null : ExcelService.parseBOQRows(tables.first.$2);
      if (items == null || items.isEmpty) {
        if (!mounted) return;
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('No valid BOQ items found in file')),
        );
        return;
      }

      if (!mounted) return;
      // Nothing is saved until it is confirmed in the preview.
      setState(() {
        _selectedFile = null;
        _extractedItems = [
          for (final item in items) {'category': '', ...item},
        ];
      });
      _showPdfImportPreview(context.projectNameText);
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(ErrorHandler.getMessage(e))));
    }
  }

  void _showImportDialog() {
    showDialog(
      context: context,
      builder: (context) {
        final isDark = Theme.of(context).brightness == Brightness.dark;
        return AlertDialog(
          title: const Text('Import BOQ'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                'Select a file to import BOQ items',
                style: TextStyle(
                  color: isDark
                      ? AppTheme.darkMutedForeground
                      : AppTheme.lightMutedForeground,
                ),
              ),
              const SizedBox(height: 24),
              Row(
                children: [
                  Expanded(
                    child: InkWell(
                      onTap: () {
                        Navigator.pop(context);
                        _importFromExcel();
                      },
                      child: Container(
                        padding: const EdgeInsets.all(20),
                        decoration: BoxDecoration(
                          border: Border.all(
                            color: isDark
                                ? AppTheme.darkBorder
                                : AppTheme.lightBorder,
                          ),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Column(
                          children: [
                            Icon(
                              LucideIcons.fileSpreadsheet,
                              size: 32,
                              color: const Color(0xFF22C55E),
                            ),
                            const SizedBox(height: 8),
                            const Text(
                              'Excel File',
                              style: TextStyle(fontWeight: FontWeight.w500),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '.xlsx, .xls',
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
                    ),
                  ),
                  const SizedBox(width: 16),
                  Expanded(
                    child: InkWell(
                      onTap: () {
                        Navigator.pop(context);
                        _importFromPdf();
                      },
                      child: Container(
                        padding: const EdgeInsets.all(20),
                        decoration: BoxDecoration(
                          border: Border.all(
                            color: isDark
                                ? AppTheme.darkBorder
                                : AppTheme.lightBorder,
                          ),
                          borderRadius: BorderRadius.circular(8),
                        ),
                        child: Column(
                          children: [
                            Icon(
                              LucideIcons.fileText,
                              size: 32,
                              color: const Color(0xFFE15C74),
                            ),
                            const SizedBox(height: 8),
                            const Text(
                              'PDF File',
                              style: TextStyle(fontWeight: FontWeight.w500),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '.pdf',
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
                    ),
                  ),
                ],
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(context),
              child: const Text('Cancel'),
            ),
          ],
        );
      },
    );
  }

  Future<void> _importFromPdf() async {
    await _pickPdfFile();
  }

  void _showPdfImportPreview(String projectName) {
    final items = _extractedItems;
    final codeLabel = _activeClient == _hiranandaniFormat ? 'Item No' : 'Code';
    final qtyLabel = _activeClient == _hiranandaniFormat ? 'Order Qty' : 'Qty';
    final valueLabel = _activeClient == _hiranandaniFormat ? 'Value' : 'Amount';
    final totalAmount = items.fold<double>(
      0,
      (sum, item) => sum + ((item['amount'] as num?)?.toDouble() ?? 0),
    );

    showDialog(
      context: context,
      builder: (context) {
        final isDark = Theme.of(context).brightness == Brightness.dark;
        Widget headerCell(
          String label,
          double width, {
          TextAlign align = TextAlign.left,
        }) {
          return SizedBox(
            width: width,
            child: Text(
              label,
              textAlign: align,
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: isDark
                    ? AppTheme.darkMutedForeground
                    : AppTheme.lightMutedForeground,
              ),
            ),
          );
        }

        Widget valueCell(
          String value,
          double width, {
          int maxLines = 1,
          TextAlign align = TextAlign.left,
        }) {
          return SizedBox(
            width: width,
            child: Text(
              value.isEmpty ? '-' : value,
              textAlign: align,
              maxLines: maxLines,
              overflow: TextOverflow.ellipsis,
            ),
          );
        }

        Widget buildPreviewHeader() {
          return Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
            decoration: BoxDecoration(
              color: (isDark ? AppTheme.darkMuted : AppTheme.lightMuted)
                  .withValues(alpha: 0.5),
              border: Border(
                bottom: BorderSide(
                  color: (isDark ? Colors.white : Colors.black).withValues(
                    alpha: 0.1,
                  ),
                ),
              ),
            ),
            child: Row(
              children: [
                headerCell('Section', 140),
                headerCell(codeLabel, 120),
                headerCell('Description', 320),
                headerCell(
                  _activeClient == _hiranandaniFormat ? 'UOM' : 'Unit',
                  90,
                ),
                headerCell(qtyLabel, 110, align: TextAlign.right),
                headerCell(
                  _activeClient == _hiranandaniFormat ? 'Unit Price' : 'Rate',
                  130,
                  align: TextAlign.right,
                ),
                headerCell(valueLabel, 140, align: TextAlign.right),
              ],
            ),
          );
        }

        Widget buildPreviewRow(Map<String, dynamic> item) {
          final code = item['item_no']?.toString().trim().isNotEmpty == true
              ? item['item_no'].toString()
              : item['code']?.toString() ?? '-';
          final rate = item['rate'] == null || (item['rate'] as num?) == 0
              ? null
              : Formatters.currency(item['rate'] as num?);
          final amount = item['amount'] == null || (item['amount'] as num?) == 0
              ? null
              : Formatters.currency(item['amount'] as num?);
          return Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
            child: Row(
              children: [
                SizedBox(
                  width: 140,
                  child: MadBadge(
                    text: item['category']?.toString().isEmpty == true
                        ? 'General'
                        : item['category'].toString(),
                    variant: BadgeVariant.outline,
                  ),
                ),
                valueCell(code, 120),
                valueCell(
                  item['description']?.toString() ?? '-',
                  320,
                  maxLines: 2,
                ),
                valueCell(item['unit']?.toString() ?? '-', 90),
                valueCell(
                  item['quantity']?.toString() ?? '0',
                  110,
                  align: TextAlign.right,
                ),
                valueCell(rate ?? '–', 130, align: TextAlign.right),
                valueCell(amount ?? '–', 140, align: TextAlign.right),
              ],
            ),
          );
        }

        Widget buildTotalRow() {
          return Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
            decoration: BoxDecoration(
              color: (isDark ? Colors.white : Colors.black).withValues(
                alpha: 0.03,
              ),
              border: Border(
                top: BorderSide(
                  color: (isDark ? Colors.white : Colors.black).withValues(
                    alpha: 0.12,
                  ),
                ),
              ),
            ),
            child: Row(
              children: [
                const SizedBox(width: 140),
                const SizedBox(width: 120),
                SizedBox(
                  width: 320,
                  child: Text(
                    'Total',
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      color: isDark
                          ? AppTheme.darkForeground
                          : AppTheme.lightForeground,
                    ),
                  ),
                ),
                const SizedBox(width: 90 + 110 + 130),
                SizedBox(
                  width: 140,
                  child: Text(
                    Formatters.currency(totalAmount),
                    textAlign: TextAlign.right,
                    style: TextStyle(
                      fontWeight: FontWeight.w700,
                      color: isDark
                          ? AppTheme.darkForeground
                          : AppTheme.lightForeground,
                    ),
                  ),
                ),
              ],
            ),
          );
        }

        var query = '';
        return StatefulBuilder(
          builder: (context, setDialog) {
            final shown = query.isEmpty
                ? items
                : items
                      .where(
                        (item) => [
                          item['description'],
                          item['category'],
                          item['item_no'],
                          item['item_code'],
                          item['unit'],
                        ].join(' ').toLowerCase().contains(query),
                      )
                      .toList();
            return Dialog(
              insetPadding: const EdgeInsets.all(16),
              backgroundColor: isDark ? AppTheme.darkCard : Colors.white,
              child: ConstrainedBox(
                constraints: const BoxConstraints(
                  maxWidth: 900,
                  maxHeight: 700,
                ),
                child: Column(
                  children: [
                    // Header
                    Container(
                      padding: const EdgeInsets.all(24),
                      decoration: BoxDecoration(
                        border: Border(
                          bottom: BorderSide(
                            color: isDark
                                ? AppTheme.darkBorder
                                : AppTheme.lightBorder,
                          ),
                        ),
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  'Import Preview',
                                  style: AppTheme.display(
                                    size: 20,
                                  ),
                                ),
                                const SizedBox(height: 4),
                                Text(
                                  '${items.length} items found${projectName.isNotEmpty ? ' • Project: $projectName' : ''}',
                                  style: TextStyle(
                                    fontSize: 13,
                                    color: isDark
                                        ? AppTheme.darkMutedForeground
                                        : AppTheme.lightMutedForeground,
                                  ),
                                ),
                              ],
                            ),
                          ),
                          IconButton(
                            onPressed: () => Navigator.pop(context),
                            icon: const Icon(Icons.close),
                          ),
                        ],
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
                      child: TextField(
                        decoration: const InputDecoration(
                          hintText: 'Search parsed rows...',
                          prefixIcon: Icon(LucideIcons.search, size: 18),
                          isDense: true,
                        ),
                        onChanged: (value) =>
                            setDialog(() => query = value.trim().toLowerCase()),
                      ),
                    ),
                    // Table
                    Expanded(
                      child: LayoutBuilder(
                        builder: (context, constraints) {
                          final tableWidth =
                              140.0 +
                              120.0 +
                              320.0 +
                              90.0 +
                              110.0 +
                              130.0 +
                              140.0 +
                              24.0;
                          return SingleChildScrollView(
                            scrollDirection: Axis.horizontal,
                            child: SizedBox(
                              width: tableWidth,
                              height: constraints.maxHeight,
                              child: Column(
                                children: [
                                  buildPreviewHeader(),
                                  Expanded(
                                    child: shown.isEmpty
                                        ? Center(
                                            child: Text(
                                              'No items found.',
                                              style: TextStyle(
                                                color: isDark
                                                    ? AppTheme
                                                          .darkMutedForeground
                                                    : AppTheme
                                                          .lightMutedForeground,
                                              ),
                                            ),
                                          )
                                        : ListView.separated(
                                            itemCount: shown.length,
                                            separatorBuilder: (context, _) =>
                                                Divider(
                                                  height: 1,
                                                  color:
                                                      (isDark
                                                              ? Colors.white
                                                              : Colors.black)
                                                          .withValues(
                                                            alpha: 0.06,
                                                          ),
                                                ),
                                            itemBuilder: (context, index) =>
                                                buildPreviewRow(shown[index]),
                                          ),
                                  ),
                                  if (items.isNotEmpty) buildTotalRow(),
                                ],
                              ),
                            ),
                          );
                        },
                      ),
                    ),
                    // Footer
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(16),
                      decoration: BoxDecoration(
                        border: Border(
                          top: BorderSide(
                            color: isDark
                                ? AppTheme.darkBorder
                                : AppTheme.lightBorder,
                          ),
                        ),
                      ),
                      child: Wrap(
                        alignment: WrapAlignment.end,
                        spacing: 12,
                        runSpacing: 8,
                        children: [
                          MadButton(
                            text: 'Cancel',
                            variant: ButtonVariant.outline,
                            onPressed: () => Navigator.pop(context),
                          ),
                          MadButton(
                            text: _savingImport
                                ? 'Replacing...'
                                : 'Replace Existing',
                            variant: ButtonVariant.outline,
                            disabled: _savingImport,
                            onPressed: () async {
                              final ok =
                                  _items.isEmpty ||
                                  await confirmParity(
                                    context,
                                    title: 'Replace existing BOQ?',
                                    message:
                                        'All ${_items.length} current BOQ item(s) will be replaced by these ${items.length} row(s).',
                                    confirmText: 'Replace',
                                    destructive: true,
                                  );
                              if (!ok || !context.mounted) return;
                              Navigator.pop(context);
                              _savePdfImport(items, replace: true);
                            },
                          ),
                          MadButton(
                            text: _savingImport ? 'Saving...' : 'Add to BOQ',
                            disabled: _savingImport,
                            onPressed: () {
                              Navigator.pop(context);
                              _savePdfImport(items, replace: false);
                            },
                          ),
                        ],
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

  Future<void> _savePdfImport(
    List<Map<String, dynamic>> items, {
    required bool replace,
  }) async {
    final projectId = _currentProjectId;

    if (projectId.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Please select a project first')),
      );
      return;
    }

    setState(() => _savingImport = true);
    try {
      // One request for the whole file, so a failed import can never leave the
      // old items deleted and the new ones missing.
      final result = await ApiClient.sendForm(
        'POST',
        '/api/boq/bulk',
        {
          'project_id': projectId,
          'project_name': context.projectNameText,
          'mode': replace ? 'replace' : 'append',
          'items': jsonEncode([
            for (final item in items)
              {
                'id': '',
                'boq_id': '',
                'item_id': '',
                'category': item['category'] ?? '',
                'item_no': item['item_no'] ?? item['code'] ?? '',
                'item_code': pickFirst([
                  item['item_code'],
                  item['hsn'],
                  item['sac_code'],
                ]),
                'description': item['description'] ?? '',
                'floor': item['floor'] ?? '',
                'unit': item['unit'] ?? '',
                'quantity': toNum(item['quantity']),
                'rate': toNum(item['rate']),
                'amount': toNum(item['amount']),
              },
          ]),
          ...context.auditFields,
        },
        files: {
          if (_selectedFile != null) 'boq_file': [_selectedFile!],
        },
        timeout: const Duration(minutes: 3),
      );
      if (!mounted) return;
      if (result['success'] != true) {
        throw Exception(apiError(result, 'Unable to add BOQ items.'));
      }

      if (!mounted) return;

      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text('Added ${items.length} BOQ row(s).'),
          backgroundColor: Colors.green,
        ),
      );

      await _loadBOQItems();
      setState(() {
        _selectedFile = null;
        _extractedItems = [];
      });
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(ErrorHandler.getMessage(e)),
          backgroundColor: Colors.red,
        ),
      );
    } finally {
      if (mounted) {
        setState(() => _savingImport = false);
      }
    }
  }

  Future<void> _openItemForm([BOQItem? item]) async {
    final saved = await showBoqItemForm(context, item: item);
    if (!saved || !mounted) return;
    paritySnack(
      context,
      item == null ? 'BOQ item added.' : 'BOQ item updated.',
    );
    _loadBOQItems();
  }

  Future<void> _openBulkEdit() async {
    final changed = await Navigator.of(context).push<bool>(
      MaterialPageRoute(builder: (_) => BoqBulkEditPage(items: _filteredItems)),
    );
    if (changed == true && mounted) _loadBOQItems();
  }

  Future<void> _mergeSelected() async {
    final message = await showBoqMergeSheet(
      context,
      _items.where((item) => _selectedIds.contains(item.id)).toList(),
    );
    if (message == null || !mounted) return;
    paritySnack(context, message);
    setState(_selectedIds.clear);
    _loadBOQItems();
  }

  num _installationUsed(BOQItem item) {
    final used = installationUsedFor(
      _installationUsage,
      boqId: item.id,
      itemNo: boqItemNo(item),
      itemCode: boqItemCode(item),
    );
    return used != 0
        ? used
        : toNum(
            item.raw['installation_used_quantity'] ??
                item.raw['installation_used'],
          );
  }

  void _openDetails(BOQItem item) {
    final breakdown = _boqQuantityBreakdown(item);
    showBoqDetails(
      context,
      item,
      _items,
      used: breakdown['used'] ?? 0,
      remaining: breakdown['remaining'] ?? 0,
      installationUsed: _installationUsed(item),
    );
  }

  void _showDeleteConfirmDialog(BOQItem item) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    showDialog(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Delete BOQ Item'),
        content: Text(
          'Are you sure you want to delete "${item.description}"? This action cannot be undone.',
          style: TextStyle(
            color: isDark
                ? AppTheme.darkMutedForeground
                : AppTheme.lightMutedForeground,
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () async {
              Navigator.pop(dialogContext);
              final result = await ApiClient.deleteBOQ(item.id);
              if (!mounted) return;
              if (result['success'] == true) {
                ScaffoldMessenger.of(context).showSnackBar(
                  const SnackBar(content: Text('BOQ item deleted')),
                );
                _loadBOQItems();
              } else {
                ScaffoldMessenger.of(context).showSnackBar(
                  SnackBar(
                    content: Text(
                      ErrorHandler.getMessage(
                        result['error'] ?? 'Failed to delete',
                      ),
                    ),
                  ),
                );
              }
            },
            child: const Text(
              'Delete',
              style: TextStyle(color: Colors.red, fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    );
  }
}
