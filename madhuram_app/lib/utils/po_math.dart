// Purchase order items, quantity limits and totals, ported from the web app's
// CreatePurchaseOrder.jsx.
import '../components/parity/parity_kit.dart';
import 'boq_usage.dart';

num roundMoney(num v) => (v * 100).round() / 100;

/// One line = one identity: several lines can share an item number, so the
/// description, specification and brand are part of it.
String poItemKey(Map<String, dynamic> i) {
  String part(List<dynamic> v) {
    final t = pickFirst(v).toLowerCase().replaceAll(RegExp(r'\s+'), ' ');
    return t == '-' ? '' : t;
  }

  return [
    part([i['item_no'], i['boq_item_code']]),
    part([i['description'], i['item_description'], i['material_description']]),
    part([i['specification'], i['specifications'], i['spec']]),
    part([i['brand_name'], i['make'], i['brand']]),
  ].join('|');
}

List<Map<String, dynamic>> poItemsOf(Map<String, dynamic> r) => extractList(r['items'] ?? r['po_items'] ?? r['line_items']);

String poComparisonId(Map<String, dynamic> r) {
  final id = pickFirst([r['comparison_id'], r['vendor_comparison_id'], r['vendor_source_id'], r['source_id']]);
  return id == '0' ? '' : id;
}

num poQtyOf(Map<String, dynamic> i) => toNum(i['qty'] ?? i['quantity'] ?? i['issued_qty']);

Map<String, num> sumPoQuantities(Iterable<Map<String, dynamic>> items, num Function(Map<String, dynamic>) qty) {
  final out = <String, num>{};
  for (final i in items) {
    out.update(poItemKey(i), (v) => v + qty(i), ifAbsent: () => qty(i));
  }
  return out;
}

/// Any saved or approved item in the shape the form edits.
Map<String, dynamic> poFormItem(Map<String, dynamic> i) {
  dynamic first(List<String> keys) => keys.map((k) => i[k]).where((v) => '${v ?? ''}'.trim().isNotEmpty).firstOrNull;
  final qty = toNum(first(['qty', 'total_qty', 'quantity', 'issued_qty']));
  return {
    ...i,
    'item_no': pickFirst([first(['item_no', 'boq_item_no', 'boq_item_code'])]),
    'hsn': pickFirst([first(['hsn', 'hsn_code', 'item_code'])]),
    'description': pickFirst([first(['description', 'item_description', 'material_description'])]),
    'specification': pickFirst([first(['specification', 'specifications', 'spec'])]),
    'brand_name': pickFirst([first(['brand_name', 'make', 'brand'])]),
    'unit': pickFirst([first(['UOM', 'unit', 'uom'])]),
    'qty': qtyText(qty),
    'rate': '${toNum(first(['Rate', 'rate', 'unit_price', 'price']))}',
    'discount': '${toNum(first(['discount', 'discount_percentage', 'discountPercent']))}',
    'sgst': '${toNum(first(['sgst', 'sgst_percentage', 'sgstPercent']))}',
    'cgst': '${toNum(first(['cgst', 'cgst_percentage', 'cgstPercent']))}',
    'remark': pickFirst([first(['remark', 'remarks'])]),
  };
}

class PoTotals {
  final num subtotal, discount, afterDiscount, cgst, sgst, total;
  const PoTotals(this.subtotal, this.discount, this.afterDiscount, this.cgst, this.sgst, this.total);
}

/// Line discount and tax win; a purchase order without any uses its own percentages.
PoTotals poTotals(List<Map<String, dynamic>> items, {num discount = 0, num cgst = 0, num sgst = 0}) {
  final perLine = items.any((i) => ['discount', 'cgst', 'sgst'].any((k) => toNum(i[k]) != 0));
  num sub = 0, off = 0, c = 0, s = 0;
  for (final i in items) {
    final base = toNum(i['qty']) * toNum(i['rate']);
    final lineOff = base * (perLine ? toNum(i['discount']) : discount) / 100;
    final taxable = base - lineOff;
    sub += base;
    off += lineOff;
    c += taxable * (perLine ? toNum(i['cgst']) : cgst) / 100;
    s += taxable * (perLine ? toNum(i['sgst']) : sgst) / 100;
  }
  return PoTotals(roundMoney(sub), roundMoney(off), roundMoney(sub - off), roundMoney(c), roundMoney(s),
      roundMoney(sub - off + c + s));
}

/// The items as PUT/POST /api/po expects them.
List<Map<String, dynamic>> poItemsBody(List<Map<String, dynamic>> items) => [
      for (final (n, i) in items.indexed)
        {
          'srno': n + 1,
          'hsn': pickFirst([i['hsn']]),
          'description': pickFirst([i['description']]),
          'specification': pickFirst([i['specification']]),
          'brand_name': pickFirst([i['brand_name']]),
          'qty': toNum(i['qty']),
          'UOM': pickFirst([i['unit']]),
          'Rate': toNum(i['rate']),
          'Amount': roundMoney(toNum(i['qty']) * toNum(i['rate'])),
          'remark': pickFirst([i['remark']]),
          'discount': toNum(i['discount']),
          'sgst': toNum(i['sgst']),
          'cgst': toNum(i['cgst']),
          'inventory_id': toNum(i['inventory_id']).toInt(),
          'issued_qty': toNum(i['issued_qty'] ?? i['total_qty'] ?? i['qty']),
          'boq_id': toNum(i['boq_id']).toInt(),
          'boq_qty': toNum(i['boq_qty'] ?? i['total_qty'] ?? i['qty']),
          'boq_item_code': pickFirst([i['boq_item_code'], i['item_code'], i['item_no']]),
          'item_no': pickFirst([i['item_no']]),
        },
    ];

/// Error text when the lines ask for more than the comparison has left.
String? poQuantityError(List<Map<String, dynamic>> items, Map<String, num> allowed, Map<String, num> used) {
  final now = sumPoQuantities(items, (i) => toNum(i['qty']));
  for (final e in now.entries) {
    final max = allowed[e.key];
    if (max == null) continue;
    final before = used[e.key] ?? 0;
    if (before + e.value > max + 1e-9) {
      final row = items.firstWhere((i) => poItemKey(i) == e.key);
      return '${pickOr([row['item_no'], row['description']], 'An item')} exceeds the approved quantity: '
          '${qtyText(max)} approved, ${qtyText(before)} already ordered, ${qtyText(e.value)} on this PO.';
    }
  }
  return null;
}
