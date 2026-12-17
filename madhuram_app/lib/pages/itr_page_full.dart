import '../services/pdf/inspection_sheets.dart';
import '../components/parity/parity_kit.dart' show ParityHeader, extractRecord;
import 'dart:convert';
import 'package:flutter/material.dart';
import '../utils/riverpod_context.dart';
import '../utils/access_control.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../theme/app_theme.dart';
import '../services/api_client.dart';
import '../models/itr.dart';
import '../components/ui/components.dart';
import '../components/layout/main_layout.dart';
import '../providers/legacy_session_providers.dart';
import '../utils/app_navigation.dart';
import '../utils/responsive.dart';

const String _itrDraftKey = 'itr_manual_entry_draft';

const List<String> _apiStatusOptions = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_INSPECTION',
  'APPROVED',
  'REJECTED',
  'RESUBMITTED',
  'CLOSED',
];

const List<Map<String, String>> _apiInspectionCodeOptions = [
  {'value': 'CODE_1', 'label': 'Work may proceed'},
  {
    'value': 'CODE_2',
    'label':
        'Conditionally approved. Work may proceed and resubmit incorporating comments',
  },
  {'value': 'CODE_3', 'label': 'Revise and Resubmit. Work may NOT proceed'},
  {
    'value': 'CODE_4',
    'label': 'For information and records only. Work may proceed',
  },
];

const Map<String, String> _disciplineLabelToApi = {
  'Structural / Civil': 'STRUCTURAL_CIVIL',
  'Arch / Finishing': 'ARCH_FINISHING',
  'Mechanical': 'MECHANICAL',
  'Electrical': 'ELECTRICAL',
  'Landscape': 'LANDSCAPE',
  'Plumbing': 'PLUMBING',
  'Facade': 'FACADE',
  'Others': 'OTHERS',
  'ID': 'ID',
  'Surveying': 'SURVEYING',
};

int _int(dynamic v) => (num.tryParse('${v ?? ''}'.trim()) ?? 0).toInt();

/// Work items and shaft rows with the number types the web app sends.
List<Map<String, dynamic>> _workItemsPayload(dynamic rows) => [
  if (rows is List)
    for (final r in rows.whereType<Map>())
      {
        'item_description': '${r['item_description'] ?? ''}',
        'size': '${r['size'] ?? ''}',
        'quantity': num.tryParse('${r['quantity'] ?? ''}') ?? 0,
        'unit': '${r['unit'] ?? ''}',
        'boq_id': _int(r['boq_id']),
        'boq_qty':
            num.tryParse('${r['boq_qty'] ?? ''}') ??
            num.tryParse('${r['quantity'] ?? ''}') ??
            0,
      },
];

List<Map<String, dynamic>> _shaftPayload(dynamic rows) {
  if (rows is! List) return [];
  final filled = rows
      .whereType<Map>()
      .where((r) => r.values.any((v) => '${v ?? ''}'.trim().isNotEmpty))
      .toList();
  return [
    for (final (i, r) in filled.indexed)
      {
        'shaft_no': _int(r['shaft_no']) == 0 ? i + 1 : _int(r['shaft_no']),
        'staff_id': _int(r['staff_id']) == 0 ? i + 1 : _int(r['staff_id']),
        'staff_name': '${r['staff_name'] ?? ''}',
        'staff_number': '${r['staff_number'] ?? ''}',
      },
  ];
}

Map<String, dynamic> _buildItrPayload(
  Map<String, dynamic> formData,
  String projectId,
  Map<String, dynamic>? user,
) {
  final disciplineListRaw = formData['discipline_list'];
  final disciplineLabel =
      (disciplineListRaw is List && disciplineListRaw.isNotEmpty)
      ? disciplineListRaw.first.toString()
      : (formData['discipline'] ?? '').toString();
  final selectedDisciplineApi =
      _disciplineLabelToApi[disciplineLabel] ??
      (disciplineLabel.isEmpty ? 'OTHERS' : disciplineLabel);

  return {
    'project_id': int.tryParse(projectId) ?? projectId,
    'format': (formData['format'] ?? 'lodha').toString(),
    'client_format': (formData['format'] ?? 'lodha').toString(),
    'po_id': _int(formData['po_id']),
    'mir_id': _int(formData['mir_id']),
    'sample_id': formData['sample_id'] ?? '',
    'project_info': {
      'project_name': formData['project_name'] ?? '',
      'project_code': formData['project_code'] ?? '',
      'client_employer': formData['client_employer'] ?? '',
      'pmc_engineer': formData['pmc_engineer'] ?? '',
      'contractor': formData['contractor'] ?? '',
      'vendor_code': formData['vendor_code'] ?? '',
      'material_code': formData['material_code'] ?? '',
      'work_order_no': formData['work_order_no'] ?? '',
    },
    'itr_header': {
      'itr_ref_no': formData['itr_ref_no'] ?? '',
      'rev_no': formData['rev_no'] ?? '',
      'submission_datetime': formData['wir_itr_submission_date_time'] ?? '',
      'inspection_datetime': formData['inspection_date_time'] ?? '',
      'submitted_to': formData['submitted_to'] ?? '',
      'submitted_by': formData['submitted_by'] ?? '',
    },
    'location': {
      'tower_block_ref': formData['tower_block'] ?? '',
      'floor_level': formData['floor'] ?? '',
      'room_area_ref': formData['room_area'] ?? '',
      'grid_reference': formData['grid'] ?? '',
    },
    'discipline': selectedDisciplineApi,
    'quantity': {
      'previous_qty':
          num.tryParse((formData['previous_quantity'] ?? '0').toString()) ?? 0,
      'current_qty':
          num.tryParse((formData['current_quantity'] ?? '0').toString()) ?? 0,
      'cumulative_qty':
          num.tryParse((formData['cumulative_quantity'] ?? '0').toString()) ?? 0,
      'unit': '${formData['quantity_unit'] ?? ''}'.toUpperCase(),
    },
    'description_of_work': formData['description_of_works'] ?? '',
    'work_items': _workItemsPayload(formData['work_items']),
    'shaft_details': _shaftPayload(formData['shaft_details']),
    'attachments': {
      'drawing_attached': _yesNoNaToApi(formData['drawing_attachment']),
      'drawing_ref_no': formData['specific_drawing_ref_no'] ?? '',
      'method_statement_attached': _yesNoNaToApi(
        formData['method_statement_attachment'],
      ),
      'test_certificates_attached': _yesNoNaToApi(
        formData['test_certificates_attachment'],
      ),
      'checklist_attached': _yesNoNaToApi(formData['checklist_attachment']),
      'joint_measurement_attached': _yesNoNaToApi(
        formData['joint_measurement_attachment'],
      ),
    },
    'part_a_contractor': {
      'comments': formData['contractor_manager_comments'] ?? '',
      'ready_for_inspection_date': formData['ready_for_inspection_date'] ?? '',
      'ready_for_inspection_time': formData['ready_for_inspection_time'] ?? '',
      'signed_by': formData['ready_signed_by'] ?? '',
      'other_section_signoffs': [
        {
          'section': 'MEP Clearance',
          'name': formData['mep_clearance_name'] ?? '',
          'signed_date': formData['mep_clearance_date'] ?? '',
          'designation': formData['mep_clearance_designation'] ?? '',
          'signature_url': formData['mep_clearance_signature'] ?? '',
          'comments': formData['mep_clearance_comments'] ?? '',
        },
        {
          'section': 'Surveyor Clearance',
          'name': formData['surveyor_clearance_name'] ?? '',
          'signed_date': formData['surveyor_clearance_date'] ?? '',
          'designation': formData['surveyor_clearance_designation'] ?? '',
          'signature_url': formData['surveyor_clearance_signature'] ?? '',
          'comments': formData['surveyor_clearance_comments'] ?? '',
        },
        {
          'section': 'Interface Clearance',
          'name': formData['interface_clearance_name'] ?? '',
          'signed_date': formData['interface_clearance_date'] ?? '',
          'designation': formData['interface_clearance_designation'] ?? '',
          'signature_url': formData['interface_clearance_signature'] ?? '',
          'comments': formData['interface_clearance_comments'] ?? '',
        },
      ],
    },
    'part_b_lodha_pmc': {
      'comments': formData['comments'] ?? '',
      'inspection_code': formData['result_code'] ?? '',
      'signoffs': [
        {
          'role': 'Engineer/Manager-CIVIL',
          'name': formData['engineer_name'] ?? '',
          'signature_url': formData['engineer_signature'] ?? '',
          'signed_date': formData['engineer_date'] ?? '',
        },
        {
          'role': 'Engineer/Manager-MEP',
          'name': formData['engineer_mep_name'] ?? '',
          'signature_url': formData['engineer_mep_signature'] ?? '',
          'signed_date': formData['engineer_mep_date'] ?? '',
        },
        {
          'role': 'Tower Incharge',
          'name': formData['tower_incharge_name'] ?? '',
          'signature_url': formData['tower_incharge_signature'] ?? '',
          'signed_date': formData['tower_incharge_date'] ?? '',
        },
        {
          'role': 'QAA Department',
          'name': formData['qaa_department_name'] ?? '',
          'signature_url': formData['qaa_department_signature'] ?? '',
          'signed_date': formData['qaa_department_date'] ?? '',
        },
      ],
    },
    'status': formData['status'] ?? 'DRAFT',
    'allowed_values': {
      'discipline': _disciplineLabelToApi.values.toList(),
      'status': _apiStatusOptions,
      'attachments': ['YES', 'NO', 'NA'],
      'inspection_code': const {
        'CODE_1': 'Work may proceed',
        'CODE_2':
            'Conditionally approved. Work may proceed and resubmit incorporating comments',
        'CODE_3': 'Revise and Resubmit. Work may NOT proceed',
        'CODE_4': 'For information and records only. Work may proceed',
      },
    },
    'dynamic_field': [
      {'key': 'Source', 'value': formData['source'] ?? 'Manual'},
      {'key': 'Source File', 'value': formData['source_file_name'] ?? ''},
    ],
    'user_id':
        user?['id']?.toString() ??
        user?['user_id']?.toString() ??
        user?['userId']?.toString(),
    'user_name':
        user?['name']?.toString() ??
        user?['full_name']?.toString() ??
        user?['username']?.toString() ??
        user?['email']?.toString() ??
        '',
  };
}

String _yesNoNaToApi(dynamic value) {
  final v = (value ?? '').toString().trim().toUpperCase();
  if (v == 'YES') return 'YES';
  if (v == 'NO') return 'NO';
  return 'NA';
}

/// Installation Test Report page with PO-like shell and dedicated manual entry route.
class ITRPageFull extends ConsumerStatefulWidget {
  final Object? initialArgs;

  const ITRPageFull({super.key, this.initialArgs});
  @override
  ConsumerState<ITRPageFull> createState() => _ITRPageFullState();
}

