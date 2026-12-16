// Expected figures come from running the web app's own lodhaBill.js / hiranandaniBill.js,
// billWorkbook.js and workbookFormulas.js on the same input.
import 'package:flutter_test/flutter_test.dart';
import 'package:madhuram_app/services/billing/bill_excel.dart';
import 'package:madhuram_app/services/billing/bill_grid.dart';
import 'package:madhuram_app/services/billing/bill_workbook.dart';
import 'package:madhuram_app/services/xlsx_reader.dart';

const project = {'name': 'Tower A', 'client_name': 'Client X', 'wo_number': 'WO-1', 'wo_date': '2026-01-02', 'wo_value': '1,25,000', 'project_code': 'TA'};
const boq = <Map<String, dynamic>>[
  {'id': 1, 'item_no': '1.1', 'description': 'CPVC pipe 25mm', 'category': 'Pipes', 'unit': 'm', 'quantity': '120.5', 'rate': '85.25'},
  {'id': 2, 'item_no': '1.2', 'description': 'Installation of valves', 'category': 'Pipes', 'unit': 'nos', 'quantity': 10, 'rate': 450},
  {'id': 3, 'item_no': '', 'description': 'Tank', 'category': 'Tanks', 'unit': 'nos', 'quantity': 2, 'rate': '9,999.99'},
];
const cumulative = <Map<String, dynamic>>[
  {'item_no': '1.1', 'stage': 'supply', 'cumulative_qty': 20.5},
  {'item_no': '1.1', 'stage': 'full', 'cumulative_qty': 10},
];

List<SheetMap> start(String builder, List<(String, int, int, num)> edits) {
  final s = applyPreviousQuantities(builder, builtInBills[builder]!(project, boq), cumulative, 2);
  for (final (id, r, c, v) in edits) {
    BillGrid(s.firstWhere((x) => x['id'] == id)).put(r, c, v);
  }
  recalculateSheets(s);
  return s;
}

void main() {
  final find = buildBoqIndex(boq);

  test('Hiranandani bill totals and roll forward', () {
    final s = start('hiranandani', [('summ', 10, 3, 12.5), ('summ', 10, 4, 4), ('summ', 11, 3, 3)]);
    final d = extractBillData('hiranandani', s, find);
    expect([d['this_bill_amount'], d['gst_amount'], d['total_with_gst']], [1904.13, 342.74, 2246.87]);
    expect((d['items'] as List).map((i) => [i['boq_id'], i['previous_qty'], i['current_qty']]), [
      [1, 10, 6.5],
      [2, 0, 3],
      [3, 0, 0],
    ]);
    final next = extractBillData('hiranandani', rollBillForward('hiranandani', s, 3), find);
    expect((next['items'] as List).map((i) => [i['previous_qty'], i['current_qty']]), [
      [16.5, 0],
      [3, 0],
      [0, 0],
    ]);
  });

  test('Lodha bill is staged and rolls forward', () {
    final s = start('lodha', [('cumm', 10, 4, 7.125), ('cumm', 11, 4, 3)]);
    final items = extractBillData('lodha', s, find)['items'] as List;
    expect(items.length, 11);
    expect([items[0]['stage'], items[0]['previous_qty'], items[0]['current_qty']], ['supply', 20.5, 7.125]);
    final next = extractBillData('lodha', rollBillForward('lodha', s, 3), find)['items'] as List;
    expect([next[0]['previous_qty'], next[0]['current_qty'], next[1]['previous_qty']], [27.625, 0, 3]);
  });

  test('exported Excel keeps values, formulas and merges', () {
    final s = start('hiranandani', [('summ', 10, 3, 12.5)]);
    final back = readXlsx(buildBillExcel(s));
    expect(back.map((x) => x.name), ['SUMM', 'ABST', 'SIGN', 'INV']);
    expect(back[0].rows[10][3], '12.5');
    expect(back[1].formulas['6:4'], 'SUM(G7)-SUM(F7)');
    expect(back[1].rows[6][4], '2.5');
    expect(back[1].merges, contains((0, 0, 0, 11)));
    final again = sheetsFromExcel(back);
    expect(BillGrid(again[1]).formula(6, 4), '=SUM(G7)-SUM(F7)');
    expect(cellValue(BillGrid(again[1]).get(6, 4)), 2.5);
  });
}
