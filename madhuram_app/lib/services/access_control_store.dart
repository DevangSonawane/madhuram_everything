class AccessControlStore {
  static Map<String, dynamic>? _extractAccessControl(
    Map<String, dynamic> source,
  ) {
    for (final key in const ['page_access', 'function_access']) {
      if (source[key] is Map) {
        return {
          'pages': source['page_access'] ?? <String, dynamic>{},
          'functions': source['function_access'] ?? <String, dynamic>{},
        };
      }
    }
    if (source['access_control'] is Map<String, dynamic>) {
      return Map<String, dynamic>.from(
        source['access_control'] as Map<String, dynamic>,
      );
    }

    if (source['page_map'] is Map || source['function_map'] is Map) {
      return {
        'pages': source['page_map'] ?? <String, dynamic>{},
        'functions': source['function_map'] ?? <String, dynamic>{},
      };
    }

    if (source['pages'] is Map || source['functions'] is Map) {
      return {
        'pages': source['pages'] ?? <String, dynamic>{},
        'functions': source['functions'] ?? <String, dynamic>{},
      };
    }

    return null;
  }

  static Map<String, dynamic> resolveUserAccessControl(
    Map<String, dynamic> user, {
    Map<String, dynamic>? accessControl,
  }) {
    final source = accessControl != null
        ? (_extractAccessControl(accessControl) ?? accessControl)
        : _extractAccessControl(user);
    if (source == null) return user;

    // Keep the server's own keys (same as the web app) so permission lookups
    // match exactly what the admin granted in Access Control.
    final pages = source['pages'] is Map
        ? Map<String, dynamic>.from(source['pages'] as Map)
        : <String, dynamic>{};
    final functions = source['functions'] is Map
        ? Map<String, dynamic>.from(source['functions'] as Map)
        : <String, dynamic>{};
    return {
      ...user,
      'access_control': {'pages': pages, 'functions': functions},
    };
  }
}