class _ITRPageFullState extends ConsumerState<ITRPageFull> {
  bool _isLoading = true;
  String? _error;
  List<ITR> _itrs = [];
  String _searchQuery = '';
  DateTime? _dateFilter;
  int _currentPage = 1;
  final int _itemsPerPage = 10;
  final _searchController = TextEditingController();
  final Map<String, Map<String, String>> _statusDrafts = {};
  final Map<String, bool> _updatingStatusIds = {};
  String _prefillItrRef = '';

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      _loadITRs();
    });
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _loadITRs() async {
    setState(() {
      _isLoading = true;
      _error = null;
    });
    final project = ref.read(projectSessionProvider);
    final projectId = project.selectedProjectId ?? '';

    try {
      final result = projectId.isNotEmpty
          ? await ApiClient.getITRsByProject(projectId)
          : await ApiClient.getAllITRs();
      if (!mounted) return;
      if (result['success'] == true) {
        final data = result['data'] as List;
        final loaded = data.map((e) => ITR.fromJson(e)).toList();
        final nextDrafts = <String, Map<String, String>>{};
        for (final itr in loaded) {
          if (itr.id.isEmpty) continue;
          final existing = _statusDrafts[itr.id] ?? const {};
          final inspectionCode =
              (itr.lodhaPmcData?['result_code'] ??
                      itr.lodhaPmcData?['inspection_code'] ??
                      '')
                  .toString();
          nextDrafts[itr.id] = {
            'status': existing['status'] ?? (itr.status ?? 'DRAFT'),
            'inspectionCode': existing['inspectionCode'] ?? inspectionCode,
            'lodhaPmcComments': existing['lodhaPmcComments'] ?? '',
          };
        }
        setState(() {
          _itrs = loaded;
          _statusDrafts
            ..clear()
            ..addAll(nextDrafts);
          _isLoading = false;
        });
      } else {
        setState(() {
          _itrs = [];
          _isLoading = false;
          _error = result['error']?.toString() ?? 'Failed to load ITRs';
        });
      }
    } catch (e) {
      debugPrint('[ITR] API error: $e');
      if (!mounted) return;
      setState(() {
        _itrs = [];
        _isLoading = false;
        _error = 'Failed to load ITRs';
      });
    }
  }

  DateTime? _itrDate(ITR i) =>
      DateTime.tryParse(i.inspectionDateTime ?? '') ?? i.createdAt;

  List<ITR> get _filteredITRs {
    List<ITR> result = [..._itrs];
    final day = _dateFilter;
    if (day != null) {
      result = result.where((i) {
        final d = _itrDate(i)?.toLocal();
        return d != null &&
            d.year == day.year &&
            d.month == day.month &&
            d.day == day.day;
      }).toList();
    }
    result.sort(
      (a, b) =>
          (_itrDate(b) ?? DateTime(0)).compareTo(_itrDate(a) ?? DateTime(0)),
    );
    if (_searchQuery.isNotEmpty) {
      final query = _searchQuery.toLowerCase();
      result = result
          .where(
            (i) =>
                i.itrRefNo.toLowerCase().contains(query) ||
                (i.projectName?.toLowerCase().contains(query) ?? false) ||
                (i.discipline?.toLowerCase().contains(query) ?? false) ||
                (i.status?.toLowerCase().contains(query) ?? false) ||
                (i.materialCode?.toLowerCase().contains(query) ?? false) ||
                '${i.lodhaPmcData?['inspection_code'] ?? ''}'
                    .toLowerCase()
                    .contains(query),
          )
          .toList();
    }
    return result;
  }

  List<ITR> get _paginatedITRs {
    final start = (_currentPage - 1) * _itemsPerPage;
    final end = start + _itemsPerPage;
    final filtered = _filteredITRs;
    if (start >= filtered.length) return [];
    return filtered.sublist(
      start,
      end > filtered.length ? filtered.length : end,
    );
  }

  int get _totalPages => (_filteredITRs.length / _itemsPerPage).ceil();

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final responsive = Responsive(context);
    final isMobile = responsive.isMobile;
    final project = ref.watch(projectSessionProvider);
    final projectId = project.selectedProjectId;
    final args =
        widget.initialArgs ?? ModalRoute.of(context)?.settings.arguments;
    final argsMap = args is Map
        ? Map<String, dynamic>.from(args)
        : const <String, dynamic>{};
    final manualOnlyMode =
        argsMap['manualOnly'] == true ||
        argsMap['challan_number'] != null ||
        (argsMap['itrId']?.toString().trim().isNotEmpty ?? false);
    final editingItrId = argsMap['itrId']?.toString().trim();
    final formatKey = (argsMap['format']?.toString().trim().isNotEmpty ?? false)
        ? argsMap['format'].toString().trim().toLowerCase()
        : 'lodha';
    final prefillItrRef =
        argsMap['prefill_itr_ref']?.toString() ??
        argsMap['challan_number']?.toString() ??
        _prefillItrRef;
    if (prefillItrRef.isNotEmpty) {
      _prefillItrRef = prefillItrRef;
    }

    return ProtectedRoute(
      title: manualOnlyMode
          ? (editingItrId != null && editingItrId.isNotEmpty
                ? 'Edit ITR'
                : 'Create ITR')
          : 'Installation Test Report',
      route: '/itr',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (manualOnlyMode)
            Align(
              alignment: Alignment.centerLeft,
              child: MadButton(
                text: 'Back to ITR List',
                icon: LucideIcons.arrowLeft,
                variant: ButtonVariant.outline,
                onPressed: () => context.appGo('/itr'),
              ),
            )
          else
            ParityHeader(
              title: 'Installation Test Report',
              description: 'Create and manage installation test reports.',
              actions: [
                IconButton(
                  tooltip: 'Refresh',
                  onPressed: _loadITRs,
                  icon: const Icon(LucideIcons.refreshCw, size: 18),
                ),
                if (canCreate(context.appAuth.user, 'itr'))
                  MadButton(
                    text: 'Create ITR',
                    icon: LucideIcons.filePenLine,
                    variant: ButtonVariant.primary,
                    onPressed: _showCreateFormatDialog,
                  ),
              ],
            ),
          const SizedBox(height: 12),
          Expanded(
            child: manualOnlyMode
                ? _buildManualEntryTab(
                    isDark,
                    projectId,
                    prefillFromArgs: prefillItrRef,
                    editingItrId: editingItrId,
                    format: formatKey,
                  )
                : SingleChildScrollView(
                    child: Column(
                      children: [_buildRecentITRsTab(isDark, isMobile)],
                    ),
                  ),
          ),
        ],
      ),
    );
  }

  Widget _buildManualEntryTab(
    bool isDark,
    String? projectId, {
    String prefillFromArgs = '',
    String? editingItrId,
    String format = 'lodha',
  }) {
    return _ITRManualEntryForm(
      key: ValueKey('itr-form-${editingItrId ?? 'new'}-$format'),
      projectId: projectId ?? '',
      isDark: isDark,
      prefillItrRef: prefillFromArgs.isNotEmpty
          ? prefillFromArgs
          : _prefillItrRef,
      editingItrId: editingItrId,
      format: format,
      onPreview: _showITRPreview,
      onSubmit: _submitITR,
    );
  }

  String _detectItrFormat(ITR itr) {
    final employer = (itr.clientEmployer ?? '').toLowerCase();
    final dyn = itr.dynamicField?.toString().toLowerCase() ?? '';
    if (employer.contains('rust') || dyn.contains('rust')) return 'rustomjee';
    return 'lodha';
  }

  void _showCreateFormatDialog() {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    const formats = [
      (id: 'lodha', title: 'Lodha', subtitle: 'Lodha ITR format', enabled: true),
      (id: 'rustomjee', title: 'Rustomjee', subtitle: 'Rustomjee ITR format', enabled: true),
      (id: 'hiranandani', title: 'Hiranandani', subtitle: 'ITR format coming soon', enabled: false),
    ];
    showDialog(
      context: context,
      builder: (ctx) => Dialog(
        backgroundColor: isDark ? AppTheme.darkCard : Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 440),
          child: Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Select ITR Format',
                            style: AppTheme.display(
                              size: 18,
                              color: isDark
                                  ? AppTheme.darkForeground
                                  : AppTheme.lightForeground,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Choose the client template before creating the ITR.',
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
                      onPressed: () => Navigator.pop(ctx),
                      icon: const Icon(Icons.close),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                for (final f in formats) ...[
                  Opacity(
                    opacity: f.enabled ? 1 : 0.55,
                    child: InkWell(
                      borderRadius: BorderRadius.circular(10),
                      onTap: !f.enabled
                          ? null
                          : () {
                              Navigator.pop(ctx);
                              context.appPush(
                                '/itr/create',
                                extra: {'manualOnly': true, 'format': f.id},
                              );
                            },
                      child: Container(
                        padding: const EdgeInsets.all(14),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(10),
                          border: Border.all(
                            color: isDark
                                ? AppTheme.darkBorder
                                : AppTheme.lightBorder,
                          ),
                          color: isDark
                              ? AppTheme.darkMuted.withValues(alpha: 0.35)
                              : AppTheme.lightMuted.withValues(alpha: 0.4),
                        ),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    f.title,
                                    style: AppTheme.display(
                                      size: 15,
                                      color: isDark
                                          ? AppTheme.darkForeground
                                          : AppTheme.lightForeground,
                                    ),
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    f.subtitle,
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
                            MadBadge(
                              text: f.enabled ? 'Open' : 'Soon',
                              variant: f.enabled
                                  ? BadgeVariant.default_
                                  : BadgeVariant.secondary,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 10),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _previewExistingItr(ITR itr) async {
    Map<String, dynamic> raw = {};
    if (itr.id.isNotEmpty) {
      final res = await ApiClient.getITR(itr.id);
      if (res['success'] == true) {
        raw = extractRecord(res['data'], ['itr']);
      }
    }
    if (!mounted) return;
    final info = raw['project_info'] is Map
        ? Map<String, dynamic>.from(raw['project_info'] as Map)
        : const <String, dynamic>{};
    final head = raw['itr_header'] is Map
        ? Map<String, dynamic>.from(raw['itr_header'] as Map)
        : const <String, dynamic>{};
    final loc = raw['location'] is Map
        ? Map<String, dynamic>.from(raw['location'] as Map)
        : const <String, dynamic>{};
    final qty = raw['quantity'] is Map
        ? Map<String, dynamic>.from(raw['quantity'] as Map)
        : const <String, dynamic>{};
    final con = raw['part_a_contractor'] is Map
        ? Map<String, dynamic>.from(raw['part_a_contractor'] as Map)
        : (itr.contractorPartData ?? const <String, dynamic>{});
    final pmc = raw['part_b_lodha_pmc'] is Map
        ? Map<String, dynamic>.from(raw['part_b_lodha_pmc'] as Map)
        : (itr.lodhaPmcData ?? const <String, dynamic>{});

    final previewMap = <String, dynamic>{
      'po_id': raw['po_id'],
      'mir_id': raw['mir_id'],
      'sample_id': raw['sample_id'],
      'project_name': info['project_name'] ?? itr.projectName,
      'project_code': info['project_code'],
      'client_employer': info['client_employer'] ?? itr.clientEmployer,
      'pmc_engineer': info['pmc_engineer'] ?? itr.pmcEngineer,
      'contractor': info['contractor'] ?? itr.contractor,
      'vendor_code': info['vendor_code'] ?? itr.vendorCode,
      'material_code': info['material_code'] ?? itr.materialCode,
      'work_order_no': info['work_order_no'],
      'itr_ref_no': head['itr_ref_no'] ?? itr.itrRefNo,
      'rev_no': head['rev_no'],
      'wir_itr_submission_date_time':
          head['submission_datetime'] ?? itr.wirItrSubmissionDateTime,
      'inspection_date_time': head['inspection_datetime'] ?? itr.inspectionDateTime,
      'submitted_to': head['submitted_to'] ?? itr.submittedTo,
      'submitted_by': head['submitted_by'] ?? itr.submittedBy,
      'discipline': raw['discipline'] ?? itr.discipline,
      'tower_block': loc['tower_block_ref'],
      'floor': loc['floor_level'],
      'grid': loc['grid_reference'],
      'room_area': loc['room_area_ref'],
      'previous_quantity': qty['previous_qty'],
      'current_quantity': qty['current_qty'],
      'quantity_unit': qty['unit'],
      'description_of_works': raw['description_of_work'],
      'work_items': raw['work_items'],
      'shaft_details': raw['shaft_details'],
      'contractor_manager_comments': con['comments'],
      'ready_for_inspection_date': con['ready_for_inspection_date'],
      'ready_for_inspection_time': con['ready_for_inspection_time'],
      'ready_signed_by': con['signed_by'],
      'comments': pmc['comments'],
      'result_code': pmc['inspection_code'] ?? pmc['result_code'],
    };
    _showITRPreview(previewMap, existingItr: itr);
  }

  void _showITRPreview(Map<String, dynamic> data, {ITR? existingItr}) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    showDialog(
      context: context,
      builder: (ctx) => Dialog(
        backgroundColor: isDark ? AppTheme.darkCard : Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 560, maxHeight: 700),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.all(20),
                child: Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      'ITR Preview',
                      style: AppTheme.display(
                        size: 20,
                        color: isDark
                            ? AppTheme.darkForeground
                            : AppTheme.lightForeground,
                      ),
                    ),
                    IconButton(
                      onPressed: () => Navigator.pop(ctx),
                      icon: const Icon(Icons.close),
                    ),
                  ],
                ),
              ),
              const Divider(height: 1),
              Expanded(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(20),
                  child: _buildPreviewContent(
                    data,
                    isDark,
                    Responsive(ctx).isMobile,
                  ),
                ),
              ),
              const Divider(height: 1),
              Padding(
                padding: const EdgeInsets.all(16),
                child: Align(
                  alignment: Alignment.centerRight,
                  child: Wrap(
                    spacing: 10,
                    runSpacing: 10,
                    alignment: WrapAlignment.end,
                    children: existingItr != null
                        ? [
                            MadButton(
                              text: 'Close',
                              variant: ButtonVariant.outline,
                              onPressed: () => Navigator.pop(ctx),
                            ),
                            MadButton(
                              text: 'Download PDF',
                              icon: LucideIcons.download,
                              onPressed: () {
                                Navigator.pop(ctx);
                                if (existingItr.id.isNotEmpty) {
                                  _downloadItrPdf(existingItr.id);
                                }
                              },
                            ),
                          ]
                        : [
                            MadButton(
                              text: 'Edit',
                              variant: ButtonVariant.outline,
                              onPressed: () => Navigator.pop(ctx),
                            ),
                            MadButton(
                              text: 'Submit',
                              onPressed: () {
                                Navigator.pop(ctx);
                                _submitITR(data);
                              },
                            ),
                          ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildPreviewContent(
    Map<String, dynamic> data,
    bool isDark,
    bool isMobile,
  ) {
    final textStyle = TextStyle(
      fontSize: 13,
      color: isDark
          ? AppTheme.darkMutedForeground
          : AppTheme.lightMutedForeground,
    );
    final valueStyle = const TextStyle(
      fontSize: 14,
      fontWeight: FontWeight.w500,
    );

    Widget section(String title, List<Widget> rows) {
      return Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w600,
              color: isDark
                  ? AppTheme.darkForeground
                  : AppTheme.lightForeground,
            ),
          ),
          const SizedBox(height: 8),
          ...rows,
          const SizedBox(height: 16),
        ],
      );
    }

    Widget row(String label, dynamic value) {
      final v = value?.toString() ?? '-';
      return Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(
              width: isMobile ? 100 : 140,
              child: Text(label, style: textStyle),
            ),
            Expanded(
              child: Text(
                v,
                style: valueStyle,
                overflow: TextOverflow.ellipsis,
                maxLines: 1,
              ),
            ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        section('Project Info and ITR Header', [
          row('PO ID', data['po_id']),
          row('MIR ID', data['mir_id']),
          row('Sample ID', data['sample_id']),
          row('Project Name', data['project_name']),
          row('Project Code', data['project_code']),
          row('Client / Employer', data['client_employer']),
          row('PMC Engineer', data['pmc_engineer']),
          row('Contractor', data['contractor']),
          row('Vendor Code', data['vendor_code']),
          row('Material Code', data['material_code']),
          row('Work Order No.', data['work_order_no']),
          row('ITR Reference No', data['itr_ref_no']),
          row('Revision No', data['rev_no']),
          row(
            'WIR / ITR Submission Date & Time',
            data['wir_itr_submission_date_time'],
          ),
          row('Inspection Date & Time', data['inspection_date_time']),
          row('Submitted To', data['submitted_to']),
          row('Submitted By', data['submitted_by']),
          row('Discipline', data['discipline']),
        ]),
        section('Location, Quantity, and Description of Work', [
          row('Tower / Block Ref', data['tower_block']),
          row('Floor / Level', data['floor']),
          row('Grid Reference', data['grid']),
          row('Room / Area Ref', data['room_area']),
          row('Previous Qty', data['previous_quantity']),
          row('Current Qty', data['current_quantity']),
          row('Quantity Unit', data['quantity_unit']),
          row('Description of Works / Activity', data['description_of_works']),
        ]),
        section('Work Items and Shaft Details', [
          row('Work Items', (data['work_items'] as List?)?.length ?? 0),
          row('Shaft Details', (data['shaft_details'] as List?)?.length ?? 0),
        ]),
        section('Clearances and Sign-off - Part A', [
          row('MEP Clearance', data['mep_clearance_name']),
          row('Surveyor Clearance', data['surveyor_clearance_name']),
          row('Interface Clearance', data['interface_clearance_name']),
          row('Contractor Comments', data['contractor_manager_comments']),
          row('Ready for Inspection Date', data['ready_for_inspection_date']),
          row('Ready for Inspection Time', data['ready_for_inspection_time']),
          row('Signed By', data['ready_signed_by']),
        ]),
        section('Lodha PMC Part', [
          row('Comments', data['comments']),
          row('Result Code', data['result_code']),
          row('Engineer Name', data['engineer_name']),
          row('Engineer MEP Name', data['engineer_mep_name']),
          row('Tower Incharge Name', data['tower_incharge_name']),
          row('QAA Department Name', data['qaa_department_name']),
          row('Date', data['engineer_date']),
        ]),
      ],
    );
  }

  Future<void> _submitITR(Map<String, dynamic> formData) async {
    final project = ref.read(projectSessionProvider);
    final projectId = project.selectedProjectId ?? '';
    if (projectId.isEmpty) {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Select a project before submitting ITR')),
      );
      return;
    }

    final payload = _buildItrPayload(
      formData,
      projectId,
      ref.read(authSessionProvider).user,
    );
    final updateId = (formData['itr_id'] ?? '').toString().trim();
    final result = updateId.isEmpty
        ? await ApiClient.createITR(payload)
        : await ApiClient.updateITR(updateId, payload);
    if (!mounted) return;
    if (result['success'] == true) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            updateId.isEmpty
                ? 'ITR submitted successfully.'
                : 'ITR updated successfully.',
          ),
        ),
      );
      _loadITRs();
      context.appGo('/itr');
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            (result['message'] ?? result['error'] ?? 'Failed to submit ITR')
                .toString(),
          ),
        ),
      );
    }
  }

  Widget _buildRecentITRsTab(bool isDark, bool isMobile) {
    final submittedCount = _itrs
        .where((i) => (i.status ?? '').toUpperCase() == 'SUBMITTED')
        .length;
    final approvedCount = _itrs
        .where((i) => (i.status ?? '').toUpperCase() == 'APPROVED')
        .length;
    final draftCount = _itrs
        .where((i) => (i.status ?? '').toUpperCase() == 'DRAFT')
        .length;

    final content = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                'Recent ITRs',
                style: AppTheme.display(
                  size: 18,
                  color: isDark
                      ? AppTheme.darkForeground
                      : AppTheme.lightForeground,
                ),
              ),
            ),
            MadBadge(
              text: '${_itrs.length} Total',
              variant: BadgeVariant.secondary,
            ),
          ],
        ),
        const SizedBox(height: 12),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            _metricPill(
              isDark: isDark,
              label: 'Submitted',
              value: '$submittedCount',
              icon: LucideIcons.clock3,
              color: const Color(0xFFF59E0B),
            ),
            _metricPill(
              isDark: isDark,
              label: 'Approved',
              value: '$approvedCount',
              icon: LucideIcons.circleCheck,
              color: const Color(0xFF22C55E),
            ),
            _metricPill(
              isDark: isDark,
              label: 'Draft',
              value: '$draftCount',
              icon: LucideIcons.filePenLine,
              color: AppTheme.primaryColor,
            ),
          ],
        ),
        const SizedBox(height: 14),
        if (isMobile)
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              MadSearchInput(
                controller: _searchController,
                hintText: 'Search ITRs...',
                onChanged: (v) => setState(() {
                  _searchQuery = v;
                  _currentPage = 1;
                }),
                onClear: () => setState(() {
                  _searchQuery = '';
                  _currentPage = 1;
                }),
              ),
              const SizedBox(height: 10),
              MadButton(
                text: _dateFilter == null
                    ? 'Filter by date'
                    : '${_dateFilter!.day}/${_dateFilter!.month}/${_dateFilter!.year}',
                icon: LucideIcons.calendar,
                trailingIcon: _dateFilter == null ? null : LucideIcons.x,
                variant: ButtonVariant.outline,
                onPressed: () async {
                  if (_dateFilter != null) {
                    setState(() {
                      _dateFilter = null;
                      _currentPage = 1;
                    });
                    return;
                  }
                  final d = await showDatePicker(
                    context: context,
                    initialDate: DateTime.now(),
                    firstDate: DateTime(2000),
                    lastDate: DateTime(2100),
                  );
                  if (d == null || !mounted) return;
                  setState(() {
                    _dateFilter = d;
                    _currentPage = 1;
                  });
                },
              ),
            ],
          )
        else
          Wrap(
            spacing: 12,
            runSpacing: 12,
            children: [
              SizedBox(
                width: 320,
                child: MadSearchInput(
                  controller: _searchController,
                  hintText: 'Search ITRs...',
                  onChanged: (v) => setState(() {
                    _searchQuery = v;
                    _currentPage = 1;
                  }),
                  onClear: () => setState(() {
                    _searchQuery = '';
                    _currentPage = 1;
                  }),
                ),
              ),
              InputChip(
                avatar: const Icon(LucideIcons.calendar, size: 16),
                label: Text(
                  _dateFilter == null
                      ? 'Filter by date'
                      : '${_dateFilter!.day}/${_dateFilter!.month}/${_dateFilter!.year}',
                ),
                onDeleted: _dateFilter == null
                    ? null
                    : () => setState(() {
                        _dateFilter = null;
                        _currentPage = 1;
                      }),
                onPressed: () async {
                  final d = await showDatePicker(
                    context: context,
                    initialDate: _dateFilter ?? DateTime.now(),
                    firstDate: DateTime(2000),
                    lastDate: DateTime(2100),
                  );
                  if (d == null || !mounted) return;
                  setState(() {
                    _dateFilter = d;
                    _currentPage = 1;
                  });
                },
              ),
            ],
          ),
        const SizedBox(height: 14),
        if (_isLoading)
          const Padding(
            padding: EdgeInsets.all(8),
            child: MadTableSkeleton(rows: 8, columns: 4),
          )
        else if (_error != null)
          _buildErrorState(isDark, _error!)
        else if (_filteredITRs.isEmpty)
          _buildEmptyState(isDark)
        else
          Column(
            children: [
              ...List.generate(_paginatedITRs.length, (index) {
                final itr = _paginatedITRs[index];
                return Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: _buildRecentItrItemCard(itr, isDark, isMobile),
                );
              }),
              if (_totalPages > 1) _buildPagination(isDark),
            ],
          ),
      ],
    );

    if (isMobile) return content;

    return MadCard(
      child: Padding(
        padding: const EdgeInsets.all(20),
        child: content,
      ),
    );
  }

  Widget _metricPill({
    required bool isDark,
    required String label,
    required String value,
    required IconData icon,
    required Color color,
  }) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: (isDark ? AppTheme.darkMuted : AppTheme.lightMuted).withOpacity(
          0.5,
        ),
        borderRadius: BorderRadius.circular(10),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 15, color: color),
          const SizedBox(width: 8),
          Text(
            '$label: ',
            style: TextStyle(
              fontSize: 12,
              color: isDark
                  ? AppTheme.darkMutedForeground
                  : AppTheme.lightMutedForeground,
            ),
          ),
          Text(
            value,
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w700,
              color: color,
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildRecentItrItemCard(ITR itr, bool isDark, bool isMobile) {
    final status = (itr.status ?? '').toUpperCase();
    final variant = status == 'APPROVED' || status == 'CLOSED'
        ? BadgeVariant.default_
        : status == 'UNDER_INSPECTION' || status == 'SUBMITTED'
        ? BadgeVariant.outline
        : status == 'REJECTED'
        ? BadgeVariant.destructive
        : BadgeVariant.secondary;

    final metaStyle = TextStyle(
      fontSize: 12,
      color: isDark
          ? AppTheme.darkMutedForeground
          : AppTheme.lightMutedForeground,
    );

    Widget kv(String key, String value) => Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(key, style: metaStyle),
        const SizedBox(height: 2),
        Text(
          value.isEmpty ? '-' : value,
          maxLines: 1,
          overflow: TextOverflow.ellipsis,
          style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
        ),
      ],
    );

    final resolvedItrNo = itr.itrRefNo.trim().isNotEmpty
        ? itr.itrRefNo.trim()
        : (itr.id.trim().isNotEmpty ? 'ITR-${itr.id.trim()}' : '-');
    final resolvedProject = (itr.projectName ?? '').trim().isNotEmpty
        ? itr.projectName!.trim()
        : (itr.projectId?.trim().isNotEmpty == true
              ? 'Project ${itr.projectId!.trim()}'
              : '-');

    return Container(
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: isDark ? const Color(0xFF111827) : Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(
          color: (isDark ? AppTheme.darkBorder : AppTheme.lightBorder)
              .withOpacity(0.55),
        ),
      ),
      child: Column(
        children: [
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('ITR No', style: metaStyle),
                    const SizedBox(height: 2),
                    Text(
                      resolvedItrNo,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: AppTheme.number(
                        size: 14,
                        color: AppTheme.primaryColor,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              MadBadge(text: itr.status ?? 'Unknown', variant: variant),
              const SizedBox(width: 6),
              MadDropdownMenuButton(
                items: [
                  MadMenuItem(
                    label: 'View Details',
                    icon: LucideIcons.eye,
                    onTap: () => _showITRDetails(itr),
                  ),
                  if (canEdit(context.appAuth.user, 'itr')) MadMenuItem(
                    label: 'Edit',
                    icon: LucideIcons.pencil,
                    onTap: () => context.appPush(
                      '/itr/create',
                      extra: {
                        'manualOnly': true,
                        'itrId': itr.id,
                        'format': _detectItrFormat(itr),
                      },
                    ),
                  ),
                  MadMenuItem(
                    label: 'Preview',
                    icon: LucideIcons.fileText,
                    onTap: () => _previewExistingItr(itr),
                  ),
                  MadMenuItem(
                    label: 'Download PDF',
                    icon: LucideIcons.download,
                    onTap: () {
                      if (itr.id.isNotEmpty) _downloadItrPdf(itr.id);
                    },
                  ),
                  if (canPerform(context.appAuth.user, [...actionKeys('itr', 'approve'), ...actionKeys('itr', 'edit')])) MadMenuItem(
                    label: 'Update Status',
                    icon: LucideIcons.save,
                    onTap: () => _showStatusUpdateDialog(itr),
                  ),
                  if (canPerform(context.appAuth.user, [...actionKeys('itr', 'approve'), ...actionKeys('itr', 'edit')])) MadMenuItem(
                    label: 'Mark Complete',
                    icon: LucideIcons.circleCheck,
                    onTap: () => _markITRComplete(itr),
                  ),
                  if (canDelete(context.appAuth.user, 'itr')) MadMenuItem(
                    label: 'Delete',
                    icon: LucideIcons.trash2,
                    destructive: true,
                    onTap: () => _showDeleteITRConfirmation(itr),
                  ),
                ],
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(child: kv('Project', resolvedProject)),
              const SizedBox(width: 10),
              MadButton(
                text: 'Status Update',
                size: ButtonSize.sm,
                variant: ButtonVariant.secondary,
                onPressed: () => _showStatusUpdateDialog(itr),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildPagination(bool isDark) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        border: Border(
          top: BorderSide(
            color: (isDark ? AppTheme.darkBorder : AppTheme.lightBorder)
                .withOpacity(0.5),
          ),
        ),
      ),
      child: Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(
            'Page $_currentPage of $_totalPages',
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
                size: ButtonSize.sm,
                disabled: _currentPage == 1,
                onPressed: () => setState(() => _currentPage--),
              ),
              const SizedBox(width: 8),
              MadButton(
                icon: LucideIcons.chevronRight,
                variant: ButtonVariant.outline,
                size: ButtonSize.sm,
                disabled: _currentPage >= _totalPages,
                onPressed: () => setState(() => _currentPage++),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildEmptyState(bool isDark) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(48),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              LucideIcons.clipboardCheck,
              size: 64,
              color:
                  (isDark
                          ? AppTheme.darkMutedForeground
                          : AppTheme.lightMutedForeground)
                      .withOpacity(0.3),
            ),
            const SizedBox(height: 24),
            Text(
              'No ITRs yet',
              style: AppTheme.display(
                size: 18,
                color: isDark
                    ? AppTheme.darkForeground
                    : AppTheme.lightForeground,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              'Create an installation test report using the Create ITR flow.',
              style: TextStyle(
                color: isDark
                    ? AppTheme.darkMutedForeground
                    : AppTheme.lightMutedForeground,
              ),
              textAlign: TextAlign.center,
            ),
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
              'Failed to load ITRs',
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
              onPressed: _loadITRs,
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _downloadItrPdf(String id) async {
    try {
      final res = await ApiClient.getJson('/api/itr/${Uri.encodeComponent(id)}');
      if (res['success'] != true) throw Exception(res['error'] ?? 'Unable to load ITR.');
      await shareItrPdf(extractRecord(res['data'], ['itr']), itrId: id);
    } catch (e) {
      if (mounted) showToast(context, e.toString().replaceFirst('Exception: ', ''));
    }
  }

  void _showITRDetails(ITR itr) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    showDialog(
      context: context,
      builder: (context) => Dialog(
        backgroundColor: isDark ? AppTheme.darkCard : Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 500, maxHeight: 560),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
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
                      child: Text(
                        itr.itrRefNo,
                        style: AppTheme.display(
                          size: 20,
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: 'Download PDF',
                      onPressed: itr.id.isEmpty
                          ? null
                          : () => _downloadItrPdf(itr.id),
                      icon: const Icon(Icons.download),
                    ),
                    IconButton(
                      onPressed: () => Navigator.pop(context),
                      icon: const Icon(Icons.close),
                    ),
                  ],
                ),
              ),
              Flexible(
                child: SingleChildScrollView(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      _itrDetailRow(isDark, 'ITR Reference No', itr.itrRefNo),
                      _itrDetailRow(
                        isDark,
                        'Project Name',
                        itr.projectName ?? '-',
                      ),
                      _itrDetailRow(
                        isDark,
                        'Discipline',
                        itr.discipline ?? '-',
                      ),
                      _itrDetailRow(isDark, 'Status', itr.status ?? '-'),
                      _itrDetailRow(
                        isDark,
                        'Client / Employer',
                        itr.clientEmployer ?? '-',
                      ),
                      _itrDetailRow(
                        isDark,
                        'Contractor',
                        itr.contractor ?? '-',
                      ),
                      _itrDetailRow(
                        isDark,
                        'PMC Engineer',
                        itr.pmcEngineer ?? '-',
                      ),
                      _itrDetailRow(
                        isDark,
                        'Vendor Code',
                        itr.vendorCode ?? '-',
                      ),
                      _itrDetailRow(
                        isDark,
                        'Material Code',
                        itr.materialCode ?? '-',
                      ),
                      _itrDetailRow(
                        isDark,
                        'Inspection Date/Time',
                        itr.inspectionDateTime ?? '-',
                      ),
                      _itrDetailRow(
                        isDark,
                        'WIR/ITR Submission Date',
                        itr.wirItrSubmissionDateTime ?? '-',
                      ),
                      _itrDetailRow(
                        isDark,
                        'Submitted To',
                        itr.submittedTo ?? '-',
                      ),
                      _itrDetailRow(
                        isDark,
                        'Submitted By',
                        itr.submittedBy ?? '-',
                      ),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _itrDetailRow(bool isDark, String label, String value) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: TextStyle(
              fontSize: 12,
              color: isDark
                  ? AppTheme.darkMutedForeground
                  : AppTheme.lightMutedForeground,
            ),
          ),
          const SizedBox(height: 4),
          Text(value, style: const TextStyle(fontWeight: FontWeight.w500)),
        ],
      ),
    );
  }

  void _showDeleteITRConfirmation(ITR itr) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    showDialog(
      context: context,
      builder: (context) => AlertDialog(
        backgroundColor: isDark ? AppTheme.darkCard : Colors.white,
        title: const Text('Delete ITR'),
        content: Text(
          'Are you sure you want to delete "${itr.itrRefNo}"? This action cannot be undone.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () async {
              Navigator.pop(context);
              final result = await ApiClient.deleteITR(itr.id);
              if (!mounted) return;
              if (result['success'] == true) _loadITRs();
            },
            child: Text(
              'Delete',
              style: TextStyle(color: Theme.of(context).colorScheme.error),
            ),
          ),
        ],
      ),
    );
  }

  Future<void> _markITRComplete(ITR itr) async {
    final result = await ApiClient.updateITR(itr.id, {'status': 'APPROVED'});
    if (!mounted) return;
    if (result['success'] == true) _loadITRs();
  }

  Future<void> _updateITRStatus(ITR itr) async {
    final key = itr.id;
    if (key.isEmpty) return;
    final draft = _statusDrafts[key] ?? {};
    final status = (draft['status'] ?? '').trim();
    if (status.isEmpty) {
      showToast(context, 'Select a workflow status first');
      return;
    }

    final user = ref.read(authSessionProvider).user;
    setState(() => _updatingStatusIds[key] = true);
    try {
      final result = await ApiClient.updateITRStatus(
        key,
        status: status,
        inspectionCode: draft['inspectionCode'] ?? '',
        lodhaPmcComments: draft['lodhaPmcComments'] ?? '',
        userId:
            user?['id']?.toString() ??
            user?['user_id']?.toString() ??
            user?['userId']?.toString(),
        userName:
            user?['name']?.toString() ??
            user?['full_name']?.toString() ??
            user?['username']?.toString() ??
            user?['email']?.toString(),
      );
      if (!mounted) return;
      if (result['success'] == true) {
        showToast(context, 'Approval workflow status updated');
        await _loadITRs();
      } else {
        showToast(
          context,
          (result['error'] ?? 'Failed to update ITR status').toString(),
        );
      }
    } catch (e) {
      if (!mounted) return;
      showToast(context, e.toString());
    } finally {
      if (mounted) {
        setState(() => _updatingStatusIds[key] = false);
      }
    }
  }

  void _showStatusUpdateDialog(ITR itr) {
    final key = itr.id;
    if (key.isEmpty) return;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final draft =
        _statusDrafts[key] ??
        {
          'status': itr.status ?? 'DRAFT',
          'inspectionCode': '',
          'lodhaPmcComments': '',
        };
    String selectedStatus = draft['status'] ?? 'DRAFT';
    String selectedCode = draft['inspectionCode'] ?? '';
    final commentsController = TextEditingController(
      text: draft['lodhaPmcComments'] ?? '',
    );

    MadFormDialog.show(
      context: context,
      title: 'Update ITR Status',
      maxWidth: 560,
      content: StatefulBuilder(
        builder: (context, setDialogState) {
          return Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Align(
                alignment: Alignment.centerLeft,
                child: Text(
                  'Workflow Status',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w600,
                    color: isDark
                        ? AppTheme.darkForeground
                        : AppTheme.lightForeground,
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: _apiStatusOptions.map((status) {
                  final isSelected = selectedStatus == status;
                  return MadButton(
                    text: status,
                    size: ButtonSize.sm,
                    variant: isSelected
                        ? ButtonVariant.primary
                        : ButtonVariant.outline,
                    onPressed: () {
                      setDialogState(() {
                        selectedStatus = status;
                      });
                    },
                  );
                }).toList(),
              ),
              const SizedBox(height: 16),
              MadSelect<String>(
                labelText: 'Inspection Code',
                value: selectedCode.isEmpty ? null : selectedCode,
                placeholder: 'Select inspection code',
                options: _apiInspectionCodeOptions
                    .map(
                      (e) => MadSelectOption(
                        value: e['value']!,
                        label: '${e['value']} - ${e['label']}',
                      ),
                    )
                    .toList(),
                onChanged: (value) {
                  setDialogState(() {
                    selectedCode = value ?? '';
                  });
                },
              ),
              const SizedBox(height: 16),
              MadTextarea(
                controller: commentsController,
                labelText: 'PMC Comments',
                hintText: 'Enter comments',
                minLines: 2,
              ),
            ],
          );
        },
      ),
      actions: [
        MadButton(
          text: 'Cancel',
          variant: ButtonVariant.outline,
          onPressed: () {
            Navigator.pop(context);
          },
        ),
        MadButton(
          text: _updatingStatusIds[key] == true ? 'Updating...' : 'Update',
          disabled: _updatingStatusIds[key] == true,
          onPressed: () async {
            setState(() {
              _statusDrafts[key] = {
                'status': selectedStatus,
                'inspectionCode': selectedCode,
                'lodhaPmcComments': commentsController.text.trim(),
              };
            });
            Navigator.pop(context);
            await _updateITRStatus(itr);
          },
        ),
      ],
    ).whenComplete(commentsController.dispose);
  }
}

