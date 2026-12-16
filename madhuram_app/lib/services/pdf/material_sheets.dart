// Printed forms for samples, installations, purchase requests and purchase
// orders. Ports of the web app's samplePdf.js, installationPdf.js, prPdf.js and
// poPdf.js.
import 'dart:convert';
import 'dart:math' as math;

import 'package:intl/intl.dart';

import '../../components/parity/parity_kit.dart';
import '../../utils/boq_usage.dart';
import 'sheet_pdf.dart';

dynamic _json(dynamic v) {
  if (v is String && v.trim().isNotEmpty) {
    try {
      return jsonDecode(v);
    } catch (_) {
      return null;
    }
  }
  return v;
}

dynamic _first(Map m, List<String> keys) {
  for (final k in keys) {
    if (m[k] != null) return m[k];
  }
  return null;
}

// ---------------------------------------------------------------------------
// Samples and installations share one layout
// ---------------------------------------------------------------------------

String _fieldValue(Map row, String key) {
  String norm(dynamic v) => '${v ?? ''}'.toLowerCase().replaceAll(RegExp('[^a-z0-9]'), '');
  for (final f in asList(_json(row['add_fields'])).whereType<Map>()) {
    if (norm(f['key']) == norm(key)) return pickFirst([f['value']]);
  }
  return '';
}

/// The issued quantity when there is one, else the entered quantity.
String effectiveItemQty(Map row) {
  for (final v in [
    row['issued_qty'],
    row['issuedQty'],
    _fieldValue(row, 'issued_qty'),
    row['total_qty'],
    row['totalQty'],
    _fieldValue(row, 'total_qty'),
    row['selected_qty'],
    row['selectedQty'],
    _fieldValue(row, 'selected_qty'),
    row['quantity'],
    row['qty'],
    _fieldValue(row, 'quantity'),
  ]) {
    final n = toNum(v);
    if (n > 0) return qtyText(n);
  }
  return pickFirst([row['quantity'], row['qty'], row['req_qty']]);
}

String _flats(dynamic v) {
  if (v is List) {
    final parts = v.map((e) => pdfText(e, '')).where((e) => e.isNotEmpty);
    return parts.isEmpty ? '-' : parts.join(', ');
  }
  if (v is Map) return _flats(_first(v, ['flats', 'flat_no', 'flatNo', 'location']));
  return pdfText(v);
}

String _flatTimesFloor(Map<String, dynamic> r) {
  final loc = asMap(r['location']);
  final flats = pickFirst([r['flats'], r['flat_count'], loc['flat_no'], loc['flats']]);
  final floors = pickFirst([loc['floor'], r['floors'], r['floor']]);
  final a = toNum(flats), b = toNum(floors);
  if (a > 0 && b > 0) return '${qtyText(a)} x ${qtyText(b)} = ${qtyText(a * b)}';
  final parts = [flats, floors].where((e) => e.isNotEmpty);
  return parts.isEmpty ? '-' : parts.join(' x ');
}

typedef _Pair = (String label, String value);

