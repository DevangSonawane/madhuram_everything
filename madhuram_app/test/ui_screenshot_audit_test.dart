import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:google_fonts/google_fonts.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'package:madhuram_app/pages/access_control_page.dart';
import 'package:madhuram_app/pages/activity_history_page.dart';
import 'package:madhuram_app/pages/add_inventory_page.dart';
import 'package:madhuram_app/pages/attendance_page.dart';
import 'package:madhuram_app/pages/attendance_register_page.dart';
import 'package:madhuram_app/pages/boq_bulk_edit_page.dart';
import 'package:madhuram_app/pages/boq_page.dart';
import 'package:madhuram_app/pages/challan_form_page.dart';
import 'package:madhuram_app/pages/challans_page.dart';
import 'package:madhuram_app/pages/dashboard_page.dart';
import 'package:madhuram_app/pages/installations_page.dart';
import 'package:madhuram_app/pages/inventory_history_page.dart';
import 'package:madhuram_app/pages/itr_page_full.dart';
import 'package:madhuram_app/pages/login_page.dart';
import 'package:madhuram_app/pages/mir_form_page.dart';
import 'package:madhuram_app/pages/mir_page.dart';
import 'package:madhuram_app/pages/my_attendance_page.dart';
import 'package:madhuram_app/pages/notifications_page.dart';
import 'package:madhuram_app/pages/profile_page.dart';
import 'package:madhuram_app/pages/project_selection_page.dart';
import 'package:madhuram_app/pages/purchase_order_form_page.dart';
import 'package:madhuram_app/pages/purchase_orders_page.dart';
import 'package:madhuram_app/pages/purchase_request_form_page.dart';
import 'package:madhuram_app/pages/purchase_requests_page.dart';
import 'package:madhuram_app/pages/quantity_form_page.dart';
import 'package:madhuram_app/pages/quantity_list_page.dart';
import 'package:madhuram_app/pages/ra_billing_page.dart';
import 'package:madhuram_app/pages/sample_preview_page.dart';
import 'package:madhuram_app/pages/search_page.dart';
import 'package:madhuram_app/pages/user_management_page.dart';
import 'package:madhuram_app/pages/vendor_comparison_form_page.dart';
import 'package:madhuram_app/pages/vendor_comparison_page.dart';
import 'package:madhuram_app/pages/vendor_comparisons_page.dart';
import 'package:madhuram_app/pages/vendor_price_list_create_page.dart';
import 'package:madhuram_app/pages/vendor_price_lists_page.dart';
import 'package:madhuram_app/pages/vendors_page.dart';
import 'package:madhuram_app/providers/legacy_session_providers.dart';
import 'package:madhuram_app/theme/app_theme.dart';

class _MockHttpOverrides extends HttpOverrides {
  @override
  HttpClient createHttpClient(SecurityContext? context) => _MockHttpClient();
}

class _MockHttpClient implements HttpClient {
  @override
  bool autoUncompress = true;
  @override
  Duration? connectionTimeout;
  @override
  Duration idleTimeout = const Duration(seconds: 15);
  @override
  int? maxConnectionsPerHost;
  @override
  String? userAgent;

  @override
  Future<HttpClientRequest> openUrl(String method, Uri url) async =>
      _MockHttpClientRequest(url);

  @override
  Future<HttpClientRequest> getUrl(Uri url) => openUrl('GET', url);

  @override
  Future<HttpClientRequest> postUrl(Uri url) => openUrl('POST', url);

  @override
  Future<HttpClientRequest> putUrl(Uri url) => openUrl('PUT', url);

  @override
  Future<HttpClientRequest> deleteUrl(Uri url) => openUrl('DELETE', url);

  @override
  Future<HttpClientRequest> patchUrl(Uri url) => openUrl('PATCH', url);

  @override
  Future<HttpClientRequest> open(
    String method,
    String host,
    int port,
    String path,
  ) => openUrl(method, Uri(scheme: 'https', host: host, port: port, path: path));

