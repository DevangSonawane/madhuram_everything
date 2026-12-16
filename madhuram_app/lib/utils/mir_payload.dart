// MIR form fields and request bodies, ported from the web app's CreateMIR.jsx.
import 'dart:convert';

import '../components/parity/parity_kit.dart';

enum MirKind { text, date, long, yesNo, number }

typedef MirField = ({String key, String label, MirKind kind});

MirField _t(String key, String label, [MirKind kind = MirKind.text]) => (key: key, label: label, kind: kind);

final mirSections = <String, List<MirField>>{
  'Part A: By the Contractor': [
    _t('material_submittal_approved', 'Material Submittal Approved', MirKind.yesNo),
    _t('approval_reference_no', 'Approval Reference No'),
    _t('previous_quantity', 'Previous Quantity'),
    _t('current_qty', 'Current Qty'),
    _t('cumulative_qty', 'Cumulative Qty'),
    _t('boq_reference', 'BOQ Reference'),
    _t('manufacturer_country', 'Manufacturer - Country of Origin'),
    _t('supplier', 'Supplier'),
    _t('delivery_note_number', 'Supplied Quantity and Delivery Note Number'),
    _t('receipt_date', 'Date of Receipt of Material On Site', MirKind.date),
    _t('storage_location', 'Storage Location'),
    _t('mtc_delivered', 'MTC Delivered', MirKind.yesNo),
    _t('field_test_compliance', 'Field Test Compliance', MirKind.long),
    _t('third_party_test_contractor_scope', 'Third Party Test is Under Contractor Scope', MirKind.long),
    _t('third_party_test_lodha_scope', 'Third Party Test Under Lodha Scope', MirKind.long),
    _t('contractor_name', 'Contractor Name'),
    _t('contractor_signature', 'Contractor Signature'),
    _t('contractor_date', 'Contractor Date', MirKind.date),
  ],
  'Part B: Lodha/PMC': [
    _t('physical_damage', 'Physical Damage', MirKind.yesNo),
    _t('delivery_note_details_correct', 'Delivery Note Details Correct', MirKind.yesNo),
    _t('conform_approved_material_submittal', 'Conform with Approved Material Submittal', MirKind.yesNo),
    _t('mtc_delivered_with_material', 'MTC Delivered with Material', MirKind.yesNo),
    _t('field_test_results_comply', 'Field Test Results Comply', MirKind.yesNo),
    _t('third_party_test_contractor_scope_check', 'Third Party Test Contractor Scope', MirKind.yesNo),
    _t('third_party_test_lodha_scope_check', 'Third Party Test Lodha Scope', MirKind.yesNo),
    _t('civil_project_manager_sign', 'Civil Project Manager Sign'),
    _t('civil_quality_manager_sign', 'Civil Quality Manager Sign'),
    _t('facade_manager_sign', 'Facade Manager Sign'),
    _t('landscape_architect_sign', 'Landscape Architect Sign'),
    _t('mep_manager_sign', 'MEP Manager Sign'),
    _t('comments', 'Comments', MirKind.long),
  ],
  'Result': [
    _t('result_name', 'Result Name'),
    _t('result_signature', 'Result Signature'),
    _t('result_date', 'Result Date', MirKind.date),
    _t('distribution_others', 'Distribution - Others'),
    _t('template_ref', 'Template Ref'),
    _t('template_revision', 'Template Revision'),
    _t('template_date', 'Template Date'),
  ],
};

const mirResultOptions = [
  'Code 1 - Approved - Material can be used',
  'Code 2 - Conditionally approved. Material can be used, Resubmit incorporating comments indicated',
  'Code 3 - Revise & Resubmit. Material may not be used',
  'Code 4 - For information and records only.',
];

String mirId(Map<String, dynamic> r) => pickFirst([r['id'], r['mir_id']]);
String mirNumber(Map<String, dynamic> r) =>
    pickFirst([r['mir_reference_no'], r['mir_refrence_no'], r['mir_no'], r['reference_no']]);
String mirFormat(Map<String, dynamic> r) {
  final raw =
      pickFirst([r['format'], r['client_name'], r['client'], r['template'], r['template_name']]).toLowerCase();
  return raw.contains('hiran') ? 'hiranandani' : raw.contains('rust') ? 'rustomjee' : 'lodha';
}