/// Letterhead, framed title and label/value rows. Returns where the table starts.
Future<(double tableY, void Function() frame)> _framedHeader(
  SheetPdf doc, {
  required String title,
  required String fallbackHeading,
  required List<(_Pair, _Pair)> rows,
  bool frameEveryPage = true,
}) async {
  const margin = 8.0, titleH = 10.0, minRowH = 8.0;
  const x = margin;
  final w = doc.pageWidth - margin * 2;
  const splitX = x + 130.0;

  final imageH = await doc.header('prandsampleheader.png', x, margin, w);
  var frameY = margin + (imageH ?? 12) + 2;
  if (imageH == null) {
    doc.font('times', 'bold', 12);
    doc.text(fallbackHeading, x + w / 2, margin + 10, align: PdfAlign.center);
  }

  void frame() {
    if (!frameEveryPage && doc.pageNumber != 1) return;
    final top = doc.pageNumber == 1 ? frameY : margin;
    doc.lineWidth(0.5);
    doc.rect(x, top, w, doc.pageHeight - top - margin);
  }

  List<String> wrap(_Pair p, double cellX, double endX) {
    doc.font('times', 'bold', 10.5);
    final labelW = doc.textWidth(p.$1);
    doc.font('times', 'normal');
    return doc.split(pdfText(p.$2), math.max(30, endX - (cellX + labelW + 3)));
  }

  final heights = [
    for (final (l, r) in rows)
      [
        minRowH,
        wrap(l, x + 2.5, splitX).length * 4.2 + 4,
        if (r.$1.isNotEmpty) wrap(r, splitX + 2.5, x + w - 2.5).length * 4.2 + 4,
      ].reduce(math.max),
  ];
  final headerH = heights.fold<double>(0, (s, h) => s + h);

  frame();
  doc.lineWidth(0.5);
  doc.line(x, frameY + titleH, x + w, frameY + titleH);
  doc.font('times', 'bold', 14);
  doc.text(title, x + w / 2, frameY + 7, align: PdfAlign.center);
  final headerY = frameY + titleH;
  doc.rect(x, headerY, w, headerH);
  doc.line(splitX, headerY, splitX, headerY + headerH);

  void drawPair(_Pair p, double cellX, double endX, double y) {
    if (p.$1.isEmpty) return;
    final lines = wrap(p, cellX, endX);
    doc.font('times', 'bold', 10.5);
    final labelW = doc.textWidth(p.$1);
    doc.text(p.$1, cellX, y);
    doc.font('times', 'normal');
    doc.lines(lines, cellX + labelW + 1, y);
  }

  var y = headerY;
  for (var i = 0; i < rows.length; i++) {
    drawPair(rows[i].$1, x + 2.5, splitX, y + 5.4);
    drawPair(rows[i].$2, splitX + 2.5, x + w - 2.5, y + 5.4);
    y += heights[i];
    if (i < rows.length - 1) doc.line(x, y, x + w, y);
  }
  return (headerY + headerH, frame);
}

String _specOf(Map row) => pickFirst([
      row['specification'],
      row['specifications'],
      row['spec'],
      _fieldValue(row, 'specification'),
      _fieldValue(row, 'spec'),
    ]);

List<Map<String, dynamic>> _itemsOf(Map<String, dynamic> r) => asList(
      _json(r['item_description'] ?? r['items'] ?? r['item_descriptions']),
    ).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();

Future<SheetPdf> _buildQuantitySheet(Map<String, dynamic> r, {required String title, required String idKey}) async {
  final doc = SheetPdf();
  final loc = asMap(r['location']);
  final (tableY, frame) = await _framedHeader(
    doc,
    title: title,
    fallbackHeading: title.toUpperCase(),
    rows: [
      (
        ('$title ID :-', pickOr([r[idKey], r['id']])),
        ('Date :-', pdfDate(pickFirst([r['created_at'], r['updated_at'], r['date']]))),
      ),
      (('Project :-', pickOr([r['project_id']])), ('Updated :-', formatDateTime(r['updated_at']))),
      (('Building :-', pickOr([r['building_name']])), ('Site :-', pickOr([r['site_name']]))),
      (
        ('Flat/Zone :-', _flats(r['flats'] ?? loc['flats'] ?? loc['flat_no'])),
        ('Floor/Shaft :-', pickOr([loc['floor'], r['floors'], r['floor']])),
      ),
      (('Work Done :-', pickOr([r['work_done']])), ('Total :-', _flatTimesFloor(r))),
    ],
  );
  final items = _itemsOf(r);
  final w = doc.pageWidth - 16;
  doc.table(
    startY: tableY,
    x: 8,
    width: w,
    top: 8,
    size: 7.8,
    padding: 1,
    onPage: frame,
    columns: const [
      PdfCol('Sr No', width: 10, align: PdfAlign.center),
      PdfCol('BOQ Item No', width: 20, align: PdfAlign.center),
      PdfCol('HSN Code', width: 20, align: PdfAlign.center),
      PdfCol('Description', width: 52),
      PdfCol('Specification', width: 20),
      PdfCol('Brand', width: 14, align: PdfAlign.center),
      PdfCol('UOM', width: 12, align: PdfAlign.center),
      PdfCol('Qty / Flat', width: 16, align: PdfAlign.center),
      PdfCol('Quantity', align: PdfAlign.center),
    ],
    rows: [
      for (var i = 0; i < items.length; i++)
        [
          '${i + 1}',
          pickOr([items[i]['item_no'], items[i]['itemNo']]),
          pickOr([
            items[i]['boq_item_code'],
            items[i]['boqItemCode'],
            items[i]['item_code'],
            items[i]['itemCode'],
            items[i]['code'],
          ]),
          pickOr([
            items[i]['description'],
            items[i]['material_description'],
            items[i]['item_name'],
            items[i]['name'],
          ]),
          pdfText(_specOf(items[i])),
          pickOr([items[i]['brand_name'], items[i]['brandName']]),
          pickOr([items[i]['unit'], items[i]['uom'], items[i]['UOM']]),
          pickOr([items[i]['quantity'], items[i]['qty'], _fieldValue(items[i], 'quantity')]),
          pdfText(effectiveItemQty(items[i])),
        ],
    ],
  );

  final extra = [
    for (final f in asList(_json(r['add_fields'])).whereType<Map>())
      if (pickFirst([f['key'], f['value']]).isNotEmpty) [pdfText(f['key'], ''), pdfText(f['value'], '')],
  ];
  if (extra.isNotEmpty) {
    var y = doc.tableEndY + 6;
    if (y > doc.pageHeight - 30) {
      doc.addPage();
      y = 16;
    }
    doc.font('times', 'bold', 11);
    doc.text('Additional Fields', 9, y);
    doc.table(
      startY: y + 2,
      x: 8,
      width: w,
      top: 8,
      size: 9.5,
      onPage: frame,
      columns: [const PdfCol('Key', width: 45), PdfCol('Value', width: w - 45)],
      rows: extra,
    );
  }
  return doc;
}