/// Manual entry form for ITR - all sections from React ITR.jsx
class _ITRManualEntryForm extends StatefulWidget {
  final String projectId;
  final bool isDark;
  final String prefillItrRef;
  final String? editingItrId;
  final String format;
  final void Function(Map<String, dynamic>) onPreview;
  final void Function(Map<String, dynamic>) onSubmit;

  const _ITRManualEntryForm({
    super.key,
    required this.projectId,
    required this.isDark,
    required this.prefillItrRef,
    this.editingItrId,
    this.format = 'lodha',
    required this.onPreview,
    required this.onSubmit,
  });

  @override
  State<_ITRManualEntryForm> createState() => _ITRManualEntryFormState();
}

class _ITRManualEntryFormState extends State<_ITRManualEntryForm> {
  final _formKey = GlobalKey<FormState>();

  final _itrRefController = TextEditingController();
  final _projectNameController = TextEditingController();
  final _projectCodeController = TextEditingController();
  final _clientEmployerController = TextEditingController();
  final _contractorController = TextEditingController();
  final _workOrderNoController = TextEditingController();
  final _revNoController = TextEditingController();
  final _submissionDateTimeController = TextEditingController();
  final _inspectionDateTimeController = TextEditingController();
  final _submittedToController = TextEditingController();
  final _submittedByController = TextEditingController();
  final _towerBlockController = TextEditingController();
  final _floorController = TextEditingController();
  final _gridController = TextEditingController();
  final _roomAreaController = TextEditingController();
  final _pmcEngineerController = TextEditingController();
  final _vendorCodeController = TextEditingController();
  final _materialCodeController = TextEditingController();
  final _descriptionController = TextEditingController();
  final _prevQtyController = TextEditingController();
  final _currentQtyController = TextEditingController();
  final _cumulativeQtyController = TextEditingController();
  final _quantityUnitController = TextEditingController();
  final _specificDrawingRefNoController = TextEditingController();
  final _contractorManagerCommentsController = TextEditingController();
  final _readyInspectionDateController = TextEditingController();
  final _readyInspectionTimeController = TextEditingController();
  final _readySignedByController = TextEditingController();
  final _commentsController = TextEditingController();
  final _engineerNameController = TextEditingController();
  final _engineerSignatureController = TextEditingController();
  final _engineerDateController = TextEditingController();
  final _engineerMepNameController = TextEditingController();
  final _engineerMepSignatureController = TextEditingController();
  final _engineerMepDateController = TextEditingController();
  final _towerInchargeNameController = TextEditingController();
  final _towerInchargeSignatureController = TextEditingController();
  final _towerInchargeDateController = TextEditingController();
  final _qaaDepartmentNameController = TextEditingController();
  final _qaaDepartmentSignatureController = TextEditingController();
  final _qaaDepartmentDateController = TextEditingController();

