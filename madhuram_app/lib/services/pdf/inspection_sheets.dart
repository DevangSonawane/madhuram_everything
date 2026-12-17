// Printed inspection forms: MIR (Lodha and Hiranandani) and ITR (Lodha WIR).
// Ports of the web app's mirPdf.js and itrPdf.js.
import 'dart:convert';
import 'dart:math' as math;

import 'package:intl/intl.dart';
import 'package:pdf/pdf.dart' show PdfColors;

import '../../components/parity/parity_kit.dart';
import 'sheet_pdf.dart';

/// Nested objects sometimes arrive as JSON text.
Map<String, dynamic> _map(dynamic v) {
  if (v is String && v.trim().startsWith('{')) {
    try {
      return asMap(jsonDecode(v));
    } catch (_) {}
  }
  return asMap(v);
}

List<Map<String, dynamic>> _rows(dynamic v) {
  if (v is String && v.trim().startsWith('[')) {
    try {
      v = jsonDecode(v);
    } catch (_) {}
  }
  return asList(v).whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
}

String _f(Map m, List<String> keys, [String fallback = '']) => pickOr([for (final k in keys) m[k]], fallback);

String _date(dynamic v) => pdfDate(v, separator: '/', empty: '');

String _dateTime(dynamic v, {bool twelveHour = true}) {
  final d = parseDate(v);
  if (d == null) return pdfText(v, '');
  return '${_date(v)} ${DateFormat(twelveHour ? 'hh:mm a' : 'HH:mm').format(d)}';
}

String _yesNo(dynamic v) {
  if (v is bool) return v ? 'Yes' : 'No';
  final t = pdfText(v, '').toLowerCase();
  if (const ['yes', 'y', 'true'].contains(t)) return 'Yes';
  if (const ['no', 'n', 'false'].contains(t)) return 'No';
  return pdfText(v, '');
}

String _fileNames(dynamic v) => _rows(v).map((f) => _f(f, ['file_name', 'name'])).where((e) => e.isNotEmpty).join(', ');

List<Map<String, String>> _mirItems(Map<String, dynamic> r) {
  final items = _rows(r['items']).isNotEmpty ? _rows(r['items']) : _rows(r['mir_items']);
  final kept = items.where((i) => i['include_in_mir'] != false).toList();
  return [
    for (var i = 0; i < kept.length; i++)
      {
        'sr': _f(kept[i], ['srno', 'sr_no', 'srNo'], '${i + 1}'),
        'no': _f(kept[i], ['item_no', 'itemNo', 'item_code', 'itemCode'], '-'),
        'desc': _f(kept[i], ['description', 'item_name', 'material_description', 'name'], '-'),
        'name': _f(kept[i], ['name', 'item_name'], '-'),
        'spec': _f(kept[i], ['specification', 'specifications', 'spec'], '-'),
        'brand': _f(kept[i], ['brand_name', 'make', 'brand'], '-'),
        'uom': _f(kept[i], ['uom', 'unit', 'UOM'], '-'),
        'qty': _f(kept[i], ['qty', 'quantity'], '-'),
        'hsn': _f(kept[i], ['hsn', 'item_code']),
      },
  ];
}

/// Underlined "label: value" field. [labelW] is where the value starts; on a
/// label that is longer than that, the value moves right so they never overlap.
void _lineField(SheetPdf d, String label, String value, double x, double y, double w, double labelW) {
  d.font('helvetica', 'normal', 8.6);
  d.lineWidth(0.25);
  d.text(label, x, y);
  final vx = x + math.max(labelW, d.textWidth(label) + 2);
  d.line(vx, y + 1.2, math.max(x + w, vx), y + 1.2);
  d.font('times', 'normal');
  d.text(value, vx + 1, y);
}

double _wrappedField(SheetPdf d, String label, String value, double x, double y, double w,
    {required double labelWidth, required double minHeight}) {
  const gap = 3.6;
  d.font('helvetica', 'normal', 8);
  final labels = d.split(label, labelWidth);
  d.lines(labels, x, y);
  // The answer sits beside the question's last line, above the rule.
  final lastLineY = y + (labels.length - 1) * gap;
  d.lineWidth(0.25);
  d.line(x, lastLineY + 2, x + w, lastLineY + 2);
  final answerX = x + d.textWidth(labels.last) + 3;
  d.font('times', 'normal');
  d.text(value, answerX, lastLineY);
  return math.max(minHeight, labels.length * gap + 4);
}

void _inlineField(SheetPdf d, String label, String value, double x, double y, double valueW) {
  d.font('helvetica', 'normal', 8.6);
  d.lineWidth(0.25);
  d.text(label, x, y);
  final vx = x + d.textWidth(label) + 2;
  d.line(vx, y + 1.2, vx + valueW, y + 1.2);
  d.font('times', 'normal');
  d.text(value, vx + 1, y);
}

// ---------------------------------------------------------------------------
// MIR
// ---------------------------------------------------------------------------

bool isHiranandaniMir(Map<String, dynamic> r) {
  final explicit = _f(r, ['format', 'template_type', 'client_name']).toLowerCase();
  return explicit.contains('hiran') ||
      pickFirst([r['control_form']]).isNotEmpty ||
      _rows(r['material_rows']).isNotEmpty ||
      _map(r['close_out']).isNotEmpty;
}

Future<SheetPdf> buildMirPdf(Map<String, dynamic> r) async => isHiranandaniMir(r) ? _hiranandaniMir(r) : _lodhaMir(r);

Future<void> shareMirPdf(Map<String, dynamic> r) async {
  final name = pdfSafeName(pickFirst([r['mir_refrence_no'], r['mir_reference_no'], r['mir_no']]), 'MIR');
  await (await buildMirPdf(r)).share('$name.pdf');
}

