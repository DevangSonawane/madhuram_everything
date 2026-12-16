// How much of each BOQ / sample item has been used downstream. Same matching
// rules as the web app's BOQManagement.jsx and SamplePreview.jsx.
import '../components/parity/parity_kit.dart';

String _text(dynamic v) => v == null ? '' : v.toString().trim();

String _normalized(dynamic v) =>
    _text(v).replaceAll(' ', ' ').trim().replaceAll(RegExp(r'\s+'), ' ').toLowerCase();

String _id(dynamic v) {
  final text = _text(v);
  return text == '0' ? '' : text;
}

dynamic _firstSet(Map row, List<String> keys) {
  for (final key in keys) {
    if (row[key] != null) return row[key];
  }
  return null;
}

List<Map<String, dynamic>> _rows(dynamic v) => asList(v).whereType<Map>().map((e) => asMap(e)).toList();

// ---------------------------------------------------------------------------
// BOQ list: installation quantity per BOQ row
// ---------------------------------------------------------------------------

/// Issued installation quantity keyed by `boq:`, `itemNo:` and `itemCode:`.
Map<String, num> buildInstallationUsage(List<Map<String, dynamic>> installations) {
  final usage = <String, num>{};
  void add(String key, num qty) => usage[key] = (usage[key] ?? 0) + qty;
  for (final installation in installations) {
    final items = installation['item_description'] is List ? installation['item_description'] : installation['items'];
    for (final item in _rows(items)) {
      final qty = toNum(_firstSet(item, ['issued_qty', 'boq_issued_qty', 'quantity', 'qty']));
      if (qty == 0) continue;
      final boqId = _text(item['boq_id']);
      final itemNo = _text(item['item_no']);
      final itemCode = _text(item['item_code']);
      if (boqId.isNotEmpty) add('boq:$boqId', qty);
      if (itemNo.isNotEmpty) add('itemNo:$itemNo', qty);
      if (itemCode.isNotEmpty) add('itemCode:$itemCode', qty);
    }
  }
  return usage;
}

num installationUsedFor(Map<String, num> usage, {String? boqId, String? itemNo, String? itemCode}) {
  for (final key in ['boq:${_text(boqId)}', 'itemNo:${_text(itemNo)}', 'itemCode:${_text(itemCode)}']) {
    if (key.endsWith(':')) continue;
    final value = usage[key] ?? 0;
    if (value != 0) return value;
  }
  return 0;
}

/// Ids (or embedded records) stored as merged with a BOQ row.
List<dynamic> mergedReferences(Map<String, dynamic> item) {
  final value = _firstSet(item, [
    'merged_items',
    'merge_items',
    'mergedItems',
    'mergeItems',
    'merged_boq_items',
    'merged_item_ids',
  ]);
  if (value is List) return value;
  if (value is Map) return asList(_firstSet(value, ['items', 'merged_items', 'merge_items']));
  return const [];
}

// ---------------------------------------------------------------------------
// Sample preview: usage of each sample row across PR / PO / DC / MIR / ITR
// ---------------------------------------------------------------------------

String _description(Map e) {
  final text = _normalized(
      _firstSet(e, ['description', 'item_description', 'material_description', 'item_name', 'boq_description']));
  return text == '-' ? '' : text;
}

String _itemNo(Map e) => _text(_firstSet(e, ['item_no', 'itemNo']));

/// Item numbers are reused, so a line only counts when the number AND the
/// description agree; ids and codes are fallbacks when one of them is missing.
bool entryMatchesSampleItem(Map entry, Map item) {
  final a = _normalized(_itemNo(item)), b = _normalized(_itemNo(entry));
  final da = _description(item), db = _description(entry);
  if (a.isNotEmpty && b.isNotEmpty) {
    if (a != b) return false;
    return da.isNotEmpty && db.isNotEmpty ? da == db : true;
  }
  if (da.isNotEmpty && db.isNotEmpty) return da == db;
  for (final keys in const [
    ['boq_id', 'boqId'],
    ['inventory_id', 'inventoryId'],
  ]) {
    final x = _id(_firstSet(item, keys)), y = _id(_firstSet(entry, keys));
    if (x.isNotEmpty && y.isNotEmpty) return x == y;
  }
  final x = _id(_firstSet(item, ['item_code', 'itemCode'])), y = _id(_firstSet(entry, ['item_code', 'itemCode']));
  return x.isNotEmpty && x == y;
}

num _quantity(Map entry, List<String> keys) {
  for (final key in keys) {
    final n = toNum(entry[key]);
    if (n > 0) return n;
  }
  return 0;
}

List<num> _countUsage(List<List<Map<String, dynamic>>> records, List<Map<String, dynamic>> items, List<String> keys) {
  final totals = List<num>.filled(items.length, 0);
  for (final lines in records) {
    // Repeated sample rows share a document's matching lines in order, so the
    // same quantity is never counted twice.
    final positions = <String, int>{};
    for (final entry in lines) {
      final matches = [
        for (var i = 0; i < items.length; i++)
          if (entryMatchesSampleItem(entry, items[i])) i,
      ];
      if (matches.isEmpty) continue;
      final group = matches.join(',');
      final position = positions[group] ?? 0;
      positions[group] = position + 1;
      totals[matches[position < matches.length ? position : matches.length - 1]] += _quantity(entry, keys);
    }
  }
  return totals;
}