  final List<String> _selectedDisciplines = [];
  String? _drawingAttach;
  String? _testCertAttach;
  String? _methodStatementAttach;
  String? _checklistAttach;
  String? _jointMeasurementAttach;
  final _mepClearanceNameController = TextEditingController();
  final _mepClearanceDateController = TextEditingController();
  final _mepClearanceDesignationController = TextEditingController();
  final _mepClearanceSignatureController = TextEditingController();
  final _mepClearanceCommentsController = TextEditingController();
  final _surveyorClearanceNameController = TextEditingController();
  final _surveyorClearanceDateController = TextEditingController();
  final _surveyorClearanceDesignationController = TextEditingController();
  final _surveyorClearanceSignatureController = TextEditingController();
  final _surveyorClearanceCommentsController = TextEditingController();
  final _interfaceClearanceNameController = TextEditingController();
  final _interfaceClearanceDateController = TextEditingController();
  final _interfaceClearanceDesignationController = TextEditingController();
  final _interfaceClearanceSignatureController = TextEditingController();
  final _interfaceClearanceCommentsController = TextEditingController();
  String? _resultCode;
  String? _selectedProjectId;
  String? _selectedPoId;
  String _workflowStatus = 'DRAFT';
  String? _selectedMirId;
  String? _selectedSampleId;
  bool _loadingOptions = false;
  bool _loadingSampleOptions = false;
  bool _loadingSampleItems = false;
  List<Map<String, dynamic>> _projectOptions = const [];
  List<Map<String, dynamic>> _poOptions = const [];
  List<Map<String, dynamic>> _mirOptions = const [];
  List<Map<String, dynamic>> _sampleOptions = const [];
  final List<Map<String, String>> _workItems = [];
  final List<Map<String, String>> _shaftDetails = [];

  static const List<MadSelectOption<String>> _disciplineOptions = [
    MadSelectOption(value: 'Structural / Civil', label: 'Structural / Civil'),
    MadSelectOption(value: 'Arch / Finishing', label: 'Arch / Finishing'),
    MadSelectOption(value: 'Landscape', label: 'Landscape'),
    MadSelectOption(value: 'Mechanical', label: 'Mechanical'),
    MadSelectOption(value: 'Plumbing', label: 'Plumbing'),
    MadSelectOption(value: 'Electrical', label: 'Electrical'),
    MadSelectOption(value: 'Facade', label: 'Facade'),
    MadSelectOption(value: 'Others', label: 'Others'),
    MadSelectOption(value: 'ID', label: 'ID'),
    MadSelectOption(value: 'Surveying', label: 'Surveying'),
  ];

  static const List<MadSelectOption<String>> _yesNoNaOptions = [
    MadSelectOption(value: 'Yes', label: 'Yes'),
    MadSelectOption(value: 'No', label: 'No'),
    MadSelectOption(value: 'N/A', label: 'N/A'),
  ];

  static const List<MadSelectOption<String>> _resultCodeOptions = [
    MadSelectOption(value: 'CODE_1', label: 'CODE_1 - Work may proceed'),
    MadSelectOption(
      value: 'CODE_2',
      label:
          'CODE_2 - Conditionally approved. Work may proceed and resubmit incorporating comments',
    ),
    MadSelectOption(
      value: 'CODE_3',
      label: 'CODE_3 - Revise and resubmit. Work may NOT proceed',
    ),
    MadSelectOption(
      value: 'CODE_4',
      label: 'CODE_4 - For information and records only. Work may proceed',
    ),
  ];

  @override
  void initState() {
    super.initState();
    final isEdit = (widget.editingItrId ?? '').trim().isNotEmpty;
    if (isEdit) {
      WidgetsBinding.instance.addPostFrameCallback(
        (_) => _loadExistingItr(widget.editingItrId!.trim()),
      );
    } else {
      final formatLabel = widget.format == 'rustomjee' ? 'Rustomjee' : 'Lodha';
      _clientEmployerController.text = formatLabel;
      WidgetsBinding.instance.addPostFrameCallback((_) => _tryLoadDraft());
    }
    _selectedProjectId = widget.projectId.isEmpty ? null : widget.projectId;
    _loadProjectOptions();
    if (_selectedProjectId != null && _selectedProjectId!.isNotEmpty) {
      _loadPoMirOptions(_selectedProjectId!);
      _loadSampleOptions(_selectedProjectId!);
    }
    if (widget.prefillItrRef.isNotEmpty) {
      _itrRefController.text = widget.prefillItrRef;
    }
  }

  String _apiDisciplineToLabel(String raw) {
    final normalized = raw.trim().toUpperCase();
    for (final e in _disciplineLabelToApi.entries) {
      if (e.value == normalized || e.key.toUpperCase() == normalized) {
        return e.key;
      }
    }
    return raw.trim();
  }

