import 'package:flutter_test/flutter_test.dart';
import 'package:madhuram_app/pages/purchase_order_form_page.dart';
import 'package:madhuram_app/utils/po_math.dart';

void main() {
  final saved = {
    'comparison_id': 7, 'vendor_id': 3, 'sample_id': 'S1', 'po_date': '2026-02-03', 'indent_date': '2026-02-01', //
    'company_name': 'Site A', 'company_gst': 'GST1', 'termsAndConditions': ['a', 'b'],
    'items': [
      {
        'item_no': '262', 'hsn': '7306', 'description': 'Pipe 25mm', 'specification': 'C', 'brand_name': 'Tata', 'UOM': 'Mtr', //
        'qty': 10, 'Rate': 100, 'Amount': 1000, 'discount': 10, 'sgst': 9, 'cgst': 9, 'boq_id': 5, 'inventory_id': 2,
      },
    ],
  };

  test('saving an edited PO keeps the item links and totals', () {
    final body = poBody(poFormValues(saved), poItemsOf(saved).map(poFormItem).toList(), saved: saved);
    final item = (body['items'] as List).single as Map;
    for (final e in {'item_no': '262', 'hsn': '7306', 'specification': 'C', 'brand_name': 'Tata', 'UOM': 'Mtr', 'qty': 10, 'Rate': 100, 'boq_id': 5, 'inventory_id': 2, 'sgst': 9}.entries) {
      expect(item[e.key], e.value, reason: e.key);
    }
    expect(body['comparison_id'], 7);
    expect(body['company_gst'], 'GST1');
    expect(body['termsAndConditions'], ['a', 'b']);
    expect([body['discount_amount'], body['after_discount'], body['cgst_amount'], body['total_amount']], [100, 900, 81, 1062]);
  });

  test('header percentages apply only when lines have none', () {
    expect(poTotals([{'qty': '2', 'rate': '50'}], discount: 10, cgst: 9, sgst: 9).total, 106.2);
    expect(poTotals([{'qty': '2', 'rate': '50', 'sgst': 5}], discount: 10, cgst: 9).total, 105);
  });

  test('limits treat same item number with another description separately', () {
    final items = [poFormItem({'item_no': '1', 'description': 'A', 'qty': 6})];
    final key = poItemKey(items.first);
    expect(poQuantityError(items, {key: 10}, {key: 4}), isNull);
    expect(poQuantityError(items, {key: 10}, {key: 5}), contains('exceeds'));
    expect(key == poItemKey({'item_no': '1', 'description': 'B'}), isFalse);
  });
}