/// Older mobile records kept the challan number inside `dynamic_field`.
String mirChallanNo(Map<String, dynamic> r) {
  var extra = r['dynamic_field'];
  if (extra is String) {
    try {
      extra = jsonDecode(extra);
    } catch (_) {
      extra = null;
    }
  }
  final old = extra is List
      ? extra.whereType<Map>().where((e) => e['key'] == 'challan_no').map((e) => e['value']).firstOrNull
      : null;
  return pickFirst([
    r['challan_no'], r['challan_number'], old, r['challan_invoice_no'], asMap(r['notes'])['challan_invoice_no'], //
  ]).replaceAll('"', '');
}

/// Form values of a saved MIR, either client format.
Map<String, String> mirFormValues(Map<String, dynamic> s) {
  final a = asMap(s['contractor_part']), b = asMap(s['lodha_pmc']);
  final reports = asMap(b['inspection_reports']), signs = asMap(b['sign_offs']), dist = asMap(b['distribution']);
  final notes = asMap(s['notes']), close = asMap(s['close_out']);
  String day(List<dynamic> v) => pickFirst(v).isEmpty ? '' : (parseDate(pickFirst(v)) == null ? '' : dayText(pickFirst(v)));
  String yn(dynamic v) => switch ('${v ?? ''}'.trim().toLowerCase()) {
        'yes' || 'true' || 'approved' => 'yes',
        'no' || 'false' || 'rejected' => 'no',
        _ => '',
      };
  return {
    'mir_submitted_to': pickFirst([asMap(s['request_submission'])['submitted_to'], s['received_by_name']]),
    'approval_reference_no': pickFirst([a['approval_ref_no'], notes['material_submittal_ref']]),
    'previous_quantity': pickFirst([a['previous_qty']]),
    'current_qty': pickFirst([a['current_qty'], notes['quantity_delivered']]),
    'cumulative_qty': pickFirst([a['cumulative_qty']]),
    'boq_reference': pickFirst([a['boq_reference'], notes['specification_ref']]),
    'manufacturer_country': pickFirst([a['manufacturer_country'], notes['manufacturer'], notes['source_country']]),
    'supplier': pickFirst([a['supplier']]),
    'delivery_note_number': pickFirst([a['delivery_note_number']]),
    'receipt_date': day([a['receipt_date'], notes['delivery_date']]),
    'storage_location': pickFirst([a['storage_location'], s['storage_location'], s['location']]),
    'field_test_compliance': pickFirst([a['field_test_compliance_note']]),
    'third_party_test_contractor_scope': pickFirst([a['third_party_test_contractor_compliance_note']]),
    'third_party_test_lodha_scope': pickFirst([a['third_party_test_lodha_compliance_note']]),
    'contractor_name': pickFirst([a['contractor_name'], s['mir_raised_by_name']]),
    'contractor_signature': pickFirst([a['contractor_signature'], s['mir_raised_by_date_signature']]),
    'contractor_date': day([a['contractor_date'], s['received_by_date_signature']]),
    'civil_project_manager_sign': pickFirst([signs['civil_project_manager'], s['issued_by_name']]),
    'civil_quality_manager_sign': pickFirst([signs['civil_quality_manager']]),
    'facade_manager_sign': pickFirst([signs['facade_manager']]),
    'landscape_architect_sign': pickFirst([signs['landscape_architect']]),
    'mep_manager_sign': pickFirst([signs['mep_manager']]),
    'comments': pickFirst([b['comments'], s['inspection_engineer_comments'], close['action_taken']]),
    'inspection_result': pickFirst([b['result_code'], s['approval_code'], close['status']]),
    'result_name': pickFirst([b['result_name'], s['checked_by_client_representative'], close['checked_by']]),
    'result_signature': pickFirst([b['result_signature'], s['checked_by_date_signature']]),
    'result_date': day([b['result_date'], s['issued_by_date_signature'], close['date_signature']]),
    'distribution': yn(dist['lodha']) == 'yes' ? 'lodha' : yn(dist['contractor']) == 'yes' ? 'contractor' : '',
    'distribution_others': pickFirst([dist['others']]),
    'template_ref': pickFirst([s['template_ref']]),
    'template_revision': pickFirst([s['template_revision'], s['revision']]),
    'template_date': pickFirst([s['template_date']]),
    'material_submittal_approved': yn(a['material_submittal_approved']),
    'mtc_delivered': yn(a['test_certificate_delivered']),
    'physical_damage': yn(reports['physical_damage']),
    'delivery_note_details_correct': yn(reports['delivery_note_correct']),
    'conform_approved_material_submittal': yn(reports['conform_approved_submittal']),
    'mtc_delivered_with_material': yn(reports['mtc_delivered']),
    'field_test_results_comply': yn(reports['field_test_compliance']),
    'third_party_test_contractor_scope_check': yn(reports['third_party_contractor_scope']),
    'third_party_test_lodha_scope_check': yn(reports['third_party_lodha_scope']),
  };
}

