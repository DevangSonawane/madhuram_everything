import 'package:flutter_test/flutter_test.dart';
import 'package:madhuram_app/utils/pr_quantity.dart';

void main() {
  test('total is quantity per flat times floors and flats', () {
    expect(calculatedTotalQty({'quantity': '2'}, prMultiplier('3', '4')), 24);
    expect(calculatedTotalQty({'quantity': '2'}, 0), 2);
    expect(calculatedTotalQty({'quantity': '', 'source': 'Sample', 'sample_qty': 7}, 12), 7);
    expect(calculatedTotalQty({'quantity': '', 'source': 'Manual', 'sample_qty': 7}, 12), 0);
  });

  test('a saved total that differs from the calculated one is custom', () {
    expect(isCustomTotalQty(2, 24, 12), isFalse);
    expect(isCustomTotalQty(2, 20, 12), isTrue);
    expect(isCustomTotalQty(0, 20, 12), isFalse);
  });

  test('requests of one sample may not exceed the sample quantity', () {
    const sample = {'item_no': '1.1', 'description': 'Tee  Pipe', 'sample_qty': 10};
    const other = {
      'items': [
        {'item_no': '1.1', 'material_description': 'tee pipe', 'req_qty': 6},
      ],
    };
    String? check(num total, [String no = '1.1']) => prQuantityError(
          sampleItems: [sample],
          otherRequests: [other],
          rows: [
            {'item_no': no, 'description': 'TEE PIPE', 'total': '$total'},
          ],
        );
    expect(check(4), isNull);
    expect(check(5), contains('at most 4 can be used'));
    expect(check(500, '9'), isNull);
  });
}
