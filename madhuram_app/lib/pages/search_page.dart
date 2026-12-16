// Global search, ported from the web app's SearchPage.jsx: find projects and
// vendors across the workspace.
import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/parity_kit.dart';
import '../services/api_client.dart';
import '../services/auth_storage.dart';
import '../providers/legacy_session_providers.dart';
import '../utils/app_navigation.dart';
import '../utils/riverpod_context.dart';

class SearchPage extends StatefulWidget {
  const SearchPage({super.key});

  @override
  State<SearchPage> createState() => _SearchPageState();
}

class _SearchPageState extends State<SearchPage> {
  final _query = TextEditingController();
  List<Map<String, dynamic>> _vendors = [];

  @override
  void initState() {
    super.initState();
    _loadVendors();
  }

  @override
  void dispose() {
    _query.dispose();
    super.dispose();
  }

  Future<void> _loadVendors() async {
    final result = await ApiClient.getVendors();
    if (!mounted || result['success'] != true) return;
    setState(() => _vendors = extractList(result['data'], ['vendors']));
  }

  Future<void> _openProject(Map<String, dynamic> project) async {
    final id = pickFirst([project['id'], project['project_id']]);
    final session = context.appProject;
    context.riverpodContainer.read(projectSessionProvider.notifier).sync(
          projects: session.projects,
          selectedProject: project,
          isLoading: false,
        );
    await AuthStorage.setSelectedProjectId(id);
    if (!mounted) return;
    context.appGo('/dashboard');
  }

  @override
  Widget build(BuildContext context) {
    final q = _query.text.trim().toLowerCase();
    final projects = context.appProject.projects;
    final matchedProjects = q.isEmpty
        ? const <Map<String, dynamic>>[]
        : projects
            .where((p) => pickFirst([p['name'], p['project_name']]).toLowerCase().contains(q))
            .toList();
    final matchedVendors = q.isEmpty
        ? const <Map<String, dynamic>>[]
        : _vendors
            .where((v) => '${pickFirst([v['vendor_name'], v['name']])} ${pickFirst([v['company_name']])}'
                .toLowerCase()
                .contains(q))
            .toList();

    return ProtectedRoute(
      title: 'Search',
      route: '/search',
      requireProject: false,
      child: ListView(
        children: [
          const ParityHeader(
            title: 'Search',
            description: 'Find projects and vendors across the workspace.',
          ),
          ParitySearchField(controller: _query, hint: 'Search anything…', onChanged: (_) => setState(() {})),
          if (q.isNotEmpty && matchedProjects.isNotEmpty) ...[
            const ParitySectionTitle('Projects'),
            for (final p in matchedProjects)
              ParityCard(
                onTap: () => _openProject(p),
                child: Row(children: [
                  const Icon(LucideIcons.briefcase, size: 16),
                  const SizedBox(width: 10),
                  Expanded(child: Text(pickOr([p['name'], p['project_name']]), style: TextStyle(color: context.fg))),
                  Icon(LucideIcons.chevronRight, size: 16, color: context.mutedFg),
                ]),
              ),
          ],
          if (q.isNotEmpty && matchedVendors.isNotEmpty) ...[
            const ParitySectionTitle('Vendors'),
            for (final v in matchedVendors)
              ParityCard(
                child: Row(children: [
                  const Icon(LucideIcons.building2, size: 16),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Text(
                      [pickOr([v['vendor_name'], v['name']]), pickFirst([v['company_name']])]
                          .where((e) => e.isNotEmpty)
                          .join(' — '),
                      style: TextStyle(color: context.fg),
                    ),
                  ),
                ]),
              ),
          ],
          if (q.isNotEmpty && matchedProjects.isEmpty && matchedVendors.isEmpty)
            ParityMessage(message: 'No results for "${_query.text}".'),
        ],
      ),
    );
  }
}
