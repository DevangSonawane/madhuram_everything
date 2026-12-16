import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:madhuram_app/services/boq_extractor.dart';
import 'package:madhuram_app/services/rustomjee_boq_parser.dart';
import 'package:madhuram_app/utils/boq_usage.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

Future<List<int>> _pdf(List<List<(double, String)>> rows) async {
  final doc = pw.Document();
  doc.addPage(pw.Page(
    pageFormat: PdfPageFormat.a4,
    margin: pw.EdgeInsets.zero,
    build: (_) => pw.Stack(children: [
      for (var i = 0; i < rows.length; i++)
        for (final (x, text) in rows[i])
          pw.Positioned(left: x, top: 40.0 + i * 16, child: pw.Text(text, style: const pw.TextStyle(fontSize: 8))),
    ]),
  ));
  return doc.save();
}

void main() {
  test('Rustomjee rows keep columns, join wrapped lines and label sub-items', () async {
    final bytes = await _pdf([
      [(30, 'Sr. No.'), (200, 'Description'), (350, 'Unit'), (400, 'Qty'), (450, 'Rate'), (520, 'Amount')],
      [(35, '1'), (70, 'Providing and fixing CPVC pipes')],
      [(35, 'a'), (70, '20mm dia pipe'), (350, 'RMT'), (400, '1,200'), (450, '85.50'), (520, '102,600')],
      [(70, 'with all fittings')],
      [(35, 'b'), (70, '25mm dia pipe'), (350, 'RMT'), (400, '10'), (450, '100'), (520, '1,000')],
    ]);
    final result = extractRustomjeeBoq(bytes);
    expect(result.error, isNull);
    expect(result.items.map((e) => e.itemNo), ['1a', '1b']);
    expect(result.items.first.description, '20mm dia pipe with all fittings');
    expect(result.items.first.unit, 'RMT');
    expect(double.parse(result.items.first.quantity), 1200);
    expect(result.items.first.amount, 102600);
  });

  test('Lodha and Hiranandani text parsing still returns an error for unknown PDFs', () async {
    final result = BOQExtractor.extractFromText('hello world', client: 'lodha');
    expect(result.success, isFalse);
  });

  test('installation usage prefers boq id, then item number', () {
    final usage = buildInstallationUsage([
      {
        'item_description': [
          {'boq_id': 7, 'item_no': '(1)', 'issued_qty': 4},
          {'boq_id': 7, 'item_no': '(1)', 'issued_qty': '2'},
          {'item_no': '(2)', 'quantity': 3},
        ],
      },
    ]);
    expect(installationUsedFor(usage, boqId: '7'), 6);
    expect(installationUsedFor(usage, boqId: '9', itemNo: '(2)'), 3);
    expect(installationUsedFor(usage, boqId: '9'), 0);
  });

  test('sample usage needs item number and description, and never double counts', () {
    final items = [
      {'item_no': '(262)', 'description': '75MM  pipe', 'issued_qty': 10},
      {'item_no': '(262)', 'description': '75mm pipe', 'issued_qty': 5},
      {'item_no': '(262)', 'description': '50mm pipe', 'issued_qty': 1},
    ];
    final rows = buildSampleUsage(
      items,
      const SampleDownstream(prs: [
        {
          'items': [
            {'item_no': '(262)', 'description': '75mm pipe', 'issued_qty': 10},
            {'item_no': '(262)', 'description': '75mm pipe', 'issued_qty': 5},
          ],
        },
      ], pos: [
        {
          'items': [
            {'item_no': '(262)', 'description': '50mm pipe', 'qty': 8, 'issued_qty': 99},
          ],
        },
      ]),
      const [],
    );
    expect(rows.map((r) => r.pr), [10, 5, 0]);
    expect(rows.map((r) => r.po), [0, 0, 8]);
    expect(rows.map((r) => r.samples), [10, 5, 1]);
  });

  test('installation counts reach a sample row through merged BOQ items', () {
    final rows = buildSampleUsage(
      [
        {'item_no': 'A', 'description': 'x'},
      ],
      const SampleDownstream(installations: [
        {
          'item_description': [
            {'item_no': 'B', 'issued_qty': 3},
            {'item_no': 'C', 'issued_qty': 50},
          ],
        },
      ]),
      [
        {'boq_id': 1, 'item_no': 'A'},
        {
          'boq_id': 2,
          'item_no': 'B',
          'merge_items': [1],
        },
        {'boq_id': 3, 'item_no': 'C'},
      ],
    );
    expect(rows.single.installation, 3);
  });

  test('qtyText trims zeros only after the decimal point', () {
    expect(qtyText(100), '100');
    expect(qtyText(1.5), '1.5');
    expect(qtyText(0), '0');
  });

  test('Lodha PDF keeps sections above their items and wrapped text with its row', () async {
    final bytes = await _pdf([
      [(30, '1.1 PLUMBING WORK')],
      [(30, '1.1.1'), (80, 'CPVC pipe 20mm'), (300, '995462'), (360, 'RMT'), (400, '100'), (450, '85.50'), (510, '8550.00')],
      [(80, 'including fittings and supports')],
      [(30, '2.1 DRAINAGE WORK')],
      [(30, '2.1.1'), (80, 'PVC pipe 75mm'), (300, '995462'), (360, 'RMT'), (400, '10'), (450, '200.00'), (510, '2000.00')],
    ]);
    final result = await BOQExtractor.extractFromBytes(Uint8List.fromList(bytes), client: 'lodha');
    expect(result.error, isNull);
    expect(result.items.map((e) => e.itemNo), ['1.1.1', '2.1.1']);
    expect(result.items.map((e) => e.category), ['PLUMBING WORK', 'DRAINAGE WORK']);
    expect(result.items.first.description, 'CPVC pipe 20mm including fittings and supports');
    expect(result.items.first.amount, 8550);
  });

  test('Hiranandani rows survive wrapped text, M3 units and section totals', () async {
    final bytes = await _pdf([
      [(30, 'Sr No'), (70, 'Service Description')],
      [(30, '10 Plumbing - Cold water supply 1 AU 11,456,384.75')],
      [(30, '(1)'), (60, 'Sac: 995462 - Excavation for pipes'), (330, '12'), (370, 'M3'), (420, '250.00'), (500, '3,000.00')],
      [(60, 'in all types of soil')],
      [(60, 'CGST 9%')],
      [(30, '(2)'), (60, 'Sac: 995462 - 20mm pipe'), (330, '5'), (370, 'RMT'), (420, '10.00'), (500, '50.00')],
      [(30, 'Gross Price 3,050.00')],
      [(30, '1 Payment Terms : Due within 45 days')],
    ]);
    final result = await BOQExtractor.extractFromBytes(Uint8List.fromList(bytes), client: 'hiranandani');
    expect(result.error, isNull);
    expect(result.items.map((e) => e.itemNo), ['(1)', '(2)']);
    final first = result.items.first;
    expect(first.description, 'Excavation for pipes in all types of soil');
    expect(first.category, 'Plumbing - Cold water supply');
    expect([first.unit, first.sacCode, double.parse(first.quantity), first.rate, first.amount],
        ['M3', '995462', 12, 250, 3000]);
  });
}