String dayText(String value) {
  final d = parseDate(value);
  return d == null ? value : '${d.year}-${'${d.month}'.padLeft(2, '0')}-${'${d.day}'.padLeft(2, '0')}';
}

dynamic pruneEmpty(dynamic v) {
  if (v is List) {
    final next = v.map(pruneEmpty).where((e) => e != null).toList();
    return next.isEmpty ? null : next;
  }
  if (v is Map) {
    final next = <String, dynamic>{};
    for (final e in v.entries) {
      final value = pruneEmpty(e.value);
      if (value != null) next['${e.key}'] = value;
    }
    return next.isEmpty ? null : next;
  }
  return v == '' || v == false ? null : v;
}

/// [f] holds the header fields plus every field of [mirSections].
Map<String, dynamic> mirBody(
  String format,
  Map<String, String> f, {
  required List<Map<String, dynamic>> items,
  required List<String> disciplines,
  required List<Map<String, dynamic>> documents,
  required String projectId,
  String poLabel = '',
}) {
  String? v(String k) => f[k];
  final day = DateTime.tryParse(f['inspection_date'] ?? '');
  final common = {
    for (final k in ['project_name', 'project_code', 'client_name', 'pmc', 'contractor', 'vendor_code', 'sample_id', 'challan_no', 'material_code', 'client_submission_date'])
      k: v(k),
    'po_id': int.tryParse(f['po_id'] ?? '') ?? v('po_id'),
    'mir_refrence_no': v('mir_reference_no'),
    'inspection_date_time': day?.toUtc().toIso8601String(),
    'refrence_docs_attached': documents,
    'project_id': int.tryParse(projectId) ?? projectId,
    'mir_submited': true,
    'items': [
      for (final (n, i) in items.indexed)
        if (i['print'] != false)
          {
            'srno': toNum(i['srno']) == 0 ? n + 1 : toNum(i['srno']),
            'hsn': i['hsn'],
            'item_code': i['item_code'],
            'item_no': pickFirst([i['item_no'], i['item_code']]),
            for (final k in ['description', 'name', 'brand_name', 'specification', 'uom', 'remark']) k: i[k],
            'UOM': i['uom'],
            'qty': toNum(i['qty']),
            'rate': toNum(i['rate']),
            'Rate': toNum(i['rate']),
            'amount': toNum(i['amount']),
            'Amount': toNum(i['amount']),
            'include_in_mir': true,
            'boq_id': toNum(i['boq_id']),
            'boq_qty': toNum(i['boq_qty']),
          },
    ],
  };
  if (format != 'hiranandani') {
    return asMap(pruneEmpty({
      ...common,
      'request_submission': {'submitted_to': v('mir_submitted_to'), 'discipline': disciplines},
      'contractor_part': {
        'material_submittal_approved': v('material_submittal_approved'),
        'approval_ref_no': v('approval_reference_no'),
        'previous_qty': v('previous_quantity'),
        'test_certificate_delivered': v('mtc_delivered'),
        'field_test_compliance_note': v('field_test_compliance'),
        'third_party_test_contractor_compliance_note': v('third_party_test_contractor_scope'),
        'third_party_test_lodha_compliance_note': v('third_party_test_lodha_scope'),
        for (final k in ['current_qty', 'cumulative_qty', 'boq_reference', 'manufacturer_country', 'supplier', 'delivery_note_number', 'receipt_date', 'storage_location', 'contractor_name', 'contractor_signature', 'contractor_date'])
          k: v(k),
      },
      'lodha_pmc': {
        'inspection_reports': {
          'physical_damage': v('physical_damage'),
          'delivery_note_correct': v('delivery_note_details_correct'),
          'conform_approved_submittal': v('conform_approved_material_submittal'),
          'mtc_delivered': v('mtc_delivered_with_material'),
          'field_test_compliance': v('field_test_results_comply'),
          'third_party_contractor_scope': v('third_party_test_contractor_scope_check'),
          'third_party_lodha_scope': v('third_party_test_lodha_scope_check'),
        },
        'sign_offs': {
          for (final k in ['civil_project_manager', 'civil_quality_manager', 'facade_manager', 'landscape_architect', 'mep_manager'])
            k: v('${k}_sign'),
        },
        'comments': v('comments'),
        'result_code': v('inspection_result'),
        'result_name': v('result_name'),
        'result_signature': v('result_signature'),
        'result_date': v('result_date'),
        'distribution': {
          'lodha': v('distribution') == 'lodha',
          'contractor': v('distribution') == 'contractor',
          'others': v('distribution_others'),
        },
      },
      for (final k in ['template_ref', 'template_revision', 'template_date']) k: v(k),
    }));
  }
  return asMap(pruneEmpty({
    ...common,
    'revision': v('template_revision'),
    'location': v('storage_location'),
    'material_to_inspect': v('material_code'),
    'storage_location': v('storage_location'),
    'attachments': documents.map((d) => d['file_name']).join(', '),
    'notes': {
      'manufacturer': v('manufacturer_country'),
      'purchase_order_no': poLabel,
      'delivery_date': v('receipt_date'),
      'challan_invoice_no': v('challan_no'),
      'material_submittal_ref': v('approval_reference_no'),
      'source_country': v('manufacturer_country'),
      'specification_ref': v('boq_reference'),
      'quantity_delivered': v('current_qty'),
    },
    'material_rows': [
      for (final i in items)
        {'material': i['description'], 'quantity': pickFirst([i['qty']]), 'unit': i['uom']},
    ],
    'mir_raised_by_name': v('contractor_name'),
    'mir_raised_by_date_signature': v('contractor_signature'),
    'received_by_name': v('mir_submitted_to'),
    'received_by_date_signature': v('contractor_date'),
    'inspection_engineer_comments': v('comments'),
    'approval_code': v('inspection_result'),
    'checked_by_client_representative': v('result_name'),
    'checked_by_date_signature': v('result_signature'),
    'issued_by_name': v('civil_project_manager_sign'),
    'issued_by_date_signature': v('result_date'),
    'close_out': {
      'action_taken': v('comments'),
      'checked_by': v('result_name'),
      'status': v('inspection_result'),
      'date_signature': v('result_date'),
    },
  }));
}

