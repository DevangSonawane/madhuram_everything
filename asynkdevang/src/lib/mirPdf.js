import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import hiranandaniHeaderUrl from '../assets/mir-headers/hiranandani.png'

const DISCIPLINE_OPTIONS = ['Structural / Civil', 'Arch / Finishing', 'Landscape', 'Mechanical', 'Electrical', 'Plumbing', 'Facade', 'Others']

const RESULT_OPTIONS = [
  { code: 'Code 1', label: 'Approved - Material can be used' },
  { code: 'Code 2', label: 'Conditionally approved. Material can be used, Resubmit incorporating comments indicated' },
  { code: 'Code 3', label: 'Revise & Resubmit. Material may not be used' },
  { code: 'Code 4', label: 'For information and records only.' },
]

const HIRANANDANI_APPROVAL_CODES = [
  { code: 'A', label: 'Approved' },
  { code: 'B', label: 'Approved as Noted' },
  { code: 'C', label: 'Revise and Resubmit' },
  { code: 'D', label: 'Rejected' },
]

function asText(value, fallback = '') {
  const raw = value == null ? '' : String(value)
  const cleaned = raw.trim()
  return cleaned ? cleaned : fallback
}

function safeName(value, fallback = 'MIR') {
  return asText(value, fallback)
    .replace(/[^\w.-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('Failed to read file'))
    reader.readAsDataURL(blob)
  })
}

async function loadImageDataUrl(url) {
  try {
    const response = await fetch(url, { cache: 'force-cache' })
    if (!response.ok) return ''
    const blob = await response.blob()
    if (!blob?.size) return ''
    return await blobToDataUrl(blob)
  } catch {
    return ''
  }
}

function formatDate(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return `${String(date.getDate()).padStart(2, '0')}/${String(date.getMonth() + 1).padStart(2, '0')}/${date.getFullYear()}`
}

function formatDateTime(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  return `${formatDate(value)} ${date.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', hour12: true })}`
}

function toArray(value) {
  return Array.isArray(value) ? value : []
}

function pickField(source, keys, fallback = '') {
  for (const key of keys) {
    if (source?.[key] !== undefined && source?.[key] !== null && source?.[key] !== '') {
      return source[key]
    }
  }
  return fallback
}

function normalizeMirItems(record) {
  const items = toArray(record?.items).length ? toArray(record.items) : toArray(record?.mir_items)
  return items
    .filter((item) => item?.include_in_mir !== false)
    .map((item, index) => ({
      srNo: pickField(item, ['srno', 'sr_no', 'srNo'], String(index + 1)),
      itemNo: pickField(item, ['item_no', 'itemNo', 'item_code', 'itemCode'], '-'),
      description: pickField(item, ['description', 'item_name', 'material_description', 'name'], '-'),
      name: pickField(item, ['name', 'item_name'], ''),
      specification: pickField(item, ['specification', 'specifications', 'spec'], ''),
      brandName: pickField(item, ['brand_name', 'make', 'brand'], ''),
      uom: pickField(item, ['uom', 'unit', 'UOM'], ''),
      qty: pickField(item, ['qty', 'quantity'], ''),
      hsn: pickField(item, ['hsn', 'item_code'], ''),
      rate: pickField(item, ['rate', 'price'], ''),
      amount: pickField(item, ['amount', 'total'], ''),
    }))
}

function drawCell(doc, x, y, w, h, text = '', options = {}) {
  const {
    fill,
    font = 'helvetica',
    style = 'normal',
    size = 8,
    align = 'left',
    valign = 'middle',
    padding = 1.4,
    lineWidth = 0.25,
  } = options

  doc.setLineWidth(lineWidth)
  doc.setDrawColor(0)
  if (fill) {
    doc.setFillColor(fill[0], fill[1], fill[2])
    doc.rect(x, y, w, h, 'FD')
  } else {
    doc.rect(x, y, w, h)
  }

  doc.setFont(font, style)
  doc.setFontSize(size)
  doc.setTextColor(0)

  const lines = doc.splitTextToSize(asText(text), Math.max(1, w - padding * 2))
  const lineHeight = size * 0.36
  const textHeight = lines.length * lineHeight
  const textX = align === 'center' ? x + w / 2 : align === 'right' ? x + w - padding : x + padding
  let textY = y + padding + lineHeight
  if (valign === 'middle') textY = y + (h - textHeight) / 2 + lineHeight * 0.8
  if (valign === 'bottom') textY = y + h - padding

  doc.text(lines, textX, textY, { align })
}

function drawCheck(doc, x, y, checked = false) {
  doc.rect(x, y, 3.2, 3.2)
  if (checked) {
    doc.setLineWidth(0.45)
    doc.line(x + 0.6, y + 1.7, x + 1.4, y + 2.6)
    doc.line(x + 1.4, y + 2.6, x + 2.8, y + 0.7)
  }
}

function drawLineField(doc, label, value, x, y, w, labelW = 44) {
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.6)
  doc.text(label, x, y)
  const valueX = x + labelW
  doc.line(valueX, y + 1.2, x + w, y + 1.2)
  doc.setFont('times', 'normal')
  doc.text(asText(value), valueX + 1, y)
}

