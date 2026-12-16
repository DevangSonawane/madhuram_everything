import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import poHeaderUrl from '../assets/po-header.png'

function asText(value, fallback = '-') {
  const raw = value == null ? '' : String(value)
  const cleaned = raw.trim()
  return cleaned || fallback
}

function toAmount(value) {
  if (value == null || value === '') return ''
  const num = Number(String(value).replace(/,/g, '').trim())
  if (Number.isNaN(num)) return String(value)
  return num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function normalizeLines(value) {
  if (!value) return []
  if (Array.isArray(value)) return value.map((entry) => String(entry || '').trim()).filter(Boolean)
  return String(value)
    .split(/\n+/)
    .map((entry) => entry.trim())
    .filter(Boolean)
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
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  const dd = String(date.getDate()).padStart(2, '0')
  const mm = String(date.getMonth() + 1).padStart(2, '0')
  const yyyy = String(date.getFullYear())
  return `${dd}.${mm}.${yyyy}`
}

function formatDateWithSeparator(value, separator) {
  const formatted = formatDateDmy(value)
  return formatted === '-' ? formatted : formatted.replace(/\./g, separator)
}

function normalizeNumber(value, fallback = 0) {
  const parsed = Number(String(value ?? '').replace(/,/g, '').trim())
  return Number.isFinite(parsed) ? parsed : fallback
}

function formatPercent(value) {
  const parsed = normalizeNumber(value, NaN)
  if (Number.isNaN(parsed) || parsed === 0) return '-'
  return `${Number(parsed.toFixed(2))}%`
}

function hasMeaningfulValue(value) {
  if (value == null) return false
  if (typeof value === 'string') return value.trim() !== ''
  return true
}

function resolveBoqItemCode(item = {}) {
  return asText(
    item?.item_no ??
      item?.itemNo ??
      item?.boq_item_no ??
      item?.boqItemNo ??
      item?.boq_item_code ??
      item?.boqItemCode ??
      item?.item_code ??
      item?.itemCode ??
      item?.code ??
      '',
    '-'
  )
}

function safeName(value, fallback = 'PO') {
  return (
    asText(value, fallback)
      .replace(/[^\w.-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 80) || fallback
  )
}

function normalizePurchaseOrder(input) {
  const raw = input?.purchase_order || input?.po || input?.data?.purchase_order || input?.data || input || {}
  const vendorRaw = raw?.vendor || raw?.vendor_details || {}
  const itemsRaw = Array.isArray(raw?.items)
    ? raw.items
    : Array.isArray(raw?.po_items)
      ? raw.po_items
      : Array.isArray(raw?.line_items)
        ? raw.line_items
        : []

  const vendorName =
    vendorRaw?.vendor_name ||
    vendorRaw?.name ||
    raw?.vendor_name ||
    raw?.approved_vendor_name ||
    raw?.vendor_company_name ||
    '-'

  const vendorAddress =
    vendorRaw?.location ||
    vendorRaw?.address ||
    raw?.vendor_location ||
    raw?.location ||
    raw?.site_address ||
    raw?.address ||
    '-'

  const vendorSite =
    vendorRaw?.site ||
    raw?.project_name ||
    raw?.site ||
    raw?.companyName ||
    '-'

  const primaryContactName =
    raw?.primary_contact_name ||
    raw?.contact_person ||
    vendorRaw?.primary_contact_name ||
    vendorRaw?.contact_person ||
    vendorRaw?.vendor_name ||
    ''
  const primaryContactPhone =
    raw?.primary_contact_number ||
    raw?.primary_contact_phone ||
    vendorRaw?.mobile_number ||
    vendorRaw?.phone ||
    vendorRaw?.contact_number ||
    ''
  const secondaryContactName =
    raw?.secondary_contact_name ||
    vendorRaw?.secondary_contact_name ||
    vendorRaw?.vendor_email ||
    vendorRaw?.email ||
    ''
  const secondaryContactPhone =
    raw?.secondary_contact_number ||
    raw?.secondary_contact_phone ||
    vendorRaw?.secondary_contact_number ||
    vendorRaw?.secondary_phone ||
    ''

  const items = itemsRaw.map((item, index) => {
    const qty = item?.quantity ?? item?.qty ?? item?.req_qty ?? item?.issued_qty ?? ''
    const rate = item?.Rate ?? item?.rate ?? item?.unit_price ?? item?.price ?? item?.po_rate ?? item?.item_rate ?? ''
    const amount = item?.Amount ?? item?.amount ?? item?.total_amount ?? item?.line_total ?? item?.value ?? ''
    const qtyValue = normalizeNumber(qty, NaN)
    const rateValue = normalizeNumber(rate, NaN)
    const amountValue = normalizeNumber(amount, 0)
    const baseAmount = Number.isFinite(qtyValue) && Number.isFinite(rateValue) ? qtyValue * rateValue : amountValue
    const discountPercent = item?.discount ?? item?.discount_percentage ?? item?.discountPercent ?? ''
    const discountPercentValue = normalizeNumber(discountPercent, 0)
    const rawDiscountAmount = item?.discount_amount ?? item?.discountAmount
    const discountAmount =
      hasMeaningfulValue(rawDiscountAmount) && normalizeNumber(rawDiscountAmount, 0) > 0
        ? normalizeNumber(rawDiscountAmount, 0)
        : (baseAmount * discountPercentValue) / 100
    const taxableAmount = Math.max(0, baseAmount - normalizeNumber(discountAmount, 0))
    const sgstPercent = item?.sgst ?? item?.sgst_percentage ?? item?.sgstPercent ?? ''
    const cgstPercent = item?.cgst ?? item?.cgst_percentage ?? item?.cgstPercent ?? ''
    const gstPercent = item?.gst ?? item?.gst_percentage ?? item?.gstPercent ?? item?.tax_percentage ?? ''
    const sgstPercentValue = normalizeNumber(sgstPercent, 0)
    const cgstPercentValue = normalizeNumber(cgstPercent, 0)
    const combinedGstPercentValue = normalizeNumber(gstPercent, 0)
    const effectiveGstPercent = sgstPercentValue + cgstPercentValue || combinedGstPercentValue
    const rawSgstAmount = item?.sgst_amount ?? item?.sgstAmount
    const rawCgstAmount = item?.cgst_amount ?? item?.cgstAmount
    const rawGstAmount = item?.gst_amount ?? item?.gstAmount
    const sgstAmount =
      hasMeaningfulValue(rawSgstAmount) && normalizeNumber(rawSgstAmount, 0) > 0
        ? normalizeNumber(rawSgstAmount, 0)
        : sgstPercentValue > 0
          ? (taxableAmount * sgstPercentValue) / 100
          : 0
    const cgstAmount =
      hasMeaningfulValue(rawCgstAmount) && normalizeNumber(rawCgstAmount, 0) > 0
        ? normalizeNumber(rawCgstAmount, 0)
        : cgstPercentValue > 0
          ? (taxableAmount * cgstPercentValue) / 100
          : 0
    const combinedGstAmount =
      hasMeaningfulValue(rawGstAmount) && normalizeNumber(rawGstAmount, 0) > 0
        ? normalizeNumber(rawGstAmount, 0)
        : combinedGstPercentValue > 0
          ? (taxableAmount * combinedGstPercentValue) / 100
          : 0
    const effectiveGstAmount = sgstAmount + cgstAmount || combinedGstAmount
    const effectiveSgstAmount = sgstAmount || (combinedGstAmount > 0 ? combinedGstAmount / 2 : 0)
    const effectiveCgstAmount = cgstAmount || (combinedGstAmount > 0 ? combinedGstAmount / 2 : 0)

    return {
      srNo: item?.sr_no ?? item?.srNo ?? index + 1,
      item_no:
        item?.item_no ??
        item?.itemNo ??
        item?.boq_item_no ??
        item?.boqItemNo ??
        item?.item_code ??
        item?.itemCode ??
        item?.code ??
        '',
      description: item?.description || item?.material_description || item?.item_name || '-',
      hsnCode: item?.item_code || item?.itemCode || item?.hsn_code || item?.hsn || '',
      qty,
      uom: item?.unit || item?.uom || item?.UOM || '',
      rate,
      baseAmount,
      discountPercent,
      discountAmount,
      sgstPercent: sgstPercentValue,
      cgstPercent: cgstPercentValue,
      gstPercent: effectiveGstPercent,
      sgstAmount: effectiveSgstAmount,
      cgstAmount: effectiveCgstAmount,
      gstAmount: effectiveGstAmount,
      finalAmount: taxableAmount + effectiveGstAmount,
      remarks: item?.remarks || item?.remark || '',
    }
  })

  const computedSubtotalAmount = items.reduce((sum, item) => sum + normalizeNumber(item?.baseAmount, 0), 0)
  const computedDiscountAmount = items.reduce((sum, item) => sum + normalizeNumber(item?.discountAmount, 0), 0)
  const computedCgstAmount = items.reduce((sum, item) => sum + normalizeNumber(item?.cgstAmount, 0), 0)
  const computedSgstAmount = items.reduce((sum, item) => sum + normalizeNumber(item?.sgstAmount, 0), 0)
  const computedTotalAmount = items.reduce((sum, item) => sum + normalizeNumber(item?.finalAmount, 0), 0)
  const computedCgstPercent =
    items.find((item) => normalizeNumber(item?.cgstPercent, 0) > 0)?.cgstPercent ??
    (items.find((item) => normalizeNumber(item?.gstPercent, 0) > 0)?.gstPercent
      ? normalizeNumber(items.find((item) => normalizeNumber(item?.gstPercent, 0) > 0)?.gstPercent, 0) / 2
      : 0)
  const computedSgstPercent =
    items.find((item) => normalizeNumber(item?.sgstPercent, 0) > 0)?.sgstPercent ??
    (items.find((item) => normalizeNumber(item?.gstPercent, 0) > 0)?.gstPercent
      ? normalizeNumber(items.find((item) => normalizeNumber(item?.gstPercent, 0) > 0)?.gstPercent, 0) / 2
      : 0)
  const subtotalAmount =
    raw?.subtotal_amount != null || raw?.subtotal != null
      ? normalizeNumber(raw?.subtotal_amount ?? raw?.subtotal, computedSubtotalAmount)
      : computedSubtotalAmount
  const discountPercent = raw?.discount_percent ?? raw?.discount?.percent ?? ''
  const discountAmount =
    hasMeaningfulValue(raw?.discount_amount ?? raw?.discount?.amount) && normalizeNumber(raw?.discount_amount ?? raw?.discount?.amount, 0) > 0
      ? raw?.discount_amount ?? raw?.discount?.amount
      : computedDiscountAmount
  const afterDiscountAmount = subtotalAmount - normalizeNumber(discountAmount, computedDiscountAmount)
  const totalAmount =
    hasMeaningfulValue(raw?.total_amount ?? raw?.grand_total ?? raw?.amount) && normalizeNumber(raw?.total_amount ?? raw?.grand_total ?? raw?.amount, 0) > 0
      ? raw?.total_amount ?? raw?.grand_total ?? raw?.amount
      : computedTotalAmount

  return {
    orderNo:
      raw?.po_no ||
      raw?.po_number ||
      raw?.purchase_order_no ||
      raw?.order_no ||
      raw?.number ||
      raw?.po ||
      raw?.id ||
      'PO',
    poDate: raw?.date || raw?.po_date || raw?.created_at || raw?.updated_at || '',
    indentNo: raw?.indent_no || raw?.pr_no || raw?.pr_number || raw?.purchase_request_no || '',
    indentDate: raw?.indent_date || raw?.pr_date || raw?.date || raw?.created_at || '',
    vendorName,
    companyName: raw?.project_name || raw?.company_name || vendorName,
    site: raw?.project_name || raw?.site || vendorSite,
    siteAddress: raw?.site_address || raw?.location || vendorAddress,
    vendor: {
      name: vendorName,
      site: vendorSite,
      siteAddress: vendorAddress,
      address: vendorAddress,
      contacts: {
        primary: {
          name: primaryContactName,
          phone: primaryContactPhone,
        },
        secondary: {
          name: secondaryContactName,
          phone: secondaryContactPhone,
        },
      },
    },
    items,
    subtotalAmount,
    discount: {
      percent: discountPercent,
      amount: discountAmount,
    },
    afterDiscountAmount:
      hasMeaningfulValue(raw?.after_discount_amount) && normalizeNumber(raw?.after_discount_amount, 0) > 0
        ? raw?.after_discount_amount
        : afterDiscountAmount,
    taxes: {
      cgst: {
        percent:
          hasMeaningfulValue(raw?.cgst_percent ?? raw?.taxes?.cgst?.percent) && normalizeNumber(raw?.cgst_percent ?? raw?.taxes?.cgst?.percent, 0) > 0
            ? raw?.cgst_percent ?? raw?.taxes?.cgst?.percent
            : computedCgstPercent,
        amount:
          hasMeaningfulValue(raw?.cgst_amount ?? raw?.taxes?.cgst?.amount) && normalizeNumber(raw?.cgst_amount ?? raw?.taxes?.cgst?.amount, 0) > 0
            ? raw?.cgst_amount ?? raw?.taxes?.cgst?.amount
            : computedCgstAmount,
      },
      sgst: {
        percent:
          hasMeaningfulValue(raw?.sgst_percent ?? raw?.taxes?.sgst?.percent) && normalizeNumber(raw?.sgst_percent ?? raw?.taxes?.sgst?.percent, 0) > 0
            ? raw?.sgst_percent ?? raw?.taxes?.sgst?.percent
            : computedSgstPercent,
        amount:
          hasMeaningfulValue(raw?.sgst_amount ?? raw?.taxes?.sgst?.amount) && normalizeNumber(raw?.sgst_amount ?? raw?.taxes?.sgst?.amount, 0) > 0
            ? raw?.sgst_amount ?? raw?.taxes?.sgst?.amount
            : computedSgstAmount,
      },
    },
    delivery: raw?.delivery || '',
    payment: raw?.payment || '',
    totalAmount,
    notes: normalizeLines(raw?.notes || raw?.remarks),
    termsAndConditions: normalizeLines(raw?.terms_and_conditions || raw?.termsAndConditions || raw?.terms),
  }
}

export async function downloadPurchaseOrderPdf(poInput, { fileName } = {}) {
  if (!poInput) return

  const po = normalizePurchaseOrder(poInput)
  const vendor = po.vendor || {}
  const contacts = vendor.contacts || {}
  const primary = contacts.primary || {}
  const secondary = contacts.secondary || {}
  const items = Array.isArray(po.items) ? po.items : []
  const notes = normalizeLines(po.notes)

  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' })
  doc.setTextColor(0)
  doc.setDrawColor(0)

  const pageW = doc.internal.pageSize.getWidth()
  const pageH = doc.internal.pageSize.getHeight()
  const margin = 8
  const x = margin
  const y = margin
  const w = pageW - margin * 2
  const h = pageH - margin * 2

  const wrapText = (text, width) => {
    const raw = String(text ?? '').trim()
    if (!raw) return []
    return doc.splitTextToSize(raw, Math.max(12, width)).map((line) => String(line))
  }

  const wrapLimitedText = (text, width, maxLines = 2) => {
    const wrapped = wrapText(text, width)
    if (wrapped.length <= maxLines) return wrapped
    const clipped = wrapped.slice(0, maxLines)
    clipped[maxLines - 1] = `${clipped[maxLines - 1].replace(/\s+$/, '')}...`
    return clipped
  }

  const drawHeaderField = ({ label, value, bx, by, blockW, valueFontSize = 8.8, boldValue = false, valueOffset = 16 }) => {
    doc.setFont('times', 'bold')
    doc.setFontSize(8.6)
    doc.text(label, bx, by)
    const labelW = doc.getTextWidth(label)
    const valueX = bx + Math.max(valueOffset, labelW + 2)
    doc.setLineWidth(0.25)
    doc.line(valueX, by + 1.1, bx + blockW, by + 1.1)
    doc.setFont('times', boldValue ? 'bold' : 'normal')
    doc.setFontSize(valueFontSize)
    doc.text(asText(value, '-'), valueX + 0.2, by)
  }

  const drawMultiLineHeaderField = ({ label, value, bx, by, blockW, maxLines = 2, valueFontSize = 8.8, valueSpacing = 4.2, valueOffset = 16 }) => {
    const rawLines = String(value ?? '')
      .split(/\n+/)
      .map((line) => line.trim())
      .filter(Boolean)
    const wrappedLines = rawLines.length ? rawLines.flatMap((line) => wrapText(line, Math.max(14, blockW - 16))) : []
    const normalizedLines = wrappedLines.length ? wrappedLines.slice(0, maxLines) : ['-']

    doc.setFont('times', 'bold')
    doc.setFontSize(8.6)
    doc.text(label, bx, by)
    const labelW = doc.getTextWidth(label)
    const valueX = bx + Math.max(valueOffset, labelW + 2)
    doc.setFont('times', 'normal')
    doc.setFontSize(valueFontSize)

    normalizedLines.forEach((line, index) => {
      const lineY = by + index * valueSpacing
      doc.setLineWidth(0.25)
      doc.line(valueX, lineY + 1.1, bx + blockW, lineY + 1.1)
      doc.text(String(line || '-'), valueX + 0.2, lineY)
    })

    return by + Math.max(4.8, normalizedLines.length * valueSpacing)
  }

  const drawUnderlinedRow = ({ label, value, bx, by, width, valueOffset = 18 }) => {
    doc.setFont('times', 'bold')
    doc.setFontSize(7.8)
    doc.text(label, bx, by)
    doc.setFont('times', 'normal')
    const valueX = bx + valueOffset
    const underlineY = by + 1.1
    const underlineEndX = Math.min(bx + width, valueX + 34)
    doc.setLineWidth(0.22)
    doc.line(valueX, underlineY, underlineEndX, underlineY)
    doc.text(asText(value, '-'), valueX + 0.2, by)
  }

  const primaryContactValue = [asText(primary.name, ''), asText(primary.phone, '')].filter(Boolean).join(' - ') || '-'
  const secondaryContactValue = [asText(secondary.name, ''), asText(secondary.phone, '')].filter(Boolean).join(' - ') || '-'
  const indentDate = `${asText(po.indentNo, '-')}, Dated - ${formatDateWithSeparator(po.indentDate || po.poDate, '/')}`
  const toValue = asText(vendor.name || po.vendorName || po.companyName, '-')
  const addressValue = asText(vendor.siteAddress || vendor.address || po.siteAddress || po.site_address || po.companySubtitle || po.address, '-')

  let metaTopY = y + 40
  try {
    const headerDataUrl = await loadImageDataUrl(poHeaderUrl)
    const headerImg = await loadHtmlImage(headerDataUrl)
    const imgW = w
    const imgH = (headerImg.naturalHeight / headerImg.naturalWidth) * imgW
    doc.addImage(headerDataUrl, 'PNG', x, y, imgW, imgH, undefined, 'FAST')
    metaTopY = y + imgH + 2
  } catch {
    doc.setFont('times', 'bold')
    doc.setFontSize(12)
    doc.text('PURCHASE ORDER', x + w / 2, y + 10, { align: 'center' })
    metaTopY = y + 14
  }

  const leftBlockW = w * 0.64
  const rightBlockX = x + leftBlockW + 8
  const rightBlockW = w - leftBlockW - 8

  drawHeaderField({ label: 'Indent No.', value: indentDate, bx: x + 2, by: metaTopY, blockW: leftBlockW - 4, boldValue: true })
  drawHeaderField({ label: 'Order No :', value: po.orderNo, bx: rightBlockX, by: metaTopY, blockW: rightBlockW - 2, boldValue: true })

  const row2Y = metaTopY + 8.6
  drawHeaderField({ label: 'To :', value: toValue, bx: x + 2, by: row2Y, blockW: leftBlockW - 4, boldValue: true })
  drawHeaderField({ label: 'P.O. Date :', value: formatDateWithSeparator(po.poDate, '-'), bx: rightBlockX, by: row2Y, blockW: rightBlockW - 2, boldValue: true })

  const row3Y = row2Y + 8.6
  drawHeaderField({ label: 'Site :', value: asText(vendor.site || po.companyName || po.site, '-'), bx: x + 2, by: row3Y, blockW: leftBlockW - 4, boldValue: true })
  drawHeaderField({ label: 'Primary Contact :', value: primaryContactValue, bx: rightBlockX, by: row3Y, blockW: rightBlockW - 2, boldValue: true, valueFontSize: 8.2 })

  const row4Y = row3Y + 8.6
  drawMultiLineHeaderField({ label: 'Address :', value: addressValue, bx: x + 2, by: row4Y, blockW: leftBlockW - 4, maxLines: 2 })
  drawHeaderField({ label: 'Secondary Contact :', value: secondaryContactValue, bx: rightBlockX, by: row4Y, blockW: rightBlockW - 2, boldValue: true, valueFontSize: 8.2 })

  const tableStartY = row4Y + 14
  const rows = items.map((item, index) => [
    String(item.srNo || item.srno || index + 1),
    resolveBoqItemCode(item),
    asText(item.description || '', ''),
    asText(item.hsnCode || item.hsn || '', ''),
    asText(item.qty || item.quantity || '', ''),
    asText(item.uom || item.UOM || '', ''),
    toAmount(item.rate || item.Rate || ''),
    formatPercent(item.discountPercent),
    formatPercent(item.gstPercent),
    toAmount(item.finalAmount),
  ])

  autoTable(doc, {
    startY: tableStartY,
    margin: { left: x, right: x },
    tableWidth: w,
    theme: 'grid',
    head: [['Sr. No.', 'Item No.', 'Item Description', 'HSN Code', 'Qty', 'UOM', 'Rate', 'Discount %', 'GST %', 'Final Amount']],
    body: rows,
    styles: {
      font: 'times',
      fontSize: 7.6,
      cellPadding: { top: 0.8, right: 0.8, bottom: 0.8, left: 0.8 },
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      textColor: [0, 0, 0],
      valign: 'top',
      overflow: 'linebreak',
      minCellHeight: 4.8,
    },
    headStyles: {
      fontStyle: 'bold',
      fillColor: [255, 255, 255],
      textColor: [0, 0, 0],
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
    },
    columnStyles: {
      0: { cellWidth: 12, halign: 'center' },
      1: { cellWidth: 18 },
      2: { cellWidth: 58 },
      3: { cellWidth: 16 },
      4: { cellWidth: 10, halign: 'center' },
      5: { cellWidth: 10, halign: 'center' },
      6: { cellWidth: 16, halign: 'right' },
      7: { cellWidth: 16, halign: 'right' },
      8: { cellWidth: 14, halign: 'right' },
      9: { cellWidth: 18, halign: 'right' },
    },
    pageBreak: 'auto',
    rowPageBreak: 'auto',
  })

  const afterTableYRaw = doc.lastAutoTable?.finalY || tableStartY + 120
  const footerSummaryX = x
  const footerSummaryRightX = x + w * 0.62
  const footerContentWidth = w - 4

  const footerDiscount = (() => {
    const rawPercent = po?.discount?.percent ?? ''
    const rawAmount = po?.discount?.amount ?? ''
    const percent = rawPercent != null ? String(rawPercent).trim() : ''
    const amount = rawAmount != null ? String(rawAmount).trim() : ''
    if (percent) return `${percent}%`
    const subtotal = normalizeNumber(po?.subtotalAmount, 0)
    const discountAmount = normalizeNumber(amount, 0)
    if (subtotal > 0 && discountAmount > 0) {
      const computedPercent = (discountAmount / subtotal) * 100
      return `${Number.isInteger(computedPercent) ? String(computedPercent) : computedPercent.toFixed(2)}%`
    }
    if (amount) return `${amount}%`
    return 'Nil'
  })()

  const footerTax = (() => {
    const cgst = Number(String(po.taxes?.cgst?.percent ?? '').trim())
    const sgst = Number(String(po.taxes?.sgst?.percent ?? '').trim())
    if (!Number.isNaN(cgst) && !Number.isNaN(sgst) && (cgst > 0 || sgst > 0)) {
      const total = cgst + sgst
      return `GST - ${Number.isInteger(total) ? String(total) : total.toFixed(2)}%`
    }
    return 'GST - 18%'
  })()

  const footerTerms = (() => {
    const source = normalizeLines(po.termsAndConditions)
    if (source.length) return source.slice(0, 4)
    return [
      'Please send your order acceptance on receipt of this order.',
      'Send all the material in single trip along with delivery challan & test certificate.',
      'Your payment term will begin from the date of material delivered at site.',
      'Transportation as per discussion (Subject to all material arrived at site as per PO)',
    ]
  })()

  // Print every note in full, wrapped to the page width. Notes are often typed with
  // their own numbering ("1) Test certificate..."), so drop it to avoid "1) 1)".
  const footerNoteLines = notes
    .map((line) => String(line).replace(/^\s*\(?\d+\s*[).:-]\s*/, '').trim())
    .filter(Boolean)
    .map((line, idx) => {
      doc.setFont('times', 'normal')
      doc.setFontSize(7.2)
      return doc.splitTextToSize(`${idx + 1}) ${line}`, footerContentWidth)
    })
  let footerCursorY = afterTableYRaw + 6

  const estimatedFooterH =
    18 +
    (footerNoteLines.length ? 5 + footerNoteLines.reduce((sum, wrapped) => sum + wrapped.length, 0) * 3.4 : 0) +
    6 +
    footerTerms.reduce((sum, line, idx) => sum + wrapLimitedText(`${idx + 1}) ${String(line)}`, footerContentWidth, 2).length * 3.4, 0) +
    20

  if (footerCursorY + estimatedFooterH > y + h - 4) {
    doc.addPage()
    footerCursorY = y
  }

  const totalsBaseY = footerCursorY + 1
  doc.setFont('times', 'bold')
  doc.setFontSize(7.6)
  doc.text(`CGST - ${asText(po.taxes?.cgst?.percent, '-')}%`, x + w - 56, totalsBaseY)
  doc.text(toAmount(po.taxes?.cgst?.amount) || '-', x + w - 2, totalsBaseY, { align: 'right' })
  doc.text(`SGST - ${asText(po.taxes?.sgst?.percent, '-')}%`, x + w - 56, totalsBaseY + 4)
  doc.text(toAmount(po.taxes?.sgst?.amount) || '-', x + w - 2, totalsBaseY + 4, { align: 'right' })
  doc.setFontSize(8.2)
  doc.text('Total Amount', x + w - 56, totalsBaseY + 10)
  doc.text(toAmount(po.totalAmount) || '-', x + w - 2, totalsBaseY + 10, { align: 'right' })

  footerCursorY = totalsBaseY + 14
  drawUnderlinedRow({ label: 'Discount:', value: footerDiscount, bx: footerSummaryX, by: footerCursorY, width: footerSummaryX + w * 0.45, valueOffset: 22 })
  drawUnderlinedRow({ label: 'Tax:', value: footerTax, bx: footerSummaryRightX, by: footerCursorY, width: x + w - 2, valueOffset: 12 })

  footerCursorY += 6
  drawUnderlinedRow({ label: 'Delivery:', value: asText(po.delivery, 'Immediate'), bx: footerSummaryX, by: footerCursorY, width: footerSummaryX + w * 0.45, valueOffset: 22 })
  drawUnderlinedRow({ label: 'Payment:', value: asText(po.payment, 'Against P.I'), bx: footerSummaryRightX, by: footerCursorY, width: x + w - 2, valueOffset: 18 })

  footerCursorY += 6
  if (footerNoteLines.length) {
    doc.setFont('times', 'bold')
    doc.setFontSize(7.8)
    doc.text('Notes:', footerSummaryX, footerCursorY)
    doc.setFont('times', 'normal')
    doc.setFontSize(7.2)
    footerNoteLines.forEach((wrapped) => {
      wrapped.forEach((wrappedLine) => {
        footerCursorY += 3.4
        doc.text(wrappedLine, footerSummaryX, footerCursorY)
      })
    })
    footerCursorY += 3
  }

  footerCursorY += 5
  doc.setFont('times', 'bold')
  doc.setFontSize(7.8)
  doc.text('Terms & Conditions:', footerSummaryX, footerCursorY)
  doc.setFont('times', 'normal')
  doc.setFontSize(7.2)
  footerTerms.forEach((line, idx) => {
    wrapLimitedText(`${idx + 1}) ${String(line)}`, footerContentWidth, 2).forEach((wrappedLine) => {
      footerCursorY += 3.4
      doc.text(wrappedLine, footerSummaryX, footerCursorY)
    })
  })

  const signY = Math.max(y + h - 10, footerCursorY + 8)
  doc.setFont('times', 'normal')
  doc.setFontSize(7.6)
  doc.text('Authorised Signatory', x + w - 40, signY + 6, { align: 'center' })
  doc.setLineWidth(0.25)
  doc.line(x + w - 70, signY + 2.5, x + w - 10, signY + 2.5)

  const resolvedName =
    fileName || `Purchase-Order-${safeName(po.orderNo)}-${formatDateDmy(po.poDate).replace(/\./g, '-')}.pdf`
  doc.save(resolvedName)
}
