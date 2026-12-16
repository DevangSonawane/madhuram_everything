import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import prAndSampleHeaderUrl from '../assets/prandsampleheader.png'

function asText(value, fallback = '-') {
  if (value == null) return fallback
  const text = String(value).trim()
  return text || fallback
}

function safeName(value, fallback = 'pr') {
  return (
    asText(value, fallback)
      .replace(/[^\w.-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80) || fallback
  )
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

function parseList(value) {
  if (Array.isArray(value)) return value
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value)
      return Array.isArray(parsed) ? parsed : []
    } catch {
      return []
    }
  }
  return []
}

function normalizePrItems(pr) {
  const source =
    pr?.items ||
    pr?.item_description ||
    pr?.pr_items ||
    pr?.line_items ||
    pr?.data?.items ||
    []

  return parseList(source).map((item, index) => ({
    srNo: String(index + 1),
    itemNo: item?.item_no || item?.boq_no || item?.boq_item_no || item?.item_code || '-',
    description: item?.material_description || item?.description || item?.item_name || '-',
    specification: item?.specification || item?.specifications || item?.spec || '-',
    brandName: item?.brand_name || item?.make || item?.brand || '-',
    unit: item?.unit || item?.uom || '-',
    qtyPerFlat: item?.quantity ?? item?.qty ?? '-',
    qty: item?.req_qty ?? item?.quantity ?? item?.issued_qty ?? 0,
  }))
}

function getFileName(pr) {
  const prNumber = pr?.pr_number || pr?.id || 'pr'
  return `Material-Request-${safeName(prNumber)}.pdf`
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

export async function downloadPrPdf(prInput, { fileName } = {}) {
  const pr = prInput?.pr || prInput?.data?.pr || prInput?.data || prInput || {}
  const items = normalizePrItems(pr)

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
    doc.text('MATERIAL REQUEST', frameX + frameW / 2, margin + 10, { align: 'center' })
    headerBottomY = margin + 14
  }

  frameY = headerBottomY
  frameH = pageHeight - frameY - margin

  const drawCell = (label, value, x, cellEndX, y) => {
    if (!label) return
    doc.setFont('times', 'bold')
    doc.setFontSize(10.5)
    doc.text(label, x, y)
    const labelW = doc.getTextWidth(label)
    doc.setFont('times', 'normal')
    const text = asText(value)
    const textX = x + labelW + 1
    const maxWidth = Math.max(28, cellEndX - (textX + 1))
    const wrapped = doc.splitTextToSize(text, maxWidth)
    doc.text(wrapped, textX, y)
  }

  const rows = [
    [
      { label: 'Project Name :-', value: pr?.project_name || pr?.project || pr?.project_id || '-' },
      { label: 'Date :-', value: formatDateDmy(pr?.date || pr?.created_at) },
    ],
    [
      { label: 'Work Order No.:-', value: pr?.workorder_no || pr?.work_order || pr?.wo_number || '-' },
      { label: 'Floor No.:-', value: pr?.floor_no || pr?.floor || '-' },
    ],
    [
      { label: 'Location :-', value: pr?.location || '-' },
      { label: 'Flat No.:-', value: pr?.flat_no || pr?.flat || '-' },
    ],
    [
      { label: 'Sample ID :-', value: pr?.sample_id || '-' },
      { label: '', value: '' },
    ],
    [
      { label: 'Urgency :-', value: pr?.urgency || '-' },
      { label: '', value: '' },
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
  const qtyColumnWidth = frameW - (14 + 20 + 45 + 32 + 25 + 14 + 14)

  doc.setLineWidth(0.5)
  doc.rect(frameX, frameY, frameW, frameH)
  doc.line(frameX, frameY + titleH, frameX + frameW, frameY + titleH)
  doc.setFont('times', 'bold')
  doc.setFontSize(14)
  doc.text('Material Request', frameX + frameW / 2, frameY + 7, { align: 'center' })
  doc.rect(frameX, headerY, frameW, headerH)
  doc.line(splitX, headerY, splitX, headerY + headerH)

  let runningY = headerY
  measuredRows.forEach((row, index) => {
    const baseline = runningY + 5.4
    drawCell(row.left.label, row.left.value, frameX + 2.5, splitX, baseline)
    if (row.right.label) {
      drawCell(row.right.label, row.right.value, splitX + 2.5, frameX + frameW, baseline)
    }
    runningY += row.height
    if (index < measuredRows.length - 1) {
      doc.line(frameX, runningY, frameX + frameW, runningY)
    }
  })

  autoTable(doc, {
    startY: tableStartY,
    margin: { left: frameX, right: frameX },
    tableWidth: frameW,
    theme: 'grid',
    head: [['Sr no', 'BOQ No.', 'Description', 'Specification', 'Brand Name', 'UOM', 'Qty / Flat', 'Qty']],
    body: items.length
      ? items.map((item) => [item.srNo, item.itemNo, item.description, item.specification, item.brandName, item.unit, String(item.qtyPerFlat || '-'), String(item.qty || 0)])
      : [['', '', '', '', '', '', '', '']],
    styles: {
      font: 'times',
      fontSize: 9.5,
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      cellPadding: 1.5,
      valign: 'middle',
      textColor: [0, 0, 0],
    },
    headStyles: {
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      fontStyle: 'bold',
      halign: 'left',
    },
    bodyStyles: {
      halign: 'left',
    },
    columnStyles: {
      0: { cellWidth: 14, halign: 'center' },
      1: { cellWidth: 20, halign: 'center' },
      2: { cellWidth: 45 },
      3: { cellWidth: 32 },
      4: { cellWidth: 25 },
      5: { cellWidth: 14, halign: 'center' },
      6: { cellWidth: 14, halign: 'center' },
      7: { cellWidth: qtyColumnWidth, halign: 'center' },
    },
  })

  doc.save(fileName || getFileName(pr))
}