function drawWrappedLineField(doc, label, value, x, y, w, options = {}) {
  const {
    labelWidth = w - 6,
    lineOffset = 2,
    lineInset = 0,
    minHeight = 8,
    lineGap = 4,
    fontSize = 8.2,
  } = options

  doc.setFont('helvetica', 'normal')
  doc.setFontSize(fontSize)
  const labelLines = doc.splitTextToSize(label, labelWidth)
  doc.text(labelLines, x, y)

  const lineY = y + Math.max(0, labelLines.length - 1) * lineGap + lineOffset
  doc.line(x + lineInset, lineY, x + w, lineY)

  const fieldValue = asText(value).trim()
  if (fieldValue) {
    doc.setFont('times', 'normal')
    doc.text(fieldValue, x + lineInset + 1, lineY - 1)
  }

  return Math.max(minHeight, labelLines.length * lineGap + lineOffset + 2)
}

function drawInlineField(doc, label, value, x, y, valueW) {
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.6)
  doc.text(label, x, y)
  const valueX = x + doc.getTextWidth(label) + 2
  doc.line(valueX, y + 3.2, valueX + valueW, y + 3.2)
  doc.setFont('times', 'normal')
  doc.text(asText(value), valueX + 1, y)
}

function getRadioValue(value) {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  const text = asText(value).toLowerCase()
  if (!text) return ''
  if (['yes', 'y', 'true'].includes(text)) return 'Yes'
  if (['no', 'n', 'false'].includes(text)) return 'No'
  return asText(value)
}

function normalizeDistribution(distribution) {
  if (distribution && typeof distribution === 'object' && !Array.isArray(distribution)) {
    return {
      lodha: Boolean(distribution.lodha),
      contractor: Boolean(distribution.contractor),
      others: asText(distribution.others),
    }
  }

  const raw = asText(distribution).toLowerCase()
  return {
    lodha: raw.includes('lodha'),
    contractor: raw.includes('contractor'),
    others: raw && !raw.includes('lodha') && !raw.includes('contractor') ? distribution : '',
  }
}

function normalizeDisciplines(value) {
  if (Array.isArray(value)) return value.map((entry) => asText(entry)).filter(Boolean)
  const text = asText(value)
  return text ? text.split(',').map((entry) => entry.trim()).filter(Boolean) : []
}

function normalizeLodhaMir(record) {
  const requestSubmission = record?.request_submission || {}
  const contractorPart = record?.contractor_part || {}
  const lodhaPmc = record?.lodha_pmc || {}
  const inspectionReports = lodhaPmc?.inspection_reports || {}
  const signOffs = lodhaPmc?.sign_offs || {}
  const items = normalizeMirItems(record)

  return {
    projectName: pickField(record, ['project_name'], ''),
    projectCode: pickField(record, ['project_code'], ''),
    mirRefNo: pickField(record, ['mir_refrence_no', 'mir_reference_no', 'mir_no'], ''),
    materialCode: pickField(record, ['material_code'], ''),
    requestSubmission: {
      clientEmployer: pickField(record, ['client_name'], ''),
      pmcEngineer: pickField(record, ['pmc'], ''),
      contractor: pickField(record, ['contractor'], ''),
      vendorCode: pickField(record, ['vendor_code'], ''),
      clientSubmissionDateTime: formatDate(record?.client_submission_date),
      inspectionDateTime: formatDateTime(record?.inspection_date_time),
      submittedTo: pickField(requestSubmission, ['submitted_to'], ''),
      discipline: normalizeDisciplines(requestSubmission?.discipline),
      refDocAttached: toArray(record?.refrence_docs_attached)
        .map((file) => file?.file_name)
        .filter(Boolean)
        .join(', '),
    },
    contractorPart: {
      approvalRefNo: pickField(contractorPart, ['approval_ref_no'], ''),
      previousQty: pickField(contractorPart, ['previous_qty'], ''),
      currentQty: pickField(contractorPart, ['current_qty'], ''),
      cumulativeQty: pickField(contractorPart, ['cumulative_qty'], ''),
      boqReference: pickField(contractorPart, ['boq_reference'], ''),
      manufacturerCountry: pickField(contractorPart, ['manufacturer_country'], ''),
      supplier: pickField(contractorPart, ['supplier'], ''),
      deliveryNoteNumber: pickField(contractorPart, ['delivery_note_number'], ''),
      receiptDate: pickField(contractorPart, ['receipt_date'], ''),
      storageLocation: pickField(contractorPart, ['storage_location'], ''),
      testCertificateDelivered: getRadioValue(contractorPart?.test_certificate_delivered),
      fieldTestComplianceNote: asText(contractorPart?.field_test_compliance_note),
      thirdPartyTestContractorComplianceNote: asText(contractorPart?.third_party_test_contractor_compliance_note),
      thirdPartyTestLodhaComplianceNote: asText(contractorPart?.third_party_test_lodha_compliance_note),
      contractorName: pickField(contractorPart, ['contractor_name'], ''),
      contractorSignature: pickField(contractorPart, ['contractor_signature'], ''),
      contractorDate: pickField(contractorPart, ['contractor_date'], ''),
    },
    lodhaPmc: {
      inspectionReports: {
        physicalDamage: getRadioValue(inspectionReports?.physical_damage),
        deliveryNoteCorrect: getRadioValue(inspectionReports?.delivery_note_correct),
        conformApprovedSubmittal: getRadioValue(inspectionReports?.conform_approved_submittal),
        mtcDelivered: getRadioValue(inspectionReports?.mtc_delivered),
        fieldTestCompliance: getRadioValue(inspectionReports?.field_test_compliance),
        thirdPartyContractorScope: getRadioValue(inspectionReports?.third_party_contractor_scope),
        thirdPartyLodhaScope: getRadioValue(inspectionReports?.third_party_lodha_scope),
      },
      signOffs: {
        civilProjectManager: pickField(signOffs, ['civil_project_manager'], ''),
        civilQualityManager: pickField(signOffs, ['civil_quality_manager'], ''),
        facadeManager: pickField(signOffs, ['facade_manager'], ''),
        landscapeArchitect: pickField(signOffs, ['landscape_architect'], ''),
        mepManager: pickField(signOffs, ['mep_manager'], ''),
      },
      comments: pickField(lodhaPmc, ['comments'], ''),
      resultCode: pickField(lodhaPmc, ['result_code'], ''),
      resultName: pickField(lodhaPmc, ['result_name'], ''),
      resultSignature: pickField(lodhaPmc, ['result_signature'], ''),
      resultDate: pickField(lodhaPmc, ['result_date'], ''),
      distribution: normalizeDistribution(lodhaPmc?.distribution),
    },
    templateRef: pickField(record, ['template_ref'], ''),
    templateRevision: pickField(record, ['template_revision'], ''),
    templateDate: pickField(record, ['template_date'], ''),
    items,
  }
}