String _quantitySheetName(Map<String, dynamic> r, String prefix, String idKey) {
  final id = pickOr([r[idKey], r['id']], prefix.toLowerCase());
  var seed = '';
  for (final item in _itemsOf(r)) {
    seed = pickFirst([item['description'], item['item_name'], item['item_code'], item['item_no']]);
    if (seed.isNotEmpty) break;
  }
  if (seed.isEmpty) seed = pickOr([r['work_done'], r['building_name'], r['site_name']], prefix.toLowerCase());
  return '$prefix-${pdfSafeName(id, prefix)}-${pdfSafeName(seed, prefix)}.pdf';
}

Future<SheetPdf> buildSamplePdf(Map<String, dynamic> sample) =>
    _buildQuantitySheet(sample, title: 'Sample', idKey: 'sample_id');

Future<void> shareSamplePdf(Map<String, dynamic> sample) async =>
    (await buildSamplePdf(sample)).share(_quantitySheetName(sample, 'Sample', 'sample_id'));

Future<SheetPdf> buildInstallationPdf(Map<String, dynamic> r) =>
    _buildQuantitySheet(r, title: 'Installation', idKey: 'installation_id');

Future<void> shareInstallationPdf(Map<String, dynamic> r) async =>
    (await buildInstallationPdf(r)).share(_quantitySheetName(r, 'Installation', 'installation_id'));

// ---------------------------------------------------------------------------
// BOQ usage summary
// ---------------------------------------------------------------------------

