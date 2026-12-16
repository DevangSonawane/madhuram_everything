// Reads and adjusts bill workbooks, ported from the web app's billWorkbook.js:
// the quantity billed per BOQ item for the API, moving a bill on to the next RA, and
// filling the previous quantities from earlier bills.
import '../../components/parity/parity_kit.dart';
import 'bill_grid.dart';
import 'hiranandani_bill.dart';
import 'lodha_bill.dart';
import 'sheet_builder.dart';
import 'workbook_formulas.dart';

const billBuilders = {'hiranandani': 'Hiranandani', 'lodha': 'Lodha', 'rustomjee': 'Rustomjee'};

/// Builders whose bill format is built in; the others start from an uploaded Excel.
const builtInBills = {'hiranandani': buildHiranandaniBillSheets, 'lodha': buildLodhaBillSheets};

String validBuilder(dynamic v) => billBuilders.containsKey(v) ? v as String : '';

/// The developer, from whatever the project record says about its client.
String detectBuilder(Map<String, dynamic> p) {
  final words = [
    for (final k in const [
      'developer', 'developer_name', 'builder', 'builder_name', 'client_name', 'client', 'company_name', 'project_name', 'name', //
    ])
      if (p[k] is String) p[k],
  ].join(' ').toLowerCase();
  for (final (id, pattern) in const [
    ('hiranandani', r'hiranandani|\bhgp\b'),
    ('lodha', 'lodha|macrotech'),
    ('rustomjee', 'rustomjee|keystone realtors'),
  ]) {
    if (RegExp(pattern).hasMatch(words)) return id;
  }
  return '';
}

String _key(dynamic a, [dynamic b]) =>
    [a, if (b != null) b].map((v) => '${v ?? ''}'.trim().toLowerCase()).join('|');

BillGrid? _find(List<SheetMap> sheets, String name, String id) {
  final s = sheets.where((s) => '${s['name'] ?? ''}'.trim().toLowerCase() == name.toLowerCase()).firstOrNull ??
      sheets.where((s) => s['id'] == id).firstOrNull;
  return s == null ? null : BillGrid(s);
}

final _lodhaStage = RegExp(r'^\s*(supply|installation|testing|handover)\b[^@]*@\s*([\d.]+)\s*%', caseSensitive: false);

/// One billable line of either format.
typedef _Line = ({int row, Map<String, dynamic> item});

List<_Line> _lodhaLines(BillGrid g) {
  final out = <_Line>[];
  Map<String, dynamic>? item;
  for (final r in g.rows) {
    final label = cellText(g.get(r, 1));
    final stage = _lodhaStage.firstMatch(label);
    if (stage != null && item != null) {
      out.add((row: r, item: {...item, 'stage': stage[1]!.toLowerCase(), 'share_pct': num.parse(stage[2]!)}));
      continue;
    }
    final itemNo = cellText(g.get(r, 0));
    if (itemNo.isNotEmpty && label.isNotEmpty && (cellNumber(g.get(r, 10)) != null || cellText(g.get(r, 9)).isNotEmpty)) {
      item = {
        'item_no': itemNo,
        'description': label,
        'wo_qty': cellNumber(g.get(r, 2)),
        'unit': cellText(g.get(r, 9)),
        'rate': cellNumber(g.get(r, 10)) ?? 0,
      };
    } else if (stage == null && label.isNotEmpty && itemNo.isEmpty) {
      item = null; // a section heading ends the previous item
    }
  }
  return out;
}

List<_Line> _hiranandaniLines(BillGrid g) {
  final out = <_Line>[];
  for (final r in g.rows.where((r) => r >= 5)) {
    final srNo = cellNumber(g.get(r, 0));
    final description = cellText(g.get(r, 2));
    if (srNo == null || description.isEmpty || cellNumber(g.get(r, 8)) == null) continue;
    final itemNo = cellText(g.get(r, 1));
    out.add((
      row: r,
      item: {
        'item_no': itemNo.isEmpty ? '$srNo' : itemNo,
        'description': description,
        'wo_qty': cellNumber(g.get(r, 3)),
        'unit': cellText(g.get(r, 7)),
        'rate': cellNumber(g.get(r, 8)) ?? 0,
        'stage': 'full',
        'share_pct': 100,
      },
    ));
  }
  return out;
}

Map<String, num?> _totals(BillGrid g, int labelCol, int valueCol, Map<String, String> labels) {
  final out = <String, num?>{};
  for (final r in g.rows) {
    final label = cellText(g.get(r, labelCol)).toUpperCase();
    for (final e in labels.entries) {
      if (label == e.value && out[e.key] == null) out[e.key] = cellNumber(g.get(r, valueCol));
    }
  }
  return out;
}

typedef BoqLookup = dynamic Function(dynamic itemNo, dynamic description);

/// Looks up a BOQ row id by item number (when unique) or description.
BoqLookup buildBoqIndex(List<Map<String, dynamic>> boq) {
  final byNo = <String, dynamic>{}, byText = <String, dynamic>{};
  for (final i in boq) {
    final id = i['boq_id'] ?? i['id'];
    if (id == null) continue;
    final no = _key(i['item_no'] ?? i['itemNo']);
    final description = _key(pickFirst([i['description'], i['item_name'], i['name']]));
    if (no.isNotEmpty) byNo[no] = byNo.containsKey(no) ? null : id;
    if (description.isNotEmpty) byText[description] = byText.containsKey(description) ? null : id;
  }
  return (no, description) => byNo[_key(no)] ?? byText[_key(description)];
}