function normalizeHiranandaniMir(record) {
  const notes = record?.notes || {}
  const closeOut = record?.close_out || {}
  const items = normalizeMirItems(record)
  const materialRows = toArray(record?.material_rows)

  return {
    companyTitle: pickField(record, ['client_name', 'project_name'], 'HIRANANDANI'),
    controlForm: pickField(record, ['control_form'], ''),
    revision: pickField(record, ['revision'], ''),
    title: 'Material Inspection Request',
    projectName: pickField(record, ['project_name'], ''),
    location: pickField(record, ['location'], ''),
    supplierName: pickField(record, ['contractor'], ''),
    materialToInspect: pickField(record, ['material_to_inspect', 'material_code'], ''),
    storageLocation: pickField(record, ['storage_location'], ''),
    inspectionDate: formatDate(record?.inspection_date_time),
    mirNo: pickField(record, ['mir_refrence_no', 'mir_reference_no', 'mir_no'], ''),
    attachments: toArray(record?.refrence_docs_attached)
      .map((file) => file?.file_name)
      .filter(Boolean)
      .join(', '),
    notes: {
      manufacturer: pickField(notes, ['manufacturer'], ''),
      purchaseOrderNo: pickField(notes, ['purchase_order_no'], record?.po_id || ''),
      manufacturerDate: pickField(notes, ['manufacturer_date'], ''),
      challanInvoiceNo: pickField(notes, ['challan_invoice_no'], record?.challan_no || ''),
      expiryDate: pickField(notes, ['expiry_date'], ''),
      deliveryDate: pickField(notes, ['delivery_date'], ''),
      batchNo: pickField(notes, ['batch_no'], ''),
      materialSubmittalRef: pickField(notes, ['material_submittal_ref'], ''),
      sourceCountry: pickField(notes, ['source_country'], ''),
      specificationRef: pickField(notes, ['specification_ref'], ''),
      quantityDelivered: pickField(notes, ['quantity_delivered'], ''),
      drawingsRef: pickField(notes, ['drawings_ref'], ''),
    },
    materialRows:
      materialRows.length > 0
        ? materialRows.map((row) => ({
            material: pickField(row, ['material'], ''),
            size: pickField(row, ['size'], ''),
            quantity: pickField(row, ['quantity'], ''),
            unit: pickField(row, ['unit'], ''),
          }))
        : items.map((item) => ({
            material: item.description,
            size: item.hsn,
            quantity: item.qty,
            unit: item.uom,
          })),
    mirRaisedByName: pickField(record, ['mir_raised_by_name'], ''),
    mirRaisedByDateSignature: pickField(record, ['mir_raised_by_date_signature'], ''),
    receivedByName: pickField(record, ['received_by_name'], ''),
    receivedByDateSignature: pickField(record, ['received_by_date_signature'], ''),
    inspectionEngineerComments: pickField(record, ['inspection_engineer_comments'], ''),
    approvalCode: pickField(record, ['approval_code'], ''),
    checkedByClientRepresentative: pickField(record, ['checked_by_client_representative'], ''),
    checkedByDateSignature: pickField(record, ['checked_by_date_signature'], ''),
    issuedByName: pickField(record, ['issued_by_name'], ''),
    issuedByDateSignature: pickField(record, ['issued_by_date_signature'], ''),
    closeOut: {
      actionTaken: pickField(closeOut, ['action_taken'], ''),
      checkedBy: pickField(closeOut, ['checked_by'], ''),
      status: pickField(closeOut, ['status'], ''),
      dateSignature: pickField(closeOut, ['date_signature'], ''),
    },
  }
}