Future<SheetPdf> buildUsageSummaryPdf(Map<String, dynamic> sample, List<SampleUsageRow> items) async {
  final doc = SheetPdf(landscape: true);
  const x = 8.0;
  final w = doc.pageWidth - 16;
  final imageW = math.min(w, 200.0);
  final h = await doc.header('prandsampleheader.png', x + (w - imageW) / 2, 8, imageW);
  var y = h == null ? 12.0 : 8 + h + 3;
  doc.font('times', 'bold', 14);
  doc.text('BOQ Usage Summary', x + w / 2, y + 4, align: PdfAlign.center);
  y += 10;
  var infoX = x;
  doc.fontSize(9.5);
  for (final (label, value) in [
    ('Sample ID :-', pickOr([sample['sample_id'], sample['id']])),
    ('Project :-', pickOr([sample['project_name'], sample['project_id']])),
    ('Building :-', pickOr([sample['building_name']])),
    ('Work Done :-', pickOr([sample['work_done']])),
    ('Date :-', pdfDate(DateTime.now())),
  ]) {
    doc.font('times', 'bold');
    final labelW = doc.textWidth(label);
    final needed = labelW + 1 + doc.textWidth(value);
    if (infoX > x && infoX + needed > x + w) {
      infoX = x;
      y += 4.5;
    }
    doc.text(label, infoX, y);
    doc.font('times', 'normal');
    doc.text(value, infoX + labelW + 1, y);
    infoX += labelW + doc.textWidth(value) + 9;
  }
  PdfCol c(String label, [double? width, PdfAlign align = PdfAlign.center]) =>
      PdfCol(label, width: width, align: align);
  doc.table(
    startY: y + 4,
    x: x,
    width: w,
    top: 8,
    bottom: 12,
    size: 8.5,
    padding: 1.6,
    headAlign: PdfAlign.center,
    headFill: greyFill,
    columns: [
      c('Sr No', 12),
      c('BOQ Item No', 24),
      c('Item Code', 24),
      c('Item Description', null, PdfAlign.left),
      c('Samples', 20),
      c('PR', 18),
      c('PO', 18),
      c('DC', 18),
      c('MIR', 18),
      c('ITR', 18),
      c('Installation', 22),
    ],
    rows: items.isEmpty
        ? [
            ['', '', '', 'No BOQ usage items found.'],
          ]
        : [
            for (var i = 0; i < items.length; i++)
              [
                '${i + 1}',
                items[i].itemNo,
                items[i].itemCode,
                items[i].description,
                for (final n in [
                  items[i].samples,
                  items[i].pr,
                  items[i].po,
                  items[i].dc,
                  items[i].mir,
                  items[i].itr,
                  items[i].installation,
                ])
                  qtyText(n),
              ],
          ],
    onPage: () {
      doc.font('times', 'normal', 8);
      doc.text('Page ${doc.pageNumber}', doc.pageWidth - 8, doc.pageHeight - 4, align: PdfAlign.right);
    },
  );
  return doc;
}

String usageSummaryName(Map<String, dynamic> sample) =>
    'BOQ-Summary-${pdfSafeName(pickFirst([sample['sample_id'], sample['id']]), 'Sample')}.pdf';

// ---------------------------------------------------------------------------
// Purchase request ("Material Request")
// ---------------------------------------------------------------------------

Future<SheetPdf> buildPurchaseRequestPdf(Map<String, dynamic> input) async {
  final pr = extractRecord(input, ['pr', 'purchase_request', 'data']);
  final source = _json(_first(pr, ['items', 'item_description', 'pr_items', 'line_items']));
  final items = asList(source).whereType<Map>().toList();
  final doc = SheetPdf();
  final (tableY, _) = await _framedHeader(
    doc,
    title: 'Material Request',
    fallbackHeading: 'MATERIAL REQUEST',
    frameEveryPage: false,
    rows: [
      (
        ('Project Name :-', pickOr([pr['project_name'], pr['project'], pr['project_id']])),
        ('Date :-', pdfDate(pickFirst([pr['date'], pr['created_at']]))),
      ),
      (
        ('Work Order No.:-', pickOr([pr['workorder_no'], pr['work_order'], pr['wo_number']])),
        ('Floor No.:-', pickOr([pr['floor_no'], pr['floor']])),
      ),
      (('Location :-', pickOr([pr['location']])), ('Flat No.:-', pickOr([pr['flat_no'], pr['flat']]))),
      (('Sample ID :-', pickOr([pr['sample_id']])), ('', '')),
      (('Urgency :-', pickOr([pr['urgency']])), ('', '')),
    ],
  );
  doc.table(
    startY: tableY,
    x: 8,
    width: doc.pageWidth - 16,
    size: 9.5,
    headAlign: PdfAlign.left,
    columns: const [
      PdfCol('Sr no', width: 14, align: PdfAlign.center),
      PdfCol('BOQ No.', width: 20, align: PdfAlign.center),
      PdfCol('Description', width: 45),
      PdfCol('Specification', width: 32),
      PdfCol('Brand Name', width: 25),
      PdfCol('UOM', width: 14, align: PdfAlign.center),
      PdfCol('Qty / Flat', width: 14, align: PdfAlign.center),
      PdfCol('Qty', align: PdfAlign.center),
    ],
    rows: items.isEmpty
        ? [List.filled(8, '')]
        : [
            for (var i = 0; i < items.length; i++)
              [
                '${i + 1}',
                pickOr([items[i]['item_no'], items[i]['boq_no'], items[i]['boq_item_no'], items[i]['item_code']]),
                pickOr([items[i]['material_description'], items[i]['description'], items[i]['item_name']]),
                pickOr([items[i]['specification'], items[i]['specifications'], items[i]['spec']]),
                pickOr([items[i]['brand_name'], items[i]['make'], items[i]['brand']]),
                pickOr([items[i]['unit'], items[i]['uom']]),
                pickOr([items[i]['quantity'], items[i]['qty']]),
                pickOr([items[i]['req_qty'], items[i]['quantity'], items[i]['issued_qty']], '0'),
              ],
          ],
  );
  return doc;
}

