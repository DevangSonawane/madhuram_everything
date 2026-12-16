import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import prAndSampleHeaderUrl from '../assets/prandsampleheader.png'

function asText(value, fallback = '-') {
  if (value == null) return fallback
  const text = String(value).trim()
  return text || fallback
}

function safeName(value, fallback = 'Installation') {
  return (
    asText(value, fallback)
      .replace(/[^\w.-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80) || fallback
  )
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
  const response = await fetch(url, { cache: 'force-cache' })
  if (!response.ok) throw new Error(`Failed to fetch image (${response.status})`)
  const blob = await response.blob()
  if (!blob || blob.size === 0) throw new Error('Empty image')
  return blobToDataUrl(blob)
}

function loadHtmlImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Image load failed'))
    img.src = src
  })
}

function formatDateDmy(value) {
  if (!value) return '-'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return asText(value)
  const dd = String(parsed.getDate()).padStart(2, '0')
  const mm = String(parsed.getMonth() + 1).padStart(2, '0')
  const yyyy = String(parsed.getFullYear())
  return `${dd}.${mm}.${yyyy}`
}

function formatDateTime(value) {
  if (!value) return '-'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return asText(value)
  return parsed.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
}

function parseMaybeJson(value, fallback) {
  if (Array.isArray(value)) return value
  if (value && typeof value === 'object') return value
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return fallback
    try {
      return JSON.parse(trimmed)
    } catch {
      return fallback
    }
  }
  return fallback
}

function normalizeMultiplier(installation) {
  const flatCount = installation?.flats ?? installation?.flat_count ?? installation?.location?.flat_no ?? installation?.location?.flats ?? ''
  const floorCount = installation?.location?.floor ?? installation?.floors ?? installation?.floor ?? ''
  const flatNum = Number(String(flatCount).replace(/,/g, '').trim())
  const floorNum = Number(String(floorCount).replace(/,/g, '').trim())
  if (Number.isFinite(flatNum) && Number.isFinite(floorNum) && flatNum > 0 && floorNum > 0) {
    return `${flatNum} x ${floorNum} = ${flatNum * floorNum}`
  }
  if (flatCount || floorCount) {
    return [flatCount, floorCount].filter(Boolean).join(' x ')
  }
  return '-'
}

function normalizeFlats(flats) {
  if (Array.isArray(flats)) {
    const parts = flats.map((value) => asText(value, '')).filter(Boolean)
    return parts.length > 0 ? parts.join(', ') : '-'
  }
  if (flats && typeof flats === 'object') {
    return normalizeFlats(flats.flats ?? flats.flat_no ?? flats.flatNo ?? flats.location ?? '')
  }
  return asText(flats, '-')
}

function getFieldValue(row, key) {
  const fields = parseMaybeJson(row?.add_fields, [])
  if (!Array.isArray(fields)) return ''
  const normalizeKey = (value) => String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '')
  const targetKey = normalizeKey(key)
  const found = fields.find((field) => normalizeKey(field?.key) === targetKey)
  return found?.value ?? ''
}

function getEffectiveInstallationQty(row) {
  const candidates = [
    row?.issued_qty,
    row?.issuedQty,
    getFieldValue(row, 'issued_qty'),
    row?.total_qty,
    row?.totalQty,
    getFieldValue(row, 'total_qty'),
    row?.selected_qty,
    row?.selectedQty,
    getFieldValue(row, 'selected_qty'),
    row?.quantity,
    row?.qty,
    getFieldValue(row, 'quantity'),
  ]

  for (const candidate of candidates) {
    const num = Number(String(candidate ?? '').replace(/,/g, '').trim())
    if (Number.isFinite(num) && num > 0) return String(num)
  }

  return ''
}

function normalizeInstallationItems(installation) {
  const raw = parseMaybeJson(installation?.item_description ?? installation?.items ?? installation?.item_descriptions, [])
  const list = Array.isArray(raw) ? raw : []

  return list.map((row, index) => ({
    sr_no: String(index + 1),
    item_no: row?.item_no || row?.itemNo || '',
    item_code: row?.boq_item_code || row?.boqItemCode || row?.item_code || row?.itemCode || row?.code || '',
    description: row?.description || row?.material_description || row?.item_name || row?.name || '',
    specification:
      row?.specification ??
      row?.specifications ??
      row?.spec ??
      getFieldValue(row, 'specification') ??
      getFieldValue(row, 'spec') ??
      '',
    brand_name: row?.brand_name ?? row?.brandName ?? '',
    unit: row?.unit ?? row?.uom ?? row?.UOM ?? '',
    qty_per_flat: row?.quantity ?? row?.qty ?? getFieldValue(row, 'quantity') ?? '',
    quantity: getEffectiveInstallationQty(row) || row?.quantity || row?.qty || row?.req_qty || '',
  }))
}