function getMirTemplateType(record) {
  const explicit = asText(record?.format || record?.template_type || record?.client_name).toLowerCase()
  if (explicit.includes('hiran')) return 'hiranandani'
  if (record?.control_form || record?.material_rows || record?.close_out) return 'hiranandani'
  return 'lodha'
}

function addLodhaHeader(doc, data, pageNo) {
  const x = 10
  const y = 14
  const w = 190
  const beige = [198, 195, 160]

  doc.setLineWidth(0.6)
  doc.rect(x, y, w, 238)
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(16)
  doc.text('LODHA', x + 11, y + 12)
  doc.setFontSize(7)
  doc.text('BUILDING A BETTER LIFE', x + 11, y + 16)

  drawCell(doc, x, y + 20, w, 8, 'MATERIAL INSPECTION REQUEST - (MIR)', {
    fill: beige,
    style: 'bold',
    size: 11,
    align: 'center',
    lineWidth: 0.6,
  })
  drawCell(doc, x, y + 28, 27, 7, 'Project Name', { style: 'bold', size: 8.6 })
  drawCell(doc, x + 27, y + 28, 80, 7, data.projectName, { font: 'times', size: 9 })
  drawCell(doc, x + 107, y + 28, 35, 7, 'MIR Ref.No', { style: 'bold', size: 8.6 })
  drawCell(doc, x + 142, y + 28, 48, 7, data.mirRefNo, { font: 'times', size: 9 })
  drawCell(doc, x, y + 35, 27, 7, 'Project Code', { style: 'bold', size: 8.6 })
  drawCell(doc, x + 27, y + 35, 80, 7, data.projectCode, { font: 'times', size: 9 })
  drawCell(doc, x + 107, y + 35, 35, 7, 'Material Code', { style: 'bold', size: 8.6 })
  drawCell(doc, x + 142, y + 35, 48, 7, data.materialCode, { font: 'times', size: 9 })
  if (pageNo === 2) return y + 42

  drawCell(doc, x, y + 42, 27, 12, 'Client/Employer', { style: 'bold', size: 8.2 })
  drawCell(doc, x + 27, y + 42, 80, 12, data.requestSubmission.clientEmployer, { font: 'times', size: 8.8 })
  drawCell(doc, x + 107, y + 42, 35, 12, 'Request submission\n(Date & Time)', { style: 'bold', size: 8 })
  drawCell(doc, x + 142, y + 42, 48, 12, data.requestSubmission.clientSubmissionDateTime, { font: 'times', size: 8.4 })
  drawCell(doc, x, y + 54, 27, 12, 'PMC/LODHA\nEngineer', { style: 'bold', size: 8.2 })
  drawCell(doc, x + 27, y + 54, 80, 12, data.requestSubmission.pmcEngineer, { font: 'times', size: 8.8 })
  drawCell(doc, x + 107, y + 54, 35, 12, 'Inspection\n(Date & Time)', { style: 'bold', size: 8 })
  drawCell(doc, x + 142, y + 54, 48, 12, data.requestSubmission.inspectionDateTime, { font: 'times', size: 8.4 })
  drawCell(doc, x, y + 66, 27, 8, 'Contractor', { style: 'bold', size: 8.6 })
  drawCell(doc, x + 27, y + 66, 80, 8, data.requestSubmission.contractor, { font: 'times', size: 8.8 })
  drawCell(doc, x + 107, y + 66, 35, 8, 'MIR Submitted To', { style: 'bold', size: 8.1 })
  drawCell(doc, x + 142, y + 66, 48, 8, data.requestSubmission.submittedTo, { font: 'times', size: 8.8 })
  drawCell(doc, x, y + 74, 27, 11, 'Vendor Code', { style: 'bold', size: 8.6 })
  drawCell(doc, x + 27, y + 74, 80, 11, data.requestSubmission.vendorCode, { font: 'times', size: 8.8 })
  drawCell(doc, x + 107, y + 74, 35, 11, 'Ref.Doc.Attached', { style: 'bold', size: 8.1 })
  drawCell(doc, x + 142, y + 74, 48, 11, data.requestSubmission.refDocAttached, { font: 'times', size: 8.4 })
  return y + 85
}