Future<void> sharePurchaseRequestPdf(Map<String, dynamic> input) async {
  final pr = extractRecord(input, ['pr', 'purchase_request', 'data']);
  final doc = await buildPurchaseRequestPdf(pr);
  await doc.share('Material-Request-${pdfSafeName(pickFirst([pr['pr_number'], pr['id']]), 'pr')}.pdf');
}

// ---------------------------------------------------------------------------
// Purchase order
// ---------------------------------------------------------------------------

String _amount(dynamic v) {
  if (v == null || '$v'.trim().isEmpty) return '';
  final n = num.tryParse('$v'.replaceAll(',', '').trim());
  return n == null ? '$v' : NumberFormat('#,##,##0.00', 'en_IN').format(n);
}

String _trimNumber(num n) => n == n.roundToDouble() ? n.round().toString() : n.toStringAsFixed(2);

String _percent(num n) => n == 0 ? '-' : '${qtyText(num.parse(n.toStringAsFixed(2)))}%';

List<String> _noteLines(dynamic v) {
  if (v is List) return v.map((e) => '${e ?? ''}'.trim()).where((e) => e.isNotEmpty).toList();
  return '${v ?? ''}'.split(RegExp(r'\n+')).map((e) => e.trim()).where((e) => e.isNotEmpty).toList();
}

num _positive(List<dynamic> values, num fallback) {
  final v = values.firstWhere((e) => e != null && '$e'.trim().isNotEmpty, orElse: () => null);
  final n = toNum(v);
  return n > 0 ? n : fallback;
}

/// One purchase-order line with its discount and tax worked out.
class PoLine {
  final Map<String, dynamic> raw;
  final num base, discountPercent, discount, gstPercent, cgstPercent, sgstPercent, cgst, sgst, total;
  const PoLine._(this.raw, this.base, this.discountPercent, this.discount, this.gstPercent, this.cgstPercent,
      this.sgstPercent, this.cgst, this.sgst, this.total);

  factory PoLine(Map<String, dynamic> i) {
    final qty = _first(i, ['quantity', 'qty', 'req_qty', 'issued_qty']);
    final rate = _first(i, ['Rate', 'rate', 'unit_price', 'price', 'po_rate', 'item_rate']);
    final amount = toNum(_first(i, ['Amount', 'amount', 'total_amount', 'line_total', 'value']));
    final base = pickFirst([qty]).isNotEmpty && pickFirst([rate]).isNotEmpty ? toNum(qty) * toNum(rate) : amount;
    final discountPercent = toNum(_first(i, ['discount', 'discount_percentage', 'discountPercent']));
    final discount =
        _positive([i['discount_amount'], i['discountAmount']], base * discountPercent / 100);
    final taxable = math.max<num>(0, base - discount);
    final sp = toNum(_first(i, ['sgst', 'sgst_percentage', 'sgstPercent']));
    final cp = toNum(_first(i, ['cgst', 'cgst_percentage', 'cgstPercent']));
    final gp = toNum(_first(i, ['gst', 'gst_percentage', 'gstPercent', 'tax_percentage']));
    final combined = _positive([i['gst_amount'], i['gstAmount']], taxable * gp / 100);
    final s = _positive([i['sgst_amount'], i['sgstAmount']], taxable * sp / 100);
    final c = _positive([i['cgst_amount'], i['cgstAmount']], taxable * cp / 100);
    final gst = s + c != 0 ? s + c : combined;
    return PoLine._(i, base, discountPercent, discount, sp + cp != 0 ? sp + cp : gp, cp, sp,
        c != 0 ? c : combined / 2, s != 0 ? s : combined / 2, taxable + gst);
  }
}

const _defaultTerms = [
  'Please send your order acceptance on receipt of this order.',
  'Send all the material in single trip along with delivery challan & test certificate.',
  'Your payment term will begin from the date of material delivered at site.',
  'Transportation as per discussion (Subject to all material arrived at site as per PO)',
];