  Future<void> _loadExistingItr(String itrId) async {
    try {
      final res = await ApiClient.getITR(itrId);
      if (!mounted || res['success'] != true) return;
      final r = extractRecord(res['data'], ['itr']);
      final info = _map(r['project_info']);
      final head = _map(r['itr_header']);
      final loc = _map(r['location']);
      final qty = _map(r['quantity']);
      final att = _map(r['attachments']);
      final con = _map(r['part_a_contractor']);
      final pmc = _map(r['part_b_lodha_pmc']);
      final signoffs = pmc['signoffs'] is List ? pmc['signoffs'] as List : const [];
      final clearances = con['other_section_signoffs'] is List
          ? con['other_section_signoffs'] as List
          : const [];

      Map<String, dynamic> findSign(String needle) {
        for (final item in signoffs.whereType<Map>()) {
          if ('${item['role'] ?? ''}'.toLowerCase().contains(needle)) {
            return Map<String, dynamic>.from(item);
          }
        }
        return const {};
      }

      Map<String, dynamic> findClearance(String needle) {
        for (final item in clearances.whereType<Map>()) {
          if ('${item['section'] ?? ''}'.toLowerCase().contains(needle)) {
            return Map<String, dynamic>.from(item);
          }
        }
        return const {};
      }

      final civil = findSign('civil');
      final mep = findSign('mep');
      final tower = findSign('tower');
      final qaa = findSign('qaa');
      final mepClr = findClearance('mep');
      final survClr = findClearance('surveyor');
      final intClr = findClearance('interface');

      final rawItems = r['work_items'] is List ? r['work_items'] as List : const [];
      final mappedItems = rawItems
          .whereType<Map>()
          .map((e) => {
                'item_description': '${e['item_description'] ?? e['description'] ?? ''}',
                'size': '${e['size'] ?? ''}',
                'quantity': '${e['quantity'] ?? ''}',
                'unit': '${e['unit'] ?? ''}',
              })
          .toList();

      final rawShaft = r['shaft_details'] is List ? r['shaft_details'] as List : const [];
      final mappedShaft = rawShaft
          .whereType<Map>()
          .map((e) => {
                'shaft_no': '${e['shaft_no'] ?? ''}',
                'staff_id': '${e['staff_id'] ?? ''}',
                'staff_name': '${e['staff_name'] ?? ''}',
                'staff_number': '${e['staff_number'] ?? ''}',
              })
          .toList();

      final rawDisc = r['discipline'];
      final discList = <String>[
        if (rawDisc is List)
          for (final d in rawDisc) _apiDisciplineToLabel('$d')
        else if ('${rawDisc ?? ''}'.trim().isNotEmpty)
          for (final d in '$rawDisc'.split(',')) _apiDisciplineToLabel(d),
      ].where((e) => e.isNotEmpty).toList();

      String normAttach(dynamic v) {
        final up = '${v ?? ''}'.trim().toUpperCase();
        if (up == 'YES' || up == 'TRUE') return 'Yes';
        if (up == 'NO' || up == 'FALSE') return 'No';
        if (up == 'NA' || up == 'N/A') return 'N/A';
        return '';
      }

      setState(() {
        _itrRefController.text = _first([head['itr_ref_no'], r['itr_ref_no']]);
        final pId = _first([r['project_id']]);
        if (pId.isNotEmpty) _selectedProjectId = pId;
        final poId = _first([r['po_id']]);
        if (poId.isNotEmpty && poId != '0') _selectedPoId = poId;
        final mirId = _first([r['mir_id']]);
        if (mirId.isNotEmpty && mirId != '0') _selectedMirId = mirId;
        final sId = _first([r['sample_id']]);
        if (sId.isNotEmpty) _selectedSampleId = sId;
        _projectNameController.text = _first([info['project_name'], r['project_name']]);
        _projectCodeController.text = _first([info['project_code'], r['project_code']]);
        _clientEmployerController.text = _first([info['client_employer'], r['client_employer']]);
        _pmcEngineerController.text = _first([info['pmc_engineer'], r['pmc_engineer']]);
        _contractorController.text = _first([info['contractor'], r['contractor']]);
        _vendorCodeController.text = _first([info['vendor_code'], r['vendor_code']]);
        _materialCodeController.text = _first([info['material_code'], r['material_code']]);
        _workOrderNoController.text = _first([info['work_order_no'], r['work_order_no']]);
        _revNoController.text = _first([head['rev_no']]);
        _submissionDateTimeController.text = _first([head['submission_datetime']]);
        _inspectionDateTimeController.text = _first([head['inspection_datetime']]);
        _submittedToController.text = _first([head['submitted_to']]);
        _submittedByController.text = _first([head['submitted_by']]);
        _towerBlockController.text = _first([loc['tower_block_ref']]);
        _floorController.text = _first([loc['floor_level']]);
        _gridController.text = _first([loc['grid_reference']]);
        _roomAreaController.text = _first([loc['room_area_ref']]);
        _prevQtyController.text = _first([qty['previous_qty']]);
        _currentQtyController.text = _first([qty['current_qty']]);
        _cumulativeQtyController.text = _first([qty['cumulative_qty']]);
        _quantityUnitController.text = _first([qty['unit']]);
        final loadedStatus = _first([r['status']]).toUpperCase();
        if (_apiStatusOptions.contains(loadedStatus)) {
          _workflowStatus = loadedStatus;
        }
        _descriptionController.text = _first([r['description_of_work'], r['description_of_works']]);
        _specificDrawingRefNoController.text = _first([att['drawing_ref_no']]);
        _drawingAttach = normAttach(att['drawing_attached']).isEmpty ? null : normAttach(att['drawing_attached']);
        _testCertAttach = normAttach(att['test_certificates_attached']).isEmpty ? null : normAttach(att['test_certificates_attached']);
        _methodStatementAttach = normAttach(att['method_statement_attached']).isEmpty ? null : normAttach(att['method_statement_attached']);
        _checklistAttach = normAttach(att['checklist_attached']).isEmpty ? null : normAttach(att['checklist_attached']);
        _jointMeasurementAttach = normAttach(att['joint_measurement_attached']).isEmpty ? null : normAttach(att['joint_measurement_attached']);
        _mepClearanceNameController.text = _first([mepClr['name']]);
        _mepClearanceDateController.text = _first([mepClr['signed_date']]);
        _mepClearanceDesignationController.text = _first([mepClr['designation']]);
        _mepClearanceSignatureController.text = _first([mepClr['signature_url']]);
        _mepClearanceCommentsController.text = _first([mepClr['comments']]);
        _surveyorClearanceNameController.text = _first([survClr['name']]);
        _surveyorClearanceDateController.text = _first([survClr['signed_date']]);
        _surveyorClearanceDesignationController.text = _first([survClr['designation']]);
        _surveyorClearanceSignatureController.text = _first([survClr['signature_url']]);
        _surveyorClearanceCommentsController.text = _first([survClr['comments']]);
        _interfaceClearanceNameController.text = _first([intClr['name']]);
        _interfaceClearanceDateController.text = _first([intClr['signed_date']]);
        _interfaceClearanceDesignationController.text = _first([intClr['designation']]);
        _interfaceClearanceSignatureController.text = _first([intClr['signature_url']]);
        _interfaceClearanceCommentsController.text = _first([intClr['comments']]);
        _contractorManagerCommentsController.text = _first([con['comments']]);
        _readyInspectionDateController.text = _first([con['ready_for_inspection_date']]);
        _readyInspectionTimeController.text = _first([con['ready_for_inspection_time']]);
        _readySignedByController.text = _first([con['signed_by']]);
        _commentsController.text = _first([pmc['comments']]);
        _resultCode = _first([pmc['inspection_code'], pmc['result_code']]).isEmpty
            ? null
            : _first([pmc['inspection_code'], pmc['result_code']]);
        _engineerNameController.text = _first([civil['name']]);
        _engineerSignatureController.text = _first([civil['signature_url']]);
        _engineerDateController.text = _first([civil['signed_date']]);
        _engineerMepNameController.text = _first([mep['name']]);
        _engineerMepSignatureController.text = _first([mep['signature_url']]);
        _engineerMepDateController.text = _first([mep['signed_date']]);
        _towerInchargeNameController.text = _first([tower['name']]);
        _towerInchargeSignatureController.text = _first([tower['signature_url']]);
        _towerInchargeDateController.text = _first([tower['signed_date']]);
        _qaaDepartmentNameController.text = _first([qaa['name']]);
        _qaaDepartmentSignatureController.text = _first([qaa['signature_url']]);
        _qaaDepartmentDateController.text = _first([qaa['signed_date']]);
        _selectedDisciplines
          ..clear()
          ..addAll(discList);
        _workItems
          ..clear()
          ..addAll(mappedItems);
        _shaftDetails
          ..clear()
          ..addAll(mappedShaft);
      });
    } catch (_) {}
  }

  Future<void> _loadProjectOptions() async {
    setState(() => _loadingOptions = true);
    try {
      final res = await ApiClient.getProjects();
      if (!mounted) return;
      final data = (res['success'] == true && res['data'] is List)
          ? List<Map<String, dynamic>>.from(
              (res['data'] as List).map((e) => Map<String, dynamic>.from(e)),
            )
          : <Map<String, dynamic>>[];
      setState(() => _projectOptions = data);
    } catch (_) {
      if (!mounted) return;
      setState(() => _projectOptions = const []);
    } finally {
      if (mounted) setState(() => _loadingOptions = false);
    }
  }

  Future<void> _loadPoMirOptions(String projectId) async {
    try {
      final poRes = await ApiClient.getPosByProject(projectId);
      final mirRes = await ApiClient.getMirsByProject(projectId);
      if (!mounted) return;
      setState(() {
        _poOptions = (poRes['success'] == true && poRes['data'] is List)
            ? List<Map<String, dynamic>>.from(
                (poRes['data'] as List).map(
                  (e) => Map<String, dynamic>.from(e),
                ),
              )
            : const [];
        _mirOptions = (mirRes['success'] == true && mirRes['data'] is List)
            ? List<Map<String, dynamic>>.from(
                (mirRes['data'] as List).map(
                  (e) => Map<String, dynamic>.from(e),
                ),
              )
            : const [];
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _poOptions = const [];
        _mirOptions = const [];
      });
    }
  }

  Future<void> _loadSampleOptions(String projectId) async {
    final trimmed = projectId.trim();
    if (trimmed.isEmpty) {
      if (!mounted) return;
      setState(() => _sampleOptions = const []);
      return;
    }

    setState(() => _loadingSampleOptions = true);
    try {
      final res = await ApiClient.getSamplesByProject(trimmed);
      if (!mounted) return;
      final data = (res['success'] == true && res['data'] is List)
          ? List<Map<String, dynamic>>.from(
              (res['data'] as List).map((e) => Map<String, dynamic>.from(e)),
            )
          : <Map<String, dynamic>>[];
      setState(() => _sampleOptions = data);
    } catch (_) {
      if (!mounted) return;
      setState(() => _sampleOptions = const []);
    } finally {
      if (mounted) setState(() => _loadingSampleOptions = false);
    }
  }

  List<Map<String, String>> _mapSampleItems(dynamic rawItems) {
    if (rawItems is! List) return const [];
    return rawItems
        .whereType<Map>()
        .map((entry) {
          final item = Map<String, dynamic>.from(entry);
          final addFields = item['add_fields'] is List
              ? List<Map<String, dynamic>>.from(
                  (item['add_fields'] as List).whereType<Map>().map(
                    (e) => Map<String, dynamic>.from(e),
                  ),
                )
              : <Map<String, dynamic>>[];

          String fieldValue(String key) {
            for (final field in addFields) {
              if (field['key']?.toString().trim() == key) {
                return field['value']?.toString() ?? '';
              }
            }
            return '';
          }

          final description =
              item['description']?.toString().trim().isNotEmpty == true
              ? item['description'].toString().trim()
              : (item['item_description']?.toString().trim().isNotEmpty == true
                    ? item['item_description'].toString().trim()
                    : (item['item_name']?.toString().trim().isNotEmpty == true
                          ? item['item_name'].toString().trim()
                          : fieldValue('description')));
          return {
            'item_description': description,
            'size': (item['specification'] ?? item['size'])?.toString() ?? '',
            'quantity':
                (item['issued_qty'] ?? item['quantity'] ?? item['qty'])
                    ?.toString() ??
                '',
            'unit': item['unit']?.toString() ?? '',
            'boq_id': item['boq_id']?.toString() ?? '',
            'boq_qty':
                (item['boq_issued_qty'] ??
                        item['boq_qty'] ??
                        item['issued_qty'] ??
                        item['quantity'] ??
                        item['qty'])
                    ?.toString() ??
                '',
          };
        })
        .where((item) => item['item_description']!.trim().isNotEmpty)
        .toList();
  }

  static String _first(List<dynamic> values) {
    for (final v in values) {
      final text = v is Map || v is List ? '' : '${v ?? ''}'.trim();
      if (text.isNotEmpty) return text;
    }
    return '';
  }

  static Map<String, dynamic> _map(dynamic v) =>
      v is Map ? Map<String, dynamic>.from(v) : const {};

  static Map<String, dynamic> _record(dynamic data, String key) {
    final m = _map(data);
    if (m[key] is Map) return _map(m[key]);
    if (m['data'] is Map) return _record(m['data'], key);
    return m;
  }

  /// Fills the form from a record; blank values never clear what is typed.
  void _fill(Map<TextEditingController, String> values) {
    values.forEach((controller, value) {
      if (value.isNotEmpty) controller.text = value;
    });
  }

  void _fillFromSample(
    Map<String, dynamic> sample,
    List<Map<String, String>> items,
  ) {
    final loc = _map(sample['location']);
    void ifEmpty(TextEditingController c, String v) {
      if (c.text.trim().isEmpty) c.text = v;
    }

    final tower = _first([loc['block'], sample['building_name']]);
    ifEmpty(_towerBlockController, tower);
    ifEmpty(_floorController, _first([loc['floor']]));
    ifEmpty(_roomAreaController, _first([loc['flat_no']]));
    ifEmpty(
      _descriptionController,
      _first([
        sample['work_done'],
        items.map((i) => i['item_description']).join(', '),
      ]),
    );
    if (_shaftDetails.isEmpty) {
      _shaftDetails.add({
        'shaft_no': '1',
        'staff_id': '',
        'staff_name': tower,
        'staff_number': _first([loc['floor']]),
      });
    }
  }

  Future<void> _applyPo(String? value) async {
    setState(() => _selectedPoId = value);
    if (value == null || value.isEmpty) return;
    final res = await ApiClient.getPoById(value);
    if (!mounted || _selectedPoId != value) return;
    if (res['success'] != true) {
      _autofillFailed('PO');
      return;
    }
    final po = _record(res['data'], 'po');
    final project = _map(po['project']);
    final vendor = _map(po['vendor']);
    final items = po['items'] is List ? po['items'] : po['po_items'];
    final item = items is List && items.isNotEmpty ? _map(items.first) : const {};
    setState(() {
      _fill({
        _projectNameController: _first([po['project_name'], project['project_name'], project['name']]),
        _projectCodeController: _first([po['project_code'], project['project_code'], project['code']]),
        _clientEmployerController: _first([po['company_name'], po['client_name'], _map(po['client'])['name']]),
        _contractorController: _first([po['contact_person'], po['contractor']]),
        _vendorCodeController: _first([po['vendor_code'], vendor['vendor_code'], vendor['id']]),
        _materialCodeController: _first([item['hsn'], item['item_code']]),
        _workOrderNoController: _first([po['order_no'], po['workorder_no'], po['work_order_no']]),
      });
    });
  }

