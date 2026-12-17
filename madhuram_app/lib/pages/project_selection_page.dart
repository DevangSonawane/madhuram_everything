import '../components/parity/project_form_sheet.dart';
import 'dart:io';
import 'dart:convert';
import 'package:flutter/material.dart';
import '../utils/access_control.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:intl/intl.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:http/http.dart' as http;
import '../theme/app_theme.dart';
import '../services/api_client.dart';
import '../services/auth_storage.dart';
import '../services/file_service.dart';
import '../components/layout/main_layout.dart';
import '../components/ui/components.dart';
import '../utils/app_navigation.dart';
import '../utils/responsive.dart';
import '../services/access_control_store.dart';
import '../models/project.dart';
import '../providers/legacy_session_providers.dart';
import '../utils/riverpod_context.dart';

/// Project Selection page - Responsive version
class ProjectSelectionPage extends ConsumerStatefulWidget {
  const ProjectSelectionPage({super.key});

  @override
  ConsumerState<ProjectSelectionPage> createState() => _ProjectSelectionPageState();
}

class _ProjectSelectionPageState extends ConsumerState<ProjectSelectionPage> {
  bool _isLoading = false;
  String? _error;
  List<Project> _projects = [];
  final _search = TextEditingController();
  bool _redirectingToLogin = false;

  @override
  void initState() {
    super.initState();
    _checkAuthAndLoadProjects();
  }

  @override
  void dispose() {
    _search.dispose();
    super.dispose();
  }

