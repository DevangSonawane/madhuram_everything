import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:madhuram_app/services/pdf/inspection_sheets.dart';
import 'package:madhuram_app/services/pdf/material_sheets.dart';
import 'package:madhuram_app/services/pdf/sheet_pdf.dart';
import 'package:madhuram_app/utils/boq_usage.dart';

/// Set PDF_OUT to a folder to keep the generated files for a visual check.
Future<void> check(String name, SheetPdf doc) async {
  final bytes = await doc.bytes();
  expect(String.fromCharCodes(bytes.take(5)), '%PDF-');
  final out = Platform.environment['PDF_OUT'];
  if (out != null) File('$out/$name.pdf').writeAsBytesSync(bytes);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  final items = [
    for (var i = 1; i <= 30; i++)
      {
        'item_no': '10.$i',
        'item_code': '7306',
        'description': 'Providing and fixing CPVC pipe ${15 + i} mm dia including fittings, clamps – complete',
        'specification': 'IS 15778',
        'brand_name': 'Astral',
        'unit': 'Rmt',
        'quantity': 4,
        'issued_qty': 4 * i,
        'req_qty': 4 * i,
        'rate': 1250.5,
        'discount': 5,
        'sgst': 9,
        'cgst': 9,
      },
  ];
  final sample = <String, dynamic>{
    'sample_id': 'SAMPLE-001',
    'project_id': 12,
    'building_name': 'Tower A',
    'site_name': 'Thane',
    'flats': '4',
    'location': {'floor': '10', 'flat_no': '4'},
    'work_done': 'Internal plumbing',
    'created_at': '2026-03-04T10:00:00Z',
    'updated_at': '2026-03-05T10:00:00Z',
    'item_description': items,
    'add_fields': [
      {'key': 'Remark', 'value': 'Checked ₹500'},
    ],
  };

  test('sample, installation and usage summary', () async {
    await check('sample', await buildSamplePdf(sample));
    await check('installation', await buildInstallationPdf({...sample, 'installation_id': 'INST-1'}));
    await check(
        'summary',
        await buildUsageSummaryPdf(sample, [
          const SampleUsageRow('1', '7306', 'CPVC pipe', 10, 8.5, 8, 6, 6, 2, 1),
        ]));
  });

  test('purchase request and order', () async {
    await check('pr', await buildPurchaseRequestPdf({...sample, 'pr_number': 'PR-9', 'urgency': 'High', 'items': items}));
    final po = {
      'po_number': 'PO/26/001',
      'vendor': {'vendor_name': 'Shree Traders', 'location': 'Plot 4, MIDC Road, Bhiwandi, Thane, Maharashtra 421302'},
      'project_name': 'Lodha Amara',
      'date': '2026-03-04',
      'items': items.take(6).toList(),
      'notes': '1) Test certificate required\n2) Deliver before noon',
    };
    await check('po', await buildPurchaseOrderPdf(po));
    final line = PoLine(Map<String, dynamic>.from(items.first));
    expect(line.base, 5002);
    expect(line.discount, closeTo(250.1, 0.001));
    expect(line.total, closeTo(5607.242, 0.001));
  });

  test('MIR and ITR', () async {
    final mir = <String, dynamic>{
      'project_name': 'Lodha Amara',
      'mir_refrence_no': 'MIR-1',
      'client_name': 'Lodha',
      'request_submission': {'submitted_to': 'PMC', 'discipline': ['Plumbing']},
      'contractor_part': {'supplier': 'Astral', 'test_certificate_delivered': true, 'contractor_name': 'Site team'},
      'lodha_pmc': {'result_code': 'Code 2', 'inspection_reports': {'physical_damage': false}},
      'items': items.take(4).toList(),
    };
    expect(isHiranandaniMir(mir), isFalse);
    await check('mir_lodha', await buildMirPdf(mir));
    final hir = {...mir, 'client_name': 'Hiranandani', 'approval_code': 'B', 'close_out': {'status': 'Completed'}};
    expect(isHiranandaniMir(hir), isTrue);
    await check('mir_hiranandani', await buildMirPdf(hir));
    await check(
        'itr',
        await buildItrPdf({
          'project_info': {'project_name': 'Lodha Amara', 'contractor': 'Contractor'},
          'itr_header': {'itr_ref_no': 'ITR-143', 'submission_datetime': '2026-03-04T10:00:00Z'},
          'discipline': ['Plumbing', 'Structural / Civil'],
          'quantity': {'previous_qty': 10, 'current_qty': 5},
          'attachments': {'drawing_attached': 'YES', 'checklist_attached': 'NA'},
          'part_b_lodha_pmc': {'inspection_code': 'CODE_1', 'comments': 'OK'},
          'work_items': items.take(5).map((e) => {...e, 'prepared': true}).toList(),
        }));
  });
}