  Future<void> _applyMir(String? value) async {
    setState(() => _selectedMirId = value);
    if (value == null || value.isEmpty) return;
    final res = await ApiClient.getMirById(value);
    if (!mounted || _selectedMirId != value) return;
    if (res['success'] != true) {
      _autofillFailed('MIR');
      return;
    }
    final mir = _record(res['data'], 'mir');
    final project = _map(mir['project']);
    final items = mir['items'];
    final item = items is List && items.isNotEmpty ? _map(items.first) : const {};
    final poId = _first([mir['po_id']]);
    final sampleId = _first([mir['sample_id']]);
    setState(() {
      if (poId.isNotEmpty) _selectedPoId = poId;
      _fill({
        _projectNameController: _first([mir['project_name'], project['project_name'], project['name']]),
        _projectCodeController: _first([mir['project_code'], project['project_code'], project['code']]),
        _clientEmployerController: _first([mir['client_name']]),
        _pmcEngineerController: _first([mir['pmc'], mir['pmc_engineer']]),
        _contractorController: _first([mir['contractor']]),
        _vendorCodeController: _first([mir['vendor_code']]),
        _materialCodeController: _first([mir['material_code'], item['item_code']]),
        _workOrderNoController: _first([mir['work_order_no'], mir['workorder_no']]),
        _submittedToController: _first([_map(mir['request_submission'])['submitted_to']]),
      });
      if (_itrRefController.text.trim().isEmpty) {
        _itrRefController.text = _first([mir['mir_reference_no'], mir['mir_refrence_no']]);
      }
    });
    if (sampleId.isNotEmpty && sampleId != _selectedSampleId) {
      await _handleSampleChanged(sampleId);
    }
  }

  void _autofillFailed(String what) => ScaffoldMessenger.of(context)
      .showSnackBar(SnackBar(content: Text('Unable to load $what details.')));

  Future<void> _handleSampleChanged(String? value) async {
    final sampleValue = (value ?? '').trim();
    if (sampleValue.isEmpty) {
      setState(() {
        _selectedSampleId = null;
        _workItems.clear();
      });
      return;
    }

    setState(() {
      _selectedSampleId = sampleValue;
    });

    final localSample = _sampleOptions.cast<Map<String, dynamic>?>().firstWhere(
      (sample) =>
          (sample?['sample_id'] ?? sample?['id'] ?? '').toString() ==
          sampleValue,
      orElse: () => null,
    );
    final localItems = localSample == null
        ? const <Map<String, String>>[]
        : _mapSampleItems(localSample['item_description']);
    if (localItems.isNotEmpty) {
      setState(() {
        _workItems
          ..clear()
          ..addAll(localItems);
      });
    }

    setState(() => _loadingSampleItems = true);
    try {
      final result = await ApiClient.getSampleById(sampleValue);
      if (!mounted) return;
      if (result['success'] == true) {
        if (_selectedSampleId != sampleValue) return;
        final sample = _record(result['data'], 'sample');
        final items = _mapSampleItems(sample['item_description']);
        setState(() {
          _workItems
            ..clear()
            ..addAll(items);
          _fillFromSample(sample, items);
        });
      }
    } catch (_) {
      // Keep manual rows as-is if sample loading fails.
    } finally {
      if (mounted) setState(() => _loadingSampleItems = false);
    }
  }

  Future<void> _tryLoadDraft() async {
    try {
      final prefs = await SharedPreferences.getInstance();
      final raw = prefs.getString(_itrDraftKey);
      if (raw == null || raw.isEmpty) return;
      final decoded = _decodeDraft(raw);
      if (decoded.isEmpty) return;
      final decodedDisciplinesRaw =
          decoded['discipline_list']?.toString() ?? '';
      final decodedDisciplines = decodedDisciplinesRaw
          .split(',')
          .map((e) => e.trim())
          .where((e) => e.isNotEmpty)
          .toList();
      List<Map<String, String>> decodedWorkItems = [];
      List<Map<String, String>> decodedShaftDetails = [];
      try {
        final workRaw = decoded['work_items_json']?.toString() ?? '';
        if (workRaw.isNotEmpty) {
          final parsed = jsonDecode(workRaw);
          if (parsed is List) {
            decodedWorkItems = parsed
                .map(
                  (e) => Map<String, String>.from(
                    (e as Map).map((k, v) => MapEntry('$k', '${v ?? ''}')),
                  ),
                )
                .toList();
          }
        }
      } catch (_) {}
      try {
        final shaftRaw = decoded['shaft_details_json']?.toString() ?? '';
        if (shaftRaw.isNotEmpty) {
          final parsed = jsonDecode(shaftRaw);
          if (parsed is List) {
            decodedShaftDetails = parsed
                .map(
                  (e) => Map<String, String>.from(
                    (e as Map).map((k, v) => MapEntry('$k', '${v ?? ''}')),
                  ),
                )
                .toList();
          }
        }
      } catch (_) {}
      setState(() {
        _itrRefController.text = decoded['itr_ref_no']?.toString() ?? '';
        _selectedProjectId =
            decoded['project_id']?.toString().isNotEmpty == true
            ? decoded['project_id'].toString()
            : _selectedProjectId;
        _selectedPoId = decoded['po_id']?.toString().isNotEmpty == true
            ? decoded['po_id'].toString()
            : null;
        _selectedMirId = decoded['mir_id']?.toString().isNotEmpty == true
            ? decoded['mir_id'].toString()
            : null;
        _selectedSampleId = decoded['sample_id']?.toString().isNotEmpty == true
            ? decoded['sample_id'].toString()
            : null;
        _projectNameController.text = decoded['project_name']?.toString() ?? '';
        _projectCodeController.text = decoded['project_code']?.toString() ?? '';
        _clientEmployerController.text =
            decoded['client_employer']?.toString() ?? '';
        _contractorController.text = decoded['contractor']?.toString() ?? '';
        _workOrderNoController.text =
            decoded['work_order_no']?.toString() ?? '';
        _revNoController.text = decoded['rev_no']?.toString() ?? '';
        _submissionDateTimeController.text =
            decoded['wir_itr_submission_date_time']?.toString() ?? '';
        _inspectionDateTimeController.text =
            decoded['inspection_date_time']?.toString() ?? '';
        _submittedToController.text = decoded['submitted_to']?.toString() ?? '';
        _submittedByController.text = decoded['submitted_by']?.toString() ?? '';
        _towerBlockController.text = decoded['tower_block']?.toString() ?? '';
        _floorController.text = decoded['floor']?.toString() ?? '';
        _gridController.text = decoded['grid']?.toString() ?? '';
        _roomAreaController.text = decoded['room_area']?.toString() ?? '';
        _pmcEngineerController.text = decoded['pmc_engineer']?.toString() ?? '';
        _vendorCodeController.text = decoded['vendor_code']?.toString() ?? '';
        _materialCodeController.text =
            decoded['material_code']?.toString() ?? '';
        _descriptionController.text =
            decoded['description_of_works']?.toString() ?? '';
        _prevQtyController.text =
            decoded['previous_quantity']?.toString() ?? '';
        _currentQtyController.text =
            decoded['current_quantity']?.toString() ?? '';
        _cumulativeQtyController.text =
            decoded['cumulative_quantity']?.toString() ?? '';
        _quantityUnitController.text =
            decoded['quantity_unit']?.toString() ?? '';
        _specificDrawingRefNoController.text =
            decoded['specific_drawing_ref_no']?.toString() ?? '';
        _contractorManagerCommentsController.text =
            decoded['contractor_manager_comments']?.toString() ?? '';
        _readyInspectionDateController.text =
            decoded['ready_for_inspection_date']?.toString() ?? '';
        _readyInspectionTimeController.text =
            decoded['ready_for_inspection_time']?.toString() ?? '';
        _readySignedByController.text =
            decoded['ready_signed_by']?.toString() ?? '';
        _commentsController.text = decoded['comments']?.toString() ?? '';
        _engineerNameController.text =
            decoded['engineer_name']?.toString() ?? '';
        _engineerSignatureController.text =
            decoded['engineer_signature']?.toString() ?? '';
        _engineerDateController.text =
            decoded['engineer_date']?.toString() ?? '';
        _engineerMepNameController.text =
            decoded['engineer_mep_name']?.toString() ?? '';
        _engineerMepSignatureController.text =
            decoded['engineer_mep_signature']?.toString() ?? '';
        _engineerMepDateController.text =
            decoded['engineer_mep_date']?.toString() ?? '';
        _towerInchargeNameController.text =
            decoded['tower_incharge_name']?.toString() ?? '';
        _towerInchargeSignatureController.text =
            decoded['tower_incharge_signature']?.toString() ?? '';
        _towerInchargeDateController.text =
            decoded['tower_incharge_date']?.toString() ?? '';
        _qaaDepartmentNameController.text =
            decoded['qaa_department_name']?.toString() ?? '';
        _qaaDepartmentSignatureController.text =
            decoded['qaa_department_signature']?.toString() ?? '';
        _qaaDepartmentDateController.text =
            decoded['qaa_department_date']?.toString() ?? '';
        _selectedDisciplines
          ..clear()
          ..addAll(
            decodedDisciplines.isNotEmpty
                ? decodedDisciplines
                : (decoded['discipline']?.toString().isNotEmpty == true
                      ? [decoded['discipline'].toString()]
                      : const []),
          );
        _drawingAttach = decoded['drawing_attachment']?.toString();
        _testCertAttach = decoded['test_certificates_attachment']?.toString();
        _methodStatementAttach = decoded['method_statement_attachment']
            ?.toString();
        _checklistAttach = decoded['checklist_attachment']?.toString();
        _jointMeasurementAttach = decoded['joint_measurement_attachment']
            ?.toString();
        _mepClearanceNameController.text =
            decoded['mep_clearance_name']?.toString() ?? '';
        _mepClearanceDateController.text =
            decoded['mep_clearance_date']?.toString() ?? '';
        _mepClearanceDesignationController.text =
            decoded['mep_clearance_designation']?.toString() ?? '';
        _mepClearanceSignatureController.text =
            decoded['mep_clearance_signature']?.toString() ?? '';
        _mepClearanceCommentsController.text =
            decoded['mep_clearance_comments']?.toString() ?? '';
        _surveyorClearanceNameController.text =
            decoded['surveyor_clearance_name']?.toString() ?? '';
        _surveyorClearanceDateController.text =
            decoded['surveyor_clearance_date']?.toString() ?? '';
        _surveyorClearanceDesignationController.text =
            decoded['surveyor_clearance_designation']?.toString() ?? '';
        _surveyorClearanceSignatureController.text =
            decoded['surveyor_clearance_signature']?.toString() ?? '';
        _surveyorClearanceCommentsController.text =
            decoded['surveyor_clearance_comments']?.toString() ?? '';
        _interfaceClearanceNameController.text =
            decoded['interface_clearance_name']?.toString() ?? '';
        _interfaceClearanceDateController.text =
            decoded['interface_clearance_date']?.toString() ?? '';
        _interfaceClearanceDesignationController.text =
            decoded['interface_clearance_designation']?.toString() ?? '';
        _interfaceClearanceSignatureController.text =
            decoded['interface_clearance_signature']?.toString() ?? '';
        _interfaceClearanceCommentsController.text =
            decoded['interface_clearance_comments']?.toString() ?? '';
        _resultCode = decoded['result_code']?.toString();
        _workItems
          ..clear()
          ..addAll(decodedWorkItems);
        _shaftDetails
          ..clear()
          ..addAll(decodedShaftDetails);
      });
      if (_selectedProjectId != null && _selectedProjectId!.isNotEmpty) {
        _loadPoMirOptions(_selectedProjectId!);
        _loadSampleOptions(_selectedProjectId!);
      }
      if (_itrRefController.text.isEmpty && widget.prefillItrRef.isNotEmpty) {
        setState(() {
          _itrRefController.text = widget.prefillItrRef;
        });
      }
    } catch (_) {}
  }

  Map<String, dynamic> _decodeDraft(String raw) {
    final out = <String, dynamic>{};
    final parts = raw.split(';;');
    for (final p in parts) {
      if (p.isEmpty) continue;
      final idx = p.indexOf('::');
      if (idx == -1) continue;
      final key = p.substring(0, idx);
      final value = p.substring(idx + 2);
      if (value.isNotEmpty) out[key] = value;
    }
    return out;
  }

  @override
  void dispose() {
    _itrRefController.dispose();
    _projectNameController.dispose();
    _projectCodeController.dispose();
    _clientEmployerController.dispose();
    _contractorController.dispose();
    _workOrderNoController.dispose();
    _revNoController.dispose();
    _submissionDateTimeController.dispose();
    _inspectionDateTimeController.dispose();
    _submittedToController.dispose();
    _submittedByController.dispose();
    _towerBlockController.dispose();
    _floorController.dispose();
    _gridController.dispose();
    _roomAreaController.dispose();
    _pmcEngineerController.dispose();
    _vendorCodeController.dispose();
    _materialCodeController.dispose();
    _descriptionController.dispose();
    _prevQtyController.dispose();
    _currentQtyController.dispose();
    _cumulativeQtyController.dispose();
    _quantityUnitController.dispose();
    _specificDrawingRefNoController.dispose();
    _contractorManagerCommentsController.dispose();
    _readyInspectionDateController.dispose();
    _readyInspectionTimeController.dispose();
    _readySignedByController.dispose();
    _commentsController.dispose();
    _engineerNameController.dispose();
    _engineerSignatureController.dispose();
    _engineerDateController.dispose();
    _engineerMepNameController.dispose();
    _engineerMepSignatureController.dispose();
    _engineerMepDateController.dispose();
    _towerInchargeNameController.dispose();
    _towerInchargeSignatureController.dispose();
    _towerInchargeDateController.dispose();
    _qaaDepartmentNameController.dispose();
    _qaaDepartmentSignatureController.dispose();
    _qaaDepartmentDateController.dispose();
    _mepClearanceNameController.dispose();
    _mepClearanceDateController.dispose();
    _mepClearanceDesignationController.dispose();
    _mepClearanceSignatureController.dispose();
    _mepClearanceCommentsController.dispose();
    _surveyorClearanceNameController.dispose();
    _surveyorClearanceDateController.dispose();
    _surveyorClearanceDesignationController.dispose();
    _surveyorClearanceSignatureController.dispose();
    _surveyorClearanceCommentsController.dispose();
    _interfaceClearanceNameController.dispose();
    _interfaceClearanceDateController.dispose();
    _interfaceClearanceDesignationController.dispose();
    _interfaceClearanceSignatureController.dispose();
    _interfaceClearanceCommentsController.dispose();
    super.dispose();
  }

