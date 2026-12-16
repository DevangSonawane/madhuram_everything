// Builds the Hiranandani RA bill workbook (SUMM → ABST → SIGN → INV) in the same layout as the
// bills Madhuram sends today, filled from the project details and the project's BOQ.

import {
  AMOUNT_FORMAT,
  COMPANY,
  HEADER_BG,
  SheetBuilder,
  columnName,
  groupBySection,
  normalizeBoqItems,
  text,
} from './billSheetBuilder'

const INVOICE_TERMS =
  'Terms and Conditions:-\n' +
  '1} This Invoice Should be Certified within 7 days of Invoice Date and Corrections should be intimated to us , In case not informed This Invoice Value will be considered as final and uploaded in GSTN Returns.\n' +
  '02} In the event full payment is not made against the above invoice within 30 days from the date of certification / Tax Invoice, whichever is earlier, interest @ 24% p.a. shall be payable on the outstanding amount\n' +
  '03} This invoice is subject to Mumbai Jurisdiction Only.'

const RA_COLUMNS = 20

function sectionLabel(index) {
  return columnName(index)
}

export function buildHiranandaniBillSheets({ project, boqItems }) {
  const projectName = text(project?.name || project?.project_name)
  const clientName = text(project?.client_name || project?.client)
  const workOrder = text(project?.wo_number || project?.work_order)
  const siteAddress = text(project?.location_name || project?.location || project?.address)
  const groups = groupBySection(normalizeBoqItems(boqItems))

  // ---------- SUMM: quantities supplied / installed per RA bill ----------
  const summ = new SheetBuilder('summ', 'SUMM', 0)
  const SUMM_FIRST_ROW = 9
  const raStart = 3
  const amendCol = raStart + RA_COLUMNS
  const totCol = amendCol + 1
  summ.widths([70, 420, 90, ...Array(RA_COLUMNS).fill(72), 72, 90])
  ;['=ABST!A2', '=ABST!A3', '=ABST!E2', '=ABST!J2'].forEach((formula, r) => summ.set(r, 0, formula, { bold: true }).merge(r, 0, r, 1))
  summ.set(4, 0, 'WO Item No', { bold: true, align: 'center', wrap: true, bg: HEADER_BG }).merge(4, 0, 8, 0)
  summ.set(4, 1, 'Description', { bold: true, align: 'center', bg: HEADER_BG }).merge(4, 1, 8, 1)
  summ.set(4, 2, 'RA BILL', { bold: true, align: 'center', bg: HEADER_BG })
  ;['DC NO', 'DATE', 'SUPP', 'MIR NO'].forEach((label, index) => summ.set(5 + index, 2, label, { bold: true, align: 'center', bg: HEADER_BG }))
  for (let i = 0; i < RA_COLUMNS; i += 1) summ.set(4, raStart + i, `RA ${i + 1}`, { bold: true, align: 'center', bg: HEADER_BG })
  summ.set(4, amendCol, 'AMEND', { bold: true, align: 'center', bg: HEADER_BG }).merge(4, amendCol, 8, amendCol)
  summ.set(4, totCol, 'TOT', { bold: true, align: 'center', bg: HEADER_BG }).merge(4, totCol, 8, totCol)

  let summRow = SUMM_FIRST_ROW
  let srNo = 0
  const numbered = []
  groups.forEach((group) => {
    if (group.section) {
      summ.set(summRow, 1, group.section, { bold: true })
      summRow += 1
    }
    group.items.forEach((item) => {
      srNo += 1
      numbered.push({ ...item, srNo })
      const n = summRow + 1
      summ.set(summRow, 0, srNo, { align: 'center' }).set(summRow, 1, item.description, { wrap: false })
      summ.set(summRow, 2, item.quantity, { align: 'right' })
      summ.set(summRow, totCol, `=SUM(${columnName(raStart)}${n}:${columnName(amendCol - 1)}${n})-SUM(${columnName(amendCol)}${n})`, { align: 'right', bold: true })
      summRow += 1
    })
  })
  const summLast = Math.max(summRow - 1, SUMM_FIRST_ROW)
  summ.border(4, 0, summLast, totCol)
  const summRange = (col) => `SUMM!$${col}$${SUMM_FIRST_ROW + 1}:$${col}$${summLast + 1}`

  // ---------- ABST: abstract of quantities and amounts ----------
  const abst = new SheetBuilder('abst', 'ABST', 1)
  abst.widths([68, 68, 432, 84, 98, 88, 92, 80, 84, 137, 137, 137])
  abst.set(0, 0, 'REF. : ', { bold: true, align: 'center' }).merge(0, 0, 0, 11)
  abst.set(1, 0, `Name of building: ${projectName}`, { bold: true }).merge(1, 0, 1, 2)
  abst.set(1, 4, `Work Order Number : ${workOrder}`, { bold: true }).merge(1, 4, 1, 8)
  abst.set(1, 9, 'R.A. Bill No :- ', { bold: true }).merge(1, 9, 1, 11)
  abst.set(2, 0, 'From M/s: MADHURAM Enterprises', { bold: true }).merge(2, 0, 2, 2)
  abst.set(2, 4, 'Job :- Plumbing & sanitation', { bold: true }).merge(2, 4, 2, 8)
  abst.set(2, 9, `To, M/s. ${clientName}`, { bold: true }).merge(2, 9, 2, 11)
  ;['SR NO', 'SAP NO', 'ITEM DESCRIPTION', 'WO QTY', 'THIS BILL QTY', 'PREVIOUS QTY', 'TOT QTY', 'UNIT', 'RATE', 'THIS BILL AMT.', 'PREVIOUS AMT.', 'TOTAL AMT.'].forEach((label, c) =>
    abst.set(4, c, label, { bold: true, align: 'center', wrap: true, bg: HEADER_BG })
  )
  abst.height(4, 36)

  let abstRow = 5
  let itemIndex = 0
  const abstItemRows = []
  groups.forEach((group, groupIndex) => {
    if (group.section) {
      abst.set(abstRow, 0, sectionLabel(groupIndex), { bold: true, align: 'center' }).set(abstRow, 2, group.section, { bold: true })
      abstRow += 1
    }
    group.items.forEach(() => {
      const item = numbered[itemIndex]
      itemIndex += 1
      const n = abstRow + 1
      abst.set(abstRow, 0, item.srNo, { align: 'center' })
      abst.set(abstRow, 1, item.itemNo, { align: 'center' })
      abst.set(abstRow, 2, item.description, { wrap: true })
      abst.set(abstRow, 3, item.quantity, { align: 'right' })
      abst.set(abstRow, 4, `=SUM(G${n})-SUM(F${n})`, { align: 'right' })
      abst.set(abstRow, 6, `=SUMIF(${summRange('A')},A${n},${summRange(columnName(totCol))})`, { align: 'right' })
      abst.set(abstRow, 7, item.unit, { align: 'center' })
      abst.set(abstRow, 8, item.rate, { align: 'right', format: AMOUNT_FORMAT })
      abst.set(abstRow, 9, `=SUM(E${n})*SUM(I${n})`, { align: 'right', format: AMOUNT_FORMAT })
      abst.set(abstRow, 10, `=SUM(F${n})*SUM(I${n})`, { align: 'right', format: AMOUNT_FORMAT })
      abst.set(abstRow, 11, `=SUM(G${n})*SUM(I${n})`, { align: 'right', format: AMOUNT_FORMAT })
      abstItemRows.push({ row: abstRow, srNo: item.srNo })
      abstRow += 1
    })
  })
  const abstLastItem = Math.max(abstRow - 1, 5)
  abst.border(4, 0, abstLastItem, 11)

  const netRow = abstLastItem + 2
  const gstRow = netRow + 1
  const grandRow = netRow + 2
  const net = netRow + 1
  abst.set(netRow, 8, 'NET TOT', { bold: true })
  abst.set(gstRow, 8, 'GST 18%', { bold: true })
  abst.set(grandRow, 8, 'GRD TOT', { bold: true })
  ;['J', 'K', 'L'].forEach((col, offset) => {
    abst.set(netRow, 9 + offset, `=SUM(${col}6:${col}${abstLastItem + 1})`, { bold: true, align: 'right', format: AMOUNT_FORMAT })
    abst.set(gstRow, 9 + offset, `=SUM(${col}${net})*0.18`, { bold: true, align: 'right', format: AMOUNT_FORMAT })
    abst.set(grandRow, 9 + offset, `=SUM(${col}${net}:${col}${net + 1})`, { bold: true, align: 'right', format: AMOUNT_FORMAT })
  })
  abst.border(netRow, 8, grandRow, 11)
  const abstFooter = grandRow + 2
  abst.set(abstFooter, 0, `GSTIN : ${COMPANY.gstin}`, { bold: true }).merge(abstFooter, 0, abstFooter, 2)
  abst.set(abstFooter, 3, `PAN NO. : ${COMPANY.pan}`, { bold: true }).merge(abstFooter, 3, abstFooter, 5)
  abst.set(abstFooter, 6, `PF ESTABLISHMENT ID : ${COMPANY.pf}`, { bold: true }).merge(abstFooter, 6, abstFooter, 11)
  abst.set(abstFooter + 4, 2, 'CONTRACTOR', { bold: true })
  abst.set(abstFooter + 4, 4, 'SITE ENGINEER', { bold: true }).merge(abstFooter + 4, 4, abstFooter + 4, 5)
  abst.set(abstFooter + 4, 10, 'QUANTITY SURVEY', { bold: true }).merge(abstFooter + 4, 10, abstFooter + 4, 11)
  abst.set(abstFooter + 8, 2, 'PLUMBING ENGINEER', { bold: true })
  abst.set(abstFooter + 8, 3, 'PROJECT INCHARGE', { bold: true }).merge(abstFooter + 8, 3, abstFooter + 8, 6)
  abst.set(abstFooter + 8, 10, 'ACCOUNTS', { bold: true }).merge(abstFooter + 8, 10, abstFooter + 8, 11)

  // ---------- SIGN: item-wise certification sheet ----------
  const sign = new SheetBuilder('sign', 'SIGN', 2)
  sign.widths([70, 70, 330, 90, 90, 90, 90, 60, 110, 150, 110, 90, 90])
  sign.set(0, 0, '=ABST!A1', { bold: true, align: 'center' }).merge(0, 0, 0, 12)
  sign.set(1, 0, '=ABST!A2', { bold: true }).merge(1, 0, 1, 2).set(1, 4, '=ABST!E2', { bold: true }).merge(1, 4, 1, 9).set(1, 10, '=ABST!J2', { bold: true }).merge(1, 10, 1, 12)
  sign.set(2, 0, '=ABST!A3', { bold: true }).merge(2, 0, 2, 2).set(2, 4, '=ABST!E3', { bold: true }).merge(2, 4, 2, 9).set(2, 10, '=ABST!J3', { bold: true }).merge(2, 10, 2, 12)
  ;['WO Item No', 'SAP no.', 'Description', 'WO QTY', 'THIS BILL QTY', 'PREVIOUS QTY', 'TOTAL QTY', 'UNIT', 'DATE', 'SUPPLIER', 'CHALLAN NO', 'RA BILL', 'QTY'].forEach((label, c) => {
    sign.set(4, c, label, { bold: true, align: 'center', wrap: true, bg: HEADER_BG }).merge(4, c, 5, c)
  })
  let signRow = 6
  abstItemRows.forEach(({ row }) => {
    const n = row + 1
    ;['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].forEach((col, c) => {
      sign.set(signRow, c, `=ABST!${col}${n}`, { align: c === 2 ? 'left' : 'center', wrap: c === 2 })
    })
    signRow += 1
  })
  const signLast = Math.max(signRow - 1, 6)
  sign.border(4, 0, signLast, 12)
  const signFooter = signLast + 2
  sign.set(signFooter, 0, `GSTIN : ${COMPANY.gstin}`, { bold: true }).merge(signFooter, 0, signFooter, 2)
  sign.set(signFooter, 3, `PAN NO. : ${COMPANY.pan}`, { bold: true }).merge(signFooter, 3, signFooter, 5)
  sign.set(signFooter, 6, `PF ESTABLISHMENT ID : ${COMPANY.pf}`, { bold: true }).merge(signFooter, 6, signFooter, 12)
  sign.set(signFooter + 5, 2, 'CONTRACTOR', { bold: true })
  sign.set(signFooter + 5, 4, 'SITE ENGINEER', { bold: true }).merge(signFooter + 5, 4, signFooter + 5, 5)
  sign.set(signFooter + 5, 11, 'QUANTITY SURVEY', { bold: true }).merge(signFooter + 5, 11, signFooter + 5, 12)
  sign.set(signFooter + 9, 2, 'PLUMBING ENGINEER', { bold: true })
  sign.set(signFooter + 9, 3, 'PROJECT INCHARGE', { bold: true }).merge(signFooter + 9, 3, signFooter + 9, 6)
  sign.set(signFooter + 9, 11, 'ACCOUNTS', { bold: true }).merge(signFooter + 9, 11, signFooter + 9, 12)

  // ---------- INV: tax invoice ----------
  const inv = new SheetBuilder('inv', 'INV', 3)
  inv.widths([45, 260, 75, 113, 70, 122, 45, 60, 40, 45, 102, 83, 45])
  inv.set(1, 0, COMPANY.name, { bold: true, size: 18, align: 'center' }).merge(1, 0, 1, 12).height(1, 30)
  inv.set(2, 0, COMPANY.address, { align: 'center' }).merge(2, 0, 2, 12)
  inv.set(3, 0, COMPANY.contact, { align: 'center' }).merge(3, 0, 3, 12)
  inv.set(4, 0, COMPANY.website, { align: 'center' }).merge(4, 0, 4, 12)
  inv.set(6, 0, `GSTIN: ${COMPANY.gstin}`, { bold: true }).merge(6, 0, 6, 4)
  inv.set(6, 5, `PAN NO.: ${COMPANY.pan}`, { bold: true }).merge(6, 5, 6, 9)
  inv.set(6, 10, 'ORIGINAL FOR RECEIPENT', { bold: true, align: 'center' }).merge(6, 10, 6, 12)
  inv.set(8, 0, 'Tax Invoice', { bold: true, size: 14, align: 'center' }).merge(8, 0, 9, 12)
  inv.set(10, 0, 'Invoice No   : ', { bold: true }).merge(10, 0, 10, 4).set(10, 5, `PF NO - ${COMPANY.pf}`).merge(10, 5, 10, 12)
  inv.set(11, 0, 'Invoice date: ', { bold: true }).merge(11, 0, 11, 4).set(11, 5, `ESIC NO - ${COMPANY.esic}`).merge(11, 5, 11, 12)
  inv.set(12, 0, 'Reverse Charge (Y/N): ').merge(12, 0, 12, 3).set(12, 4, 'N', { align: 'center' }).set(12, 5, `PTR NO - ${COMPANY.ptr}`).merge(12, 5, 12, 12)
  inv.set(13, 0, 'State: MAHARASHTRA').merge(13, 0, 13, 2).set(13, 3, 'Code', { align: 'center' }).set(13, 4, 27, { align: 'center' }).set(13, 5, `MLWF NO - ${COMPANY.mlwf}`).merge(13, 5, 13, 12)
  inv.set(15, 0, 'Bill to Party', { bold: true, align: 'center', bg: HEADER_BG }).merge(15, 0, 15, 4)
  inv.set(15, 5, 'Ship to Party  / Site', { bold: true, align: 'center', bg: HEADER_BG }).merge(15, 5, 15, 12)
  inv.set(16, 0, `Co A/C Name: ${clientName}`).merge(16, 0, 16, 4).set(16, 5, `Co A/C Name: ${clientName}`).merge(16, 5, 16, 12)
  inv.set(17, 0, 'Address: ', { wrap: true, valign: 'top' }).merge(17, 0, 18, 4)
  inv.set(17, 5, `Address: ${siteAddress}`, { wrap: true, valign: 'top' }).merge(17, 5, 18, 12)
  inv.set(19, 0, 'GSTIN: ').merge(19, 0, 19, 4).set(19, 5, 'GSTIN:').merge(19, 5, 19, 12)
  inv.set(20, 0, 'State: Maharashtra').merge(20, 0, 20, 2).set(20, 3, 'Code', { align: 'center' }).set(20, 4, 27, { align: 'center' })
  inv.set(20, 5, 'State: Maharashtra').merge(20, 5, 20, 10).set(20, 11, 'Code', { align: 'center' }).set(20, 12, 27, { align: 'center' })
  inv.set(21, 0, 'BUILDING NAME', { bold: true }).merge(21, 0, 21, 2).set(21, 3, projectName, { bold: true }).merge(21, 3, 21, 12)
  inv.set(22, 0, 'Reference :-').merge(22, 0, 22, 1).set(22, 2, 'RA No.').set(22, 3, '').set(22, 4, 'Work').set(22, 5, 'PLUMBING WORK').merge(22, 5, 22, 7)
  inv.set(22, 8, 'WO NO').merge(22, 8, 22, 9).set(22, 10, workOrder).merge(22, 10, 22, 12)
  inv.set(23, 0, 'SERVICE DATE FROM -  TO ').merge(23, 0, 23, 12)
  inv.set(24, 0, 'S. No.', { bold: true, align: 'center', wrap: true, bg: HEADER_BG }).merge(24, 0, 25, 0)
  inv.set(24, 1, 'Goods  / Service Description', { bold: true, align: 'center', bg: HEADER_BG }).merge(24, 1, 25, 1)
  inv.set(24, 2, 'SAC code', { bold: true, align: 'center', bg: HEADER_BG }).merge(24, 2, 25, 2)
  inv.set(24, 3, 'Value of Supply', { bold: true, align: 'center', wrap: true, bg: HEADER_BG }).merge(24, 3, 25, 3)
  inv.set(24, 4, 'Discount', { bold: true, align: 'center', bg: HEADER_BG }).merge(24, 4, 25, 4)
  inv.set(24, 5, 'Taxable Value', { bold: true, align: 'center', bg: HEADER_BG }).merge(24, 5, 25, 5)
  inv.set(24, 6, 'CGST', { bold: true, align: 'center', bg: HEADER_BG }).merge(24, 6, 24, 8)
  inv.set(24, 9, 'SGST', { bold: true, align: 'center', bg: HEADER_BG }).merge(24, 9, 24, 10)
  inv.set(24, 11, 'Total', { bold: true, align: 'center', bg: HEADER_BG }).merge(24, 11, 25, 12)
  inv.set(25, 6, 'Rate', { bold: true, align: 'center', bg: HEADER_BG }).set(25, 7, 'Amount', { bold: true, align: 'center', bg: HEADER_BG }).merge(25, 7, 25, 8)
  inv.set(25, 9, 'Rate', { bold: true, align: 'center', bg: HEADER_BG }).set(25, 10, 'Amount', { bold: true, align: 'center', bg: HEADER_BG })
  inv.height(26, 34)
  inv.set(26, 0, 1, { align: 'center' })
  inv.set(26, 1, 'works contracts service plumbing & sanitation works', { wrap: true })
  inv.set(26, 2, 995462, { align: 'center' })
  inv.set(26, 3, `=ABST!J${net}`, { align: 'right', format: AMOUNT_FORMAT })
  inv.set(26, 4, 0, { align: 'right', format: AMOUNT_FORMAT })
  inv.set(26, 5, '=SUM(D27)-SUM(E27)', { align: 'right', format: AMOUNT_FORMAT })
  inv.set(26, 6, 9, { align: 'center' })
  inv.set(26, 7, '=SUM(F27)*SUM(G27)/100', { align: 'right', format: AMOUNT_FORMAT }).merge(26, 7, 26, 8)
  inv.set(26, 9, 9, { align: 'center' })
  inv.set(26, 10, '=SUM(F27)*SUM(J27)/100', { align: 'right', format: AMOUNT_FORMAT })
  inv.set(26, 11, '=SUM(F27,H27,K27)', { align: 'right', format: AMOUNT_FORMAT }).merge(26, 11, 26, 12)
  for (let r = 27; r <= 30; r += 1) inv.merge(r, 7, r, 8).merge(r, 11, r, 12)
  inv.set(31, 0, 'Total', { bold: true, align: 'center' }).merge(31, 0, 31, 2)
  inv.set(31, 3, '=SUM(D27:D31)', { bold: true, align: 'right', format: AMOUNT_FORMAT })
  inv.set(31, 4, '=SUM(E27:E31)', { bold: true, align: 'right', format: AMOUNT_FORMAT })
  inv.set(31, 5, '=SUM(F27:F31)', { bold: true, align: 'right', format: AMOUNT_FORMAT })
  inv.set(31, 7, '=SUM(H27:H31)', { bold: true, align: 'right', format: AMOUNT_FORMAT }).merge(31, 7, 31, 8)
  inv.set(31, 10, '=SUM(K27:K31)', { bold: true, align: 'right', format: AMOUNT_FORMAT })
  inv.set(31, 11, '=SUM(L27:L31)', { bold: true, align: 'right', format: AMOUNT_FORMAT }).merge(31, 11, 31, 12)
  inv.set(32, 0, 'Total Invoice amount in words', { bold: true }).merge(32, 0, 32, 5)
  inv.set(33, 0, 'RUPEES  ONLY', { bold: true, wrap: true, valign: 'top' }).merge(33, 0, 36, 5)
  const totals = [
    ['Total Amount before Tax', '=SUM(F32)'],
    ['Add: CGST', '=SUM(H32)'],
    ['Add: SGST', '=SUM(K32)'],
    ['ROUND OFF', '=ROUND(SUM(L33:L35),0)-SUM(L33:L35)'],
    ['Total Amount after Tax:', '=SUM(L33:L36)'],
    ['GST on Reverse Charge', '=IF(E13="Y",SUM(L34:L35),0)'],
  ]
  totals.forEach(([label, formula], index) => {
    const r = 32 + index
    inv.set(r, 6, label, { bold: true }).merge(r, 6, r, 10)
    inv.set(r, 11, formula, { bold: true, align: 'right', format: AMOUNT_FORMAT }).merge(r, 11, r, 12)
  })
  inv.set(37, 0, 'Bank Details', { bold: true }).merge(37, 0, 37, 2)
  inv.set(38, 6, 'E & O.E').set(39, 6, 'For, ', { bold: true })
  inv.set(40, 0, INVOICE_TERMS, { wrap: true, valign: 'top' }).merge(40, 0, 44, 5)
  inv.set(40, 6, 'M/S. MADHURAM ENTERPRISES', { bold: true }).merge(40, 6, 40, 12)
  inv.set(44, 6, 'AUTHORISED SIGNATORY', { bold: true }).merge(44, 6, 44, 12)
  inv.border(6, 0, 44, 12)

  return [summ.build(totCol + 1), abst.build(12), sign.build(13), inv.build(13)]
}
