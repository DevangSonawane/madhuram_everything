// Builds the Lodha RA bill workbook (CHECK LIST → TAX INVOICE → CUMM BOQ → Challan Summary →
// ITR SUMM → Rate Variation → Illegal immigrant) in the same layout as the bills Madhuram sends
// Lodha today, filled from the project details and the project's BOQ.
//
// The current RA number is typed once on Challan Summary (D4); the invoice, checklist and the
// "upto previous / current" split on both summary sheets all read it from there.
// ignore_for_file: avoid_function_literals_in_foreach_calls, constant_identifier_names, non_constant_identifier_names, unnecessary_brace_in_string_interps, prefer_interpolation_to_compose_strings

import 'dart:math';

import '../../components/parity/parity_kit.dart';
import 'sheet_builder.dart';


final LODHA_ADDRESS = '401,SUJATA APARTMENT,RAM NAGAR, DEV NAGAR DERASAR LANE, NEAR AXIS BANK, BORIVALI WEST. MUMBAI 400092. MAHARASHTRA';
final SAC_CODE = 998322;
final RA_COUNT = 20;
final SLOTS_PER_RA = 3;
final PRICE_LIST_BLOCKS = 20;
final CURRENT_RA = "'Challan Summary'!\$D\$4";

// Lodha pays each BOQ item in stages; items Lodha supplies the material for are installation only.
final SUPPLY_STAGES = [
  ('Supply @ 60 %', 0.6),
  ('Installation @ 25 %', 0.25),
  ('Testing & Commissioning @ 10 %', 0.1),
  ('Handover @ 5 %', 0.05),
];
final INSTALLATION_STAGES = [
  ('Installation @ 85 %', 0.85),
  ('Testing & Commissioning @ 10 %', 0.1),
  ('Handover @ 5 %', 0.05),
];
final INSTALLATION_ONLY = RegExp(r'\(\s*installation\s*\)|supplied by (lodha|employer|client|owner)|^\s*(installation|fixing) of', caseSensitive: false);

List<(String, num)> stagesFor(BoqLine item, String section) {
  return INSTALLATION_ONLY.hasMatch(section) || INSTALLATION_ONLY.hasMatch(item.description) ? INSTALLATION_STAGES : SUPPLY_STAGES;
}

final CHECKLIST = [
  ('A', 'Documents to be submitted', true),
  (1, 'Mandatory documents for other than Final RA Bill', true),
  ('a', 'SES copy duly signed by commercial manager & project in charge.', false),
  ('b', 'Tax invoice in case of gst register vendor/bill of supply for other vendors', false),
  ('c', 'Cumulative abstract sheet approved by commercial manager', false),
  ('d', 'Measurement sheet approved by both vendor and site in-charge', false),
  ('e', 'PF challan  for last month approved by HRMS/PF consultant in every RA invoice', false),
  ('f', 'ESIC challan/WCP  for Last month  approved by HRMS/PF consultant.in every RA invoice', false),
  ('g', 'Approved material reconciliation statement in every 3rd Ra invoice (i.e. RA-3, RA-6 and Subsequent) for Lodha supplied material', false),
  ('i', 'Non confirmation report ( NCR) Log in every 3rd RA Invoice (i.e. RA-03, RA-06 and Subsequent RA Bills)', false),
  ('j', 'Statement of basic rate variation attached in every 3rd Ra Invoice (i.e. RA-03, RA-06 and subsequent for vendor supplied material', false),
  ('k', 'BG Expired Date', false),
  (2, 'Additional manadatory document required for site work order', true),
  ('a', 'Supply of water and hiring of machinery work-original challan (having in and out time) stamped by security and site approval available. In case of site wo.', false),
  ('b', 'Attendance sheet/labour supply challan in case of manpower supply.', false),
  (3, 'Additional mandatory document for Final RA bill', true),
  ('a', 'No due certificate  (other than site work orders)', false),
  ('b', 'Work completion certificate (other than site work orders)', false),
  ('c', 'Statement of hold against particular WO and action to be taken there of .', false),
  (4, 'Optional documents', true),
  ('a', 'Material inspection test report (MITR) supported by Delivery Challan', false),
  ('b', 'Installation test report (ITR) certified by engineer', false),
  ('B', 'Points to be checked while certifying Invoice', true),
  (1, 'Check vendor GST No in invoice match with  GST No on SES', false),
  (2, 'Check our company GSTN in invoice match with GST No on SES', false),
  (3, 'First 4 digit of HSN/ SAC as per Invoice match with WO', false),
  (4, 'Check Invoice rate, BOQ description and tax rate match with SES', false),
  (5, 'Check GL code maintained in work order as per nature of work', false),
  (6, 'Check  Tax % maintained in  work order with invoice', false),
  (7, 'Check retention %  assigned in the work order as per terms and conditions and in case of exemption submitted BG against cash Retention', false),
  (8, 'Check whether debit note and credit note against the bill is posted in sap', false),
  (9, 'Work order closure tick done by site team in case of final RA bill', false),
  (10, 'Adjust the open advances (In case of material advance, it should not be open for  > 6 Months for façade contract &  > 3 months for others)', false),
  (11, 'Debit note to be adjusted against same project / if adjusted against other project after  intimating  to site', false),
  (12, 'DCO approval received in case contract value > Rs 1 cr in case of final RA bill', false),
];