function drawLodhaPdf(record, fileName) {
  const data = normalizeLodhaMir(record)
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const x = 10
  const w = 190
  const beige = [198, 195, 160]
  let y = addLodhaHeader(doc, data, 1)

  DISCIPLINE_OPTIONS.forEach((item, index) => {
    const cellX = x + 3 + index * 23.2
    drawCheck(doc, cellX, y + 2, data.requestSubmission.discipline.includes(item))
    doc.setFontSize(7.2)
    doc.text(item, cellX + 5, y + 4.5)
  })

  y += 10
  drawCell(doc, x, y, w, 7, 'Part A: By the Contractor', { fill: beige, style: 'bold', size: 9, lineWidth: 0.6 })
  y += 10
  drawLineField(doc, 'Material Submittal approved (Yes/NO). if Yes,Approval Reference No:', data.contractorPart.approvalRefNo, x + 1, y, w - 3, 101)
  y += 10
  drawCell(doc, x, y, w, 7, 'Description of Supplied Materials', { fill: beige, style: 'bold', size: 8.8, lineWidth: 0.6 })
  y += 9

  autoTable(doc, {
    startY: y,
    margin: { left: x + 1, right: x + 9 },
    tableWidth: 180,
    theme: 'grid',
    head: [['Sr. No.', 'Item No', 'Description', 'Name', 'Specification', 'Brand Name', 'UOM', 'Qty']],
    body: (data.items.length ? data.items : [{ srNo: '', itemNo: '', description: '', name: '', specification: '', brandName: '', uom: '', qty: '' }]).map((item) => [
      asText(item.srNo, ''),
      asText(item.itemNo, '-'),
      asText(item.description, '-'),
      asText(item.name, '-'),
      asText(item.specification, '-'),
      asText(item.brandName, '-'),
      asText(item.uom, '-'),
      asText(item.qty, '-'),
    ]),
    styles: {
      font: 'times',
      fontSize: 7.2,
      cellPadding: 1.2,
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      textColor: [0, 0, 0],
      valign: 'middle',
      overflow: 'linebreak',
    },
    columnStyles: {
      0: { cellWidth: 11, halign: 'center' },
      1: { cellWidth: 19, halign: 'center' },
      2: { cellWidth: 34, halign: 'left' },
      3: { cellWidth: 29, halign: 'left' },
      4: { cellWidth: 25, halign: 'left' },
      5: { cellWidth: 25, halign: 'left' },
      6: { cellWidth: 18, halign: 'center' },
      7: { cellWidth: 19, halign: 'center' },
    },
    headStyles: {
      fontStyle: 'bold',
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.25,
      fontSize: 7.4,
      halign: 'center',
      valign: 'middle',
    },
    columnStyles: {
      0: { cellWidth: 12, halign: 'center' },
      1: { cellWidth: 24, halign: 'center' },
      2: { cellWidth: 62 },
      3: { cellWidth: 46 },
      4: { cellWidth: 16, halign: 'center' },
      5: { cellWidth: 30, halign: 'center' },
    },
  })

  y = doc.lastAutoTable.finalY + 5
  doc.line(x, y, x + w, y)
  drawLineField(doc, 'Previous Quantity:', data.contractorPart.previousQty, x + 1, y + 6, 62, 31)
  drawLineField(doc, 'Current Qty:', data.contractorPart.currentQty, x + 78, y + 6, 50, 22)
  drawLineField(doc, 'Cumulative Qty:', data.contractorPart.cumulativeQty, x + 130, y + 6, 57, 28)
  y += 13
  drawLineField(doc, 'BOQ Reference :', data.contractorPart.boqReference, x + 1, y, 176, 28)
  y += 8
  drawLineField(doc, 'Manufacturer - Country of Origin:', data.contractorPart.manufacturerCountry, x + 1, y, 176, 51)
  y += 8
  drawLineField(doc, 'Supplier :', data.contractorPart.supplier, x + 1, y, 176, 28)
  y += 8
  drawLineField(doc, 'Supplied Quantity and Delivery Note Number:', data.contractorPart.deliveryNoteNumber, x + 1, y, 176, 75)
  y += 8
  drawLineField(doc, 'Date of Receipt of Material On Site:', data.contractorPart.receiptDate, x + 1, y, 176, 62)
  y += 8
  drawLineField(doc, 'Storage Location:', data.contractorPart.storageLocation, x + 1, y, 176, 33)
  y += 6
  y += drawWrappedLineField(
    doc,
    'Any material which requires test certificate shall be delivered along with the MTC:',
    data.contractorPart.testCertificateDelivered,
    x + 1,
    y,
    176,
    { labelWidth: 132, minHeight: 8, lineGap: 3.6, fontSize: 8 }
  )
  y += 1
  y += drawWrappedLineField(
    doc,
    'Any material which requires field test is conducted and test results are complying with the acceptance criteria/values:',
    data.contractorPart.fieldTestComplianceNote,
    x + 1,
    y,
    176,
    { labelWidth: 150, minHeight: 11, lineGap: 3.6, fontSize: 8 }
  )
  y += 1
  y += drawWrappedLineField(
    doc,
    'Any material which requires third party test, is it under contractor scope? (Yes/No)',
    data.contractorPart.thirdPartyTestContractorComplianceNote,
    x + 1,
    y,
    176,
    { labelWidth: 134, minHeight: 8, lineGap: 3.6, fontSize: 8 }
  )
  y += 1
  y += drawWrappedLineField(
    doc,
    'Any material which requires third party test, is it under Lodha\'s scope? (Yes/No)',
    data.contractorPart.thirdPartyTestLodhaComplianceNote,
    x + 1,
    y,
    176,
    { labelWidth: 134, minHeight: 8, lineGap: 3.6, fontSize: 8 }
  )
  y += 6
  doc.setFont('helvetica', 'bold')
  doc.text('Contractor:', x + 1, y)
  y += 7
  drawInlineField(doc, 'Name:', data.contractorPart.contractorName, x + 1, y, 58)
  drawInlineField(doc, 'Signature:', data.contractorPart.contractorSignature, x + 79, y, 42)
  drawInlineField(doc, 'Date:', data.contractorPart.contractorDate, x + 132, y, 23)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8.6)
  doc.text('P.T.O  Page1', x + 166, y)
  doc.setFont('helvetica', 'normal')
  doc.setFontSize(8)
  doc.text(`Template Ref: ${data.templateRef}, Rev- ${data.templateRevision}, Date: ${data.templateDate}`, 105, 286, { align: 'center' })

  doc.addPage()
  y = addLodhaHeader(doc, data, 2)
  drawCell(doc, x, y, w, 7, 'Part B: Lodha/PMC', { fill: beige, style: 'bold', size: 9, lineWidth: 0.6 })
  y += 10
  doc.setFont('helvetica', 'bold')
  doc.setFontSize(9)
  doc.text('Inspection Reports:', x + 1, y)
  y += 6

  const reportRows = [
    ['Physical Damage?', 'physicalDamage'],
    ['Details Given in Delivery Note Correct? (Type, Size, Wt., Qty. etc.)', 'deliveryNoteCorrect'],
    ['Conform with Approved Material Submittal', 'conformApprovedSubmittal'],
    ['Any material which requires test certificate shall be delivered along with the MTC:', 'mtcDelivered'],
    ['Any material which requires field test is conducted and test results are complying with the acceptance criteria/values', 'fieldTestCompliance'],
    ['Any material which requires third party test, is it under contractor scope? (Yes/No)', 'thirdPartyContractorScope'],
    ['Any material which requires third party test, is it under Lodha\'s scope? (Yes/No)', 'thirdPartyLodhaScope'],
  ]

  reportRows.forEach(([label, key]) => {
    doc.setFont('helvetica', 'normal')
    doc.setFontSize(8.3)
    doc.text(doc.splitTextToSize(label, 118), x + 1, y)
    drawCheck(doc, x + 130, y - 3, data.lodhaPmc.inspectionReports[key] === 'Yes')
    doc.text('Yes', x + 139, y)
    drawCheck(doc, x + 154, y - 3, data.lodhaPmc.inspectionReports[key] === 'No')
    doc.text('No', x + 163, y)
    y += label.length > 78 ? 12 : 8
  })

  y += 2
  drawLineField(doc, 'Civil & Finishing Materials - Project Manager Sign:', data.lodhaPmc.signOffs.civilProjectManager, x + 1, y, 85, 74)
  drawLineField(doc, 'Landscape Materials - Landscape Architect Sign:', data.lodhaPmc.signOffs.landscapeArchitect, x + 100, y, 86, 72)
  y += 8
  drawLineField(doc, 'Project Quality Manager Sign:', data.lodhaPmc.signOffs.civilQualityManager, x + 1, y, 85, 47)
  y += 8
  drawLineField(doc, 'Facade Materials - Facade Manager Sign:', data.lodhaPmc.signOffs.facadeManager, x + 1, y, 85, 63)
  drawLineField(doc, 'MEP Materials (MEP Manager) Sign:', data.lodhaPmc.signOffs.mepManager, x + 100, y, 86, 59)
  y += 8
  drawCell(doc, x, y, w, 24, `Comments:\n${data.lodhaPmc.comments}`, { size: 8, valign: 'top' })
  y += 32
  drawCell(doc, x, y, w, 7, 'Lodha/PMC', { fill: beige, style: 'bold', size: 9, lineWidth: 0.6 })
  y += 10
  doc.setFontSize(8.5)
  doc.text('The above materials have been inspected on site and found, at time of inspection, to be:', x + 1, y)
  y += 8

  RESULT_OPTIONS.forEach((item) => {
    drawCheck(doc, x + 4, y - 3, data.lodhaPmc.resultCode === item.code)
    doc.setFont('helvetica', 'bold')
    doc.text(item.code, x + 14, y)
    doc.setFont('helvetica', 'italic')
    doc.text(doc.splitTextToSize(`- ${item.label}`, 150), x + 29, y)
    y += 8
  })

  y += 8
  drawInlineField(doc, 'Name:', data.lodhaPmc.resultName, x + 7, y, 50)
  drawInlineField(doc, 'Signature:', data.lodhaPmc.resultSignature, x + 78, y, 48)
  drawInlineField(doc, 'Date:', data.lodhaPmc.resultDate, x + 148, y, 30)
  y += 15
  doc.setFont('helvetica', 'bolditalic')
  doc.text('Distribution:', x + 1, y)
  drawCheck(doc, x + 64, y - 3, data.lodhaPmc.distribution.lodha)
  doc.setFont('helvetica', 'normal')
  doc.text('Lodha', x + 74, y)
  drawCheck(doc, x + 93, y - 3, data.lodhaPmc.distribution.contractor)
  doc.text('Contractor', x + 103, y)
  drawCheck(doc, x + 125, y - 3, Boolean(data.lodhaPmc.distribution.others))
  doc.text(`Others ${asText(data.lodhaPmc.distribution.others, '....................')} Page 2`, x + 135, y)
  doc.text(`Template Ref: ${data.templateRef}, Rev- ${data.templateRevision}, Date: ${data.templateDate}`, 105, 286, { align: 'center' })

  doc.save(fileName || `${safeName(data.mirRefNo, 'Lodha-MIR')}.pdf`)
}

