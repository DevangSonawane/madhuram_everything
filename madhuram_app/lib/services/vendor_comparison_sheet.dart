// Vendor comparison workbook, ported from the web app's vendorComparisonExcel.js.
import 'package:excel/excel.dart';

import '../components/parity/parity_kit.dart';
import 'excel_service.dart';

List<List<Object>> vendorComparisonRows(Map<String, dynamic> raw) {
  final groups = <String, (Map<String, dynamic>, List<Map<String, dynamic>>)>{};
  final list = extractList(raw['vendorlist'] ?? raw['vendor_list']);
  for (final v in list) {
    groups['${groups.length}'] = (v, extractList(v['pricelist']));
  }
  if (list.isEmpty) {
    for (final i in extractList(raw['pricelist'])) {
      groups.putIfAbsent(pickFirst([i['vendor_id'], i['vendor_name']]), () => (i, [])).$2.add(i);
    }
  }
  final vendors = groups.values.toList();
  String detail(Map<String, dynamic> v, List<String> keys) {
    final nested = asMap(v['vendor'] ?? v['vendor_details'] ?? v['details']);
    return pickOr([for (final k in keys) v[k], for (final k in keys) nested[k]]);
  }

  String text(Map<String, dynamic> i, List<String> keys) => pickOr([for (final k in keys) i[k]]);
  String keyOf(Map<String, dynamic> i) =>
      [text(i, ['item_no']), text(i, ['item_code']), text(i, ['item_description', 'description'])].join('|');
  final items = <String, Map<String, dynamic>>{};
  for (final (_, rows) in vendors) {
    for (final i in rows) {
      items.putIfAbsent(keyOf(i), () => i);
    }
  }
  final approved = asMap(raw['approved_vendor_details']);
  return [
    ['Vendor Comparison'],
    ['Comparison ID', pickOr([raw['id'], raw['comparison_id']]), 'Project ID', pickOr([raw['project_id']]), 'PR No', pickOr([raw['pr_no'], raw['pr_number']])],
    [
      'Approved Vendor',
      pickOr([raw['approved_vendor_name'], raw['vendor_name'], approved['vendor_name'], approved['name']]),
      'Date',
      formatDate(raw['created_at'] ?? raw['date'] ?? raw['updated_at']),
      'Vendors',
      vendors.length,
    ],
    [],
    ['Vendor Details'],
    ['Vendor ID', 'Vendor Name', 'Company Name', 'Email', 'Mobile Number', 'Location', 'Payment Terms / Notes', 'GST Number', 'PAN Number', 'Status'],
    for (final (v, rows) in vendors)
      [
        detail(v, ['vendor_id', 'id']),
        detail(v, ['vendor_name', 'name']),
        detail(v, ['vendor_company_name', 'company_name']),
        detail(v, ['vendor_email', 'email']),
        detail(v, ['mobile_number', 'phone', 'mobile']),
        detail(v, ['location', 'address']),
        pickOr([for (final r in rows) r['payment_terms'], v['payment_terms'], v['notes']]),
        detail(v, ['gst_number', 'gst', 'gstin']),
        detail(v, ['pan_number', 'pan']),
        detail(v, ['status']),
      ],
    [],
    ['Price Comparison'],
    [
      'Item No', 'Item Code', 'Description', 'Specification', 'Brand Name', 'Quantity', //
      for (final (v, _) in vendors) ...List.filled(5, detail(v, ['vendor_name', 'name'])),
    ],
    [
      ...List.filled(6, ''),
      for (final _ in vendors) ...['Rate', 'Discount %', 'SGST %', 'CGST %', 'Total Amount'],
    ],
    for (final e in items.entries)
      [
        text(e.value, ['item_no', 'item_code']),
        text(e.value, ['item_code']),
        text(e.value, ['item_description', 'description']),
        text(e.value, ['specification', 'specifications', 'spec']),
        text(e.value, ['brand_name', 'make', 'brand']),
        toNum(e.value['total_qty']),
        for (final (_, rows) in vendors)
          for (final k in ['rate', 'discount', 'sgst', 'cgst', 'amount'])
            toNum(rows.where((r) => keyOf(r) == e.key).firstOrNull?[k]),
      ],
    [
      'TOTAL', ...List.filled(5, ''), //
      for (final (_, rows) in vendors) ...['', '', '', '', rows.fold<num>(0, (s, r) => s + toNum(r['amount']))],
    ],
  ];
}

Future<void> shareVendorComparisonExcel(Map<String, dynamic> raw) async {
  final book = Excel.createExcel();
  book.rename(book.getDefaultSheet()!, 'Price Comparison');
  final sheet = book['Price Comparison'];
  final rows = vendorComparisonRows(raw);
  for (var r = 0; r < rows.length; r++) {
    ExcelService.addDataRow(sheet, rows[r], r);
  }
  for (final (c, w) in const [16.0, 18.0, 42.0, 24.0, 18.0, 12.0].indexed) {
    sheet.setColumnWidth(c, w);
  }
  final name = pickOr([raw['pr_no'], raw['id']], 'comparison').replaceAll(RegExp(r'[^\w.-]+'), '-');
  await ExcelService.shareExcel(book, 'Vendor-Comparison-$name');
}

/// Payment terms saved for each vendor of a comparison.
List<Map<String, dynamic>> vendorTerms(Map<String, dynamic> raw) => [
      for (final v in extractList(raw['vendorlist'] ?? raw['vendor_list']))
        {
          'vendor': pickOr([v['vendor_name']]),
          'terms': pickOr([
            for (final i in extractList(v['pricelist'])) ...[i['payment_terms'], i['paymentTerms']],
            v['payment_terms'],
            v['paymentTerms'],
          ]),
        },
    ];