List<List<Map<String, dynamic>>> _groupItems(List<Map<String, dynamic>> records, List<String> keys) => [
      for (final record in records)
        () {
          final nested = asMap(record['data']);
          for (final key in [...keys, 'items']) {
            if (record[key] is List) return _rows(record[key]);
            if (nested[key] is List) return _rows(nested[key]);
          }
          final isLine = _firstSet(record, [
                'boq_id',
                'boqId',
                'inventory_id',
                'inventoryId',
                'item_no',
                'itemNo',
                'item_code',
                'itemCode',
              ]) !=
              null;
          return isLine ? [record] : <Map<String, dynamic>>[];
        }(),
    ];

num _installationQty(Map item) => toNum(_firstSet(item, ['issued_qty', 'boq_issued_qty', 'quantity', 'qty']));

bool _sameBoqIdentity(Map a, Map b) {
  bool eq(List<String> keys) {
    final x = _text(_firstSet(a, keys)), y = _text(_firstSet(b, keys));
    return x.isNotEmpty && x == y;
  }

  return eq(['boq_id', 'boqId', 'id']) ||
      eq(['item_no', 'itemNo']) ||
      eq(['item_code', 'itemCode', 'boq_item_code']);
}

num _installationFor(
    List<Map<String, dynamic>> installed, Map<String, dynamic> sampleItem, List<Map<String, dynamic>> boq) {
  final sampleNo = _itemNo(sampleItem);
  if (sampleNo.isEmpty) {
    final wanted = _normalized(_firstSet(sampleItem, ['description', 'item_name', 'boq_description']));
    if (wanted.isEmpty) return 0;
    return installed
        .where((e) => _normalized(_firstSet(e, ['description', 'item_name', 'boq_description'])) == wanted)
        .fold<num>(0, (s, e) => s + _installationQty(e));
  }
  num total = 0;
  for (final line in installed) {
    final no = _itemNo(line);
    if (no.isEmpty) continue;
    if (no == sampleNo) {
      total += _installationQty(line);
      continue;
    }
    // Other numbers only count when their BOQ row was merged with this one.
    final boqRow = boq.where((b) => _itemNo(b) == no).firstOrNull;
    if (boqRow == null) continue;
    final linked = mergedReferences(boqRow).map((ref) {
      if (ref is Map) return boq.where((b) => _sameBoqIdentity(b, ref)).firstOrNull;
      final text = _text(ref);
      return boq.where((b) => _text(b['boq_id'] ?? b['id']) == text || _itemNo(b) == text).firstOrNull;
    });
    if (linked.any((b) => b != null && _itemNo(b) == sampleNo)) total += _installationQty(line);
  }
  return total;
}

class SampleUsageRow {
  final String itemNo;
  final String itemCode;
  final String description;
  final num samples, pr, po, dc, mir, itr, installation;
  const SampleUsageRow(this.itemNo, this.itemCode, this.description, this.samples, this.pr, this.po, this.dc,
      this.mir, this.itr, this.installation);

  Map<String, dynamic> toMap() => {
        'item_no': itemNo,
        'item_code': itemCode,
        'description': description,
        'samples': samples,
        'pr': pr,
        'po': po,
        'dc': dc,
        'mir': mir,
        'itr': itr,
        'installation': installation,
      };
}

class SampleDownstream {
  final List<Map<String, dynamic>> prs, pos, dcs, mirs, itrs, installations;
  const SampleDownstream({
    this.prs = const [],
    this.pos = const [],
    this.dcs = const [],
    this.mirs = const [],
    this.itrs = const [],
    this.installations = const [],
  });
}

List<SampleUsageRow> buildSampleUsage(
    List<Map<String, dynamic>> sampleItems, SampleDownstream d, List<Map<String, dynamic>> boq) {
  const issued = ['issued_qty', 'quantity', 'qty'];
  final pr = _countUsage(_groupItems(d.prs, ['items', 'pr_items', 'line_items', 'material_items']), sampleItems,
      ['issued_qty', 'req_qty', 'quantity', 'qty']);
  // PO usage is the ordered quantity; issued_qty there is the inventory issue.
  final po = _countUsage(_groupItems(d.pos, ['items', 'po_items', 'line_items']), sampleItems, ['qty', 'quantity']);
  final dc =
      _countUsage(_groupItems(d.dcs, ['items', 'dc_items', 'line_items', 'challan_items']), sampleItems, issued);
  final mir = _countUsage(_groupItems(d.mirs, ['items', 'mir_items', 'line_items']), sampleItems, issued);
  final itr =
      _countUsage(_groupItems(d.itrs, ['items', 'itr_items', 'line_items', 'inventory_items']), sampleItems, issued);
  final installed =
      _groupItems(d.installations, ['item_description', 'items', 'installation_items']).expand((e) => e).toList();
  return [
    for (var i = 0; i < sampleItems.length; i++)
      SampleUsageRow(
        pickOr([sampleItems[i]['item_no']]),
        pickOr([sampleItems[i]['item_code'], sampleItems[i]['boq_item_code']]),
        pickOr([sampleItems[i]['description'], sampleItems[i]['item_name']]),
        toNum(_firstSet(sampleItems[i], ['issued_qty', 'boq_issued_qty', 'quantity'])),
        pr[i],
        po[i],
        dc[i],
        mir[i],
        itr[i],
        _installationFor(installed, sampleItems[i], boq),
      ),
  ];
}

/// "12" for whole numbers, "12.5" otherwise (max 3 decimals).
String qtyText(num value) {
  final text = value.toStringAsFixed(3);
  return text.replaceFirst(RegExp(r'\.?0+$'), '');
}