void companyHeader(SheetBuilder sheet, int lastCol, int startRow) {
  sheet.set(startRow, 0, '${COMPANY.name} ', bold: true, size: 18, align: 'center').merge(startRow, 0, startRow, lastCol).height(startRow, 30);
  sheet.set(startRow + 1, 0, LODHA_ADDRESS, align: 'center', wrap: true).merge(startRow + 1, 0, startRow + 1, lastCol);
  sheet.set(startRow + 2, 0, COMPANY.contact, align: 'center').merge(startRow + 2, 0, startRow + 2, lastCol);
  sheet.set(startRow + 3, 0, COMPANY.website, align: 'center').merge(startRow + 3, 0, startRow + 3, lastCol);
}

// MIR (challan) and ITR summaries share one layout: per RA a few document columns and a TOT,
// then upto-previous / current / cumulative / balance against the work order quantity.
({Map<String, dynamic> sheet, List<int> itemRows, int cummCol}) buildRaSummarySheet({required String id, required String name, required int order, required String title, required List<String> referenceLabels, required List<BoqGroup> groups, required String workOrder, required String site, required dynamic currentRaCell}) {
  final sheet = SheetBuilder(id, name, order);
  final firstRaCol = 4;
  final blockWidth = SLOTS_PER_RA + 1;
  final prevCol = firstRaCol + RA_COUNT * blockWidth;
  final currCol = prevCol + 1;
  final cummCol = prevCol + 2;
  final balCol = prevCol + 3;
  final raRow = 4;
  final firstRefRow = 5;
  final lastRefRow = firstRefRow + referenceLabels.length - 1;
  final helperRow = lastRefRow + 1;
  final firstItemRow = helperRow + 1;

  sheet.widths([70, 320, 125, 95, for (var i = 0; i < RA_COUNT; i++) ...[62, 62, 62, 70], 90, 90, 90, 90]);
  sheet.set(0, 0, 'MADHURAM ENTERPRISES', bold: true).merge(0, 0, 0, 1);
  sheet.set(1, 0, 'WORK ORDER NO.  ${workOrder}', bold: true).merge(1, 0, 1, 1);
  sheet.set(2, 0, 'Site : ${site}', bold: true).merge(2, 0, 2, 1);
  sheet.set(3, 0, title, bold: true).merge(3, 0, 3, 1);
  sheet.set(3, 2, 'CURRENT RA NO.', bold: true, align: 'right');
  sheet.set(3, 3, currentRaCell, bold: true, align: 'center', bg: INPUT_BG);

  sheet.set(raRow, 1, 'RA Bill Number', bold: true, bg: HEADER_BG);
  sheet.set(firstRefRow, 0, 'SR .NO', bold: true, align: 'center', bg: HEADER_BG).merge(firstRefRow, 0, helperRow, 0);
  sheet.set(firstRefRow, 1, 'Description of Work', bold: true, align: 'center', bg: HEADER_BG).merge(firstRefRow, 1, helperRow, 1);
  sheet.set(firstRefRow, 2, 'W.O. QTY', bold: true, align: 'center', bg: HEADER_BG).merge(firstRefRow, 2, helperRow, 2);
  referenceLabels.eachI((label, index) => sheet.set(firstRefRow + index, 3, label, bold: true, align: 'center', bg: HEADER_BG));
  sheet.set(helperRow, 3, 'RA NO.', bold: true, align: 'center', bg: HEADER_BG);

  final totCols = <int>[];
  for (var i = 0; i < RA_COUNT; i += 1) {
    final start = firstRaCol + i * blockWidth;
    final tot = start + SLOTS_PER_RA;
    totCols.add(tot);
    sheet.set(raRow, start, 'RA ${i + 1}', bold: true, align: 'center', bg: HEADER_BG).merge(raRow, start, raRow, tot);
    sheet.set(firstRefRow, tot, 'TOTAL', bold: true, align: 'center', bg: HEADER_BG).merge(firstRefRow, tot, lastRefRow, tot);
    // Hidden row tagging each TOT column with its RA number, so SUMIF can split previous / current.
    sheet.set(helperRow, tot, i + 1, align: 'center', format: '"RA "0', display: 'RA ${i + 1}');
  }
  sheet.hideRow(helperRow);
  sheet.set(raRow, prevCol, 'SUMMARY', bold: true, align: 'center', bg: HEADER_BG).merge(raRow, prevCol, raRow, balCol);
  ['UPTO PREV RA', 'CURRENT RA', 'CUMM', 'WO - CUMM'].eachI((label, offset) =>
    sheet.set(firstRefRow, prevCol + offset, label, bold: true, align: 'center', wrap: true, bg: HEADER_BG).merge(firstRefRow, prevCol + offset, helperRow, prevCol + offset)
  );

  final first = columnName(firstRaCol);
  final last = columnName(prevCol - 1);
  final tags = '\$${first}\$${helperRow + 1}:\$${last}\$${helperRow + 1}';
  final currentRa = '\$D\$4';
  final itemRows = <int>[];
  var row = firstItemRow;
  groups.forEach((group) {
    if (group.section.isNotEmpty) {
      sheet.set(row, 1, group.section, bold: true);
      row += 1;
    }
    group.items.forEach((item) {
      final n = row + 1;
      sheet.set(row, 0, item.itemNo.isEmpty ? item.srNo : item.itemNo, align: 'center');
      sheet.set(row, 1, item.description);
      sheet.set(row, 2, item.quantity, align: 'right');
      sheet.set(row, 3, item.unit, align: 'center');
      totCols.forEach((tot) => sheet.set(row, tot, '=SUM(${columnName(tot - SLOTS_PER_RA)}${n}:${columnName(tot - 1)}${n})', bold: true, align: 'right'));
      sheet.set(row, prevCol, '=SUMIF(${tags},"<"&${currentRa},${first}${n}:${last}${n})', align: 'right');
      sheet.set(row, currCol, '=SUMIF(${tags},${currentRa},${first}${n}:${last}${n})', align: 'right');
      sheet.set(row, cummCol, '=SUM(${columnName(prevCol)}${n}:${columnName(currCol)}${n})', bold: true, align: 'right');
      sheet.set(row, balCol, '=SUM(C${n})-SUM(${columnName(cummCol)}${n})', align: 'right');
      itemRows.add(row);
      row += 1;
    });
  });
  sheet.border(raRow, 0, max(row - 1, firstItemRow), balCol);
  return (sheet: sheet.build(balCol + 1), itemRows: itemRows, cummCol: cummCol);
}