const mirDisciplines = [
  'Structural / Civil',
  'Arch / Finishing',
  'Landscape',
  'Mechanical',
  'Electrical',
  'Plumbing',
  'Facade',
  'Others',
];

const mirResultCodes = [
  ('Code 1', 'Approved - Material can be used'),
  ('Code 2', 'Conditionally approved. Material can be used, Resubmit incorporating comments indicated'),
  ('Code 3', 'Revise & Resubmit. Material may not be used'),
  ('Code 4', 'For information and records only.'),
];

SheetPdf _lodhaMir(Map<String, dynamic> r) {
  final sub = _map(r['request_submission']);
  final con = _map(r['contractor_part']);
  final pmc = _map(r['lodha_pmc']);
  final reports = _map(pmc['inspection_reports']);
  final signs = _map(pmc['sign_offs']);
  final d = SheetPdf();
  const x = 10.0, w = 190.0;

  void pair(double y, double h, String l1, String v1, String l2, String v2) {
    d.cell(x, y, 27, h, l1, style: 'bold', size: 8.2);
    d.cell(x + 27, y, 80, h, v1, family: 'times', size: 8.8);
    d.cell(x + 107, y, 35, h, l2, style: 'bold', size: 8.1);
    d.cell(x + 142, y, 48, h, v2, family: 'times', size: 8.4);
  }

  double header(bool first) {
    const y = 14.0;
    d.lineWidth(0.6);
    d.rect(x, y, w, 262);
    d.font('helvetica', 'bold', 16);
    d.text('LODHA', x + 11, y + 12);
    d.fontSize(7);
    d.text('BUILDING A BETTER LIFE', x + 11, y + 16);
    d.cell(x, y + 20, w, 8, 'MATERIAL INSPECTION REQUEST - (MIR)',
        fill: beigeFill, style: 'bold', size: 11, align: PdfAlign.center, border: 0.6);
    pair(y + 28, 7, 'Project Name', _f(r, ['project_name']), 'MIR Ref.No',
        _f(r, ['mir_refrence_no', 'mir_reference_no', 'mir_no']));
    pair(y + 35, 7, 'Project Code', _f(r, ['project_code']), 'Material Code', _f(r, ['material_code']));
    if (!first) return y + 42;
    pair(y + 42, 12, 'Client/Employer', _f(r, ['client_name']), 'Request submission\n(Date & Time)',
        _date(r['client_submission_date']));
    pair(y + 54, 12, 'PMC/LODHA\nEngineer', _f(r, ['pmc']), 'Inspection\n(Date & Time)',
        _dateTime(r['inspection_date_time']));
    pair(y + 66, 8, 'Contractor', _f(r, ['contractor']), 'MIR Submitted To', _f(sub, ['submitted_to']));
    pair(y + 74, 11, 'Vendor Code', _f(r, ['vendor_code']), 'Ref.Doc.Attached',
        _fileNames(r['refrence_docs_attached']));
    return y + 85;
  }

  void templateRef() {
    d.font('helvetica', 'normal', 8);
    d.text(
        'Template Ref: ${_f(r, ['template_ref'])}, Rev- ${_f(r, ['template_revision'])}, Date: ${_f(r, ['template_date'])}',
        105,
        286,
        align: PdfAlign.center);
  }

  void band(double y, String title, [double size = 9]) =>
      d.cell(x, y, w, 7, title, fill: beigeFill, style: 'bold', size: size, border: 0.6);

  var y = header(true);
  final raw = sub['discipline'];
  final disciplines = raw is List
      ? raw.map((e) => pdfText(e, '')).toSet()
      : pdfText(raw, '').split(',').map((e) => e.trim()).toSet();
  for (var i = 0; i < mirDisciplines.length; i++) {
    final cx = x + 3 + i * 23.2;
    d.lineWidth(0.25);
    d.check(cx, y + 2, disciplines.contains(mirDisciplines[i]));
    d.font('helvetica', 'normal', 6.6);
    d.text(mirDisciplines[i], cx + 4, y + 4.5);
  }
  y += 10;
  band(y, 'Part A: By the Contractor');
  y += 12;
  _lineField(d, 'Material Submittal approved (Yes/NO). if Yes,Approval Reference No:', _f(con, ['approval_ref_no']),
      x + 1, y, w - 3, 101);
  y += 5;
  band(y, 'Description of Supplied Materials', 8.8);
  y += 9;

  final items = _mirItems(r);
  PdfCol col(String l, double width, [PdfAlign a = PdfAlign.left]) => PdfCol(l, width: width, align: a);
  d.table(
    startY: y,
    x: x + 1,
    width: 188,
    size: 7.2,
    headSize: 7.4,
    padding: 1.2,
    border: 0.25,
    headAlign: PdfAlign.center,
    columns: [
      col('Sr. No.', 12, PdfAlign.center),
      col('Item No', 19, PdfAlign.center),
      col('Description', 41),
      col('Name', 29),
      col('Specification', 25),
      col('Brand Name', 25),
      col('UOM', 18, PdfAlign.center),
      col('Qty', 19, PdfAlign.center),
    ],
    rows: items.isEmpty
        ? [List.filled(8, '')]
        : [
            for (final i in items)
              [i['sr']!, i['no']!, i['desc']!, i['name']!, i['spec']!, i['brand']!, i['uom']!, i['qty']!],
          ],
  );
  y = d.tableEndY + 5;
  // Long item lists push the rest of Part A onto its own page.
  if (y > 178) {
    d.addPage();
    y = 20;
  }
  d.lineWidth(0.25);
  d.line(x, y, x + w, y);
  _lineField(d, 'Previous Quantity:', _f(con, ['previous_qty']), x + 1, y + 6, 62, 31);
  _lineField(d, 'Current Qty:', _f(con, ['current_qty']), x + 70, y + 6, 50, 22);
  _lineField(d, 'Cumulative Qty:', _f(con, ['cumulative_qty']), x + 128, y + 6, 57, 28);
  y += 13;
  for (final (label, key, lw) in const [
    ('BOQ Reference :', 'boq_reference', 28.0),
    ('Manufacturer - Country of Origin:', 'manufacturer_country', 51.0),
    ('Supplier :', 'supplier', 28.0),
    ('Supplied Quantity and Delivery Note Number:', 'delivery_note_number', 75.0),
    ('Date of Receipt of Material On Site:', 'receipt_date', 62.0),
    ('Storage Location:', 'storage_location', 33.0),
  ]) {
    _lineField(d, label, key == 'receipt_date' ? _date(con[key]) : _f(con, [key]), x + 1, y, 186, lw);
    y += 8;
  }
  y -= 2;
  for (final (label, value, lw, mh) in [
    (
      'Any material which requires test certificate shall be delivered along with the MTC:',
      _yesNo(con['test_certificate_delivered']),
      132.0,
      8.0,
    ),
    (
      'Any material which requires field test is conducted and test results are complying with the acceptance criteria/values:',
      _yesNo(con['field_test_compliance_note']),
      150.0,
      11.0,
    ),
    (
      'Any material which requires third party test, is it under contractor scope? (Yes/No)',
      _yesNo(con['third_party_test_contractor_compliance_note']),
      134.0,
      8.0,
    ),
    (
      "Any material which requires third party test, is it under Lodha's scope? (Yes/No)",
      _yesNo(con['third_party_test_lodha_compliance_note']),
      134.0,
      8.0,
    ),
  ]) {
    y += _wrappedField(d, label, value, x + 1, y, 186, labelWidth: lw, minHeight: mh);
  }
  y += 4;
  d.font('helvetica', 'bold', 8.6);
  d.text('Contractor:', x + 1, y);
  y += 6;
  _inlineField(d, 'Name:', _f(con, ['contractor_name']), x + 1, y, 58);
  _inlineField(d, 'Signature:', _f(con, ['contractor_signature']), x + 72, y, 36);
  _inlineField(d, 'Date:', _date(con['contractor_date']), x + 128, y, 24);
  d.font('helvetica', 'normal', 8);
  d.text('P.T.O  Page1', x + 170, y);
  templateRef();

  d.addPage();
  y = header(false);
  band(y, 'Part B: Lodha/PMC');
  y += 11;
  d.font('helvetica', 'bold', 9);
  d.text('Inspection Reports:', x + 1, y);
  y += 6;
  for (final (label, key) in const [
    ('Physical Damage?', 'physical_damage'),
    ('Details Given in Delivery Note Correct? (Type, Size, Wt., Qty. etc.)', 'delivery_note_correct'),
    ('Conform with Approved Material Submittal', 'conform_approved_submittal'),
    ('Any material which requires test certificate shall be delivered along with the MTC:', 'mtc_delivered'),
    (
      'Any material which requires field test is conducted and test results are complying with the acceptance criteria/values',
      'field_test_compliance',
    ),
    (
      'Any material which requires third party test, is it under contractor scope? (Yes/No)',
      'third_party_contractor_scope',
    ),
    ("Any material which requires third party test, is it under Lodha's scope? (Yes/No)", 'third_party_lodha_scope'),
  ]) {
    final answer = _yesNo(reports[key]);
    d.font('helvetica', 'normal', 8.3);
    d.lines(d.split(label, 122), x + 1, y);
    d.lineWidth(0.25);
    d.check(x + 130, y - 3, answer == 'Yes');
    d.text('Yes', x + 139, y);
    d.lineWidth(0.25);
    d.check(x + 154, y - 3, answer == 'No');
    d.text('No', x + 163, y);
    y += label.length > 78 ? 10 : 8;
  }
  y += 2;
  void sign(String label, String key, double sx, double sy, double sw) =>
      _lineField(d, label, _f(signs, [key]), sx, sy, sw, 0);
  sign('Civil & Finishing Materials - Project Manager Sign:', 'civil_project_manager', x + 1, y, 94);
  sign('Landscape Materials - Landscape Architect Sign:', 'landscape_architect', x + 98, y, 90);
  y += 8;
  sign('Project Quality Manager Sign:', 'civil_quality_manager', x + 1, y, 94);
  y += 8;
  sign('Facade Materials - Facade Manager Sign:', 'facade_manager', x + 1, y, 94);
  sign('MEP Materials (MEP Manager) Sign:', 'mep_manager', x + 98, y, 90);
  y += 6;
  d.cell(x, y, w, 24, 'Comments:\n${_f(pmc, ['comments'])}', size: 8, valign: PdfVAlign.top);
  y += 28;
  band(y, 'Lodha/PMC');
  y += 12;
  d.font('helvetica', 'normal', 8.5);
  d.text('The above materials have been inspected on site and found, at time of inspection, to be:', x + 1, y);
  y += 8;
  final code = _f(pmc, ['result_code']);
  for (final (c, label) in mirResultCodes) {
    d.lineWidth(0.25);
    d.check(x + 4, y - 3, code == c);
    d.font('helvetica', 'bold', 8.5);
    d.text(c, x + 14, y);
    d.font('helvetica', 'italic');
    d.text('- $label', x + 29, y);
    y += 8;
  }
  y += 4;
  _inlineField(d, 'Name:', _f(pmc, ['result_name']), x + 7, y, 50);
  _inlineField(d, 'Signature:', _f(pmc, ['result_signature']), x + 78, y, 42);
  _inlineField(d, 'Date:', _date(pmc['result_date']), x + 148, y, 28);
  y += 12;
  final distRaw = pmc['distribution'];
  final dist = _map(distRaw);
  final distText = distRaw is String ? distRaw.toLowerCase() : '';
  final toLodha = dist.isEmpty ? distText.contains('lodha') : dist['lodha'] == true;
  final toContractor = dist.isEmpty ? distText.contains('contractor') : dist['contractor'] == true;
  final others = dist.isEmpty ? (toLodha || toContractor ? '' : distText) : pdfText(dist['others'], '');
  d.font('helvetica', 'bolditalic', 8.5);
  d.text('Distribution:', x + 1, y);
  for (final (cx, on, label) in [
    (x + 64, toLodha, 'Lodha'),
    (x + 93, toContractor, 'Contractor'),
    (x + 125, others.isNotEmpty, 'Others ${others.isEmpty ? '....................' : others} Page 2'),
  ]) {
    d.lineWidth(0.25);
    d.check(cx, y - 3, on);
    d.font('helvetica', 'normal');
    d.text(label, cx + 8, y);
  }
  templateRef();
  return d;
}