Map<String, dynamic> _poRecord(Map<String, dynamic> input) => extractRecord(input, ['purchase_order', 'po', 'data']);

Future<SheetPdf> buildPurchaseOrderPdf(Map<String, dynamic> input) async {
  final raw = _poRecord(input);
  final vendor = raw['vendor'] is Map ? asMap(raw['vendor']) : asMap(raw['vendor_details']);
  final discount = asMap(raw['discount']);
  final taxes = asMap(raw['taxes']);
  final cgstTax = asMap(taxes['cgst']), sgstTax = asMap(taxes['sgst']);
  final lines = [
    for (final e in asList(_json(_first(raw, ['items', 'po_items', 'line_items']))).whereType<Map>()) PoLine(asMap(e)),
  ];

  num total(num Function(PoLine) f) => lines.fold<num>(0, (s, l) => s + f(l));
  final halfGst = lines.map((l) => l.gstPercent).firstWhere((g) => g > 0, orElse: () => 0) / 2;
  final cgstPercent = _positive([raw['cgst_percent'], cgstTax['percent']],
      lines.map((l) => l.cgstPercent).firstWhere((v) => v > 0, orElse: () => halfGst));
  final sgstPercent = _positive([raw['sgst_percent'], sgstTax['percent']],
      lines.map((l) => l.sgstPercent).firstWhere((v) => v > 0, orElse: () => halfGst));
  final cgstAmount = _positive([raw['cgst_amount'], cgstTax['amount']], total((l) => l.cgst));
  final sgstAmount = _positive([raw['sgst_amount'], sgstTax['amount']], total((l) => l.sgst));
  final totalAmount = _positive([raw['total_amount'], raw['grand_total'], raw['amount']], total((l) => l.total));
  final subtotal = _positive([raw['subtotal_amount'], raw['subtotal']], total((l) => l.base));
  final discountAmount = _positive([raw['discount_amount'], discount['amount']], total((l) => l.discount));

  final vendorName = pickOr([
    vendor['vendor_name'],
    vendor['name'],
    raw['vendor_name'],
    raw['approved_vendor_name'],
    raw['vendor_company_name'],
    raw['project_name'],
  ]);
  final address = pickOr([
    vendor['location'],
    vendor['address'],
    raw['vendor_location'],
    raw['location'],
    raw['site_address'],
    raw['address'],
  ]);
  final site = pickOr([vendor['site'], raw['project_name'], raw['site'], raw['companyName']]);
  String contact(List<dynamic> name, List<dynamic> phone) {
    final parts = [pickFirst(name), pickFirst(phone)].where((e) => e.isNotEmpty);
    return parts.isEmpty ? '-' : parts.join(' - ');
  }

  final primary = contact(
    [raw['primary_contact_name'], raw['contact_person'], vendor['primary_contact_name'], vendor['contact_person'], vendor['vendor_name']],
    [raw['primary_contact_number'], raw['primary_contact_phone'], vendor['mobile_number'], vendor['phone'], vendor['contact_number']],
  );
  final secondary = contact(
    [raw['secondary_contact_name'], vendor['secondary_contact_name'], vendor['vendor_email'], vendor['email']],
    [raw['secondary_contact_number'], raw['secondary_contact_phone'], vendor['secondary_contact_number'], vendor['secondary_phone']],
  );
  final poDate = pickFirst([raw['date'], raw['po_date'], raw['created_at'], raw['updated_at']]);
  final indentNo = pickOr([raw['indent_no'], raw['pr_no'], raw['pr_number'], raw['purchase_request_no']]);
  final indentDate = pickFirst([raw['indent_date'], raw['pr_date'], raw['date'], raw['created_at']]);

  final doc = SheetPdf();
  const x = 8.0, y = 8.0;
  final w = doc.pageWidth - 16, h = doc.pageHeight - 16;

  final imageH = await doc.header('po-header.png', x, y, w);
  if (imageH == null) {
    doc.font('times', 'bold', 12);
    doc.text('PURCHASE ORDER', x + w / 2, y + 10, align: PdfAlign.center);
  }

  void field(String label, String value, double bx, double by, double blockW,
      {double size = 8.8, bool bold = true, int maxLines = 1}) {
    doc.font('times', 'bold', 8.6);
    doc.text(label, bx, by);
    final valueX = bx + math.max(16, doc.textWidth(label) + 2);
    doc.font('times', bold ? 'bold' : 'normal', size);
    doc.lineWidth(0.25);
    final wrapped = maxLines == 1 ? [value] : doc.split(value, math.max(14, bx + blockW - valueX));
    for (var i = 0; i < math.min(maxLines, wrapped.length); i++) {
      final ly = by + i * 4.2;
      doc.line(valueX, ly + 1.1, bx + blockW, ly + 1.1);
      doc.text(wrapped[i], valueX + 0.2, ly);
    }
  }

  final meta = y + (imageH ?? 12) + 2;
  final leftW = w * 0.64;
  final rightX = x + leftW + 8;
  final rightW = w - leftW - 8;
  field('Indent No.', '$indentNo, Dated - ${pdfDate(indentDate.isEmpty ? poDate : indentDate, separator: '/')}', x + 2,
      meta, leftW - 4);
  field(
      'Order No :',
      pickOr([
        raw['po_no'],
        raw['po_number'],
        raw['purchase_order_no'],
        raw['order_no'],
        raw['number'],
        raw['id'],
      ], 'PO'),
      rightX,
      meta,
      rightW - 2);
  field('To :', vendorName, x + 2, meta + 8.6, leftW - 4);
  field('P.O. Date :', pdfDate(poDate, separator: '-'), rightX, meta + 8.6, rightW - 2);
  field('Site :', site, x + 2, meta + 17.2, leftW - 4);
  field('Primary Contact :', primary, rightX, meta + 17.2, rightW - 2, size: 8.2);
  field('Address :', address, x + 2, meta + 25.8, leftW - 4, bold: false, maxLines: 2);
  field('Secondary Contact :', secondary, rightX, meta + 25.8, rightW - 2, size: 8.2);

  doc.table(
    startY: meta + 39.8,
    x: x,
    width: w,
    size: 7.6,
    padding: 0.8,
    minHeight: 4.8,
    valign: PdfVAlign.top,
    columns: const [
      PdfCol('Sr. No.', width: 12, align: PdfAlign.center),
      PdfCol('Item No.', width: 18),
      PdfCol('Item Description', width: 60),
      PdfCol('HSN Code', width: 16),
      PdfCol('Qty', width: 12, align: PdfAlign.center),
      PdfCol('UOM', width: 10, align: PdfAlign.center),
      PdfCol('Rate', width: 16, align: PdfAlign.right),
      PdfCol('Discount %', width: 16, align: PdfAlign.right),
      PdfCol('GST %', width: 14, align: PdfAlign.right),
      PdfCol('Final Amount', align: PdfAlign.right),
    ],
    rows: [
      for (var i = 0; i < lines.length; i++)
        [
          pickOr([lines[i].raw['sr_no'], lines[i].raw['srNo']], '${i + 1}'),
          pickOr([
            lines[i].raw['item_no'],
            lines[i].raw['itemNo'],
            lines[i].raw['boq_item_no'],
            lines[i].raw['item_code'],
            lines[i].raw['code'],
          ]),
          pickFirst([lines[i].raw['description'], lines[i].raw['material_description'], lines[i].raw['item_name']]),
          pickFirst([lines[i].raw['item_code'], lines[i].raw['itemCode'], lines[i].raw['hsn_code'], lines[i].raw['hsn']]),
          pickFirst([_first(lines[i].raw, ['quantity', 'qty', 'req_qty', 'issued_qty'])]),
          pickFirst([lines[i].raw['unit'], lines[i].raw['uom'], lines[i].raw['UOM']]),
          _amount(_first(lines[i].raw, ['Rate', 'rate', 'unit_price', 'price', 'po_rate', 'item_rate'])),
          _percent(lines[i].discountPercent),
          _percent(lines[i].gstPercent),
          _amount(lines[i].total),
        ],
    ],
  );

  // Notes are often typed with their own numbering, so drop it to avoid "1) 1)".
  doc.font('times', 'normal', 7.2);
  final contentW = w - 4;
  final notes = _noteLines(raw['notes'] ?? raw['remarks'])
      .map((l) => l.replaceFirst(RegExp(r'^\s*\(?\d+\s*[).:-]\s*'), '').trim())
      .where((l) => l.isNotEmpty)
      .toList();
  final noteLines = [for (var i = 0; i < notes.length; i++) ...doc.split('${i + 1}) ${notes[i]}', contentW)];
  var terms = _noteLines(raw['terms_and_conditions'] ?? raw['termsAndConditions'] ?? raw['terms']);
  terms = terms.isEmpty ? _defaultTerms : terms.take(4).toList();
  final termLines = [
    for (var i = 0; i < terms.length; i++) ...doc.split('${i + 1}) ${terms[i]}', contentW).take(2),
  ];

  var fy = doc.tableEndY + 6;
  final footerH = 44 + (noteLines.isEmpty ? 0 : 5 + noteLines.length * 3.4) + termLines.length * 3.4;
  if (fy + footerH > y + h - 4) {
    doc.addPage();
    fy = y;
  }

  final ty = fy + 1;
  final rightEdge = x + w - 2;
  doc.font('times', 'bold', 7.6);
  doc.text('CGST - ${_trimNumber(cgstPercent)}%', x + w - 56, ty);
  doc.text(_amount(cgstAmount), rightEdge, ty, align: PdfAlign.right);
  doc.text('SGST - ${_trimNumber(sgstPercent)}%', x + w - 56, ty + 4);
  doc.text(_amount(sgstAmount), rightEdge, ty + 4, align: PdfAlign.right);
  doc.fontSize(8.2);
  doc.text('Total Amount', x + w - 56, ty + 10);
  doc.text(_amount(totalAmount), rightEdge, ty + 10, align: PdfAlign.right);

  void underlined(String label, String value, double bx, double by, double offset) {
    doc.font('times', 'bold', 7.8);
    doc.text(label, bx, by);
    doc.font('times', 'normal');
    doc.lineWidth(0.22);
    doc.line(bx + offset, by + 1.1, bx + offset + 34, by + 1.1);
    doc.text(value, bx + offset + 0.2, by);
  }

  final typedDiscount = pickFirst([raw['discount_percent'], discount['percent']]);
  final discountText = typedDiscount.isNotEmpty
      ? '$typedDiscount%'
      : subtotal > 0 && discountAmount > 0
          ? '${_trimNumber(discountAmount / subtotal * 100)}%'
          : 'Nil';
  final gstTotal = cgstPercent + sgstPercent;
  final rightCol = x + w * 0.62;
  fy = ty + 14;
  underlined('Discount:', discountText, x, fy, 22);
  underlined('Tax:', 'GST - ${gstTotal > 0 ? _trimNumber(gstTotal) : '18'}%', rightCol, fy, 12);
  fy += 6;
  underlined('Delivery:', pickOr([raw['delivery']], 'Immediate'), x, fy, 22);
  underlined('Payment:', pickOr([raw['payment']], 'Against P.I'), rightCol, fy, 18);
  fy += 6;

  void block(String title, List<String> body) {
    doc.font('times', 'bold', 7.8);
    doc.text(title, x, fy);
    doc.font('times', 'normal', 7.2);
    for (final l in body) {
      fy += 3.4;
      if (fy > y + h - 2) {
        doc.addPage();
        fy = y + 4;
      }
      doc.text(l, x, fy);
    }
  }

  if (noteLines.isNotEmpty) {
    block('Notes:', noteLines);
    fy += 3;
  }
  fy += 5;
  block('Terms & Conditions:', termLines);

  final signY = math.max(y + h - 10, fy + 8);
  doc.font('times', 'normal', 7.6);
  doc.text('Authorised Signatory', x + w - 40, signY + 6, align: PdfAlign.center);
  doc.lineWidth(0.25);
  doc.line(x + w - 70, signY + 2.5, x + w - 10, signY + 2.5);
  return doc;
}

Future<void> sharePurchaseOrderPdf(Map<String, dynamic> input) async {
  final raw = _poRecord(input);
  final no = pdfSafeName(pickFirst([raw['po_no'], raw['po_number'], raw['order_no'], raw['id']]), 'PO');
  final date = pdfDate(pickFirst([raw['date'], raw['po_date'], raw['created_at']]), separator: '-');
  await (await buildPurchaseOrderPdf(raw)).share('Purchase-Order-$no-${pdfSafeName(date, 'date')}.pdf');
}
