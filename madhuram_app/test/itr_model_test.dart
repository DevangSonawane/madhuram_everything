import 'package:flutter_test/flutter_test.dart';
import 'package:madhuram_app/models/itr.dart';

void main() {
  test('reads an ITR in the shape the create form saves', () {
    final itr = ITR.fromJson({
      'itr_id': 7,
      'itr_header': {'itr_ref_no': 'ITR-7', 'inspection_datetime': '2026-08-01T10:00'},
      'project_info': {'project_name': 'Tower'},
      'part_b_lodha_pmc': {'inspection_code': 'CODE_2'},
      'dynamic_field': [
        {'key': 'Source', 'value': 'Manual'},
      ],
    });
    expect(itr.id, '7');
    expect(itr.itrRefNo, 'ITR-7');
    expect(itr.lodhaPmcData?['inspection_code'], 'CODE_2');
    expect(itr.status, 'DRAFT');
    expect(itr.dynamicField, isNull);
  });
}