Future<SheetPdf> _hiranandaniMir(Map<String, dynamic> r) async {
  final notes = _map(r['notes']);
  final close = _map(r['close_out']);
  final items = _mirItems(r);
  final d = SheetPdf();
  const x = 8.0, w = 194.0, half = w / 2;
  if (await d.header('hiranandani-mir-header.png', x, 5, w, h: 22) == null) {
    d.font('helvetica', 'bold', 12);
    d.text(_f(r, ['client_name', 'project_name'], 'HIRANANDANI'), 105, 14, align: PdfAlign.center);
    d.fontSize(10);
    d.text('MATERIAL INSPECTION REQUEST', 105, 20, align: PdfAlign.center);
  }
  var y = 28.0;
  void bold(double cx, double cw, double h, String t, {bool green = false, PdfVAlign v = PdfVAlign.middle}) =>
      d.cell(cx, y, cw, h, t, style: 'bold', valign: v, fill: green ? greenFill : null);
  bold(x, half, 7, 'CONTROL FORMS');
  bold(x + half, half, 7, _f(r, ['control_form']));
  y += 7;
  bold(x, half, 7, 'Title : Material Inspection Request');
  bold(x + half, half, 7, _f(r, ['revision']));
  y += 7;
  bold(x, half, 8, 'Project Name : ${_f(r, ['project_name'])}');
  bold(x + half, half, 8, 'Location : ${_f(r, ['location'])}');
  y += 8;
  bold(x, w, 9, 'Name of the Supplier : ${_f(r, ['contractor'])}');
  y += 9;
  bold(x, half, 9, 'Material to be inspected : ${_f(r, ['material_to_inspect', 'material_code'])}');
  bold(x + half, half, 9, 'Location of Storage: ${_f(r, ['storage_location'])}');
  y += 9;
  bold(x, half, 8, 'Date of Inspection : ${_date(r['inspection_date_time'])}');
  bold(x + half, half, 8, 'MIR No : ${_f(r, ['mir_refrence_no', 'mir_reference_no', 'mir_no'])}');
  y += 8;
  bold(x, w, 13, 'Attachments\n${_fileNames(r['refrence_docs_attached'])}', v: PdfVAlign.top);
  y += 13;
  bold(x, w, 7, 'NOTES / DETAILS', green: true);
  y += 7;
  for (final (l, lv, rl, rv) in [
    ('Manufacturer:', _f(notes, ['manufacturer']), 'Purchase Order No.:', _f(notes, ['purchase_order_no'], _f(r, ['po_id']))),
    (
      'Manufacturer Date:',
      _date(notes['manufacturer_date']),
      'Challan / Invoice Note No:',
      _f(notes, ['challan_invoice_no'], _f(r, ['challan_no'])),
    ),
    ('Expiry Date:', _date(notes['expiry_date']), 'Delivery Date:', _date(notes['delivery_date'])),
    ('Batch No:', _f(notes, ['batch_no']), 'Material Submittal Ref:', _f(notes, ['material_submittal_ref'])),
    ('Source / Country of Origin:', _f(notes, ['source_country']), 'Specification Ref:', _f(notes, ['specification_ref'])),
    ('Quantity Delivered:', _f(notes, ['quantity_delivered']), 'Drawings Ref:', _f(notes, ['drawings_ref'])),
  ]) {
    d.cell(x, y, half, 8, '$l $lv');
    d.cell(x + half, y, half, 8, '$rl $rv');
    y += 8;
  }
  y += 4;
  final typed = _rows(r['material_rows']);
  final rows = typed.isNotEmpty
      ? [
          for (final m in typed) [_f(m, ['material']), _f(m, ['size']), _f(m, ['quantity']), _f(m, ['unit'])],
        ]
      : [
          for (final i in items) [i['desc']!, i['hsn']!, i['qty']!, i['uom']!],
        ];
  while (rows.length < 5) {
    rows.add(['', '', '', '']);
  }
  d.table(
    startY: y,
    x: x,
    width: w,
    family: 'helvetica',
    border: 0.25,
    minHeight: 7,
    columns: const [
      PdfCol('Material', width: 108),
      PdfCol('Size', width: 34),
      PdfCol('Quantity', width: 30),
      PdfCol('Unit', width: 22),
    ],
    rows: rows,
  );
  y = d.tableEndY + 4;
  const blockH = 14.0 + 18 + 18 + 7 + 42;
  if (y + blockH > 290) {
    d.addPage();
    y = 12;
  }

  void signRow(String title, String name, String fallback, String signature, {bool italic = false}) {
    bold(x, 68, 18, title, v: PdfVAlign.top);
    d.cell(x + 68, y, 68, 18, name.isEmpty ? fallback : name, valign: PdfVAlign.bottom);
    d.cell(x + 136, y, 58, 18, signature.isEmpty ? 'Date & Signature' : signature,
        family: italic ? 'times' : 'helvetica', style: italic ? 'italic' : 'normal', valign: PdfVAlign.bottom);
    y += 18;
  }

  final receivedName = _f(r, ['received_by_name']);
  final receivedSign = _f(r, ['received_by_date_signature']);
  d.cell(x, y, w, 14,
      'The Contractor hereby certifies that the materials delivered are in accordance with the drawings, specifications and local regulations and building standards');
  y += 14;
  signRow('MIR Raised by:', _f(r, ['mir_raised_by_name']), 'Name of the Contractors representative',
      _f(r, ['mir_raised_by_date_signature']),
      italic: true);
  signRow('Received by:', receivedName, 'Name of the Client representative', receivedSign, italic: true);
  bold(x, 136, 7, 'Inspection Engineers comments', green: true);
  bold(x + 136, 58, 7, 'Approvals', green: true);
  y += 7;
  d.cell(x, y, 136, 42, _f(r, ['inspection_engineer_comments']), valign: PdfVAlign.top);
  final approval = _f(r, ['approval_code']);
  const codes = [('A', 'Approved'), ('B', 'Approved as Noted'), ('C', 'Revise and Resubmit'), ('D', 'Rejected')];
  for (var i = 0; i < codes.length; i++) {
    d.cell(x + 136, y + i * 10.5, 58, 10.5, '${codes[i].$1} - ${codes[i].$2}',
        style: approval == codes[i].$1 ? 'bold' : 'normal');
  }

  d.addPage();
  y = 12;
  bold(x, 136, 20, 'Checked by (Client Representative) :\n${_f(r, ['checked_by_client_representative'])}',
      v: PdfVAlign.top);
  d.cell(x + 136, y, 58, 20, _f(r, ['checked_by_date_signature'], 'Date & Signature'), valign: PdfVAlign.bottom);
  y += 20;
  d.cell(x, y, w, 14,
      'Inspection / Approval of the works does not relieve the contractor of his obligation in completing the works in accordance with contract documents, drawings and any other local regulations and standards',
      size: 7.5);
  y += 14;
  signRow('Issued by:', _f(r, ['issued_by_name']), 'Name of the contractors representative',
      _f(r, ['issued_by_date_signature']));
  signRow('Received by:', receivedName, 'Name of the Client representative', receivedSign);
  bold(x, w, 7, 'Follow Up / close-Out report', green: true);
  y += 7;
  bold(x, 136, 10, 'Action Taken:\n${_f(close, ['action_taken'])}', v: PdfVAlign.top);
  bold(x + 136, 58, 10, 'Checked by:\n${_f(close, ['checked_by'])}', v: PdfVAlign.top);
  y += 10;
  final status = _f(close, ['status']);
  for (final (cx, label) in const [(x, 'Completed'), (x + 68, 'Ongoing')]) {
    d.cell(cx, y, 68, 14, label, style: status == label ? 'bold' : 'normal', valign: PdfVAlign.top);
  }
  d.cell(x + 136, y, 58, 14, _f(close, ['date_signature'], 'Date & Signature'), valign: PdfVAlign.bottom);
  return d;
}