/// Billed quantities and totals for the API, or {} for formats the app does not know.
Map<String, dynamic> extractBillData(String builder, List<SheetMap> sheets, BoqLookup findBoqId) {
  final lodha = builder == 'lodha';
  final grid = switch (builder) {
    'lodha' => _find(sheets, 'CUMM BOQ', 'cumm'),
    'hiranandani' => _find(sheets, 'ABST', 'abst'),
    _ => null,
  };
  if (grid == null) return {};
  num at(int r, int c) => cellNumber(grid.get(r, c)) ?? 0;
  final items = <Map<String, dynamic>>[];
  for (final (:row, :item) in lodha ? _lodhaLines(grid) : _hiranandaniLines(grid)) {
    final total = cellNumber(grid.get(row, 6));
    final previous = at(row, lodha ? 3 : 5);
    final current = lodha ? at(row, 4) : cellNumber(grid.get(row, 4)) ?? (total == null ? 0 : total - previous);
    items.add({
      ...item,
      'previous_qty': previous,
      'current_qty': lodha ? current : roundTo(current, 3),
      'boq_id': findBoqId(item['item_no'], item['description']),
      'sort_order': items.length,
    });
  }
  final totals = lodha
      ? _totals(grid, 10, 12, {'this_bill_amount': 'TOTAL', 'gst_amount': 'GST 18%', 'total_with_gst': 'AMOUNT'})
      : _totals(grid, 8, 9, {'this_bill_amount': 'NET TOT', 'gst_amount': 'GST 18%', 'total_with_gst': 'GRD TOT'});
  return {
    'items': items,
    for (final e in totals.entries)
      if (e.value != null) e.key: roundTo(e.value!, 2),
  };
}

void _setRaNo(String builder, List<SheetMap> sheets, int raNo) {
  if (builder == 'lodha') {
    _find(sheets, 'Challan Summary', 'challan')?.put(3, 3, raNo);
  } else if (builder == 'hiranandani') {
    _find(sheets, 'ABST', 'abst')?.put(1, 9, 'R.A. Bill No :- $raNo');
    _find(sheets, 'INV', 'inv')?.put(22, 3, raNo);
  }
}

void recalculateSheets(List<SheetMap> sheets) => recalculate([for (final s in sheets) BillGrid(s)]);

/// The previous bill's workbook moved on to RA [raNo]; unknown formats are copied as they are.
List<SheetMap> rollBillForward(String builder, dynamic sheets, int raNo) {
  final next = storableSheets(sheets);
  if (builder == 'lodha') {
    final g = _find(next, 'CUMM BOQ', 'cumm');
    if (g != null) {
      for (final (:row, item: _) in _lodhaLines(g)) {
        final previous = cellNumber(g.get(row, 3)), current = cellNumber(g.get(row, 4));
        if (previous == null && current == null) continue;
        g
          ..put(row, 3, roundTo((previous ?? 0) + (current ?? 0), 3))
          ..put(row, 4, '');
      }
    }
    _find(next, 'TAX INVOICE', 'invoice')?.put(7, 2, '');
  } else if (builder == 'hiranandani') {
    final g = _find(next, 'ABST', 'abst');
    if (g != null) {
      for (final (:row, item: _) in _hiranandaniLines(g)) {
        final total = cellNumber(g.get(row, 6));
        g.put(row, 5, roundTo(total ?? (cellNumber(g.get(row, 5)) ?? 0) + (cellNumber(g.get(row, 4)) ?? 0), 3));
      }
    }
  } else {
    return next;
  }
  _setRaNo(builder, next, raNo);
  recalculateSheets(next);
  return next;
}

/// Fills the previous columns from the API's cumulative figures and sets the RA number.
List<SheetMap> applyPreviousQuantities(String builder, dynamic sheets, List<Map<String, dynamic>> cumulative, int raNo) {
  final next = storableSheets(sheets);
  final g = builder == 'lodha'
      ? _find(next, 'CUMM BOQ', 'cumm')
      : builder == 'hiranandani'
          ? _find(next, 'ABST', 'abst')
          : null;
  if (g == null) return next;
  final done = <String, num>{};
  for (final i in cumulative) {
    final qty = roundTo(toNum(i['cumulative_qty']), 3);
    for (final name in [i['item_no'], i['description']]) {
      if (pickFirst([name]).isNotEmpty) done[_key(name, i['stage'] ?? '')] = qty;
    }
  }
  final lodha = builder == 'lodha';
  for (final (:row, :item) in lodha ? _lodhaLines(g) : _hiranandaniLines(g)) {
    final qty = done[_key(item['item_no'], item['stage'])] ?? done[_key(item['description'], item['stage'])];
    if (qty != null) g.put(row, lodha ? 3 : 5, qty);
  }
  _setRaNo(builder, next, raNo);
  recalculateSheets(next);
  return next;
}

/// Column label used in messages, e.g. "B7".
String cellLabel(int r, int c) => '${columnName(c)}${r + 1}';