  Future<void> _checkAuthAndLoadProjects() async {
    if (!mounted) return;
    if (!context.appAuth.isAuthenticated) {
      _redirectingToLogin = true;
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        context.appGo('/login');
      });
      return;
    }

    await _refreshCurrentUserSession();
    await _loadProjects();
  }

  Future<void> _refreshCurrentUserSession() async {
    final user = context.appAuth.user;
    final rawUserId = user?['user_id'] ?? user?['id'] ?? user?['uid'];
    final userId = rawUserId?.toString().trim() ?? '';
    if (userId.isEmpty) return;

    try {
      final result = await ApiClient.getAccessUser(userId);
      if (!mounted || result['success'] != true) return;

      final data = result['data'];
      if (data is! Map) return;

      final mergedUser = <String, dynamic>{
        if (user != null) ...user,
        ...Map<String, dynamic>.from(data),
      };
      final resolvedUser = AccessControlStore.resolveUserAccessControl(mergedUser);
      await AuthStorage.setUser(resolvedUser);
      context.riverpodContainer.read(authSessionProvider.notifier).sync(
            resolvedUser,
          );
    } catch (_) {
      // Keep the existing session if the refresh fails.
    }
  }

  Future<void> _loadProjects() async {
    if (!mounted) return;
    context.riverpodContainer.read(projectSessionProvider.notifier).sync(
          projects: _projects.map((p) => p.toMap()).toList(),
          selectedProject: context.appProject.selectedProject,
          isLoading: true,
        );
    setState(() {
      _isLoading = true;
      _error = null;
    });

    try {
      final result = await ApiClient.getProjects();

      if (!mounted) return;

      if (result['success'] == true) {
        final data = result['data'];
        // Handle both List and other response formats
        final List<dynamic> projectList = data is List ? data : [];
        final projectMaps = projectList
            .map((e) => e as Map<String, dynamic>)
            .toList();
        final projects = projectMaps.map((e) => Project.fromJson(e)).toList();

        context.riverpodContainer.read(projectSessionProvider.notifier).sync(
              projects: projectMaps,
              selectedProject: context.appProject.selectedProject,
              isLoading: false,
            );
        setState(() {
          _projects = projects;
          _isLoading = false;
          _error = null;
        });
      } else {
        context.riverpodContainer.read(projectSessionProvider.notifier).sync(
              projects: const [],
              selectedProject: context.appProject.selectedProject,
              isLoading: false,
            );
        setState(() {
          _projects = [];
          _isLoading = false;
          _error = result['error']?.toString() ?? 'Failed to load projects';
        });
      }
    } catch (e) {
      debugPrint('[ProjectSelection] API error: $e');
      if (!mounted) return;
      context.riverpodContainer.read(projectSessionProvider.notifier).sync(
            projects: const [],
            selectedProject: context.appProject.selectedProject,
            isLoading: false,
          );
      setState(() {
        _projects = [];
        _isLoading = false;
        _error = 'Failed to load projects';
      });
    }
  }

  void _selectProject(Project project) {
    if (project.id.isEmpty) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(
          content: Text('Project ID is missing. Please try again.'),
          backgroundColor: Colors.red,
        ),
      );
      return;
    }

    // Convert Project to Map for Redux state storage
    final selectedProject = project.toMap();
    context.riverpodContainer.read(projectSessionProvider.notifier).sync(
          projects: _projects.map((p) => p.toMap()).toList(),
          selectedProject: selectedProject,
          isLoading: _isLoading,
        );

    // Save selected project ID to storage for persistence (like React app)
    AuthStorage.setSelectedProjectId(project.id);

    if (!mounted) return;
    context.appGo('/dashboard');

  }

  List<Project> get _filteredProjects {
    var list = _projects;
    final normalizedRole = (_currentUserRole ?? '').toLowerCase();
    final canViewAllProjects = normalizedRole == 'admin' ||
        normalizedRole == 'super_admin' ||
        normalizedRole == 'site_admin';
    final assignedProjectIds = _resolveAssignedProjectIds(
      _currentUserProjectList,
    );

    if (!canViewAllProjects) {
      if (_currentUserProjectList == null) {
        return list;
      }
      if (assignedProjectIds.isEmpty) {
        list = <Project>[];
      } else {
        list = list.where((project) {
          final projectKeys = <String>{
            project.id.toString().trim().toLowerCase(),
            (project.rawData?['project_id'] ?? '')
                .toString()
                .trim()
                .toLowerCase(),
            project.name.toString().trim().toLowerCase(),
            (project.rawData?['project_name'] ?? '')
                .toString()
                .trim()
                .toLowerCase(),
          }..removeWhere((value) => value.isEmpty);
          return projectKeys.any(assignedProjectIds.contains);
        }).toList();
      }
    }
    final q = _search.text.trim().toLowerCase();
    if (q.isNotEmpty) {
      list = list.where((p) => '${p.name} ${p.client ?? ''}'.toLowerCase().contains(q)).toList();
    }
    return list;
  }

  @override
  Widget build(BuildContext context) {
    final auth = ref.watch(authSessionProvider);
    final isAuthenticated = auth.isAuthenticated;

    if (!isAuthenticated || _redirectingToLogin) {
      return const Scaffold(body: SizedBox.shrink());
    }

    return _buildPage(context, auth);
  }

  Widget _buildPage(BuildContext context, AuthSessionView auth) {
    final theme = Theme.of(context);
    final isDark = theme.brightness == Brightness.dark;
    final responsive = Responsive(context);
    _currentUserRole = auth.userRole;
    _currentUserProjectList =
        auth.user?['project_list'] ??
        auth.user?['projectList'] ??
        auth.user?['project'] ??
        auth.user?['projects'] ??
        auth.user?['assigned_projects'] ??
        auth.user?['assignedProjectIds'] ??
        auth.user?['project_ids'];

    return ProtectedRoute(
      title: 'Projects',
      route: '/projects',
      requireProject: false,
      child: _buildMainContent(context, auth, isDark, responsive),
    );
  }

  Widget _buildMainContent(
    BuildContext context,
    AuthSessionView auth,
    bool isDark,
    Responsive responsive,
  ) {
    return RefreshIndicator(
      onRefresh: _loadProjects,
      child: SingleChildScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.only(bottom: 24),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              'Welcome, ${auth.userName ?? 'User'}',
              style: AppTheme.display(
                size: responsive.value(mobile: 24, tablet: 32, desktop: 32),
                color: isDark ? AppTheme.darkForeground : AppTheme.ink950,
              ),
            ),
            const SizedBox(height: 4),
            Text(
              'Select a project to continue to the dashboard.',
              style: TextStyle(fontSize: 15, color: context.mutedForeground),
            ),
            const SizedBox(height: 12),
            Align(
              alignment: Alignment.centerLeft,
              child: Container(
                padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                decoration: BoxDecoration(
                  color: AppTheme.brand50,
                  borderRadius: BorderRadius.circular(99),
                  border: Border.all(color: AppTheme.brand200),
                ),
                child: const Text(
                  'Projects Delivered: 50+',
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
                    color: AppTheme.brand700,
                  ),
                ),
              ),
            ),
            const SizedBox(height: 16),
            if (canCreate(context.appAuth.user, 'project')) ...[
              Row(
                children: [
                  Expanded(
                    child: MadSearchInput(
                      controller: _search,
                      hintText: 'Search projects…',
                      onChanged: (_) => setState(() {}),
                      onClear: () => setState(() {}),
                    ),
                  ),
                  const SizedBox(width: 10),
                  MadButton(
                    icon: LucideIcons.plus,
                    text: responsive.isMobile ? 'New' : 'New Project',
                    onPressed: () => _openProjectForm(),
                  ),
                ],
              ),
            ] else
              MadSearchInput(
                controller: _search,
                hintText: 'Search projects…',
                onChanged: (_) => setState(() {}),
                onClear: () => setState(() {}),
              ),
            const SizedBox(height: 16),
            _buildContent(isDark, responsive, auth.isAdmin),
          ],
        ),
      ),
    );
  }

  Widget _buildContent(bool isDark, Responsive responsive, bool isAdmin) {
    if (_isLoading) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 48),
        child: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              CircularProgressIndicator(),
              SizedBox(height: 16),
              Text('Loading projects...'),
            ],
          ),
        ),
      );
    }

    if (_error != null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                Icons.error_outline,
                size: responsive.value(mobile: 48, tablet: 56, desktop: 64),
                color: Colors.red.withOpacity(0.5),
              ),
              const SizedBox(height: 16),
              Text(
                'Failed to load projects',
                style: AppTheme.display(
                  size: responsive.value(
                    mobile: 16,
                    tablet: 17,
                    desktop: 18,
                  ),
                  color: isDark
                      ? AppTheme.darkForeground
                      : AppTheme.lightForeground,
                ),
              ),
              const SizedBox(height: 8),
              Text(
                _error!,
                style: TextStyle(
                  fontSize: responsive.value(
                    mobile: 13,
                    tablet: 13,
                    desktop: 14,
                  ),
                  color: isDark
                      ? AppTheme.darkMutedForeground
                      : AppTheme.lightMutedForeground,
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 24),
              MadButton(
                icon: LucideIcons.refreshCw,
                text: 'Retry',
                onPressed: _loadProjects,
              ),
            ],
          ),
        ),
      );
    }

    if (_filteredProjects.isEmpty) {
      return _buildEmptyState(isDark, responsive, isAdmin);
    }

    final columns = responsive.value(mobile: 1, tablet: 2, desktop: 3);
    const gap = 20.0;
    return LayoutBuilder(
      builder: (context, box) => Wrap(
        spacing: gap,
        runSpacing: gap,
        children: [
          for (final project in _filteredProjects)
            SizedBox(
              width: (box.maxWidth - gap * (columns - 1)) / columns,
              child: _buildProjectCard(project, isDark, responsive, isAdmin),
            ),
        ],
      ),
    );
  }

  Widget _buildProjectCard(
    Project project,
    bool isDark,
    Responsive responsive,
    bool isAdmin,
  ) {
    final user = context.appAuth.user;
    final raw = project.rawData ?? const {};
    final hasWorkOrder = [
      raw['work_order_file'],
      raw['work_order_file_url'],
      raw['workOrderFile'],
    ].any((v) => (v ?? '').toString().isNotEmpty);
    final started = DateTime.tryParse(project.startDate ?? '')?.toLocal();
    Widget iconButton(IconData icon, String tip, Color color, VoidCallback onTap) =>
        Container(
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(8),
            border: Border.all(
              color: isDark ? AppTheme.darkBorder : AppTheme.lightBorder,
            ),
          ),
          child: IconButton(
            tooltip: tip,
            icon: Icon(icon, size: 16, color: color),
            onPressed: onTap,
            padding: EdgeInsets.zero,
            constraints: const BoxConstraints.tightFor(width: 42, height: 42),
          ),
        );

    return MadCard(
      onTap: () => _selectProject(project),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Container(height: 2, color: AppTheme.brand400),
          Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            project.name,
                            maxLines: 2,
                            overflow: TextOverflow.ellipsis,
                            style: AppTheme.display(
                              color: isDark ? AppTheme.darkForeground : AppTheme.ink950,
                            ),
                          ),
                          if ((project.client ?? '').isNotEmpty)
                            Text(
                              project.client!,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w500,
                                color: context.mutedForeground,
                              ),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 8),
                    StatusBadge(status: project.status ?? 'Planning'),
                  ],
                ),
                const SizedBox(height: 16),
                _buildInfoRow(
                  icon: LucideIcons.mapPin,
                  value: project.location ?? 'No location specified',
                  isDark: isDark,
                  responsive: responsive,
                ),
                const SizedBox(height: 10),
                _buildInfoRow(
                  icon: LucideIcons.calendar,
                  value: 'Started: ${started == null ? (project.startDate ?? '-') : DateFormat('dd/MM/yyyy').format(started)}',
                  isDark: isDark,
                  responsive: responsive,
                ),
                if (hasWorkOrder) ...[
                  const SizedBox(height: 10),
                  const Row(
                    children: [
                      Icon(LucideIcons.fileCheck2, size: 15, color: AppTheme.brand600),
                      SizedBox(width: 8),
                      Text(
                        'Work order attached',
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w500,
                          color: AppTheme.brand600,
                        ),
                      ),
                    ],
                  ),
                ],
                const SizedBox(height: 20),
                Row(
                  children: [
                    Expanded(
                      child: MadButton(
                        text: 'Select Project',
                        onPressed: () => _selectProject(project),
                      ),
                    ),
                    if (canEdit(user, 'project')) ...[
                      const SizedBox(width: 8),
                      iconButton(LucideIcons.pencil, 'Edit project', context.mutedForeground,
                          () => _openProjectForm(projectId: project.id)),
                    ],
                    if (isAdmin || canDelete(user, 'project')) ...[
                      const SizedBox(width: 8),
                      iconButton(LucideIcons.trash2, 'Delete project', AppTheme.lightDestructive,
                          () => _showDeleteProjectConfirm(project)),
                    ],
                  ],
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildInfoRow({
    required IconData icon,
    required String value,
    required bool isDark,
    required Responsive responsive,
  }) {
    return Row(
      children: [
        Icon(
          icon,
          size: responsive.value(mobile: 14, tablet: 15, desktop: 16),
          color: isDark
              ? AppTheme.darkMutedForeground
              : AppTheme.lightMutedForeground,
        ),
        SizedBox(width: responsive.value(mobile: 6, tablet: 7, desktop: 8)),
        Expanded(
          child: Text(
            value,
            style: TextStyle(
              fontSize: responsive.value(mobile: 12, tablet: 13, desktop: 14),
              color: isDark
                  ? AppTheme.darkMutedForeground
                  : AppTheme.lightMutedForeground,
            ),
            overflow: TextOverflow.ellipsis,
          ),
        ),
      ],
    );
  }

  Widget _buildEmptyState(bool isDark, Responsive responsive, bool isAdmin) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              LucideIcons.folderOpen,
              size: responsive.value(mobile: 48, tablet: 56, desktop: 64),
              color:
                  (isDark
                          ? AppTheme.darkMutedForeground
                          : AppTheme.lightMutedForeground)
                      .withOpacity(0.3),
            ),
            SizedBox(
              height: responsive.value(mobile: 16, tablet: 20, desktop: 24),
            ),
            Text(
              _search.text.trim().isEmpty ? 'No projects yet' : 'No projects match your search',
              style: AppTheme.display(
                size: responsive.value(mobile: 16, tablet: 17, desktop: 18),
                color: isDark
                    ? AppTheme.darkForeground
                    : AppTheme.lightForeground,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              isAdmin
                  ? 'Create one to get started.'
                  : 'Please contact an administrator.',
              style: TextStyle(
                fontSize: responsive.value(mobile: 13, tablet: 13, desktop: 14),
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

  Future<void> _openProjectForm({String? projectId}) async {
    final saved = await showProjectFormSheet(
      context,
      projectId: projectId,
      userId: context.appAuth.user?['id']?.toString(),
    );
    if (saved && mounted) _loadProjects();
  }

  void _showDeleteProjectConfirm(Project project) {
    MadDialog.confirm(
      context: context,
      title: 'Delete Project',
      description:
          'Are you sure you want to delete "${project.name}"? This action cannot be undone.',
      confirmText: 'Delete',
      cancelText: 'Cancel',
      destructive: true,
    ).then((confirmed) async {
      if (!confirmed || project.id.isEmpty || !mounted) return;
      final result = await ApiClient.deleteProject(project.id);
      if (!mounted) return;
      if (result['success'] == true) {
        _loadProjects();
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text((result['error'] ?? 'Delete failed').toString()),
            backgroundColor: Colors.red,
          ),
        );
      }
    });
  }


  String? _currentUserRole;
  dynamic _currentUserProjectList;

  Set<String> _resolveAssignedProjectIds(dynamic rawProjectList) {
    List<dynamic> values = const [];
    if (rawProjectList is List) {
      values = rawProjectList;
    } else if (rawProjectList is String && rawProjectList.trim().isNotEmpty) {
      try {
        final parsed = jsonDecode(rawProjectList);
        if (parsed is List) values = parsed;
      } catch (_) {
        values = rawProjectList
            .split(',')
            .map((value) => value.trim())
            .where((value) => value.isNotEmpty)
            .toList();
      }
    }

    final normalized = <String>{};
    for (final entry in values) {
      if (entry == null) continue;
      if (entry is Map) {
        final candidates = [
          entry['id'],
          entry['project_id'],
          entry['name'],
          entry['project_name'],
        ];
        for (final candidate in candidates) {
          final key = (candidate ?? '').toString().trim().toLowerCase();
          if (key.isNotEmpty) normalized.add(key);
        }
      } else {
        final key = entry.toString().trim().toLowerCase();
        if (key.isNotEmpty) normalized.add(key);
      }
    }
    return normalized;
  }

  Future<File?> _downloadCompressedFile(String url, String filename) async {
    try {
      final token = await AuthStorage.getToken();
      final headers = <String, String>{};
      if (token != null && token.isNotEmpty) {
        headers['Authorization'] = 'Bearer $token';
      }
      final uri = Uri.parse(
        url.startsWith('http') ? url : ApiClient.getApiFileUrl(url),
      );
      final response = await http.get(uri, headers: headers);
      if (response.statusCode >= 200 && response.statusCode < 300) {
        final dir = await FileService.getTempDirectory();
        final file = File('${dir.path}/$filename');
        await file.writeAsBytes(response.bodyBytes);
        return file;
      }
    } catch (_) {}
    return null;
  }
}