  @override
  void close({bool force = false}) {}

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _MockHttpClientRequest implements HttpClientRequest {
  final Uri url;
  final _headers = _MockHttpHeaders();
  _MockHttpClientRequest(this.url);

  @override
  HttpHeaders get headers => _headers;

  @override
  Encoding encoding = utf8;

  @override
  bool followRedirects = true;

  @override
  int maxRedirects = 5;

  @override
  bool persistentConnection = true;

  @override
  int contentLength = -1;

  @override
  bool bufferOutput = true;

  @override
  void add(List<int> data) {}

  @override
  Future<void> addStream(Stream<List<int>> stream) async {
    await stream.drain<void>();
  }

  @override
  void write(Object? object) {}

  @override
  Future<HttpClientResponse> close() async {
    final payload = _mockPayloadFor(url.path);
    final bytes = utf8.encode(jsonEncode(payload));
    return _MockHttpClientResponse(bytes);
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _MockHttpHeaders implements HttpHeaders {
  final Map<String, List<String>> _map = {};

  @override
  void set(String name, Object value, {bool preserveHeaderCase = false}) {
    _map[name.toLowerCase()] = [value.toString()];
  }

  @override
  void add(String name, Object value, {bool preserveHeaderCase = false}) {
    _map.putIfAbsent(name.toLowerCase(), () => []).add(value.toString());
  }

  @override
  String? value(String name) => _map[name.toLowerCase()]?.firstOrNull;

  @override
  List<String>? operator [](String name) => _map[name.toLowerCase()];

  @override
  void forEach(void Function(String name, List<String> values) action) {
    _map.forEach(action);
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

class _MockHttpClientResponse extends Stream<List<int>>
    implements HttpClientResponse {
  final List<int> _bytes;
  _MockHttpClientResponse(this._bytes);

  @override
  int get statusCode => 200;

  @override
  int get contentLength => _bytes.length;

  @override
  HttpHeaders get headers => _MockHttpHeaders()
    ..set('content-type', 'application/json; charset=utf-8');

  @override
  bool get isRedirect => false;

  @override
  bool get persistentConnection => false;

  @override
  String get reasonPhrase => 'OK';

  @override
  List<RedirectInfo> get redirects => const [];

  @override
  HttpClientResponseCompressionState get compressionState =>
      HttpClientResponseCompressionState.notCompressed;

  @override
  StreamSubscription<List<int>> listen(
    void Function(List<int> event)? onData, {
    Function? onError,
    void Function()? onDone,
    bool? cancelOnError,
  }) {
    return Stream<List<int>>.value(_bytes).listen(
      onData,
      onError: onError,
      onDone: onDone,
      cancelOnError: cancelOnError,
    );
  }

  @override
  dynamic noSuchMethod(Invocation invocation) => null;
}

bool _mockEmptyBoq = false;

dynamic _mockPayloadFor(String path) {
  if (path.startsWith('/api/dashboard/stats')) {
    return {
      'stats': {
        'vendors': {'total': 18, 'last_30_days': 4},
        'pos': {'total': 42, 'last_30_days': 9},
        'samples': {'total': 14, 'last_30_days': 3},
        'mirs': {'total': 29, 'last_30_days': 7},
        'itrs': {'total': 33, 'last_30_days': 11},
      },
    };
  }
  if (path.startsWith('/api/dashboard/activity') ||
      path.startsWith('/api/history') ||
      path.contains('history')) {
    return {
      'activities': [
        {
          'id': '1',
          'performed_by_name': 'Devang Sonawane',
          'action': 'created',
          'entity_type': 'po',
          'entity_name': 'PO-2026-041',
          'created_at': '2026-12-16T09:30:00Z',
        },
        {
          'id': '2',
          'performed_by_name': 'Site Engineer',
          'action': 'updated',
          'entity_type': 'mir',
          'entity_name': 'MIR-108',
          'created_at': '2026-12-15T14:20:00Z',
        },
      ],
    };
  }
  if (path == '/api/projects' || path.startsWith('/api/projects/')) {
    if (path == '/api/projects') {
      return [
        {
          'id': '101',
          'project_id': '101',
          'name': 'Lodha Bellagio Tower A - Plumbing & Fire',
          'client': 'Lodha Developers Ltd',
          'location': 'Powai, Mumbai 400076',
          'status': 'Active',
          'start_date': '2026-01-15',
          'floor': '24',
          'flats': '8',
          'builder': 'lodha',
        },
        {
          'id': '102',
          'project_id': '102',
          'name': 'Hiranandani Gardens Wing C',
          'client': 'Hiranandani Constructions',
          'location': 'Thane West',
          'status': 'Planning',
          'start_date': '2026-03-01',
          'floor': '18',
          'flats': '6',
          'builder': 'hiranandani',
        },
      ];
    }
    return {
      'project': {
        'id': '101',
        'name': 'Lodha Bellagio Tower A - Plumbing & Fire',
        'client': 'Lodha Developers Ltd',
        'builder': 'lodha',
      },
    };
  }
  if (path.startsWith('/api/boq/project/')) {
    if (_mockEmptyBoq) return {'boqs': []};
    return {
      'boqs': [
        {
          'id': '1',
          'boq_id': '1',
          'category': 'Plumbing',
          'item_no': '1.1.1',
          'item_code': '995462',
          'description':
              'Supply and installation of CPVC SDR-11 pipes 25mm dia including fittings & supports',
          'floor': 'All Floors',
          'unit': 'RMT',
          'quantity': 1250,
          'used_quantity': 320,
          'remaining_quantity': 930,
          'rate': 145.5,
          'amount': 181875.0,
          'created_by_name': 'Devang Sonawane',
          'updated_by_name': 'Admin',
        },
        {
          'id': '2',
          'boq_id': '2',
          'category': 'Drainage',
          'item_no': '2.1.1',
          'item_code': '995463',
          'description': 'UPVC SWR Type-B 110mm pipe with rubber ring joints',
          'floor': 'Basement',
          'unit': 'RMT',
          'quantity': 840,
          'used_quantity': 120,
          'remaining_quantity': 720,
          'rate': 310.0,
          'amount': 260400.0,
          'created_by_name': 'Devang Sonawane',
          'updated_by_name': 'Devang Sonawane',
        },
      ],
    };
  }
  if (path.startsWith('/api/pr/project/')) {
    return {
      'prs': [
        {
          'id': '11',
          'pr_number': 'PR-2026-011',
          'sample_id': 'SMP-101',
          'workorder_no': 'WO-4402',
          'urgency': 'High',
          'item_count': 4,
          'date': '2026-12-14',
          'created_by_name': 'Devang Sonawane',
        },
        {
          'id': '12',
          'pr_number': 'PR-2026-012',
          'sample_id': 'SMP-102',
          'workorder_no': 'WO-4403',
          'urgency': 'Medium',
          'item_count': 2,
          'date': '2026-12-12',
          'created_by_name': 'Site Engineer',
        },
      ],
    };
  }
  if (path.startsWith('/api/pr/')) {
    return {
      'pr': {
        'id': '11',
        'pr_number': 'PR-2026-011',
        'sample_id': 'SMP-101',
        'workorder_no': 'WO-4402',
        'urgency': 'High',
        'date': '2026-12-14',
        'floor_no': '5',
        'flat_no': '4',
        'items': [
          {
            'item_no': '1.1.1',
            'material_description': 'CPVC Pipe 25mm SDR-11',
            'specification': 'Astral / Supreme',
            'unit': 'RMT',
            'req_qty': 200,
          },
        ],
      },
    };
  }
  if (path == '/api/vendor-comparison' ||
      path.startsWith('/api/vendor-comparison/')) {
    if (path.contains('finalize')) {
      return {
        'vendor_comparisons': [
          {
            'id': '5',
            'comparison_id': '5',
            'project_id': '101',
            'pr_no': '11',
            'approved_vendor_name': 'Apex Pipes & Fittings Pvt Ltd',
            'contact_name': 'Rajesh Sharma',
            'vendor_company_name': 'Apex Pipes & Fittings Pvt Ltd',
            'status': 'Submitted',
            'created_at': '2026-12-14T10:00:00Z',
            'pricelist': [
              {
                'item_no': '1.1.1',
                'item_description': 'CPVC 25mm',
                'total_qty': 200,
                'rate': 140,
                'amount': 33040,
              },
            ],
          },
        ],
      };
    }
    if (path == '/api/vendor-comparison') {
      return {
        'vendor_comparisons': [
          {
            'id': '5',
            'comparison_id': '5',
            'project_id': '101',
            'pr_no': '11',
            'approved_vendor_name': 'Apex Pipes & Fittings Pvt Ltd',
            'status': 'Submitted',
            'created_at': '2026-12-14T10:00:00Z',
            'created_by_name': 'Devang Sonawane',
            'pricelist': [
              {
                'item_no': '1.1.1',
                'item_description': 'CPVC 25mm',
                'total_qty': 200,
                'rate': 140,
                'amount': 33040,
              },
            ],
          },
          {
            'id': '6',
            'comparison_id': '6',
            'project_id': '101',
            'pr_no': '12',
            'status': 'Draft',
            'created_at': '2026-12-15T10:00:00Z',
            'created_by_name': 'PO Officer',
            'pricelist': [
              {
                'item_no': '2.1.1',
                'item_description': 'SWR 110mm',
                'total_qty': 100,
                'rate': 300,
                'amount': 35400,
              },
            ],
          },
        ],
      };
    }
    return {
      'vendor_comparison': {
        'id': '5',
        'project_id': '101',
        'pr_no': '11',
        'status': 'Draft',
        'vendorlist': [
          {
            'vendor_id': '21',
            'vendor_name': 'Apex Pipes & Fittings Pvt Ltd',
            'pricelist': [
              {
                'item_no': '1.1.1',
                'item_description': 'CPVC 25mm',
                'total_qty': 200,
                'rate': 140,
                'amount': 33040,
              },
            ],
          },
        ],
      },
    };
  }
  if (path.startsWith('/api/po/project/')) {
    return {
      'purchase_orders': [
        {
          'id': '41',
          'po_id': '41',
          'order_no': 'PO/2026/041',
          'vendor_name': 'Apex Pipes & Fittings Pvt Ltd',
          'sample_id': 'SMP-101',
          'status': 'Submitted',
          'item_count': 4,
          'total_amount': 184500.50,
          'po_date': '2026-12-14',
          'created_by_name': 'Devang Sonawane',
        },
        {
          'id': '42',
          'po_id': '42',
          'order_no': 'PO/2026/042',
          'vendor_name': 'Supreme Sanitaryware & Hardware Corporation',
          'sample_id': 'SMP-102',
          'status': 'Draft',
          'item_count': 2,
          'total_amount': 62400.00,
          'po_date': '2026-12-15',
          'created_by_name': 'PO Officer',
        },
      ],
    };
  }
  if (path.startsWith('/api/dc/project/')) {
    return {
      'delivery_challans': [
        {
          'id': '71',
          'challan_number': 'DC-2026-071',
          'po_number': 'PO/2026/041',
          'invoice_number': 'INV-881',
          'status': 'Verified',
          'item_count': 3,
          'challan_date': '2026-12-16',
          'mir_no': 'MIR-108',
          'created_by_name': 'Site Engineer',
        },
      ],
    };
  }
  if (path.startsWith('/api/mir/project/')) {
    return {
      'mirs': [
        {
          'id': '108',
          'mir_reference_no': 'MIR-2026-108',
          'project_name': 'Lodha Bellagio Tower A',
          'material_to_inspect': 'CPVC Pipes & Fittings 25mm',
          'status': 'Approved',
          'format': 'lodha',
          'challan_no': 'DC-2026-071',
          'inspection_date_time': '2026-12-15',
          'created_by_name': 'QA Engineer',
          'items': [
            {'item_no': '1.1.1', 'description': 'CPVC 25mm', 'qty': 200},
          ],
        },
      ],
    };
  }
  if (path.startsWith('/api/itr/project/') || path == '/api/itr') {
    return [
      {
        'id': '301',
        'itr_id': '301',
        'itr_ref_no': 'ITR-PLB-2026-301',
        'project_id': '101',
        'project_name': 'Lodha Bellagio Tower A',
        'discipline': 'Plumbing',
        'status': 'SUBMITTED',
        'inspection_date_time': '2026-12-15T10:00:00Z',
        'created_at': '2026-12-15T10:00:00Z',
      },
      {
        'id': '302',
        'itr_id': '302',
        'itr_ref_no': 'ITR-PLB-2026-302',
        'project_id': '101',
        'project_name': 'Lodha Bellagio Tower A',
        'discipline': 'Electrical',
        'status': 'APPROVED',
        'inspection_date_time': '2026-12-14T10:00:00Z',
        'created_at': '2026-12-14T10:00:00Z',
      },
    ];
  }
  if (path.startsWith('/api/sample/project/')) {
    return {
      'samples': [
        {
          'id': '1',
          'sample_id': 'SMP-101',
          'building_name': 'Lodha Bellagio Tower A',
          'site_name': 'Powai Site',
          'floors': '24',
          'flats': '8',
          'created_at': '2026-12-10T10:00:00Z',
          'created_by_name': 'Devang Sonawane',
        },
      ],
    };
  }
  if (path.startsWith('/api/sample/')) {
    return {
      'sample': {
        'id': '1',
        'sample_id': 'SMP-101',
        'project_id': '101',
        'building_name': 'Lodha Bellagio Tower A',
        'site_name': 'Powai Site',
        'flats': '8',
        'floor': '24',
        'work_done': 'Typical Floor Plumbing',
        'location': {'floor': '24', 'flat_no': '8', 'block': 'A', 'wing': 'East'},
        'item_description': [
          {
            'item_no': '1.1.1',
            'description': 'CPVC Pipe 25mm',
            'unit': 'RMT',
            'quantity': 12,
            'issued_qty': 2304,
          },
        ],
        'sample_files': ['/uploads/sample-drawing.pdf'],
      },
    };
  }
  if (path.startsWith('/api/installation/project/')) {
    return {
      'installations': [
        {
          'id': '9',
          'installation_id': 'INST-009',
          'building_name': 'Lodha Bellagio Tower A',
          'site_name': 'Powai Site',
          'floors': '10',
          'flats': '8',
          'created_at': '2026-12-12T10:00:00Z',
          'created_by_name': 'Site Engineer',
        },
      ],
    };
  }
  if (path.startsWith('/api/installation/')) {
    return {
      'installation': {
        'id': '9',
        'installation_id': 'INST-009',
        'project_id': '101',
        'sample_id': 'SMP-101',
        'building_name': 'Lodha Bellagio Tower A',
        'site_name': 'Powai Site',
        'flats': '8',
        'location': {'floor': '10', 'flat_no': '8', 'block': 'A', 'wing': 'East'},
        'item_description': [
          {
            'sr_no': 1,
            'item_no': '1.1.1',
            'description': 'CPVC Pipe 25mm',
            'unit': 'RMT',
            'quantity': 12,
            'issued_qty': 960,
          },
        ],
      },
    };
  }
  if (path.startsWith('/api/billing/project/')) {
    return {
      'bills': [
        {
          'bill_id': '1',
          'ra_no': 1,
          'builder': 'lodha',
          'status': 'draft',
          'this_bill_amount': 450000,
          'total_with_gst': 531000,
          'cumulative_amount': 531000,
          'bill_date': '2026-12-15',
          'updated_at': '2026-12-15T15:00:00Z',
          'created_by_name': 'Devang Sonawane',
        },
      ],
    };
  }
  if (path == '/api/vendors' || path.startsWith('/api/vendors/')) {
    if (path == '/api/vendors') {
      return {
        'vendors': [
          {
            'id': '21',
            'vendor_company_name': 'Apex Pipes & Fittings Pvt Ltd',
            'location': 'Andheri East, Mumbai',
            'status': 'active',
            'vendor_details': [
              {
                'vendor_name': 'Rajesh Sharma',
                'vendor_email': 'rajesh@apexpipes.in',
                'mobile_number': '9820012345',
              },
            ],
          },
          {
            'id': '22',
            'vendor_company_name': 'Supreme Sanitaryware Corporation',
            'location': 'Vashi, Navi Mumbai',
            'status': 'blocked',
            'vendor_details': [
              {
                'vendor_name': 'Amit Verma',
                'vendor_email': 'amit@supreme.in',
                'mobile_number': '9820054321',
              },
            ],
          },
        ],
      };
    }
    return {
      'vendor': {
        'id': '21',
        'vendor_company_name': 'Apex Pipes & Fittings Pvt Ltd',
      },
    };
  }
  if (path == '/api/auth/users' || path.startsWith('/api/auth/users/')) {
    return {
      'users': [
        {
          'id': '1',
          'user_id': '1',
          'name': 'Devang Sonawane',
          'username': 'devang',
          'email': 'devang@madhuram.enterprises',
          'phone_number': '9876543210',
          'role': 'admin',
          'project': ['101', '102'],
        },
        {
          'id': '2',
          'user_id': '2',
          'name': 'Rohan Kulkarni',
          'username': 'rohan',
          'email': 'rohan@madhuram.enterprises',
          'phone_number': '9876501234',
          'role': 'operational_manager',
          'project': ['101'],
        },
      ],
    };
  }
  if (path == '/api/access/catalog') {
    return [
      {
        'page_path': '/dashboard',
        'page_title': 'Dashboard',
        'category': 'Main',
        'sort_order': 1,
        'functions': [
          {
            'function_key': 'dashboard_view',
            'label': 'View Dashboard',
            'description': 'See dashboard metrics',
          },
        ],
      },
      {
        'page_path': '/boq',
        'page_title': 'BOQ Management',
        'category': 'Project Management',
        'sort_order': 2,
        'functions': [
          {
            'function_key': 'boq_create',
            'label': 'Create BOQ',
            'description': 'Import or add BOQ rows',
          },
          {
            'function_key': 'boq_edit',
            'label': 'Edit BOQ',
            'description': 'Edit BOQ rows',
          },
        ],
      },
    ];
  }
  if (path.startsWith('/api/access/user/')) {
    return {
      'page_map': {'/dashboard': true, '/boq': true},
      'function_map': {
        'dashboard_view': true,
        'boq_create': true,
        'boq_edit': false,
      },
    };
  }
  if (path.startsWith('/api/attendance/user/') || path == '/api/attendance') {
    return [
      {
        'id': '501',
        'attendance_id': '501',
        'user_id': '1',
        'user_name': 'Devang Sonawane',
        'phone_number': '9876543210',
        'project_id': '101',
        'date': '2026-12-16',
        'status': 'present',
        'check_in_time': '2026-12-16T09:05:00Z',
        'check_out_time': '2026-12-16T18:10:00Z',
        'location': 'Lodha Bellagio Site, Powai, Mumbai',
        'created_at': '2026-12-16T09:05:00Z',
      },
    ];
  }
  if (path.startsWith('/api/leave')) {
    return {'leaves': []};
  }
  if (path.startsWith('/api/inventory')) {
    return {
      'items': [
        {
          'inventory_id': '801',
          'item_name': 'CPVC Pipe 25mm SDR-11',
          'brand': 'Astral',
          'quantity': 240,
          'units': 'RMT',
          'price': 145,
          'status': 'stock_in',
          'billing': true,
        },
      ],
    };
  }
  if (path.startsWith('/api/notifications')) {
    return {
      'notifications': [
        {
          'id': 'n1',
          'title': 'PO Approved',
          'message': 'PO/2026/041 has been approved for Apex Pipes.',
          'created_at': '2026-12-16T10:00:00Z',
          'read': false,
        },
      ],
    };
  }
  if (path.contains('location')) {
    return {'locations': []};
  }
  return {'data': []};
}

Future<void> _loadFonts() async {
  // Load Inter so screenshots render real readable typography instead of Ahem blocks.
  for (final file in [
    'assets/fonts/Inter-Regular.ttf',
    'assets/fonts/Inter-Medium.ttf',
    'assets/fonts/Inter-SemiBold.ttf',
    'assets/fonts/Inter-Bold.ttf',
  ]) {
    final f = File(file);
    if (await f.exists()) {
      final bytes = await f.readAsBytes();
      final loader = FontLoader('Inter')
        ..addFont(Future.value(ByteData.sublistView(bytes)));
      await loader.load();
    }
  }
  // Load Inter-Bold as Roboto too so default Material text & fallback renders cleanly.
  final regular = File('assets/fonts/Inter-Regular.ttf');
  if (await regular.exists()) {
    final bytes = await regular.readAsBytes();
    await (FontLoader('Roboto')
          ..addFont(Future.value(ByteData.sublistView(bytes))))
        .load();
  }
}

Widget _wrapPage(Widget child) {
  final authNotifier = AuthSessionNotifier()
    ..sync({
      'id': '1',
      'user_id': '1',
      'name': 'Devang Sonawane',
      'email': 'devang@madhuram.enterprises',
      'role': 'admin',
      'phone_number': '9876543210',
    });
  final projectNotifier = ProjectSessionNotifier()
    ..sync(
      projects: [
        {
          'id': '101',
          'project_id': '101',
          'name': 'Lodha Bellagio Tower A - Plumbing & Fire',
          'client': 'Lodha Developers Ltd',
          'location': 'Powai, Mumbai',
          'status': 'Active',
          'builder': 'lodha',
          'floor': '24',
          'flats': '8',
        },
      ],
      selectedProject: {
        'id': '101',
        'project_id': '101',
        'name': 'Lodha Bellagio Tower A - Plumbing & Fire',
        'client': 'Lodha Developers Ltd',
        'location': 'Powai, Mumbai',
        'status': 'Active',
        'builder': 'lodha',
        'floor': '24',
        'flats': '8',
      },
      isLoading: false,
    );

  final base = AppTheme.lightTheme();
  return ProviderScope(
    overrides: [
      authSessionProvider.overrideWith((_) => authNotifier),
      projectSessionProvider.overrideWith((_) => projectNotifier),
    ],
    child: MaterialApp(
      debugShowCheckedModeBanner: false,
      theme: base,
      home: child,
    ),
  );
}

Future<void> _capture(
  WidgetTester tester,
  GlobalKey key,
  String dir,
  String filename,
) async {
  if (dir.isEmpty) return;
  final boundary =
      key.currentContext?.findRenderObject() as RenderRepaintBoundary?;
  if (boundary == null) return;
  final image = await boundary.toImage(pixelRatio: 2.0);
  final byteData = await image.toByteData(format: ui.ImageByteFormat.png);
  if (byteData == null) return;
  final file = File('$dir/$filename.png');
  await file.parent.create(recursive: true);
  await file.writeAsBytes(byteData.buffer.asUint8List());
}

void main() {
  GoogleFonts.config.allowRuntimeFetching = false;
  AppTheme.useBundledFallbackFontsForTest = true;
  final screenshotDir = Platform.environment['SCREENSHOT_DIR'] ?? '';

  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  final pages = <(String name, Widget Function() builder)>[
    ('01_login', () => const LoginPage()),
    ('02_projects', () => const ProjectSelectionPage()),
    ('03_dashboard', () => const DashboardPage()),
    ('04_boq', () => const BOQPage()),
    ('05_samples', () => const QuantityListPage.samples()),
    ('06_sample_preview', () => const SamplePreviewPage(sampleId: 'SMP-101')),
    ('07_installations', () => const QuantityListPage.installations()),
    (
      '08_installation_preview',
      () => const InstallationPreviewPage(installationId: 'INST-009'),
    ),
    ('09_purchase_requests', () => const PurchaseRequestsPageFull()),
    ('10_purchase_request_form', () => const PurchaseRequestFormPage()),
    ('11_vendor_comparisons', () => const VendorComparisonsPage()),
    ('12_selected_vendors', () => const SelectedVendorsPage()),
    ('13_vendor_comparison_form', () => const VendorComparisonFormPage()),
    ('14_purchase_orders', () => const PurchaseOrdersPage()),
    ('15_purchase_order_form', () => const PurchaseOrderFormPage()),
    ('16_challans', () => const ChallansPageFull()),
    ('17_challan_form', () => const ChallanFormPage()),
    ('18_mir', () => const MIRPage()),
    ('19_mir_form', () => const MirFormPage(format: 'lodha')),
    ('20_itr', () => const ITRPageFull()),
    (
      '21_itr_create',
      () => const ITRPageFull(initialArgs: {'manualOnly': true}),
    ),
    ('22_billing', () => const RaBillingPage()),
    ('23_vendors', () => const VendorsPage()),
    ('24_vendor_form', () => const VendorFormPage()),
    ('25_attendance', () => const AttendancePage()),
    ('26_my_attendance', () => const MyAttendancePage()),
    ('27_attendance_register', () => const AttendanceRegisterPage()),
    ('28_user_management', () => const UserManagementPage()),
    ('29_access_control', () => const AccessControlPage()),
    ('30_add_inventory', () => const AddInventoryPage()),
    ('31_notifications', () => const NotificationsPage()),
    ('32_activity_history', () => const ActivityHistoryPage()),
    ('33_search', () => const SearchPage()),
    ('34_profile', () => const ProfilePage()),
    ('35_quantity_form', () => const QuantityFormPage.sample()),
    ('36_boq_bulk_edit', () => const BoqBulkEditPage(items: [])),
    ('37_inventory_history', () => const InventoryHistoryPage()),
    ('38_price_list_compare', () => const VendorComparisonPageFull()),
    ('39_vendor_price_lists', () => const VendorPriceListsPage(vendorId: '1')),
    (
      '40_vendor_price_list_create',
      () => const VendorPriceListCreatePage(vendorId: '1'),
    ),
  ];

  for (final size in const [
    ('360x780', Size(360, 780)),
    ('320x568', Size(320, 568)),
    ('640x360', Size(640, 360)),
    ('768x1024', Size(768, 1024)),
    ('920x620', Size(920, 620)),
  ]) {
    testWidgets('Visual & overflow audit at ${size.$1}', (tester) async {
      await tester.runAsync(_loadFonts);

      final errors = <String>[];
      tester.view.physicalSize = size.$2;
      tester.view.devicePixelRatio = 1.0;
      tester.platformDispatcher.textScaleFactorTestValue = 1.15;
      addTearDown(() {
        tester.platformDispatcher.clearTextScaleFactorTestValue();
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      final oldOnError = FlutterError.onError;
      try {
        await HttpOverrides.runZoned(() async {
          for (final (name, builder) in pages) {
            final key = GlobalKey();
            final pageErrors = <String>[];
            FlutterError.onError = (details) {
              final msg = details.exceptionAsString();
              if (msg.contains('overflowed') ||
                  msg.contains('RenderBox') ||
                  msg.contains('Vertical viewport') ||
                  msg.contains('Horizontal viewport')) {
                pageErrors.add(msg.split('\n').first);
              }
            };

            await tester.pumpWidget(
              RepaintBoundary(
                key: key,
                child: _wrapPage(builder()),
              ),
            );
            await tester.runAsync(() => Future.delayed(const Duration(milliseconds: 20)));
            await tester.pump(const Duration(milliseconds: 100));
            await tester.pump(const Duration(milliseconds: 250));

            if ((size.$1 == '360x780' || size.$1 == '640x360' || size.$1 == '768x1024') &&
                screenshotDir.isNotEmpty) {
              await tester.runAsync(
                () => _capture(tester, key, '$screenshotDir/${size.$1}', name),
              );
            }

            if (pageErrors.isNotEmpty) {
              errors.add('$name (${size.$1}): ${pageErrors.join(' | ')}');
            }
          }
        }, createHttpClient: _MockHttpOverrides().createHttpClient);
      } finally {
        FlutterError.onError = oldOnError;
      }

      if (errors.isNotEmpty) {
        fail('Layout/overflow errors detected:\n${errors.join('\n')}');
      }
    });
  }

  testWidgets('ITR format selector, preview modal, and full edit parity', (
    tester,
  ) async {
    await tester.runAsync(_loadFonts);
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    await HttpOverrides.runZoned(() async {
      await tester.pumpWidget(_wrapPage(const ITRPageFull()));
      await tester.runAsync(() => Future.delayed(const Duration(milliseconds: 20)));
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pump(const Duration(milliseconds: 250));

      // 1. Tapping Create ITR opens format selector with Lodha, Rustomjee & Hiranandani
      await tester.tap(find.text('Create ITR'));
      await tester.pumpAndSettle();
      expect(find.text('Select ITR Format'), findsOneWidget);
      expect(find.text('Lodha'), findsOneWidget);
      expect(find.text('Rustomjee'), findsOneWidget);
      expect(find.text('Hiranandani'), findsOneWidget);
      await tester.tap(find.byIcon(Icons.close).last);
      await tester.pumpAndSettle();

      // 2. Preview menu item on an ITR opens ITR Preview with Download PDF
      await tester.tap(find.byType(PopupMenuButton<int>).first);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Preview').last);
      await tester.runAsync(() => Future.delayed(const Duration(milliseconds: 20)));
      await tester.pumpAndSettle();
      expect(find.text('ITR Preview'), findsOneWidget);
      expect(find.text('Download PDF'), findsOneWidget);
      await tester.tap(find.text('Close'));
      await tester.pumpAndSettle();

      // 3. Edit mode loads Rustomjee badge & Update ITR CTA cleanly
      await tester.pumpWidget(
        _wrapPage(
          const ITRPageFull(
            initialArgs: {
              'manualOnly': true,
              'itrId': '1',
              'format': 'rustomjee',
            },
          ),
        ),
      );
      await tester.runAsync(() => Future.delayed(const Duration(milliseconds: 20)));
      await tester.pump(const Duration(milliseconds: 150));
      expect(find.text('Rustomjee'), findsOneWidget);
      expect(find.text('Update ITR'), findsOneWidget);
    }, createHttpClient: _MockHttpOverrides().createHttpClient);
  });

  testWidgets('Interactive dialogs & sheets render cleanly with zero intrinsic errors', (
    tester,
  ) async {
    await tester.runAsync(_loadFonts);
    tester.view.physicalSize = const Size(360, 780);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      _mockEmptyBoq = false;
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final capturedErrors = <String>[];
    final oldOnError = FlutterError.onError;
    FlutterError.onError = (details) {
      capturedErrors.add(details.exceptionAsString().split('\n').first);
    };

    try {
      await HttpOverrides.runZoned(() async {
        // 1. BOQ empty-state Import BOQ dialog, Select BOQ Format sheet, & Add Item sheet
        _mockEmptyBoq = true;
        await tester.pumpWidget(_wrapPage(const BOQPage()));
        await tester.runAsync(() => Future.delayed(const Duration(milliseconds: 20)));
        await tester.pump(const Duration(milliseconds: 250));

        await tester.tap(find.text('Import BOQ'));
        await tester.pumpAndSettle();
        expect(find.text('Import BOQ'), findsWidgets);
        expect(find.text('Excel File'), findsOneWidget);
        expect(find.text('PDF File'), findsOneWidget);
        await tester.tap(find.text('Cancel'));
        await tester.pumpAndSettle();

        await tester.tap(find.text('BOQ Format'));
        await tester.pumpAndSettle();
        expect(find.text('Select BOQ Format'), findsOneWidget);
        await tester.tap(find.text('Lodha'));
        await tester.pumpAndSettle();

        await tester.tap(find.text('Add Item').first);
        await tester.pumpAndSettle();
        expect(find.text('Add BOQ Item'), findsOneWidget);
        await tester.tap(find.byTooltip('Close').last);
        await tester.pumpAndSettle();
        _mockEmptyBoq = false;

        // 2. Vendor Comparisons -> Choose Approved Vendor dialog
        await tester.pumpWidget(_wrapPage(const VendorComparisonsPage()));
        await tester.runAsync(() => Future.delayed(const Duration(milliseconds: 20)));
        await tester.pump(const Duration(milliseconds: 250));
        final approveBtn = find.text('Approve Vendor');
        if (approveBtn.evaluate().isNotEmpty) {
          await tester.ensureVisible(approveBtn.first);
          await tester.tap(approveBtn.first);
          await tester.runAsync(() => Future.delayed(const Duration(milliseconds: 20)));
          await tester.pumpAndSettle();
          expect(find.text('Choose Approved Vendor'), findsOneWidget);
          await tester.tap(find.text('Cancel'));
          await tester.pumpAndSettle();
        }

        // 3. My Attendance -> Grant Leave dialog at 320x568 narrow screen
        tester.view.physicalSize = const Size(320, 568);
        await tester.pumpWidget(_wrapPage(const MyAttendancePage()));
        await tester.runAsync(() => Future.delayed(const Duration(milliseconds: 20)));
        await tester.pump(const Duration(milliseconds: 250));
        await tester.tap(find.text('Leave'));
        await tester.runAsync(() => Future.delayed(const Duration(milliseconds: 20)));
        await tester.pumpAndSettle();
        expect(find.text('User'), findsOneWidget);
        await tester.tap(find.text('Cancel'));
        await tester.pumpAndSettle();

        // 4. Profile -> Add New User dialog (with TabBarView) on 768x1024 tablet
        tester.view.physicalSize = const Size(768, 1024);
        await tester.pumpWidget(_wrapPage(const ProfilePage()));
        await tester.runAsync(() => Future.delayed(const Duration(milliseconds: 20)));
        await tester.pump(const Duration(milliseconds: 250));
        final usersTab = find.text('Users');
        if (usersTab.evaluate().isNotEmpty) {
          await tester.tap(usersTab.first);
          await tester.runAsync(() => Future.delayed(const Duration(milliseconds: 20)));
          await tester.pumpAndSettle();
          final addUserBtn = find.text('Add User');
          if (addUserBtn.evaluate().isNotEmpty) {
            await tester.tap(addUserBtn.first);
            await tester.pumpAndSettle();
            expect(find.text('Add New User'), findsOneWidget);
            expect(find.text('Check In'), findsOneWidget);
            await tester.tap(find.text('Cancel'));
            await tester.pumpAndSettle();
          }
        }
      }, createHttpClient: _MockHttpOverrides().createHttpClient);
    } finally {
      FlutterError.onError = oldOnError;
    }

    if (capturedErrors.isNotEmpty) {
      fail('Dialog/sheet layout errors detected:\n${capturedErrors.join('\n')}');
    }
  });
}