List<Map<String, dynamic>> buildLodhaBillSheets(Map<String, dynamic> project, List<Map<String, dynamic>> boqItems) {
  final projectName = pickFirst([project['name'], project['project_name']]);
  final clientName = pickFirst([project['client_name'], project['client']]);
  final workOrder = pickFirst([project['wo_number'], project['work_order']]);
  final woDate = pickFirst([project['wo_date'], project['work_order_date']]);
  final woValue = toNumberOrBlank(project['wo_value'] ?? project['work_order_value'] ?? project['estimate_value']);
  final siteAddress = pickFirst([project['location_name'], project['location'], project['address']]);
  final projectCode = pickFirst([project['project_code'], project['code']]);
  final invoicePrefix = 'ME/${projectCode.isNotEmpty ? '${projectCode}-' : ''}PL/';

  final groups = boqGroups(boqItems);

  // ---------- Challan Summary (MIR) and ITR SUMM ----------
  final challan = buildRaSummarySheet(
    id: 'challan',
    name: 'Challan Summary',
    order: 3,
    title: 'MIR SUMMARY SHEET',
    referenceLabels: ['MIR NO.', 'CHALLAN NO.'],
    groups: groups,
    workOrder: workOrder,
    site: projectName,
    currentRaCell: 1,
  );
  final itr = buildRaSummarySheet(
    id: 'itr',
    name: 'ITR SUMM',
    order: 4,
    title: 'ITR SUMMARY SHEET',
    referenceLabels: ['ITR NO.', 'LOCATION', 'MEP NO.'],
    groups: groups,
    workOrder: workOrder,
    site: projectName,
    currentRaCell: '=${CURRENT_RA}',
  );

  // ---------- Rate Variation: basic-rate variation on vendor supplied material ----------
  final rv = SheetBuilder('ratevar', 'Rate Variation', 5);
  final firstBlockCol = 8;
  final rvLastCol = firstBlockCol + PRICE_LIST_BLOCKS * 3 - 1;
  rv.widths([70, 320, 60, 80, 85, 60, 80, 90, for (var i = 0; i < PRICE_LIST_BLOCKS; i++) ...[85, 85, 100]]);
  rv.set(0, 1, 'MADHURAM ENTERPRISES', bold: true);
  rv.set(1, 1, 'WORK ORDER NO.  ${workOrder}', bold: true);
  rv.set(2, 1, 'Site  : ${projectName}', bold: true);
  rv.set(3, 1, 'RATE ANALYSIS SHEET', bold: true);
  ['WO ITEM NO', 'DESCRIPTION', 'UNIT', 'WO QTY', 'BASIC RATE', 'FP IN %', 'ITR QTY', 'TOT DELIVERED QTY'].eachI((label, c) =>
    rv.set(5, c, label, bold: true, align: 'center', wrap: true, bg: HEADER_BG).merge(5, c, 7, c)
  );
  final blockCols = <int>[];
  for (var i = 0; i < PRICE_LIST_BLOCKS; i += 1) {
    final start = firstBlockCol + i * 3;
    blockCols.add(start);
    rv.set(4, start, 'RA ${i + 1} PRICE LIST', bold: true, align: 'center', bg: HEADER_BG).merge(4, start, 4, start + 2);
    ['CPT APPROVED RATE (M1)', 'DELIVERED QTY AT SITE (QC)', 'VARIATION AMOUNT (Vm)'].eachI((label, offset) =>
      rv.set(5, start + offset, label, bold: true, align: 'center', wrap: true, bg: HEADER_BG).merge(5, start + offset, 6, start + offset)
    );
    rv.set(7, start, 'MIR - ', bold: true, align: 'center', bg: HEADER_BG).merge(7, start, 7, start + 2);
  }
  rv.height(5, 30).height(6, 30);

  var rvRow = 8;
  var itemIndex = 0;
  groups.forEach((group) {
    if (group.section.isNotEmpty) {
      rv.set(rvRow, 1, group.section, bold: true);
      rvRow += 1;
    }
    group.items.forEach((item) {
      final n = rvRow + 1;
      rv.set(rvRow, 0, item.itemNo.isEmpty ? item.srNo : item.itemNo, align: 'center');
      rv.set(rvRow, 1, item.description);
      rv.set(rvRow, 2, item.unit, align: 'center');
      rv.set(rvRow, 3, item.quantity, align: 'right');
      rv.set(rvRow, 6, '''='ITR SUMM'!${columnName(itr.cummCol)}${itr.itemRows[itemIndex] + 1}''', align: 'right');
      rv.set(rvRow, 7, '=SUM(${blockCols.map((start) => '${columnName(start + 1)}${n}').join(',')})', align: 'right');
      blockCols.forEach((start) {
        final (rate, qty) = (columnName(start), columnName(start + 1));
        rv.set(rvRow, start + 2, '=IF(SUM(${qty}${n})=0,0,SUM(${qty}${n})*(SUM(${rate}${n})-SUM(\$E${n}))*(1+SUM(\$F${n})))', align: 'right', format: AMOUNT_FORMAT);
      });
      itemIndex += 1;
      rvRow += 1;
    });
  });
  final rvLastItem = max(rvRow - 1, 8);
  final rvTotalRow = rvLastItem + 1;
  rv.set(rvTotalRow, 1, 'TOTAL', bold: true);
  blockCols.forEach((start) {
    final col = columnName(start + 2);
    rv.set(rvTotalRow, start + 2, '=SUM(${col}9:${col}${rvLastItem + 1})', bold: true, align: 'right', format: AMOUNT_FORMAT);
  });
  rv.border(4, 0, rvTotalRow, rvLastCol);
  final rvVariationRow = rvTotalRow + 2;
  final rvDeductionRow = rvVariationRow + 1;
  final rvBalanceRow = rvVariationRow + 2;
  rv.set(rvVariationRow, 0, 'TOTAL BASE RATE VARIATION', bold: true).merge(rvVariationRow, 0, rvVariationRow, 2);
  rv.set(rvVariationRow, 3, '=SUM(${blockCols.map((start) => '${columnName(start + 2)}${rvTotalRow + 1}').join(',')})', bold: true, align: 'right', format: AMOUNT_FORMAT);
  rv.set(rvDeductionRow, 0, 'LESS : DEDUCTION TAKEN IN EARLIER RA BILLS', bold: true).merge(rvDeductionRow, 0, rvDeductionRow, 2);
  rv.set(rvDeductionRow, 3, '', align: 'right', format: AMOUNT_FORMAT, bg: INPUT_BG);
  rv.set(rvBalanceRow, 0, 'BALANCE', bold: true).merge(rvBalanceRow, 0, rvBalanceRow, 2);
  rv.set(rvBalanceRow, 3, '=SUM(D${rvVariationRow + 1})-SUM(D${rvDeductionRow + 1})', bold: true, align: 'right', format: AMOUNT_FORMAT);
  rv.border(rvVariationRow, 0, rvBalanceRow, 3);

  // ---------- CUMM BOQ: cumulative work performed, billed stage by stage ----------
  final cumm = SheetBuilder('cumm', 'CUMM BOQ', 2);
  cumm.widths([70, 330, 85, 80, 80, 85, 80, 80, 80, 60, 85, 110, 110, 120]);
  cumm.set(0, 0, 'Annexure: Cumulative Work Performed', bold: true, align: 'center').merge(0, 0, 0, 13);
  cumm.set(1, 0, 'Company Name & Address', bold: true).merge(1, 0, 1, 1);
  cumm.set(1, 2, '''="${invoicePrefix}RA"&${CURRENT_RA}&"   Date: "&'TAX INVOICE'!C8''', bold: true, align: 'center').merge(1, 2, 5, 7);
  cumm.set(1, 8, 'Site Address:', bold: true).merge(1, 8, 1, 13);
  cumm.set(2, 0, 'MADHURAM ENTERPRISES \n${LODHA_ADDRESS}', wrap: true, valign: 'top').merge(2, 0, 3, 1).height(2, 34).height(3, 34);
  cumm.set(2, 8, siteAddress, wrap: true, valign: 'top').merge(2, 8, 3, 13);
  cumm.set(4, 0, 'Work Order No. ${workOrder}', bold: true).merge(4, 0, 4, 1);
  cumm.set(4, 8, 'Work Order Value (Rs.)', bold: true).merge(4, 8, 4, 10);
  cumm.set(4, 11, woValue, align: 'right', format: AMOUNT_FORMAT).merge(4, 11, 4, 13);
  cumm.set(5, 0, 'Project & Building Name ${projectName}', bold: true).merge(5, 0, 5, 1);
  cumm.set(5, 8, 'Work Order Date', bold: true).merge(5, 8, 5, 10);
  cumm.set(5, 11, woDate).merge(5, 11, 5, 13);
  cumm.set(6, 0, 'Sr. No.', bold: true, align: 'center', bg: HEADER_BG).merge(6, 0, 7, 0);
  cumm.set(6, 1, 'Description of Work', bold: true, align: 'center', bg: HEADER_BG).merge(6, 1, 7, 1);
  cumm.set(6, 2, 'Current WO Qty', bold: true, align: 'center', wrap: true, bg: HEADER_BG).merge(6, 2, 7, 2);
  cumm.set(6, 3, 'WORK DONE  QTY.', bold: true, align: 'center', bg: HEADER_BG).merge(6, 3, 6, 5);
  cumm.set(6, 6, 'Bill of Quantity (BOQ)', bold: true, align: 'center', bg: HEADER_BG).merge(6, 6, 6, 8);
  cumm.set(6, 9, 'U.O.M.', bold: true, align: 'center', bg: HEADER_BG).merge(6, 9, 7, 9);
  cumm.set(6, 10, 'Rate / U.O.M.', bold: true, align: 'center', wrap: true, bg: HEADER_BG).merge(6, 10, 7, 10);
  cumm.set(6, 11, 'Amount in Rs.', bold: true, align: 'center', bg: HEADER_BG).merge(6, 11, 6, 13);
  [3, 6, 11].forEach((start) => ['Previous', 'Current', 'Cumulative'].eachI((label, offset) => cumm.set(7, start + offset, label, bold: true, align: 'center', bg: HEADER_BG)));

  var cummRow = 8;
  groups.forEach((group) {
    if (group.section.isNotEmpty) {
      cumm.set(cummRow, 1, group.section, bold: true);
      cummRow += 1;
    }
    group.items.forEach((item) {
      final itemRow = cummRow;
      final k = itemRow + 1;
      cumm.set(itemRow, 0, item.itemNo.isEmpty ? item.srNo : item.itemNo, align: 'center');
      cumm.set(itemRow, 1, item.description, wrap: true);
      cumm.set(itemRow, 2, item.quantity, align: 'right');
      cumm.set(itemRow, 9, item.unit, align: 'center');
      cumm.set(itemRow, 10, item.rate, align: 'right', format: AMOUNT_FORMAT);
      cummRow += 1;
      final stages = stagesFor(item, group.section);
      stages.forEach((stage) {
        final (label, share) = stage;
        final n = cummRow + 1;
        cumm.set(cummRow, 1, label);
        cumm.set(cummRow, 5, '=SUM(D${n}:E${n})', align: 'right');
        cumm.set(cummRow, 6, '=SUM(D${n})*${share}', align: 'right');
        cumm.set(cummRow, 7, '=SUM(E${n})*${share}', align: 'right');
        cumm.set(cummRow, 8, '=SUM(G${n}:H${n})', align: 'right');
        cumm.set(cummRow, 11, '=SUM(G${n})*SUM(K${k})', align: 'right', format: AMOUNT_FORMAT);
        cumm.set(cummRow, 12, '=SUM(H${n})*SUM(K${k})', align: 'right', format: AMOUNT_FORMAT);
        cumm.set(cummRow, 13, '=SUM(L${n}:M${n})', align: 'right', format: AMOUNT_FORMAT);
        cummRow += 1;
      });
      cumm.set(cummRow, 7, '=SUM(H${k + 1}:H${cummRow})', bold: true, align: 'right', bg: '#ffff00');
      cummRow += 1;
    });
  });
  final cummLastItem = max(cummRow - 1, 8);
  cumm.border(6, 0, cummLastItem, 13);
  final cummTotalRow = cummLastItem + 2;
  final cummGstRow = cummTotalRow + 1;
  final cummAmountRow = cummTotalRow + 2;
  cumm.set(cummTotalRow, 10, 'TOTAL', bold: true);
  cumm.set(cummGstRow, 10, 'GST 18%', bold: true);
  cumm.set(cummAmountRow, 10, 'AMOUNT', bold: true);
  ['L', 'M', 'N'].eachI((col, offset) {
    cumm.set(cummTotalRow, 11 + offset, '=SUM(${col}9:${col}${cummLastItem + 1})', bold: true, align: 'right', format: AMOUNT_FORMAT);
    cumm.set(cummGstRow, 11 + offset, '=SUM(${col}${cummTotalRow + 1})*0.18', bold: true, align: 'right', format: AMOUNT_FORMAT);
    cumm.set(cummAmountRow, 11 + offset, '=SUM(${col}${cummTotalRow + 1}:${col}${cummGstRow + 1})', bold: true, align: 'right', format: AMOUNT_FORMAT);
  });
  cumm.border(cummTotalRow, 10, cummAmountRow, 13);
  final extrasRow = cummAmountRow + 3;
  final extras = [
    ['EXTRA MATERIAL PURCHASE =', ''],
    ['BASE RATE VARIATION =', '''='Rate Variation'!D${rvBalanceRow + 1}'''],
    ['HOLD AMOUNT =', ''],
  ];
  extras.eachI((entry, index) {
    final [label, value] = entry;
    final r = extrasRow + index;
    cumm.set(r, 9, label, bold: true).merge(r, 9, r, 11);
    cumm.set(r, 12, value, align: 'right', format: AMOUNT_FORMAT, bg: value.isEmpty ? INPUT_BG : null);
  });
  cumm.set(extrasRow + 3, 9, 'TOTAL =', bold: true).merge(extrasRow + 3, 9, extrasRow + 3, 11);
  cumm.set(extrasRow + 3, 12, '=SUM(M${extrasRow + 1}:M${extrasRow + 3})', bold: true, align: 'right', format: AMOUNT_FORMAT);
  cumm.border(extrasRow, 9, extrasRow + 3, 12);

  // ---------- TAX INVOICE ----------
  final inv = SheetBuilder('invoice', 'TAX INVOICE', 1);
  inv.widths([50, 120, 90, 80, 50, 45, 80, 110, 70, 90, 45, 90, 45, 90, 45, 70, 45, 70]);
  companyHeader(inv, 17, 1);
  inv.set(5, 0, 'TAX INVOICE ', bold: true, size: 14, align: 'center').merge(5, 0, 5, 17);
  inv.set(6, 0, 'Invoice No ').merge(6, 0, 6, 1).set(6, 2, '="${invoicePrefix}"&${CURRENT_RA}').merge(6, 2, 6, 8);
  inv.set(6, 9, 'Receiver Details :', bold: true).merge(6, 9, 6, 10).set(6, 11, clientName, bold: true).merge(6, 11, 6, 17);
  inv.set(7, 0, 'Invoice Date ').merge(7, 0, 7, 1).set(7, 2, '', bg: INPUT_BG).merge(7, 2, 7, 8);
  inv.set(7, 9, 'Address').merge(7, 9, 7, 10).set(7, 11, projectName).merge(7, 11, 7, 17);
  inv.set(8, 0, 'GSTIN ').merge(8, 0, 8, 1).set(8, 2, COMPANY.gstin).merge(8, 2, 8, 8);
  inv.set(9, 0, 'Address ').merge(9, 0, 9, 1).set(9, 2, LODHA_ADDRESS, wrap: true, valign: 'top').merge(9, 2, 9, 8).height(9, 34);
  inv.set(9, 9, 'Place of Supply ').merge(9, 9, 9, 10).set(9, 11, siteAddress, wrap: true, valign: 'top').merge(9, 11, 9, 17);
  inv.set(10, 0, 'Buyers Details ', bold: true).merge(10, 0, 10, 8);
  inv.set(11, 0, 'Name').merge(11, 0, 11, 1).set(11, 2, clientName, bold: true).merge(11, 2, 11, 8);
  inv.set(11, 9, 'WO No', bold: true).merge(11, 9, 11, 10).set(11, 11, woDate.isNotEmpty ? '${workOrder} DT ${woDate}' : workOrder).merge(11, 11, 11, 17);
  inv.set(12, 0, 'Address').merge(12, 0, 12, 1).set(12, 2, '', wrap: true, valign: 'top').merge(12, 2, 13, 8);
  inv.set(12, 9, 'PLANT NAME', bold: true).merge(12, 9, 12, 10).set(12, 11, projectName).merge(12, 11, 12, 17);
  inv.set(13, 9, 'BILL NO ', bold: true).merge(13, 9, 13, 10).set(13, 11, '="RA "&${CURRENT_RA}').merge(13, 11, 13, 17);
  inv.set(14, 0, 'State Name').merge(14, 0, 14, 1).set(14, 2, 'MAHARASHTRA').merge(14, 2, 14, 8);
  inv.set(15, 0, 'State Code').merge(15, 0, 15, 1).set(15, 2, 27, align: 'left').merge(15, 2, 15, 8);
  inv.set(16, 0, 'GSTIN: ').merge(16, 0, 16, 1).set(16, 2, '').merge(16, 2, 16, 8);
  inv.set(17, 0, '').merge(17, 0, 17, 17);

  inv.set(18, 0, 'SN', bold: true, align: 'center', wrap: true, bg: HEADER_BG).merge(18, 0, 19, 0);
  inv.set(18, 1, 'Description of Service/ Goods', bold: true, align: 'center', wrap: true, bg: HEADER_BG).merge(18, 1, 19, 2);
  ['SAC / HSN Code', 'UOM', 'Qty', 'Rate', 'Total Value of Goods/ Services', 'Discount if Any', 'Taxable value'].eachI((label, offset) =>
    inv.set(18, 3 + offset, label, bold: true, align: 'center', wrap: true, bg: HEADER_BG).merge(18, 3 + offset, 19, 3 + offset)
  );
  ['CGST', 'SGST', 'IGST', 'Cess'].eachI((label, index) {
    final c = 10 + index * 2;
    inv.set(18, c, label, bold: true, align: 'center', wrap: true, bg: HEADER_BG).merge(18, c, 18, c + 1);
    inv.set(19, c, 'Rate', bold: true, align: 'center', wrap: true, bg: HEADER_BG).set(19, c + 1, 'Amt.', bold: true, align: 'center', wrap: true, bg: HEADER_BG);
  });
  inv.height(18, 34).height(19, 22);
  for (var r = 20; r <= 26; r += 1) inv.merge(r, 1, r, 2);
  inv.height(21, 30);
  inv.set(21, 0, 1, align: 'center');
  inv.set(21, 1, 'PLUMBING WORKS', wrap: true);
  inv.set(21, 3, SAC_CODE, align: 'center');
  inv.set(21, 4, 'NOS', align: 'center');
  inv.set(21, 5, 1, align: 'center');
  inv.set(21, 6, '=SUM(H22)', align: 'right', format: AMOUNT_FORMAT);
  inv.set(21, 7, '''='CUMM BOQ'!M${cummTotalRow + 1}''', align: 'right', format: AMOUNT_FORMAT);
  inv.set(21, 8, 0, align: 'right', format: AMOUNT_FORMAT);
  inv.set(21, 9, '=SUM(H22)-SUM(I22)', align: 'right', format: AMOUNT_FORMAT);
  inv.set(21, 10, 0.09, align: 'center').set(21, 11, '=SUM(J22)*SUM(K22)', align: 'right', format: AMOUNT_FORMAT);
  inv.set(21, 12, 0.09, align: 'center').set(21, 13, '=SUM(J22)*SUM(M22)', align: 'right', format: AMOUNT_FORMAT);
  inv.set(21, 14, 0, align: 'center').set(21, 15, '=SUM(J22)*SUM(O22)', align: 'right', format: AMOUNT_FORMAT);
  inv.set(21, 16, 0, align: 'center').set(21, 17, '=SUM(J22)*SUM(Q22)', align: 'right', format: AMOUNT_FORMAT);
  inv.set(27, 3, 'Total', bold: true, align: 'center');
  ['H', 'I', 'J', 'L', 'N', 'P', 'R'].forEach((col) {
    inv.set(27, col.codeUnitAt(0) - 65, '=SUM(${col}21:${col}27)', bold: true, align: 'right', format: AMOUNT_FORMAT);
  });
  inv.border(18, 0, 27, 17);
  inv.set(29, 2, 'Total Invoice Value (In figure) ', bold: true).merge(29, 2, 29, 6);
  inv.set(29, 7, '=SUM(J28,L28,N28,P28,R28)', bold: true, align: 'left', format: AMOUNT_FORMAT).merge(29, 7, 29, 17);
  inv.set(30, 2, 'Total Invoice Value (In Words)', bold: true).merge(30, 2, 30, 6);
  inv.set(30, 7, 'RUPEES  ONLY', bold: true).merge(30, 7, 30, 17);
  inv.border(29, 2, 30, 17);
  inv.set(32, 0, 'Declaration:', bold: true).merge(32, 0, 32, 3);
  inv.set(32, 13, 'For  MADHURAM ENTERPRISES', bold: true).merge(32, 13, 32, 17);
  inv.set(36, 0, 'Electronic Reference Number                                     Date -', bold: true).merge(36, 0, 36, 9);
  inv.set(36, 13, 'Authorised Signatory ', bold: true).merge(36, 13, 36, 17);
  inv.set(39, 0, '(For Services - Two copies of invoices to be issued (i) ORIGINAL FOR RECIPIENT & (ii) DUPLICATE FOR SUPPLIER', bold: true).merge(39, 0, 39, 17);
  inv.set(40, 0, '& For Goods - Three copies of invoices to be issued (i) ORIGINAL FOR RECIPIENT, (ii) DUPLICATE FOR TRANSPORTER & (iii) TRIPLICATE FOR SUPPLIER)', bold: true).merge(40, 0, 40, 17);
  inv.border(1, 0, 16, 17);

  // ---------- CHECK LIST: Lodha's invoice processing checklist ----------
  final check = SheetBuilder('checklist', 'CHECK LIST', 0);
  check.widths([60, 620, 50, 50, 50, 130, 50, 50, 50, 130]);
  check.set(0, 0, 'Invoice Processing Check-List -Construction Services', bold: true, size: 13, align: 'center').merge(0, 0, 0, 9);
  check.set(2, 0, 'Name of Project : ${projectName}', bold: true).merge(2, 0, 2, 1);
  check.set(2, 2, 'Tracker No', bold: true).merge(2, 2, 2, 4).set(2, 5, '').merge(2, 5, 2, 9);
  check.set(3, 0, 'Vendor Code : ', bold: true).merge(3, 0, 3, 1);
  check.set(3, 2, 'Work Order No', bold: true).merge(3, 2, 3, 4).set(3, 5, workOrder).merge(3, 5, 3, 9);
  check.set(4, 0, 'Name of Contractor : MADHURAM ENTERPRISES', bold: true).merge(4, 0, 4, 1);
  check.set(4, 2, 'RA Bill No', bold: true).merge(4, 2, 4, 4).set(4, 5, '="RA "&${CURRENT_RA}').merge(4, 5, 4, 9);
  check.set(5, 0, 'Package  of work order  : Infra    / Civil   / Façade   /Finishing  / Services     / Others - PLUMBING WORKS', bold: true, wrap: true).merge(5, 0, 5, 1);
  check.set(5, 2, 'Type of Wo ', bold: true).merge(5, 2, 5, 4).set(5, 5, 'FML      /     FLO', bold: true).merge(5, 5, 5, 9);
  check.border(2, 0, 5, 9);
  check.set(7, 2, 'Site', bold: true, align: 'center', bg: HEADER_BG).merge(7, 2, 7, 5);
  check.set(7, 6, 'Account', bold: true, align: 'center', bg: HEADER_BG).merge(7, 6, 7, 9);
  ['Sr .No', 'Checklist', 'Yes', 'No', 'N/A', 'Remark', 'Yes', 'No', 'N/A', 'Remark'].eachI((label, c) =>
    check.set(8, c, label, bold: true, align: 'center', bg: HEADER_BG)
  );
  var checkRow = 9;
  CHECKLIST.forEach((entry) {
    final (no, label, heading) = entry;
    check.set(checkRow, 0, no, bold: heading, align: 'center').set(checkRow, 1, label, bold: heading, wrap: true);
    check.height(checkRow, label.length > 110 ? 36 : 22);
    checkRow += 1;
  });
  check.border(7, 0, checkRow - 1, 9);
  check.set(checkRow + 1, 1, 'Signature:-', bold: true);
  check.set(checkRow + 4, 1, 'Billing Eng.                                                  Commercial Manager', bold: true);
  check.set(checkRow + 4, 2, 'Bill Processor', bold: true).merge(checkRow + 4, 2, checkRow + 4, 5);
  check.set(checkRow + 4, 6, 'Bill Approved', bold: true).merge(checkRow + 4, 6, checkRow + 4, 9);
  check.set(checkRow + 5, 0, 'Name', bold: true);
  check.set(checkRow + 6, 0, 'Date', bold: true);

  // ---------- Illegal immigrant declaration ----------
  final decl = SheetBuilder('declaration', 'Illegal immigrant', 6);
  decl.widths([60, ...List.filled(8, 90)]);
  companyHeader(decl, 8, 1);
  decl.set(10, 1, 'TO WHOM IT MAY CONCERN', bold: true, size: 13, align: 'center').merge(10, 1, 10, 8);
  decl.set(
    13,
    1,
    '“We hereby certify that since ${woDate.isEmpty ? '__________' : woDate} none of the Workers/Staff/Personal engaged or employed by us in respect of the ${projectName}  under work order No. ${workOrder}  Dated ${woDate.isEmpty ? '__________' : woDate}  is an illegal immigrant.”',
    wrap: true, valign: 'top'
  ).merge(13, 1, 16, 8);
  decl.set(18, 1, 'Signature', bold: true);

  return [
    check.build(10),
    inv.build(18),
    cumm.build(14),
    challan.sheet,
    itr.sheet,
    rv.build(rvLastCol + 1),
    decl.build(9),
  ];
}