/// A challan or saved MIR line in the shape the form edits.
Map<String, dynamic> mirFormItem(Map<String, dynamic> i, int index) => {
      'print': i['include_in_mir'] != false,
      'srno': pickOr([i['srno'], i['sr_no']], '${index + 1}'),
      'hsn': pickFirst([i['hsn'], i['item_code']]),
      'item_no': pickFirst([i['item_no'], i['boq_item_code']]),
      'item_code': pickFirst([i['item_code'], i['item_no'], i['boq_item_code']]),
      'description': pickFirst([i['description'], i['item_name'], i['name']]),
      'name': pickFirst([i['name'], i['item_name']]),
      'brand_name': pickFirst([i['brand_name'], i['make'], i['brand']]),
      'specification': pickFirst([i['specification'], i['specifications'], i['spec']]),
      'uom': pickFirst([i['uom'], i['unit'], i['UOM']]),
      'qty': toNum(i['qty'] ?? i['quantity'] ?? i['issued_qty']),
      'rate': toNum(i['rate'] ?? i['price'] ?? i['Rate']),
      'amount': toNum(i['amount'] ?? i['total'] ?? i['Amount']),
      'remark': pickFirst([i['remark']]),
      'boq_id': toNum(i['boq_id']),
      'boq_qty': toNum(i['boq_qty'] ?? i['qty'] ?? i['quantity']),
    };