function normalizeAdditionalFields(installation) {
  const raw = parseMaybeJson(installation?.add_fields, [])
  if (!Array.isArray(raw)) return []
  return raw
    .map((field) => ({
      key: asText(field?.key, ''),
      value: asText(field?.value, ''),
    }))
    .filter((field) => field.key || field.value)
}

function getInstallationFileNameSeed(installation) {
  const firstItem = normalizeInstallationItems(installation).find((item) =>
    String(item?.description || item?.item_code || item?.item_no || '').trim()
  )

  return firstItem?.description || firstItem?.item_code || firstItem?.item_no || installation?.work_done || installation?.building_name || installation?.site_name || 'installation'
}

function getInstallationPdfFileName(installation) {
  const installationId = installation?.installation_id || installation?.id || 'installation'
  const nameSeed = getInstallationFileNameSeed(installation)
  return `Installation-${installationId}-${safeName(nameSeed)}.pdf`
}

export async function downloadInstallationPdf(installationInput, { fileName } = {}) {
  const installation = installationInput?.installation || installationInput?.data || installationInput || {}

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  const pageWidth = doc.internal.pageSize.getWidth()
  const pageHeight = doc.internal.pageSize.getHeight()
  const margin = 8
  const frameX = margin
  let frameY = margin
  const frameW = pageWidth - margin * 2
  let frameH = pageHeight - margin * 2
  const titleH = 10
  const headerRowH = 8
  const splitW = 130
  const splitX = frameX + splitW

  let headerBottomY = margin
  try {
    const headerDataUrl = await loadImageDataUrl(prAndSampleHeaderUrl)
    const headerImg = await loadHtmlImage(headerDataUrl)
    const imgW = frameW
    const imgH = (headerImg.naturalHeight / headerImg.naturalWidth) * imgW
    doc.addImage(headerDataUrl, 'PNG', frameX, margin, imgW, imgH, undefined, 'FAST')
    headerBottomY = margin + imgH + 2
  } catch {
    doc.setFont('times', 'bold')
    doc.setFontSize(12)
    doc.text('INSTALLATION', frameX + frameW / 2, margin + 10, { align: 'center' })
    headerBottomY = margin + 14
  }

  frameY = headerBottomY
  frameH = pageHeight - frameY - margin

  // Only the first page has the logo header, so later pages frame from the top margin.
  const renderFrame = () => {
    const isFirstPage = doc.internal.getCurrentPageInfo().pageNumber === 1
    const top = isFirstPage ? frameY : margin
    doc.setLineWidth(0.5)
    doc.rect(frameX, top, frameW, isFirstPage ? frameH : pageHeight - top - margin)
  }

  const drawCell = (label, value, x, cellEndX, y) => {
    if (!label) return 1
    doc.setFont('times', 'bold')
    doc.setFontSize(10.5)
    doc.text(label, x, y)
    const labelW = doc.getTextWidth(label)
    doc.setFont('times', 'normal')
    const text = asText(value)
    const textX = x + labelW + 1
    const maxWidth = Math.max(30, cellEndX - (textX + 1))
    const wrapped = doc.splitTextToSize(text, maxWidth)
    doc.text(wrapped, textX, y)
    return Array.isArray(wrapped) ? wrapped.length : 1
  }

  const rows = [
    [
      { label: 'Installation ID :-', value: installation?.installation_id || installation?.id || '-' },
      { label: 'Date :-', value: formatDateDmy(installation?.created_at || installation?.updated_at || installation?.date) },
    ],
    [
      { label: 'Project :-', value: installation?.project_id || '-' },
      { label: 'Updated :-', value: formatDateTime(installation?.updated_at) },
    ],
    [
      { label: 'Building :-', value: installation?.building_name || '-' },
      { label: 'Site :-', value: installation?.site_name || '-' },
    ],
    [
      { label: 'Flat/Zone :-', value: normalizeFlats(installation?.flats || installation?.location?.flats || installation?.location?.flat_no) },
      { label: 'Floor/Shaft :-', value: asText(installation?.location?.floor ?? installation?.floors ?? installation?.floor ?? '-') },
    ],
    [
      { label: 'Work Done :-', value: installation?.work_done || '-' },
      { label: 'Total :-', value: normalizeMultiplier(installation) },
    ],
  ]

  const measuredRows = rows.map(([left, right]) => {
    doc.setFont('times', 'bold')
    doc.setFontSize(10.5)
    const leftLabelW = doc.getTextWidth(left.label)
    const rightLabelW = doc.getTextWidth(right.label || '')
    doc.setFont('times', 'normal')
    const leftMaxWidth = Math.max(30, splitX - ((frameX + 2.5) + leftLabelW + 3))
    const rightMaxWidth = Math.max(30, (frameX + frameW - 2.5) - ((splitX + 2.5) + rightLabelW + 3))
    const leftLines = doc.splitTextToSize(asText(left.value), leftMaxWidth)
    const rightLines = right.label ? doc.splitTextToSize(asText(right.value), rightMaxWidth) : []
    const leftCount = Array.isArray(leftLines) ? leftLines.length : 1
    const rightCount = Array.isArray(rightLines) ? rightLines.length : 1
    const height = Math.max(headerRowH, leftCount * 4.2 + 4, right.label ? rightCount * 4.2 + 4 : headerRowH)
    return { left, right, height }
  })

  const headerH = measuredRows.reduce((sum, row) => sum + row.height, 0)
  const headerY = frameY + titleH
  const tableStartY = frameY + titleH + headerH
  const items = normalizeInstallationItems(installation)
  const additionalFields = normalizeAdditionalFields(installation)
  const installationQtyColumnWidth = frameW - (10 + 20 + 20 + 52 + 20 + 14 + 12 + 16)

  renderFrame()
  doc.setLineWidth(0.5)
  doc.line(frameX, frameY + titleH, frameX + frameW, frameY + titleH)
  doc.setFont('times', 'bold')
  doc.setFontSize(14)
  doc.text('Installation', frameX + frameW / 2, frameY + 7, { align: 'center' })
  doc.rect(frameX, headerY, frameW, headerH)
  doc.line(splitX, headerY, splitX, headerY + headerH)

  let runningY = headerY
  measuredRows.forEach((row, index) => {
    const baseline = runningY + 5.4
    drawCell(row.left.label, row.left.value, frameX + 2.5, splitX, baseline)
    drawCell(row.right.label, row.right.value, splitX + 2.5, frameX + frameW, baseline)
    runningY += row.height
    if (index < measuredRows.length - 1) {
      doc.line(frameX, runningY, frameX + frameW, runningY)
    }
  })

  autoTable(doc, {
    startY: tableStartY,
    margin: { top: margin, left: frameX, right: frameX },
    tableWidth: frameW,
    theme: 'grid',
    head: [['Sr No', 'BOQ Item No', 'HSN Code', 'Description', 'Specification', 'Brand', 'UOM', 'Qty / Flat', 'Quantity']],
    body: items.map((item) => [
      asText(item.sr_no, ''),
      asText(item.item_no, '-'),
      asText(item.item_code, '-'),
      asText(item.description, '-'),
      asText(item.specification, '-'),
      asText(item.brand_name, '-'),
      asText(item.unit, '-'),
      asText(item.qty_per_flat, '-'),
      asText(item.quantity, '-'),
    ]),
    styles: {
      font: 'times',
      fontSize: 7.8,
      cellPadding: 1.0,
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      textColor: [0, 0, 0],
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: {
      fontStyle: 'bold',
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      fontSize: 7.8,
    },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 20, halign: 'center' },
      2: { cellWidth: 20, halign: 'center' },
      3: { cellWidth: 52 },
      4: { cellWidth: 20 },
      5: { cellWidth: 14, halign: 'center' },
      6: { cellWidth: 12, halign: 'center' },
      7: { cellWidth: 16, halign: 'center' },
      8: { cellWidth: installationQtyColumnWidth, halign: 'center' },
    },
    didDrawPage: renderFrame,
  })

  if (additionalFields.length > 0) {
    let nextY = (doc.lastAutoTable?.finalY || tableStartY) + 6
    doc.setFont('times', 'bold')
    doc.setFontSize(11)
    doc.text('Additional Fields', frameX + 1, nextY)
    nextY += 2

    autoTable(doc, {
      startY: nextY,
      margin: { top: margin, left: frameX, right: frameX },
      tableWidth: frameW,
      theme: 'grid',
      head: [['Key', 'Value']],
      body: additionalFields.map((field) => [field.key, field.value]),
      styles: {
        font: 'times',
        fontSize: 9.5,
        cellPadding: 1.5,
        lineColor: [0, 0, 0],
        lineWidth: 0.2,
        textColor: [0, 0, 0],
        valign: 'middle',
      },
      headStyles: {
        fontStyle: 'bold',
        fillColor: [255, 255, 255],
        textColor: [0, 0, 0],
        lineColor: [0, 0, 0],
        lineWidth: 0.2,
      },
      columnStyles: {
        0: { cellWidth: 45 },
        1: { cellWidth: frameW - 45 },
      },
      didDrawPage: renderFrame,
    })
  }

  doc.save(fileName || getInstallationPdfFileName(installation))
}