async function drawHiranandaniPdf(record, fileName) {
  const data = normalizeHiranandaniMir(record)
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const x = 8
  const w = 194
  const green = [146, 208, 0]
  const headerImage = await loadImageDataUrl(hiranandaniHeaderUrl)

  if (headerImage) {
    doc.addImage(headerImage, 'PNG', x, 5, w, 22, undefined, 'FAST')
  } else {
    doc.setFont('helvetica', 'bold')
    doc.setFontSize(12)
    doc.text(data.companyTitle || 'HIRANANDANI', 105, 14, { align: 'center' })
    doc.setFontSize(10)
    doc.text('MATERIAL INSPECTION REQUEST', 105, 20, { align: 'center' })
  }

  let y = 28
  drawCell(doc, x, y, w / 2, 7, 'CONTROL FORMS', { style: 'bold', size: 8 })
  drawCell(doc, x + w / 2, y, w / 2, 7, data.controlForm, { style: 'bold', size: 8 })
  y += 7
  drawCell(doc, x, y, w / 2, 7, `Title : ${data.title}`, { style: 'bold', size: 8 })
  drawCell(doc, x + w / 2, y, w / 2, 7, data.revision, { style: 'bold', size: 8 })
  y += 7
  drawCell(doc, x, y, w / 2, 8, `Project Name : ${data.projectName}`, { style: 'bold', size: 8 })
  drawCell(doc, x + w / 2, y, w / 2, 8, `Location : ${data.location}`, { style: 'bold', size: 8 })
  y += 8
  drawCell(doc, x, y, w, 9, `Name of the Supplier : ${data.supplierName}`, { style: 'bold', size: 8 })
  y += 9
  drawCell(doc, x, y, w / 2, 9, `Material to be inspected : ${data.materialToInspect}`, { style: 'bold', size: 8 })
  drawCell(doc, x + w / 2, y, w / 2, 9, `Location of Storage: ${data.storageLocation}`, { style: 'bold', size: 8 })
  y += 9
  drawCell(doc, x, y, w / 2, 8, `Date of Inspection : ${data.inspectionDate}`, { style: 'bold', size: 8 })
  drawCell(doc, x + w / 2, y, w / 2, 8, `MIR No : ${data.mirNo}`, { style: 'bold', size: 8 })
  y += 8
  drawCell(doc, x, y, w, 13, `Attachments\n${data.attachments}`, { style: 'bold', size: 8, valign: 'top' })
  y += 13
  drawCell(doc, x, y, w, 7, 'NOTES / DETAILS', { fill: green, style: 'bold', size: 8 })
  y += 7

  const leftNotes = [
    ['Manufacturer:', data.notes.manufacturer],
    ['Manufacturer Date:', data.notes.manufacturerDate],
    ['Expiry Date:', data.notes.expiryDate],
    ['Batch No:', data.notes.batchNo],
    ['Source / Country of Origin:', data.notes.sourceCountry],
    ['Quantity Delivered:', data.notes.quantityDelivered],
  ]
  const rightNotes = [
    ['Purchase Order No.:', data.notes.purchaseOrderNo],
    ['Challan / Invoice Note No:', data.notes.challanInvoiceNo],
    ['Delivery Date:', data.notes.deliveryDate],
    ['Material Submittal Ref:', data.notes.materialSubmittalRef],
    ['Specification Ref:', data.notes.specificationRef],
    ['Drawings Ref:', data.notes.drawingsRef],
  ]

  leftNotes.forEach((row, index) => {
    drawCell(doc, x, y, w / 2, 8, `${row[0]} ${row[1]}`, { size: 8 })
    drawCell(doc, x + w / 2, y, w / 2, 8, `${rightNotes[index][0]} ${rightNotes[index][1]}`, { size: 8 })
    y += 8
  })

  y += 12
  const rows = data.materialRows.length ? data.materialRows : [{ material: '', size: '', quantity: '', unit: '' }]
  autoTable(doc, {
    startY: y,
    margin: { left: x, right: x },
    tableWidth: w,
    theme: 'grid',
    body: rows.concat(Array.from({ length: Math.max(0, 6 - rows.length) }, () => ({}))).map((row) => [
      asText(row.material),
      asText(row.size),
      asText(row.quantity),
      asText(row.unit),
    ]),
    styles: { font: 'helvetica', fontSize: 8, cellPadding: 1.5, lineColor: [0, 0, 0], lineWidth: 0.25, minCellHeight: 8 },
    columnStyles: { 0: { cellWidth: 100 }, 1: { cellWidth: 30 }, 2: { cellWidth: 30 }, 3: { cellWidth: 20 } },
  })

  y = doc.lastAutoTable.finalY + 16
  drawCell(
    doc,
    x,
    y,
    w,
    14,
    'The Contractor hereby certifies that the materials delivered are in accordance with the drawings, specifications and local\nregulations and building standards',
    { size: 8, valign: 'middle' },
  )
  y += 14
  drawCell(doc, x, y, 68, 18, 'MIR Raised by:', { style: 'bold', size: 8, valign: 'top' })
  drawCell(doc, x + 68, y, 68, 18, data.mirRaisedByName || 'Name of the Contractors representative', { size: 8, valign: 'bottom' })
  drawCell(doc, x + 136, y, 58, 18, data.mirRaisedByDateSignature || 'Date & Signature', { font: 'times', style: 'italic', size: 8, valign: 'bottom' })
  y += 18
  drawCell(doc, x, y, 68, 18, 'Received by:', { style: 'bold', size: 8, valign: 'top' })
  drawCell(doc, x + 68, y, 68, 18, data.receivedByName || 'Name of the Client representative', { size: 8, valign: 'bottom' })
  drawCell(doc, x + 136, y, 58, 18, data.receivedByDateSignature || 'Date & Signature', { font: 'times', style: 'italic', size: 8, valign: 'bottom' })
  y += 18
  drawCell(doc, x, y, 136, 7, 'Inspection Engineers comments', { fill: green, style: 'bold', size: 8 })
  drawCell(doc, x + 136, y, 58, 7, 'Approvals', { fill: green, style: 'bold', size: 8 })
  y += 7
  drawCell(doc, x, y, 136, 42, data.inspectionEngineerComments, { size: 8, valign: 'top' })
  HIRANANDANI_APPROVAL_CODES.forEach((item, index) => {
    drawCell(doc, x + 136, y + index * 10.5, 58, 10.5, `${item.code} - ${item.label}`, { size: 8, style: data.approvalCode === item.code ? 'bold' : 'normal' })
  })

  doc.addPage()
  y = 12
  drawCell(doc, x, y, 136, 20, 'Checked by (Client Represenatative) :', { style: 'bold', size: 8, valign: 'top' })
  drawCell(doc, x + 136, y, 58, 20, data.checkedByDateSignature || 'Date & Signature', { size: 8, valign: 'bottom' })
  y += 20
  drawCell(
    doc,
    x,
    y,
    w,
    14,
    'Inspection / Approval of the works does not relieve the contactor of his obligation in completing the works in accordance\nwith contract documents, drawings and any other local regulations and standards',
    { size: 7.5 },
  )
  y += 14
  drawCell(doc, x, y, 68, 18, 'Issued by:', { style: 'bold', size: 8, valign: 'top' })
  drawCell(doc, x + 68, y, 68, 18, data.issuedByName || 'Name of the contractors representative', { size: 8, valign: 'bottom' })
  drawCell(doc, x + 136, y, 58, 18, data.issuedByDateSignature || 'Date & Signature', { size: 8, valign: 'bottom' })
  y += 18
  drawCell(doc, x, y, 68, 18, 'Received by:', { style: 'bold', size: 8, valign: 'top' })
  drawCell(doc, x + 68, y, 68, 18, data.receivedByName || 'Name of the Client representative', { size: 8, valign: 'bottom' })
  drawCell(doc, x + 136, y, 58, 18, data.receivedByDateSignature || 'Date & Signature', { size: 8, valign: 'bottom' })
  y += 18
  drawCell(doc, x, y, w, 7, 'Follow Up / close-Out report', { fill: green, style: 'bold', size: 8 })
  y += 7
  drawCell(doc, x, y, 136, 10, `Action Taken:\n${data.closeOut.actionTaken}`, { style: 'bold', size: 8, valign: 'top' })
  drawCell(doc, x + 136, y, 58, 10, `Checked by:\n${data.closeOut.checkedBy}`, { style: 'bold', size: 8, valign: 'top' })
  y += 10
  drawCell(doc, x, y, 68, 14, 'Completed', { style: data.closeOut.status === 'Completed' ? 'bold' : 'normal', size: 8, valign: 'top' })
  drawCell(doc, x + 68, y, 68, 14, 'Ongoing', { style: data.closeOut.status === 'Ongoing' ? 'bold' : 'normal', size: 8, valign: 'top' })
  drawCell(doc, x + 136, y, 58, 14, data.closeOut.dateSignature || 'Date & Signature', { size: 8, valign: 'bottom' })
  doc.save(fileName || `${safeName(data.mirNo, 'Hiranandani-MIR')}.pdf`)
}

export async function downloadMirPdf(record, options = {}) {
  const fileName = options.fileName || `${safeName(record?.mir_refrence_no || record?.mir_reference_no || record?.mir_no || 'MIR', 'MIR')}.pdf`
  const templateType = options.templateType || getMirTemplateType(record)
  if (templateType === 'hiranandani') {
    await drawHiranandaniPdf(record, fileName)
    return
  }
  drawLodhaPdf(record, fileName)
}