  Map<String, dynamic> _collectData() {
    return {
      if ((widget.editingItrId ?? '').trim().isNotEmpty)
        'itr_id': widget.editingItrId!.trim(),
      'format': widget.format,
      'itr_ref_no': _itrRefController.text.trim(),
      'project_id': _selectedProjectId ?? widget.projectId,
      'po_id': _selectedPoId ?? '',
      'mir_id': _selectedMirId ?? '',
      'sample_id': _selectedSampleId ?? '',
      'status': _workflowStatus,
      'project_name': _projectNameController.text.trim(),
      'project_code': _projectCodeController.text.trim(),
      'discipline': _selectedDisciplines.isNotEmpty
          ? _selectedDisciplines.first
          : '',
      'discipline_list': _selectedDisciplines,
      'client_employer': _clientEmployerController.text.trim(),
      'contractor': _contractorController.text.trim(),
      'work_order_no': _workOrderNoController.text.trim(),
      'rev_no': _revNoController.text.trim(),
      'wir_itr_submission_date_time': _submissionDateTimeController.text.trim(),
      'inspection_date_time': _inspectionDateTimeController.text.trim(),
      'submitted_to': _submittedToController.text.trim(),
      'submitted_by': _submittedByController.text.trim(),
      'tower_block': _towerBlockController.text.trim(),
      'floor': _floorController.text.trim(),
      'grid': _gridController.text.trim(),
      'room_area': _roomAreaController.text.trim(),
      'pmc_engineer': _pmcEngineerController.text.trim(),
      'vendor_code': _vendorCodeController.text.trim(),
      'material_code': _materialCodeController.text.trim(),
      'description_of_works': _descriptionController.text.trim(),
      'previous_quantity': _prevQtyController.text.trim(),
      'current_quantity': _currentQtyController.text.trim(),
      'cumulative_quantity': _cumulativeQtyController.text.trim(),
      'quantity_unit': _quantityUnitController.text.trim(),
      'drawing_attachment': _drawingAttach,
      'test_certificates_attachment': _testCertAttach,
      'specific_drawing_ref_no': _specificDrawingRefNoController.text.trim(),
      'method_statement_attachment': _methodStatementAttach,
      'checklist_attachment': _checklistAttach,
      'joint_measurement_attachment': _jointMeasurementAttach,
      'mep_clearance_name': _mepClearanceNameController.text.trim(),
      'mep_clearance_date': _mepClearanceDateController.text.trim(),
      'mep_clearance_designation': _mepClearanceDesignationController.text
          .trim(),
      'mep_clearance_signature': _mepClearanceSignatureController.text.trim(),
      'mep_clearance_comments': _mepClearanceCommentsController.text.trim(),
      'surveyor_clearance_name': _surveyorClearanceNameController.text.trim(),
      'surveyor_clearance_date': _surveyorClearanceDateController.text.trim(),
      'surveyor_clearance_designation': _surveyorClearanceDesignationController
          .text
          .trim(),
      'surveyor_clearance_signature': _surveyorClearanceSignatureController.text
          .trim(),
      'surveyor_clearance_comments': _surveyorClearanceCommentsController.text
          .trim(),
      'interface_clearance_name': _interfaceClearanceNameController.text.trim(),
      'interface_clearance_date': _interfaceClearanceDateController.text.trim(),
      'interface_clearance_designation':
          _interfaceClearanceDesignationController.text.trim(),
      'interface_clearance_signature': _interfaceClearanceSignatureController
          .text
          .trim(),
      'interface_clearance_comments': _interfaceClearanceCommentsController.text
          .trim(),
      'contractor_manager_comments': _contractorManagerCommentsController.text
          .trim(),
      'ready_for_inspection_date': _readyInspectionDateController.text.trim(),
      'ready_for_inspection_time': _readyInspectionTimeController.text.trim(),
      'ready_signed_by': _readySignedByController.text.trim(),
      'comments': _commentsController.text.trim(),
      'result_code': _resultCode,
      'engineer_name': _engineerNameController.text.trim(),
      'engineer_signature': _engineerSignatureController.text.trim(),
      'engineer_date': _engineerDateController.text.trim(),
      'engineer_mep_name': _engineerMepNameController.text.trim(),
      'engineer_mep_signature': _engineerMepSignatureController.text.trim(),
      'engineer_mep_date': _engineerMepDateController.text.trim(),
      'tower_incharge_name': _towerInchargeNameController.text.trim(),
      'tower_incharge_signature': _towerInchargeSignatureController.text.trim(),
      'tower_incharge_date': _towerInchargeDateController.text.trim(),
      'qaa_department_name': _qaaDepartmentNameController.text.trim(),
      'qaa_department_signature': _qaaDepartmentSignatureController.text.trim(),
      'qaa_department_date': _qaaDepartmentDateController.text.trim(),
      'source': 'Manual',
      'source_file_name': '',
      'work_items': _workItems
          .map((e) => Map<String, dynamic>.from(e))
          .toList(),
      'shaft_details': _shaftDetails
          .map((e) => Map<String, dynamic>.from(e))
          .toList(),
    };
  }

  Map<String, dynamic> collectData() => _collectData();

  Future<void> _saveDraft() async {
    final data = _collectData();
    try {
      final prefs = await SharedPreferences.getInstance();
      final parts = <String>[];
      for (final e in data.entries) {
        if (e.key == 'work_items' || e.key == 'shaft_details') continue;
        if (e.key == 'discipline_list' && e.value is List) {
          final v = (e.value as List).map((x) => x.toString()).join(',');
          if (v.isNotEmpty) parts.add('${e.key}::$v');
          continue;
        }
        if (e.value != null && e.value.toString().isNotEmpty) {
          parts.add('${e.key}::${e.value}');
        }
      }
      if (_workItems.isNotEmpty) {
        parts.add('work_items_json::${jsonEncode(_workItems)}');
      }
      if (_shaftDetails.isNotEmpty) {
        parts.add('shaft_details_json::${jsonEncode(_shaftDetails)}');
      }
      await prefs.setString(_itrDraftKey, parts.join(';;'));
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(const SnackBar(content: Text('Draft saved.')));
    } catch (e) {
      if (!mounted) return;
      ScaffoldMessenger.of(
        context,
      ).showSnackBar(SnackBar(content: Text(e.toString())));
    }
  }

  void _toggleDiscipline(String option) {
    setState(() {
      if (_selectedDisciplines.contains(option)) {
        _selectedDisciplines.remove(option);
      } else {
        _selectedDisciplines.add(option);
      }
    });
  }

  void _addWorkItem() {
    setState(() {
      _workItems.add({
        'item_description': '',
        'size': '',
        'quantity': '',
        'unit': '',
      });
    });
  }

  void _removeWorkItem(int index) {
    if (index < 0 || index >= _workItems.length) return;
    setState(() => _workItems.removeAt(index));
  }

  void _updateWorkItem(int index, String key, String value) {
    if (index < 0 || index >= _workItems.length) return;
    setState(() => _workItems[index][key] = value);
  }

  void _addShaftDetail() {
    setState(() {
      _shaftDetails.add({
        'shaft_no': '',
        'staff_id': '',
        'staff_name': '',
        'staff_number': '',
      });
    });
  }

  void _removeShaftDetail(int index) {
    if (index < 0 || index >= _shaftDetails.length) return;
    setState(() => _shaftDetails.removeAt(index));
  }

  void _updateShaftDetail(int index, String key, String value) {
    if (index < 0 || index >= _shaftDetails.length) return;
    setState(() => _shaftDetails[index][key] = value);
  }