// ---------------------------------------------------------------------------
// ITR / WIR
// ---------------------------------------------------------------------------

const _disciplineNames = {'Structural / Civil': 'Structural /Civil', 'Arch / Finishing': 'Arch/Finishing', 'Others': 'Others(Specify)'};

const _disciplineBoxes = [
  'Surveying',
  'Mechanical',
  'Electrical',
  'Plumbing',
  'Others(Specify)',
  'Structural /Civil',
  'Arch/Finishing',
  'Landscape',
  'Facade',
  'ID',
];

Future<void> shareItrPdf(Map<String, dynamic> itr, {String? itrId}) async {
  final name = (itrId ?? '').isNotEmpty
      ? 'ITR -$itrId'
      : pdfSafeName(pickFirst([_map(itr['itr_header'])['itr_ref_no'], itr['itr_ref_no'], itr['itr_no']]), 'ITR');
  await (await buildItrPdf(itr)).share('$name.pdf');
}

Future<SheetPdf> buildItrPdf(Map<String, dynamic> input) async {
  final p = _map(input['payload']).isNotEmpty ? _map(input['payload']) : input;
  Map<String, dynamic> part(List<String> keys) {
    for (final k in keys) {
      final m = _map(p[k]);
      if (m.isNotEmpty) return m;
    }
    return {};
  }

  final info = part(['project_info', 'projectInfo']);
  final head = part(['itr_header', 'itrHeader']);
  final loc = part(['location']);
  final qty = part(['quantity']);
  final att = part(['attachments']);
  final con = part(['part_a_contractor', 'partAContractor', 'contractor_part']);
  final pmc = part(['part_b_lodha_pmc', 'partBLodhaPmc', 'lodha_pmc', 'lodhaPmc']);
  final signs = _map(pmc['signoffs'] ?? pmc['sign_offs']);
  var items = _rows(p['work_items']);
  if (items.isEmpty) items = _rows(p['workItems']);
  if (items.isEmpty) items = _rows(p['items']);

  String v(Map m, List<String> keys, [List<String> own = const []]) =>
      pickFirst([for (final k in keys) m[k], for (final k in [...own, ...keys]) p[k]]);

  final rawFormat = pickFirst([
    input['format'],
    input['client_format'],
    p['format'],
    p['client_format'],
    p['template'],
    info['client_employer'],
  ]).toLowerCase();
  final isRustomjee = rawFormat.contains('rust');
  final brandTitle = isRustomjee ? 'RUSTOMJEE' : 'LODHA';
  final partBBrand = isRustomjee ? 'Rustomjee' : 'Lodha';

  final d = SheetPdf();
  const x = 10.0, y0 = 12.0, w = 190.0;
  final frameH = d.pageHeight - y0 - 15;
  Future<void> chrome() async {
    d.lineWidth(0.6);
    d.rect(x, y0, w, frameH);
    if (isRustomjee ||
        await d.header('lodha-itr-header.png', x + 1, y0 + 1, w - 2, h: 16.5) == null) {
      d.font('helvetica', 'bold', 14);
      d.text(brandTitle, x + 10, y0 + 12);
    }
  }

  await chrome();
  var y = y0 + 18;
  d.cell(x, y, w, 8, 'WORK INSPECTION REQUEST - (WIR)',
      fill: beigeFill, style: 'bold', size: 11, align: PdfAlign.center, border: 0.6);
  y += 8;

  const rh = 6.0;
  void label(double cx, double cy, double cw, double h, String t, [double size = 7.4]) =>
      d.cell(cx, cy, cw, h, t, style: 'bold', size: size);
  void value(double cx, double cy, double cw, double h, String t, [double size = 7.4]) =>
      d.cell(cx, cy, cw, h, t, size: size);
  void topRow(int i, String l1, String v1, String l2, String v2) {
    final ry = y + i * rh;
    label(x, ry, 32, rh, l1);
    value(x + 32, ry, 74, rh, v1);
    label(x + 106, ry, 40, rh, l2, 7.2);
    value(x + 146, ry, 44, rh, v2, 7.2);
  }

  topRow(0, 'Project Name', v(info, ['project_name'], ['projectName']), 'WIR/ ITR Ref.No:',
      v(head, ['itr_ref_no'], ['itrReferenceNo', 'itr_no']));
  topRow(1, 'Project Code', v(info, ['project_code']), 'Rev. No:', v(head, ['rev_no'], ['revision_no']));
  label(x, y + 2 * rh, 32, rh * 2, 'Client/Employer');
  value(x + 32, y + 2 * rh, 74, rh * 2, v(info, ['client_employer'], ['client_name']), 7);
  label(x + 106, y + 2 * rh, 40, rh, 'WIR/ ITR Submission\n(Date & Time)', 6.4);
  value(x + 146, y + 2 * rh, 44, rh,
      _dateTime(v(head, ['submission_datetime'], ['wir_itr_submission_date_time']), twelveHour: false), 6.4);
  label(x + 106, y + 3 * rh, 40, rh, 'Inspection\n(Date & Time)', 6.4);
  value(x + 146, y + 3 * rh, 44, rh,
      _dateTime(v(head, ['inspection_datetime'], ['inspection_date_time']), twelveHour: false), 6.4);
  topRow(4, 'PMC/Engineer', v(info, ['pmc_engineer'], ['pmc']), 'WIR/ITR Submitted To:', v(head, ['submitted_to']));
  topRow(5, 'Contractor', v(info, ['contractor']), 'WIR/ITR Submitted By:', v(head, ['submitted_by']));
  topRow(6, 'Vendor Code', v(info, ['vendor_code']), 'WORK ORDER NO :', v(info, ['work_order_no']));
  label(x, y + 7 * rh, 32, rh, 'Material code');
  value(x + 32, y + 7 * rh, 74, rh, v(info, ['material_code']));
  d.cell(x + 106, y + 7 * rh, 84, rh, '');
  y += 8 * rh;

  d.cell(x, y, w, 6, 'Part A: By the Contractor:', fill: beigeFill, style: 'bold', size: 8.2, border: 0.6);
  y += 6;
  label(x, y, w, 5, 'Location Reference for the Inspection :');
  y += 5;
  const locW = 118.0, locH = 22.0;
  d.cell(x + locW, y, w - locW, locH, '');
  final locRows = [
    ('Tower / Block Ref:', v(loc, ['tower_block_ref', 'towerBlock'])),
    ('Floor / Level :', v(loc, ['floor_level', 'floorLevel'])),
    ('Grid Reference :', v(loc, ['grid_reference', 'gridReference'])),
    ('Room/Area Ref:', v(loc, ['room_area_ref', 'roomArea'])),
  ];
  for (var i = 0; i < 4; i++) {
    label(x, y + i * locH / 4, 36, locH / 4, locRows[i].$1, 7);
    value(x + 36, y + i * locH / 4, locW - 36, locH / 4, locRows[i].$2, 7);
  }
  final rawDiscipline = p['discipline'] ?? con['discipline'];
  final disciplines = {
    for (final e in rawDiscipline is List ? rawDiscipline : '${rawDiscipline ?? ''}'.split(','))
      _disciplineNames['$e'.trim()] ?? '$e'.trim().replaceAll('_', ' '),
  };
  d.font('helvetica', 'bold', 7.4);
  d.text('Discipline:', x + locW + 2, y + 4.8);
  for (var i = 0; i < _disciplineBoxes.length; i++) {
    final cx = x + locW + 2 + (i < 5 ? 0 : (w - locW) / 2);
    final cy = y + 6.2 + (i % 5) * 3.15;
    d.lineWidth(0.25);
    d.check(cx, cy, disciplines.contains(_disciplineBoxes[i]));
    d.font('helvetica', 'normal', 6.8);
    d.text(_disciplineBoxes[i], cx + 5, cy + 2.6);
  }
  y += locH;

  label(x, y, w, 5, 'Measurement Qty update (Unit: Cum/Sqm/Nos) :', 7.2);
  y += 5;
  final prev = pickFirst([qty['previous_qty'], qty['previousQty'], p['previous_qty']]);
  final cur = pickFirst([qty['current_qty'], qty['currentQty'], p['current_qty']]);
  final cumulative = toNum(prev) + toNum(cur);
  final measures = ['Previous Qty: $prev', 'Current Qty: $cur', 'Cumulative Qty: $cumulative'];
  for (var i = 0; i < 3; i++) {
    value(x + i * w / 3, y, w / 3, 5, measures[i], 6.6);
  }
  y += 5;

  label(x, y, w, 5, 'Description of works / activity for which inspection is requested for:', 7);
  y += 5;
  d.cell(x, y, w, 5, 'Selected sample items', style: 'bold', size: 6.8, align: PdfAlign.center);
  y += 5;
  final works = v(const {}, ['description_of_work', 'descriptionOfWork', 'description_of_works']);
  if (items.isEmpty && works.isNotEmpty) {
    items = [
      {'description': works},
    ];
  }
  const cols = [12.0, 24.0, 96.0, 18.0, 14.0, 26.0];
  void itemHeads() {
    const heads = ['Sr No', 'BOQ Code', 'Item Description', 'Qty', 'Unit', 'Prepared'];
    var cx = x;
    for (var i = 0; i < cols.length; i++) {
      d.cell(cx, y, cols[i], 5, heads[i], style: 'bold', size: 6.4, align: PdfAlign.center);
      cx += cols[i];
    }
    y += 5;
  }

  itemHeads();
  for (var i = 0; i < items.length; i++) {
    final item = items[i];
    d.font('helvetica', 'normal', 6.2);
    final lines = d
        .split(
            pickOr([
              item['item_description'],
              item['itemDescription'],
              item['description'],
              item['name'],
              item['item_name'],
            ]),
            cols[2] - 3)
        .take(2)
        .toList();
    final h = math.max(6.0, lines.length * 3.2 + 1.6);
    if (y + h > y0 + frameH - 4) {
      d.addPage();
      await chrome();
      y = y0 + 18;
      itemHeads();
    }
    final cells = [
      '${i + 1}',
      pickOr([
        item['item_no'],
        item['itemNo'],
        item['item_code'],
        item['itemCode'],
        item['boq_item_code'],
        item['boqCode'],
      ]),
      lines.join('\n'),
      pickOr([item['quantity'], item['qty'], item['boq_qty']]),
      pickOr([item['unit'], item['uom'], item['UOM']]),
      '',
    ];
    var cx = x;
    for (var c = 0; c < cols.length; c++) {
      d.cell(cx, y, cols[c], h, cells[c],
          size: c == 2 ? 6.2 : 6.4,
          align: c == 1 || c == 2 ? PdfAlign.left : PdfAlign.center,
          valign: c == 2 ? PdfVAlign.top : PdfVAlign.middle);
      cx += cols[c];
    }
    bool on(String k) => item[k] == true;
    d.check(x + 177 - 1.6, y + h / 2 - 1.6,
        on('prepared') || on('inspected') || on('include_in_itr') || on('include_in_mir'));
    y += h;
  }

  Future<void> room(double h) async {
    if (y + h <= y0 + frameH - 4) return;
    d.addPage();
    await chrome();
    y = y0 + 18;
  }

  await room(16);
  d.cell(x, y, w, 16, '');
  d.font('helvetica', 'bold', 7.2);
  d.text('Attachments-', x + 2, y + 4.2);
  void attachment(String text, List<String> keys, double cx, double cy) {
    final raw = pickFirst([for (final k in keys) att[k]]).toUpperCase();
    d.font('helvetica', 'normal', 6.8);
    d.text(text, cx + 2, cy);
    final bx = cx + 57;
    for (final (dx, on, l) in [
      (0.0, raw == 'YES' || raw == 'TRUE', 'Yes'),
      (14.0, raw == 'NO' || raw == 'FALSE', 'No'),
      (27.0, raw == 'NA' || raw == 'N/A', 'N/A'),
    ]) {
      d.lineWidth(0.25);
      d.check(bx + dx, cy - 2.6, on);
      d.text(l, bx + dx + 4.6, cy);
    }
  }

  const right = x + w / 2;
  attachment('Drawing attached to show the location(s)', ['drawing_attached', 'drawingAttached'], x, y + 7.6);
  attachment('Attached Test Certificates / Reports', ['test_certificates_attached', 'attachedTestCerts'], x, y + 11.1);
  attachment('Method statement /ITP attd', ['method_statement_attached', 'methodStatementAttached'], right, y + 7.6);
  attachment('Checklist Sheet attached', ['checklist_attached', 'checklistAttached'], right, y + 11.1);
  attachment('Joint Measurement Sheet attd', ['joint_measurement_attached', 'jointMeasurementAttached'], right, y + 14.6);
  d.text('Specify Drawing Ref No:', x + 2, y + 14.4);
  d.lineWidth(0.25);
  d.line(x + 36, y + 15.2, x + w / 2 - 2, y + 15.2);
  d.text(pickFirst([att['drawing_ref_no'], att['specificDrawingRefNo']]), x + 37, y + 14.4);
  y += 16;

  await room(28);
  d.cell(x, y, w, 5, "Other Sections' Comments & Sign-off: ( Where ever applicable based on scope)",
      style: 'bold', size: 6.8, align: PdfAlign.center);
  y += 5;
  const oc = [32.0, 28.0, 18.0, 24.0, 24.0, 64.0];
  void otherRow(List<String> values, double h, {bool bold = false}) {
    var cx = x;
    for (var i = 0; i < oc.length; i++) {
      d.cell(cx, y, oc[i], h, values[i],
          size: 6.6, style: bold ? 'bold' : 'normal', align: bold ? PdfAlign.center : PdfAlign.left);
      cx += oc[i];
    }
    y += h;
  }

  otherRow(['Section', 'Name', 'Date', 'Designation', 'Signature', "Comment's If Any"], 5, bold: true);
  final clearances = _rows(con['other_section_signoffs'] ?? con['otherSectionSignoffs']);
  for (final (title, key) in const [
    ('MEP Clearance', 'mep'),
    ('Surveyor Clearance', 'surveyor'),
    ('Interface Clearance', 'interface'),
  ]) {
    final s = clearances.firstWhere((e) => '${e['section'] ?? ''}'.toLowerCase().startsWith(key), orElse: () => {});
    otherRow([
      title,
      _f(s, ['name']),
      _date(s['signed_date'] ?? s['date']),
      _f(s, ['designation']),
      '',
      _f(s, ['comments']),
    ], 6);
  }

  await room(18.5);
  d.cell(x, y, 68, 12, 'Contractor Manager / Engineer Comments:', style: 'bold', size: 7, valign: PdfVAlign.top);
  d.cell(x + 68, y, w - 68, 12,
      pickFirst([con['comments'], con['contractor_manager_comments'], p['contractor_manager_comments']]),
      size: 6.7, valign: PdfVAlign.top);
  y += 12;
  d.cell(x, y, w, 6.5, '');
  d.font('helvetica', 'bold', 6.9);
  d.text('Contractor Manager/Engineer: Ready for', x + 2, y + 2.8);
  d.text('$partBBrand inspection and/or testing on:', x + 2, y + 5.6);
  d.font('helvetica', 'normal', 6.8);
  d.text('Date: ${_date(con['ready_for_inspection_date'] ?? con['readyDate'])}', x + 72, y + 5.2);
  d.text('Time: ${_f(con, ['ready_for_inspection_time', 'readyTime'])}', x + 106, y + 5.2);
  d.text('Signed by: ${_f(con, ['signed_by', 'signedBy'])}', x + 138, y + 5.2);
  y += 6.5;

  // Part B is pinned to the bottom of the page.
  final templateY = y0 + frameH - 2.5;
  final codeY = templateY - 4 - 18;
  final partBY = codeY - 2 - (6 + 14 + 28);
  if (y > partBY) {
    d.addPage();
    await chrome();
    y = y0 + 18;
  } else {
    y = partBY;
  }
  d.cell(x, y, w, 6, 'Part B: $partBBrand/PMC', fill: beigeFill, style: 'bold', size: 8, border: 0.6);
  d.cell(x, y + 6, 24, 14, 'Comments :', style: 'bold', size: 7, valign: PdfVAlign.top);
  d.cell(x + 24, y + 6, w - 24, 14, pickFirst([pmc['comments'], p['comments']]), size: 6.7, valign: PdfVAlign.top);
  y += 20;
  for (final (role, keys) in const [
    ('Engineer/ Manager- CIVIL', ['Engineer/Manager-CIVIL', 'engineerManagerCivil', 'engineer_manager_civil']),
    ('Engineer/ Manager- MEP', ['Engineer/Manager-MEP', 'engineerManagerMep', 'engineer_manager_mep']),
    ('TOWER INCHARGE', ['Tower Incharge', 'towerIncharge', 'tower_incharge']),
    ('QAA DEPARTMENT', ['QAA Department', 'qaaDepartment', 'qaa_department']),
  ]) {
    Map<String, dynamic> s = const {};
    for (final k in keys) {
      if (s.isEmpty) s = _map(signs[k]);
    }
    d.cell(x, y, w, 7, '');
    d.font('helvetica', 'normal', 6.8);
    d.text('Name: ${_f(s, ['name'])}', x + 2, y + 4.7);
    d.text('Signature: ${_f(s, ['signature', 'signature_url'])}', x + 62, y + 4.7);
    d.text('Date: ${_date(s['signed_date'] ?? s['date'])}', x + 126, y + 4.7);
    d.text(role, x + w - 2, y + 4.7, align: PdfAlign.right);
    y += 7;
  }

  final code = RegExp(r'[1-4]').firstMatch(_f(pmc, ['inspection_code', 'result_code', 'resultCode']))?.group(0);
  const codeText = [
    'Work may proceed',
    'Conditionally approved. Work may proceed and resubmit incorporating comments indicated',
    'Revise & Resubmit. Work may not proceed.',
    'For information and records only. Work may proceed.',
  ];
  for (var i = 0; i < 4; i++) {
    final bx = x + i * w / 4;
    final on = code == '${i + 1}';
    d.lineWidth(0.25);
    d.rect(bx, codeY, w / 4, 18);
    d.rect(bx + 2, codeY + 2, 3, 3, fill: on ? PdfColors.black : null);
    d.font('helvetica', on ? 'bold' : 'normal', 7.2);
    d.text('Code ${i + 1}', bx + 7, codeY + 4.6);
    d.font('helvetica', 'normal', 5.4);
    d.lines(d.split(codeText[i], w / 4 - 4), bx + 2, codeY + 8);
  }
  d.fontSize(5.6);
  d.text('Template Ref: CO-LOD-GENE-QA-UCN-TMT-001, Rev- 02, Date: 08-02-2024', x + w / 2, templateY,
      align: PdfAlign.center);
  return d;
}
