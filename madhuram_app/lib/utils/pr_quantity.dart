// Quantity rules of purchase requests, ported from the web app's prQuantity.js
// and CreatePurchaseRequest.jsx.
import '../components/parity/parity_kit.dart';
import 'boq_usage.dart';

num prMultiplier(dynamic floors, dynamic flats) => toNum(floors) * toNum(flats);

/// Qty per flat x (flats x floors), or the sample's issued quantity for sample
/// rows that have no per-flat quantity.
num calculatedTotalQty(Map<String, dynamic> row, num multiplier) {
  final perFlat = toNum(row['quantity']);
  if (perFlat > 0) return multiplier > 0 ? perFlat * multiplier : perFlat;
  return row['source'] == 'Sample' ? toNum(row['sample_qty']) : 0;
}

/// The API keeps no "custom" flag: a saved total that differs from the
/// calculated one was typed in by hand.
bool isCustomTotalQty(dynamic quantity, dynamic savedTotal, num multiplier) {
  final perFlat = toNum(quantity);
  if (perFlat <= 0 || savedTotal == null || '$savedTotal'.isEmpty) return false;
  final expected = multiplier > 0 ? perFlat * multiplier : perFlat;
  return (toNum(savedTotal) - expected).abs() > 1e-6;
}

String _text(dynamic v) => (v ?? '').toString().trim().toLowerCase().replaceAll(RegExp(r'\s+'), ' ');

String _limitKey(Map<String, dynamic> item) {
  final no = _text(item['item_no']);
  var description = _text(pickFirst([item['description'], item['material_description'], item['item_name']]));
  if (description == '-') description = '';
  return no.isEmpty && description.isEmpty ? '' : '$no|$description';
}

List<Map<String, dynamic>> prItemsOf(Map<String, dynamic> pr) {
  for (final key in const ['items', 'item_description', 'pr_items', 'line_items']) {
    if (pr[key] is List) return (pr[key] as List).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
  }
  return [];
}

/// All requests of a sample together may not exceed the sample's quantity of an
/// item. Rows that are not in the sample are not limited. Null when fine.
String? prQuantityError({
  required List<Map<String, dynamic>> sampleItems,
  required List<Map<String, dynamic>> otherRequests,
  required List<Map<String, dynamic>> rows,
}) {
  Map<String, num> sum(Iterable<Map<String, dynamic>> items, num Function(Map<String, dynamic>) quantity) {
    final out = <String, num>{};
    for (final item in items) {
      final key = _limitKey(item);
      if (key.isNotEmpty) out[key] = (out[key] ?? 0) + quantity(item);
    }
    return out;
  }

  final available = sum(sampleItems, (i) => toNum(i['sample_qty']));
  final existing = sum(
    otherRequests.expand(prItemsOf),
    (i) => toNum(i['req_qty'] ?? i['issued_qty'] ?? i['quantity']),
  );
  num current(Map<String, dynamic> i) => toNum(i['total']) > 0 ? toNum(i['total']) : toNum(i['quantity']);

  for (final entry in sum(rows, current).entries) {
    final limit = available[entry.key];
    if (limit == null) continue;
    final used = existing[entry.key] ?? 0;
    if (entry.value + used - limit <= 1e-6) continue;
    final row = rows.firstWhere((r) => _limitKey(r) == entry.key);
    final label = pickOr(
        ['${pickFirst([row['item_no']])} ${pickFirst([row['description']])}'.trim()], 'selected item');
    final left = limit - used < 0 ? 0 : limit - used;
    return '$label exceeds the sample quantity. Allowed total is ${qtyText(limit)}, already used in other PRs is '
        '${qtyText(used)}, so at most ${qtyText(left)} can be used here, but this PR has ${qtyText(entry.value)}.';
  }
  return null;
}