  Widget _dynamicField(
    String label,
    String value,
    ValueChanged<String> onChanged,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w500),
        ),
        const SizedBox(height: 8),
        TextFormField(
          initialValue: value,
          onChanged: onChanged,
          decoration: const InputDecoration(
            contentPadding: EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          ),
        ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final isDark = widget.isDark;
    final isNarrow = MediaQuery.of(context).size.width < 700;
    return SingleChildScrollView(
      padding: EdgeInsets.all(isNarrow ? 12 : 24),
      child: Form(
        key: _formKey,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            MadCard(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Project Info and ITR Header',
                            style: AppTheme.display(
                              size: 16,
                              color: isDark
                                  ? AppTheme.darkForeground
                                  : AppTheme.lightForeground,
                            ),
                          ),
                        ),
                        MadBadge(
                          text: widget.format == 'rustomjee' ? 'Rustomjee' : 'Lodha',
                          variant: BadgeVariant.secondary,
                        ),
                      ],
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _itrRefController,
                      labelText: 'ITR Reference No',
                      hintText: 'ITR-XXX',
                    ),
                    const SizedBox(height: 16),
                    MadSelect<String>(
                      labelText: 'Workflow Status',
                      value: _workflowStatus,
                      options: _apiStatusOptions
                          .map((s) => MadSelectOption(value: s, label: s))
                          .toList(),
                      onChanged: (value) {
                        if (value != null) {
                          setState(() => _workflowStatus = value);
                        }
                      },
                    ),
                    const SizedBox(height: 16),
                    MadSelect<String>(
                      labelText: 'Project ID',
                      value: _selectedProjectId,
                      placeholder: _loadingOptions
                          ? 'Loading projects...'
                          : 'Select project',
                      options: _projectOptions.map((item) {
                        final id = (item['project_id'] ?? item['id'])
                            .toString();
                        final name =
                            (item['project_name'] ??
                                    item['projectName'] ??
                                    'Project $id')
                                .toString();
                        return MadSelectOption(value: id, label: '$id - $name');
                      }).toList(),
                      onChanged: (value) async {
                        if (value == null || value == _selectedProjectId) {
                          return;
                        }
                        setState(() {
                          _selectedProjectId = value;
                          _selectedPoId = null;
                          _selectedMirId = null;
                          _selectedSampleId = null;
                          _workItems.clear();
                        });
                        final selected = _projectOptions.firstWhere(
                          (item) =>
                              (item['project_id'] ?? item['id']).toString() ==
                              value,
                          orElse: () => <String, dynamic>{},
                        );
                        if (selected.isNotEmpty) {
                          _projectNameController.text =
                              (selected['project_name'] ??
                                      selected['projectName'] ??
                                      '')
                                  .toString();
                          _projectCodeController.text =
                              (selected['project_code'] ??
                                      selected['projectCode'] ??
                                      '')
                                  .toString();
                        }
                        await _loadPoMirOptions(value);
                        await _loadSampleOptions(value);
                      },
                    ),
                    const SizedBox(height: 16),
                    MadSelect<String>(
                      labelText: 'PO ID',
                      value: _selectedPoId,
                      placeholder: _selectedProjectId == null
                          ? 'Select project first'
                          : 'Select PO',
                      options: _poOptions.map((item) {
                        final id = (item['po_id'] ?? item['id']).toString();
                        final label =
                            (item['order_no'] ??
                                    item['indent_no'] ??
                                    item['vendor_name'] ??
                                    'PO $id')
                                .toString();
                        return MadSelectOption(
                          value: id,
                          label: '$id - $label',
                        );
                      }).toList(),
                      onChanged: (value) =>
                          _applyPo(value),
                    ),
                    const SizedBox(height: 16),
                    MadSelect<String>(
                      labelText: 'MIR ID',
                      value: _selectedMirId,
                      placeholder: _selectedProjectId == null
                          ? 'Select project first'
                          : 'Select MIR',
                      options: _mirOptions.map((item) {
                        final id = (item['mir_id'] ?? item['id']).toString();
                        final label =
                            (item['mir_refrence_no'] ??
                                    item['challan_no'] ??
                                    'MIR $id')
                                .toString();
                        return MadSelectOption(
                          value: id,
                          label: '$id - $label',
                        );
                      }).toList(),
                      onChanged: (value) =>
                          _applyMir(value),
                    ),
                    const SizedBox(height: 16),
                    MadSelect<String>(
                      labelText: 'Sample ID',
                      value: _selectedSampleId,
                      placeholder: _loadingSampleOptions
                          ? 'Loading samples...'
                          : 'Select sample',
                      searchable: true,
                      options: [
                        ..._sampleOptions.map((item) {
                          final id = (item['sample_id'] ?? item['id'])
                              .toString();
                          final label =
                              (item['sample_name'] ??
                                      item['sample_no'] ??
                                      item['sample_title'] ??
                                      'Sample $id')
                                  .toString();
                          return MadSelectOption(
                            value: id,
                            label: '$id - $label',
                          );
                        }),
                      ],
                      onChanged: (value) async {
                        await _handleSampleChanged(value);
                      },
                    ),
                    if (_loadingSampleItems) ...[
                      const SizedBox(height: 8),
                      Text(
                        'Loading sample items...',
                        style: TextStyle(
                          fontSize: 12,
                          color: isDark
                              ? AppTheme.darkMutedForeground
                              : AppTheme.lightMutedForeground,
                        ),
                      ),
                    ],
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _projectNameController,
                      labelText: 'Project Name',
                      hintText: 'Enter project name',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _projectCodeController,
                      labelText: 'Project Code',
                      hintText: 'Project code',
                    ),
                    const SizedBox(height: 16),
                    Text(
                      'Discipline',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w500,
                        color: isDark
                            ? AppTheme.darkForeground
                            : AppTheme.lightForeground,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: _disciplineOptions
                          .map(
                            (option) => MadButton(
                              text: option.label,
                              size: ButtonSize.sm,
                              variant:
                                  _selectedDisciplines.contains(option.value)
                                  ? ButtonVariant.primary
                                  : ButtonVariant.outline,
                              onPressed: () => _toggleDiscipline(option.value),
                            ),
                          )
                          .toList(),
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _clientEmployerController,
                      labelText: 'Client/Employer',
                      hintText: 'Client or employer name',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _contractorController,
                      labelText: 'Contractor',
                      hintText: 'Contractor name',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _workOrderNoController,
                      labelText: 'Work Order No',
                      hintText: 'Work order number',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _revNoController,
                      labelText: 'Revision No',
                      hintText: 'Revision number',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _submissionDateTimeController,
                      labelText: 'WIR/ITR Submission Date & Time',
                      hintText: 'YYYY-MM-DD HH:mm',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _inspectionDateTimeController,
                      labelText: 'Inspection Date & Time',
                      hintText: 'YYYY-MM-DD HH:mm',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _submittedToController,
                      labelText: 'Submitted To',
                      hintText: 'WIR/ITR submitted to',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _submittedByController,
                      labelText: 'Submitted By',
                      hintText: 'WIR/ITR submitted by',
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            MadCard(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Work Items and Shaft Details',
                            maxLines: 2,
                            softWrap: true,
                            style: AppTheme.display(
                              size: 16,
                              color: isDark
                                  ? AppTheme.darkForeground
                                  : AppTheme.lightForeground,
                            ),
                          ),
                        ),
                        const SizedBox(width: 12),
                        MadButton(
                          text: 'Add Item',
                          size: ButtonSize.sm,
                          variant: ButtonVariant.outline,
                          onPressed: _addWorkItem,
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    if (_workItems.isEmpty)
                      Text(
                        'No work items added.',
                        style: TextStyle(
                          color: isDark
                              ? AppTheme.darkMutedForeground
                              : AppTheme.lightMutedForeground,
                        ),
                      ),
                    ...List.generate(_workItems.length, (index) {
                      final item = _workItems[index];
                      return Container(
                        key: ObjectKey(item),
                        margin: const EdgeInsets.only(bottom: 12),
                        padding: const EdgeInsets.all(12),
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
                            _dynamicField(
                              'Item Description',
                              item['item_description'] ?? '',
                              (v) =>
                                  _updateWorkItem(index, 'item_description', v),
                            ),
                            const SizedBox(height: 10),
                            _dynamicField(
                              'Size',
                              item['size'] ?? '',
                              (v) => _updateWorkItem(index, 'size', v),
                            ),
                            const SizedBox(height: 10),
                            _dynamicField(
                              'Quantity',
                              item['quantity'] ?? '',
                              (v) => _updateWorkItem(index, 'quantity', v),
                            ),
                            const SizedBox(height: 10),
                            _dynamicField(
                              'Unit',
                              item['unit'] ?? '',
                              (v) => _updateWorkItem(index, 'unit', v),
                            ),
                            const SizedBox(height: 10),
                            Align(
                              alignment: Alignment.centerRight,
                              child: MadButton(
                                text: 'Remove',
                                size: ButtonSize.sm,
                                variant: ButtonVariant.destructive,
                                onPressed: () => _removeWorkItem(index),
                              ),
                            ),
                          ],
                        ),
                      );
                    }),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            MadCard(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            'Shaft Details',
                            maxLines: 2,
                            softWrap: true,
                            style: AppTheme.display(
                              size: 16,
                              color: isDark
                                  ? AppTheme.darkForeground
                                  : AppTheme.lightForeground,
                            ),
                          ),
                        ),
                        const SizedBox(width: 12),
                        MadButton(
                          text: 'Add Shaft Row',
                          size: ButtonSize.sm,
                          variant: ButtonVariant.outline,
                          onPressed: _addShaftDetail,
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    if (_shaftDetails.isEmpty)
                      Text(
                        'No shaft rows added.',
                        style: TextStyle(
                          color: isDark
                              ? AppTheme.darkMutedForeground
                              : AppTheme.lightMutedForeground,
                        ),
                      ),
                    ...List.generate(_shaftDetails.length, (index) {
                      final item = _shaftDetails[index];
                      return Container(
                        key: ObjectKey(item),
                        margin: const EdgeInsets.only(bottom: 12),
                        padding: const EdgeInsets.all(12),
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
                            _dynamicField(
                              'Shaft No',
                              item['shaft_no'] ?? '',
                              (v) => _updateShaftDetail(index, 'shaft_no', v),
                            ),
                            const SizedBox(height: 10),
                            _dynamicField(
                              'Staff ID',
                              item['staff_id'] ?? '',
                              (v) => _updateShaftDetail(index, 'staff_id', v),
                            ),
                            const SizedBox(height: 10),
                            _dynamicField(
                              'Staff Name',
                              item['staff_name'] ?? '',
                              (v) => _updateShaftDetail(index, 'staff_name', v),
                            ),
                            const SizedBox(height: 10),
                            _dynamicField(
                              'Staff Number',
                              item['staff_number'] ?? '',
                              (v) =>
                                  _updateShaftDetail(index, 'staff_number', v),
                            ),
                            const SizedBox(height: 10),
                            Align(
                              alignment: Alignment.centerRight,
                              child: MadButton(
                                text: 'Remove',
                                size: ButtonSize.sm,
                                variant: ButtonVariant.destructive,
                                onPressed: () => _removeShaftDetail(index),
                              ),
                            ),
                          ],
                        ),
                      );
                    }),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            MadCard(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Location, Quantity, and Description of Work',
                      style: AppTheme.display(
                        size: 16,
                        color: isDark
                            ? AppTheme.darkForeground
                            : AppTheme.lightForeground,
                      ),
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _towerBlockController,
                      labelText: 'Tower/Block',
                      hintText: 'Tower or block',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _floorController,
                      labelText: 'Floor',
                      hintText: 'Floor',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _gridController,
                      labelText: 'Grid',
                      hintText: 'Grid',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _roomAreaController,
                      labelText: 'Room/Area',
                      hintText: 'Room or area',
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            MadCard(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Clearances and Sign-off - Part A',
                      style: AppTheme.display(
                        size: 16,
                        color: isDark
                            ? AppTheme.darkForeground
                            : AppTheme.lightForeground,
                      ),
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _pmcEngineerController,
                      labelText: 'PMC Engineer',
                      hintText: 'PMC engineer name',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _vendorCodeController,
                      labelText: 'Vendor Code',
                      hintText: 'Vendor code',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _materialCodeController,
                      labelText: 'Material Code',
                      hintText: 'Material code',
                    ),
                    const SizedBox(height: 16),
                    MadTextarea(
                      controller: _descriptionController,
                      labelText: 'Description of Works',
                      hintText: 'Describe the works...',
                      minLines: 3,
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            MadCard(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Quantity',
                      style: AppTheme.display(
                        size: 16,
                        color: isDark
                            ? AppTheme.darkForeground
                            : AppTheme.lightForeground,
                      ),
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _prevQtyController,
                      labelText: 'Previous Quantity',
                      hintText: '0',
                      keyboardType: TextInputType.number,
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _currentQtyController,
                      labelText: 'Current Quantity',
                      hintText: '0',
                      keyboardType: TextInputType.number,
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _cumulativeQtyController,
                      labelText: 'Cumulative Quantity',
                      hintText: '0',
                      keyboardType: TextInputType.number,
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _quantityUnitController,
                      labelText: 'Quantity Unit',
                      hintText: 'NOS',
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            MadCard(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Description and Attachments',
                      style: AppTheme.display(
                        size: 16,
                        color: isDark
                            ? AppTheme.darkForeground
                            : AppTheme.lightForeground,
                      ),
                    ),
                    const SizedBox(height: 16),
                    MadSelect<String>(
                      labelText: 'Drawing',
                      value: _drawingAttach,
                      placeholder: 'Select',
                      options: _yesNoNaOptions,
                      onChanged: (v) => setState(() => _drawingAttach = v),
                    ),
                    const SizedBox(height: 12),
                    MadSelect<String>(
                      labelText: 'Test Certificates',
                      value: _testCertAttach,
                      placeholder: 'Select',
                      options: _yesNoNaOptions,
                      onChanged: (v) => setState(() => _testCertAttach = v),
                    ),
                    const SizedBox(height: 12),
                    MadInput(
                      controller: _specificDrawingRefNoController,
                      labelText: 'Specific Drawing Ref No',
                      hintText: 'Drawing reference',
                    ),
                    const SizedBox(height: 12),
                    MadSelect<String>(
                      labelText: 'Method Statement',
                      value: _methodStatementAttach,
                      placeholder: 'Select',
                      options: _yesNoNaOptions,
                      onChanged: (v) =>
                          setState(() => _methodStatementAttach = v),
                    ),
                    const SizedBox(height: 12),
                    MadSelect<String>(
                      labelText: 'Checklist',
                      value: _checklistAttach,
                      placeholder: 'Select',
                      options: _yesNoNaOptions,
                      onChanged: (v) => setState(() => _checklistAttach = v),
                    ),
                    const SizedBox(height: 12),
                    MadSelect<String>(
                      labelText: 'Joint Measurement Sheet',
                      value: _jointMeasurementAttach,
                      placeholder: 'Select',
                      options: _yesNoNaOptions,
                      onChanged: (v) =>
                          setState(() => _jointMeasurementAttach = v),
                    ),
                    const SizedBox(height: 20),
                    Text(
                      'Clearances',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                        color: isDark
                            ? AppTheme.darkForeground
                            : AppTheme.lightForeground,
                      ),
                    ),
                    const SizedBox(height: 12),
                    MadInput(
                      controller: _mepClearanceNameController,
                      labelText: 'MEP - Name',
                      hintText: 'Name',
                    ),
                    const SizedBox(height: 12),
                    MadInput(
                      controller: _mepClearanceDateController,
                      labelText: 'MEP - Date',
                      hintText: 'Date',
                    ),
                    const SizedBox(height: 12),
                    MadInput(
                      controller: _mepClearanceDesignationController,
                      labelText: 'MEP - Designation',
                      hintText: 'Designation',
                    ),
                    const SizedBox(height: 12),
                    MadInput(
                      controller: _mepClearanceSignatureController,
                      labelText: 'MEP - Signature',
                      hintText: 'Signature/url',
                    ),
                    const SizedBox(height: 12),
                    MadInput(
                      controller: _mepClearanceCommentsController,
                      labelText: 'MEP - Comments',
                      hintText: 'Comments',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _surveyorClearanceNameController,
                      labelText: 'Surveyor - Name',
                      hintText: 'Name',
                    ),
                    const SizedBox(height: 12),
                    MadInput(
                      controller: _surveyorClearanceDateController,
                      labelText: 'Surveyor - Date',
                      hintText: 'Date',
                    ),
                    const SizedBox(height: 12),
                    MadInput(
                      controller: _surveyorClearanceDesignationController,
                      labelText: 'Surveyor - Designation',
                      hintText: 'Designation',
                    ),
                    const SizedBox(height: 12),
                    MadInput(
                      controller: _surveyorClearanceSignatureController,
                      labelText: 'Surveyor - Signature',
                      hintText: 'Signature/url',
                    ),
                    const SizedBox(height: 12),
                    MadInput(
                      controller: _surveyorClearanceCommentsController,
                      labelText: 'Surveyor - Comments',
                      hintText: 'Comments',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _interfaceClearanceNameController,
                      labelText: 'Interface - Name',
                      hintText: 'Name',
                    ),
                    const SizedBox(height: 12),
                    MadInput(
                      controller: _interfaceClearanceDateController,
                      labelText: 'Interface - Date',
                      hintText: 'Date',
                    ),
                    const SizedBox(height: 12),
                    MadInput(
                      controller: _interfaceClearanceDesignationController,
                      labelText: 'Interface - Designation',
                      hintText: 'Designation',
                    ),
                    const SizedBox(height: 12),
                    MadInput(
                      controller: _interfaceClearanceSignatureController,
                      labelText: 'Interface - Signature',
                      hintText: 'Signature/url',
                    ),
                    const SizedBox(height: 12),
                    MadInput(
                      controller: _interfaceClearanceCommentsController,
                      labelText: 'Interface - Comments',
                      hintText: 'Comments',
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            MadCard(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Contractor Part',
                      style: AppTheme.display(
                        size: 16,
                        color: isDark
                            ? AppTheme.darkForeground
                            : AppTheme.lightForeground,
                      ),
                    ),
                    const SizedBox(height: 16),
                    MadTextarea(
                      controller: _contractorManagerCommentsController,
                      labelText: 'Contractor Manager / Engineer Comments',
                      hintText: 'Comments...',
                      minLines: 2,
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _readyInspectionDateController,
                      labelText: 'Ready for Inspection Date',
                      hintText: 'YYYY-MM-DD',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _readyInspectionTimeController,
                      labelText: 'Ready for Inspection Time',
                      hintText: 'HH:mm',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _readySignedByController,
                      labelText: 'Signed By',
                      hintText: 'Name',
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 16),
            MadCard(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Lodha PMC Part',
                      style: AppTheme.display(
                        size: 16,
                        color: isDark
                            ? AppTheme.darkForeground
                            : AppTheme.lightForeground,
                      ),
                    ),
                    const SizedBox(height: 16),
                    MadTextarea(
                      controller: _commentsController,
                      labelText: 'Comments',
                      hintText: 'Comments...',
                      minLines: 3,
                    ),
                    const SizedBox(height: 16),
                    MadSelect<String>(
                      labelText: 'Result Code',
                      value: _resultCode,
                      placeholder: 'Select result',
                      options: _resultCodeOptions,
                      onChanged: (v) => setState(() => _resultCode = v),
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _engineerNameController,
                      labelText: 'Engineer/Manager Civil - Name',
                      hintText: 'Name',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _engineerSignatureController,
                      labelText: 'Engineer/Manager Civil - Signature',
                      hintText: 'Signature/url',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _engineerDateController,
                      labelText: 'Date',
                      hintText: 'Date',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _engineerMepNameController,
                      labelText: 'Engineer/Manager MEP - Name',
                      hintText: 'Name',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _engineerMepSignatureController,
                      labelText: 'Engineer/Manager MEP - Signature',
                      hintText: 'Signature/url',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _engineerMepDateController,
                      labelText: 'Engineer/Manager MEP - Date',
                      hintText: 'Date',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _towerInchargeNameController,
                      labelText: 'Tower Incharge - Name',
                      hintText: 'Name',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _towerInchargeSignatureController,
                      labelText: 'Tower Incharge - Signature',
                      hintText: 'Signature/url',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _towerInchargeDateController,
                      labelText: 'Tower Incharge - Date',
                      hintText: 'Date',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _qaaDepartmentNameController,
                      labelText: 'QAA Department - Name',
                      hintText: 'Name',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _qaaDepartmentSignatureController,
                      labelText: 'QAA Department - Signature',
                      hintText: 'Signature/url',
                    ),
                    const SizedBox(height: 16),
                    MadInput(
                      controller: _qaaDepartmentDateController,
                      labelText: 'QAA Department - Date',
                      hintText: 'Date',
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 24),
            if (isNarrow)
              Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  MadButton(
                    text: 'Save Draft',
                    width: double.infinity,
                    variant: ButtonVariant.outline,
                    icon: LucideIcons.save,
                    onPressed: _saveDraft,
                  ),
                  const SizedBox(height: 10),
                  MadButton(
                    text: 'Preview',
                    width: double.infinity,
                    variant: ButtonVariant.secondary,
                    icon: LucideIcons.eye,
                    onPressed: () => widget.onPreview(_collectData()),
                  ),
                  const SizedBox(height: 10),
                  MadButton(
                    text: (widget.editingItrId ?? '').trim().isNotEmpty
                        ? 'Update ITR'
                        : 'Submit ITR',
                    width: double.infinity,
                    icon: LucideIcons.send,
                    onPressed: () => widget.onSubmit(_collectData()),
                  ),
                ],
              )
            else
              Wrap(
                spacing: 10,
                runSpacing: 10,
                children: [
                  MadButton(
                    text: 'Save Draft',
                    variant: ButtonVariant.outline,
                    icon: LucideIcons.save,
                    onPressed: _saveDraft,
                  ),
                  MadButton(
                    text: 'Preview',
                    variant: ButtonVariant.secondary,
                    icon: LucideIcons.eye,
                    onPressed: () => widget.onPreview(_collectData()),
                  ),
                  MadButton(
                    text: (widget.editingItrId ?? '').trim().isNotEmpty
                        ? 'Update ITR'
                        : 'Submit ITR',
                    icon: LucideIcons.send,
                    onPressed: () => widget.onSubmit(_collectData()),
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}
