// What is left to deliver on each purchase order line, ported from the web app's
// CreateDeliveryChallan.jsx.
import '../components/parity/parity_kit.dart';

String dcId(Map<String, dynamic> r) => pickFirst([r['dc_id'], r['id'], r['challan_id']]);
String dcNumber(Map<String, dynamic> r) =>
    pickFirst([r['challan_number'], r['challan_no'], r['dc_number'], r['dc_no'], r['number']]);
String dcPoId(Map<String, dynamic> r) =>
    pickFirst([r['po_id'], r['purchase_order_id'], asMap(r['po'])['id'], asMap(r['purchase_order'])['id']]);
String dcPoNumber(Map<String, dynamic> r) =>
    pickFirst([r['po_no'], r['po_number'], r['purchase_order_no'], r['order_no']]);
List<Map<String, dynamic>> dcItemsOf(Map<String, dynamic> r) =>
    extractList(r['items'] ?? r['dc_items'] ?? r['line_items'] ?? r['challan_items']);

/// A purchase order or challan line in the shape the challan form edits.
Map<String, dynamic> dcFormItem(Map<String, dynamic> i, {bool fromPo = false, int index = 0}) => {
      'item_no': pickFirst([i['item_no'], i['boq_item_code'], i['boq_item_no'], if (fromPo) i['item_code']]),
      'name': pickFirst([i['name'], i['item_name'], i['material_name'], i['title']]),
      'description': pickFirst([i['description'], i['material_description'], if (fromPo) i['item_name']]),
      'brand_name': pickFirst([i['brand_name'], i['make'], i['brand']]),
      'specification': pickFirst([i['specification'], i['specifications'], i['spec']]),
      'width': pickFirst([i['width']]),
      'length': pickFirst([i['length']]),
      'quantity': pickFirst(fromPo ? [i['qty'], i['quantity'], i['issued_qty']] : [i['quantity'], i['qty'], i['issued_qty']]),
      'unit': pickFirst([i['unit'], i['uom'], i['UOM']]),
      'rate': pickFirst([i['Rate'], i['rate'], i['unit_price'], i['price']]),
      'boq_id': pickFirst([i['boq_id']]),
      'boq_qty': pickFirst([i['boq_qty'], i['qty'], i['quantity']]),
      'po_item_id': fromPo ? pickOr([i['id'], i['po_item_id'], i['srno']], '${index + 1}') : pickFirst([i['po_item_id']]),
    };

/// Rows saved from a PO carry its line id; others match on item number and description.
bool dcRowMatches(Map<String, dynamic> row, Map<String, dynamic> line) {
  String norm(dynamic v) => pickFirst([v]).toLowerCase().replaceAll(RegExp(r'\s+'), ' ');
  final a = pickFirst([row['po_item_id']]), b = pickFirst([line['po_item_id']]);
  if (a.isNotEmpty && a != '0' && b.isNotEmpty) return a == b;
  if (norm(row['item_no']) != norm(line['item_no'])) return false;
  final x = norm(row['description'] ?? row['material_description']), y = norm(line['description']);
  return x.isEmpty || y.isEmpty || x == y;
}

int dcLineOf(Map<String, dynamic> row, List<Map<String, dynamic>> lines) => lines.indexWhere((l) => dcRowMatches(row, l));

num dcQty(Map<String, dynamic> i) => toNum(pickFirst([i['quantity'], i['qty'], i['issued_qty']]));

/// Delivered per PO line by this PO's other challans.
List<num> deliveredPerLine(List<Map<String, dynamic>> lines, List<Map<String, dynamic>> challans, String poId,
    {String excludeId = ''}) {
  final out = List<num>.filled(lines.length, 0);
  for (final c in challans) {
    if (dcPoId(c) != poId || (excludeId.isNotEmpty && dcId(c) == excludeId)) continue;
    for (final i in dcItemsOf(c)) {
      final at = dcLineOf(i, lines);
      if (at >= 0) out[at] += dcQty(i);
    }
  }
  return out;
}
