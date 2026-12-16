import 'dart:io';

import 'package:archive/archive.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:madhuram_app/services/excel_service.dart';
import 'package:madhuram_app/services/vendor_comparison_parser.dart';
import 'package:madhuram_app/services/xlsx_reader.dart';
import 'package:madhuram_app/utils/vendor_comparison.dart';

List<int> workbook(String sheet) {
  final zip = Archive();
  void add(String name, String text) => zip.addFile(ArchiveFile(name, text.codeUnits.length, text.codeUnits));
  add('xl/workbook.xml',
      '<workbook xmlns:r="r"><sheets><sheet name="Q" sheetId="1" r:id="rId1"/></sheets></workbook>');
  add('xl/_rels/workbook.xml.rels', '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>');
  add('xl/sharedStrings.xml', '<sst><si><t>Acme</t></si><si><r><t>Two </t></r><r><t>runs</t></r></si></sst>');
  add('xl/styles.xml', '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>');
  add('xl/worksheets/sheet1.xml', sheet);
  return ZipEncoder().encode(zip)!;
}

void main() {
  test('reads formula results, dates, rich text and merged cells', () {
    final sheet = readXlsx(workbook('<worksheet><sheetData>'
            '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="C1" t="s"><v>1</v></c></row>'
            '<row r="3"><c r="A3"><f>2*21</f><v>42</v></c><c r="B3" s="1"><v>45292</v></c><c r="C3"><v>0.30000000000000004</v></c></row>'
            '</sheetData><mergeCells><mergeCell ref="A1:B1"/></mergeCells></worksheet>'))
        .single;
    expect(sheet.rows, [
      ['Acme', '', 'Two runs'],
      ['', '', ''],
      ['42', '2024-01-01', '0.3'],
    ]);
    expect(sheet.unmerged.first, ['Acme', 'Acme', 'Two runs']);
    expect(sheet.formulas, {'2:0': '2*21'});
  });

  test('BOQ rows keep calculated amounts and the real header row', () {
    final items = ExcelService.parseBOQRows([
      ['Project', '', '', ''],
      ['Item No', 'Description', 'Qty', 'Amount'],
      ['1', 'Item with the word item', '2', '1,250.5'],
    ])!;
    expect(items.single['description'], 'Item with the word item');
    expect(items.single['amount'], 1250.5);
  });

  const rows = [
    ['Company Name', 'Madhuram', '', '', '', '', '', '', ''],
    ['Project Name', 'Tower', '', '', '', '', '', '', ''],
    ['Indent No', '12', '', '', '', '', '', '', ''],
    ['Indent Date', '', '', '', '', '', '', '', ''],
    ['Comparison Date', '', '', '', '', '', '', '', ''],
    ['', '', '', '', '', '', '', '', ''],
    ['', '', '', '', '', 'Acme', 'Acme', 'Beta', 'Beta'],
    ['Sr No', 'HSN Code', 'Item Description', 'Qty', 'UOM', 'Rate', 'Amount', 'Rate', 'Amount'],
    ['A', '', 'PIPES', '', '', '', '', '', ''],
    ['1', '3917', 'UPVC pipe', '10', 'Mtr', '5', '50', '6', '60'],
    ['', '', '40 mm', '', '', '', '', '', ''],
    ['2', '3917', 'GST fitting', '2', 'Nos', '1,000', '2,000', '', ''],
    ['Subtotal', '', '', '', '', '', '2,050', '', '60'],
    ['GST', '', '', '', '', '18', '369', '18', '10.8'],
    ['Total Value', '', '', '', '', '', '2,419', '', '70.8'],
  ];

  test('parses vendors, items, continued descriptions and totals', () {
    final q = parseQuotationSheet(rows);
    expect(q.vendors.map((v) => v.name), ['Acme', 'Beta']);
    expect(q.items.map((i) => i.description), ['UPVC pipe 40 mm', 'GST fitting']);
    expect(q.items[0].prices[1], (rate: 6, amount: 60));
    expect(q.items[1].prices[0], (rate: 1000, amount: 2000));
    expect(q.items[1].prices[1], (rate: null, amount: null));
    expect(q.summary['Total Value'], [2419, 70.8]);
  });

  test('a sheet without an item table is refused', () {
    expect(() => parseQuotationSheet([['hello']]), throwsFormatException);
  });

  test('price rows: discount then SGST and CGST on the rest', () {
    final row = <String, dynamic>{'quantity': '10', 'rate': '100', 'discount': '10', 'sgst': '9', 'cgst': '9'};
    recalculatePriceRow(row);
    expect(row['discount_amount'], 100);
    expect(row['amount'], closeTo(1062, 1e-9));
    row['discount_amount'] = '200';
    recalculatePriceRow(row, 'discount_amount');
    expect(row['discount'], '20');
    expect(row['amount'], closeTo(944, 1e-9));
  });

  test('comparisons of one PR share its quantities', () {
    final limits = PrLimits.of([
      {'item_no': '1', 'material_description': 'Pipe', 'req_qty': 10},
    ], [
      {
        'approved_vendor': 7,
        'vendorlist': [
          {'vendor_id': 7, 'pricelist': [{'item_no': '1', 'item_description': 'pipe', 'total_qty': 4}]},
          {'vendor_id': 8, 'pricelist': [{'item_no': '1', 'item_description': 'pipe', 'total_qty': 9}]},
        ],
      },
    ]);
    Map<String, dynamic> row(num q) => {'item_no': '1', 'description': 'PIPE', 'quantity': q};
    expect(limits.remaining(row(0)), 6);
    expect(limits.check('Acme', [row(6)]), isNull);
    expect(limits.check('Acme', [row(7)]), contains('at most 6'));
  });

  test('quoted rows match on description before item number', () {
    const items = [
      {'item_no': '1', 'description': 'Pipe 20mm'},
      {'item_no': '2', 'description': 'Pipe 40mm'},
      {'item_no': '2', 'description': 'Bend'},
    ];
    expect(matchPrItem(itemNo: '1', description: 'pipe 40 mm', prItems: items), items[0]);
    expect(matchPrItem(itemNo: '9', description: 'PIPE 40mm', prItems: items), items[1]);
    expect(matchPrItem(itemNo: '2', description: 'unknown', prItems: items), isNull);
  });

  // Point XLSX_SAMPLES at a folder to check that real workbooks open.
  test('opens sample workbooks', () {
    final dir = Platform.environment['XLSX_SAMPLES'];
    if (dir == null) return;
    for (final f in Directory(dir).listSync().whereType<File>().where((f) => f.path.endsWith('.xlsx'))) {
      expect(readXlsx(f.readAsBytesSync()), isNotEmpty, reason: f.path);
    }
  });
}
