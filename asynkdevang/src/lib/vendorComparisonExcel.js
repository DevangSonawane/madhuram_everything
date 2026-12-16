import * as XLSX from 'xlsx'

function asText(value, fallback = '-') {
  if (value == null) return fallback
  const text = String(value).trim()
  return text || fallback
}

function toNumber(value, fallback = 0) {
  const parsed = Number(String(value ?? '').replace(/,/g, '').trim())
  return Number.isFinite(parsed) ? parsed : fallback
}

function safeName(value, fallback = 'vendor-comparison') {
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

function pickFirst(...values) {
  for (const value of values) {
    if (value == null) continue
    const text = String(value).trim()
    if (text) return value
  }
  return ''
}

function normalizeVendorDetails(vendor, index) {
  const vendorRaw = vendor?.vendor || vendor?.vendor_details || vendor?.details || vendor?.raw || {}
  const pricelist = parseList(vendor?.pricelist)
  const itemLevelPaymentTerms =
    pricelist.find((item) => pickFirst(item?.payment_terms, item?.paymentTerms))?.payment_terms ||
    pricelist.find((item) => pickFirst(item?.payment_terms, item?.paymentTerms))?.paymentTerms ||
    ''

  return {
    vendorId: pickFirst(vendor?.vendor_id, vendor?.id, vendorRaw?.vendor_id, vendorRaw?.id, `vendor-${index + 1}`),
    vendorName: pickFirst(vendor?.vendor_name, vendor?.name, vendorRaw?.vendor_name, vendorRaw?.name, `Vendor ${index + 1}`),
    companyName: pickFirst(vendor?.vendor_company_name, vendor?.company_name, vendorRaw?.vendor_company_name, vendorRaw?.company_name),
    email: pickFirst(vendor?.vendor_email, vendor?.email, vendor?.email_address, vendorRaw?.vendor_email, vendorRaw?.email, vendorRaw?.email_address),
    mobileNumber: pickFirst(
      vendor?.mobile_number,
      vendor?.phone,
      vendor?.phone_number,
      vendor?.mobile,
      vendorRaw?.mobile_number,
      vendorRaw?.phone,
      vendorRaw?.phone_number,
      vendorRaw?.mobile
    ),
    location: pickFirst(vendor?.location, vendor?.address, vendorRaw?.location, vendorRaw?.address),
    paymentTerms: pickFirst(
      itemLevelPaymentTerms,
      vendor?.payment_terms,
      vendor?.paymentTerms,
      vendor?.notes,
      vendor?.remark,
      vendor?.remarks,
      vendorRaw?.payment_terms,
      vendorRaw?.paymentTerms,
      vendorRaw?.notes,
      vendorRaw?.remark,
      vendorRaw?.remarks
    ),
    gstNumber: pickFirst(vendor?.gst_number, vendor?.gst, vendor?.gstin, vendorRaw?.gst_number, vendorRaw?.gst, vendorRaw?.gstin),
    panNumber: pickFirst(vendor?.pan_number, vendor?.pan, vendorRaw?.pan_number, vendorRaw?.pan),
    status: pickFirst(vendor?.status, vendorRaw?.status),
  }
}

function normalizeVendorComparison(input) {
  const raw = input?.vendor_comparison || input?.data?.vendor_comparison || input?.data || input || {}
  const directPriceList = parseList(raw?.pricelist || raw?.price_list || raw?.items)
  const vendorList = parseList(raw?.vendorlist || raw?.vendor_list)
  const vendorDetails = vendorList.length
    ? vendorList.map((vendor, vendorIndex) => normalizeVendorDetails(vendor, vendorIndex))
    : Array.from(
        directPriceList.reduce((map, item, index) => {
          const detail = normalizeVendorDetails(item, index)
          const key = String(detail.vendorId || detail.vendorName || `vendor-${index + 1}`)
          if (!map.has(key)) map.set(key, detail)
          return map
        }, new Map()).values()
      )

  const vendorRows = vendorList.length
    ? vendorList.flatMap((vendor, vendorIndex) =>
        parseList(vendor?.pricelist).map((item, itemIndex) => ({
          vendorId: pickFirst(vendor?.vendor_id, vendor?.id, `vendor-${vendorIndex + 1}`),
          vendorName: pickFirst(vendor?.vendor_name, vendor?.name, `Vendor ${vendorIndex + 1}`),
          srNo: itemIndex + 1,
          itemNo: item?.item_no || item?.item_code || '-',
          itemCode: item?.item_code || '-',
          description: item?.item_description || item?.description || '-',
          specification: item?.specification || item?.specifications || item?.spec || '-',
          brandName: item?.brand_name || item?.make || item?.brand || '-',
          quantity: item?.total_qty ?? 0,
          rate: item?.rate ?? 0,
          discount: item?.discount ?? 0,
          sgst: item?.sgst ?? 0,
          cgst: item?.cgst ?? 0,
          amount: item?.amount ?? 0,
        }))
      )
    : directPriceList.map((item, index) => ({
        vendorId: item?.vendor_id || `vendor-${index + 1}`,
        vendorName: item?.vendor_name || item?.vendorName || '-',
        srNo: index + 1,
        itemNo: item?.item_no || item?.item_code || '-',
        itemCode: item?.item_code || '-',
        description: item?.item_description || item?.description || '-',
        specification: item?.specification || item?.specifications || item?.spec || '-',
        brandName: item?.brand_name || item?.make || item?.brand || '-',
        quantity: item?.total_qty ?? 0,
        rate: item?.rate ?? 0,
        discount: item?.discount ?? 0,
        sgst: item?.sgst ?? 0,
        cgst: item?.cgst ?? 0,
        amount: item?.amount ?? 0,
      }))

  return {
    id: raw?.id || raw?.comparison_id || 'comparison',
    projectId: raw?.project_id || raw?.projectId || '-',
    prNo: raw?.pr_no || raw?.pr_number || raw?.prNo || '-',
    approvedVendorName:
      raw?.approved_vendor_name ||
      raw?.vendor_name ||
      raw?.approved_vendor_details?.vendor_name ||
      raw?.approved_vendor_details?.name ||
      '-',
    status: raw?.status || '-',
    createdAt: raw?.created_at || raw?.date || raw?.updated_at || '',
    vendorDetails,
    vendorRows,
  }
}

function buildSummaryRows(comparison) {
  return [
    ['Vendor Comparison', ''],
    [],
    ['Comparison ID', comparison.id],
    ['Project ID', comparison.projectId],
    ['PR No', comparison.prNo],
    ['Approved Vendor', comparison.approvedVendorName],
    ['Status', comparison.status],
    ['Date', formatDateDmy(comparison.createdAt)],
    ['Vendors', comparison.vendorDetails.length],
    ['Rows', comparison.vendorRows.length],
  ]
}

function buildVendorsRows(comparison) {
  return [
    ['Vendor ID', 'Vendor Name', 'Company Name', 'Email', 'Mobile Number', 'Location', 'Payment Terms / Notes', 'GST Number', 'PAN Number', 'Status'],
    ...(comparison.vendorDetails.length
      ? comparison.vendorDetails.map((vendor) => [
          asText(vendor.vendorId),
          asText(vendor.vendorName),
          asText(vendor.companyName),
          asText(vendor.email),
          asText(vendor.mobileNumber),
          asText(vendor.location),
          asText(vendor.paymentTerms),
          asText(vendor.gstNumber),
          asText(vendor.panNumber),
          asText(vendor.status),
        ])
      : [['', '', '', '', '', '', '', '', '', 'No vendor details found.']]),
  ]
}

function buildComparisonTableRows(comparison) {
  const vendors = comparison.vendorDetails.length
    ? comparison.vendorDetails
    : Array.from(
        comparison.vendorRows.reduce((map, row, index) => {
          const key = String(row.vendorId || row.vendorName || `vendor-${index + 1}`)
          if (!map.has(key)) {
            map.set(key, {
              vendorId: row.vendorId,
              vendorName: row.vendorName,
            })
          }
          return map
        }, new Map()).values()
      )

  const vendorCount = vendors.length
  const totalColumns = 6 + vendorCount * 5
  const paddedRow = (cells = []) => [...cells, ...Array.from({ length: Math.max(0, totalColumns - cells.length) }, () => '')]
  const comparisonLabelRow = paddedRow(['Vendor Comparison'])
  const metaRows = [
    ['Comparison ID', comparison.id, 'Project ID', comparison.projectId, 'PR No', comparison.prNo],
    ['Approved Vendor', comparison.approvedVendorName, 'Date', formatDateDmy(comparison.createdAt), 'Vendors', vendorCount],
    [],
  ]
  const vendorDetailsTitleRow = paddedRow(['Vendor Details'])
  const vendorDetailsRows = buildVendorsRows(comparison)
  const vendorTableRows = vendorDetailsRows.map((row) => paddedRow(row))
  const priceComparisonTitleRow = paddedRow(['Price Comparison'])

  const itemMap = comparison.vendorRows.reduce((map, row) => {
    const itemKey = [asText(row.itemNo, ''), asText(row.itemCode, ''), asText(row.description, '')].join('||')
    if (!map.has(itemKey)) {
      map.set(itemKey, {
        itemNo: row.itemNo,
        itemCode: row.itemCode,
        description: row.description,
        specification: row.specification,
        brandName: row.brandName,
        quantity: row.quantity,
        vendorData: new Map(),
      })
    }

    const existing = map.get(itemKey)
    if (!existing.quantity && row.quantity) existing.quantity = row.quantity
    existing.vendorData.set(String(row.vendorId || row.vendorName || ''), row)
    return map
  }, new Map())

  const vendorHeaderRow = ['Item No', 'Item Code', 'Description', 'Specification', 'Brand Name', 'Quantity']
  const metricHeaderRow = ['', '', '', '', '', '']

  vendors.forEach((vendor) => {
    const label = asText(vendor.vendorName || vendor.vendorId)
    vendorHeaderRow.push(label, label, label, label, label)
    metricHeaderRow.push('Rate', 'Discount %', 'SGST %', 'CGST %', 'Total Amount')
  })

  const dataRows = Array.from(itemMap.values()).map((item) => {
    const row = [
      asText(item.itemNo),
      asText(item.itemCode),
      asText(item.description),
      asText(item.specification),
      asText(item.brandName),
      toNumber(item.quantity, 0),
    ]

    vendors.forEach((vendor) => {
      const vendorRow = item.vendorData.get(String(vendor.vendorId || vendor.vendorName || ''))
      row.push(
        toNumber(vendorRow?.rate, 0),
        toNumber(vendorRow?.discount, 0),
        toNumber(vendorRow?.sgst, 0),
        toNumber(vendorRow?.cgst, 0),
        toNumber(vendorRow?.amount, 0)
      )
    })

    return row
  })

  if (!dataRows.length) {
    const emptyRow = ['-', '-', 'No comparison rows found.', '']
    vendors.forEach(() => {
      emptyRow.push('', '', '', '', '')
    })
    dataRows.push(emptyRow)
  }

  const totalsRow = ['TOTAL', '', '', '']
  vendors.forEach((vendor) => {
    const vendorTotal = comparison.vendorRows
      .filter((row) => String(row.vendorId || row.vendorName || '') === String(vendor.vendorId || vendor.vendorName || ''))
      .reduce((sum, row) => sum + toNumber(row.amount, 0), 0)

    totalsRow.push('', '', '', '', vendorTotal)
  })

  return [
    comparisonLabelRow,
    ...metaRows.map((row) => paddedRow(row)),
    vendorDetailsTitleRow,
    ...vendorTableRows,
    paddedRow([]),
    priceComparisonTitleRow,
    paddedRow(vendorHeaderRow),
    paddedRow(metricHeaderRow),
    ...dataRows.map((row) => paddedRow(row)),
    paddedRow(totalsRow),
  ]
}

function setComparisonTableColumns(worksheet, vendorCount) {
  worksheet['!cols'] = [
    { wch: 16 },
    { wch: 18 },
    { wch: 42 },
    { wch: 12 },
    ...Array.from({ length: vendorCount }).flatMap(() => [{ wch: 14 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 16 }]),
  ]
}

function configureComparisonTableSheet(worksheet, comparison) {
  const vendorCount = Math.max(
    comparison.vendorDetails.length,
    Array.from(new Set(comparison.vendorRows.map((row) => String(row.vendorId || row.vendorName || '')))).length,
    1
  )
  const totalColumns = 4 + vendorCount * 5
  const vendorDetailsHeaderRowIndex = 4
  const vendorDetailsTableEndRowIndex = vendorDetailsHeaderRowIndex + buildVendorsRows(comparison).length
  const priceComparisonHeaderRowIndex = vendorDetailsTableEndRowIndex + 2
  const vendorHeaderRowIndex = priceComparisonHeaderRowIndex + 1
  const merges = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: totalColumns - 1 } },
    { s: { r: vendorDetailsHeaderRowIndex, c: 0 }, e: { r: vendorDetailsHeaderRowIndex, c: totalColumns - 1 } },
    { s: { r: priceComparisonHeaderRowIndex, c: 0 }, e: { r: priceComparisonHeaderRowIndex, c: totalColumns - 1 } },
  ]

  for (let vendorIndex = 0; vendorIndex < vendorCount; vendorIndex += 1) {
    const startCol = 4 + vendorIndex * 5
    merges.push({ s: { r: vendorHeaderRowIndex, c: startCol }, e: { r: vendorHeaderRowIndex, c: startCol + 4 } })
  }

  worksheet['!merges'] = merges
  worksheet['!freeze'] = { xSplit: 4, ySplit: vendorHeaderRowIndex + 2 }
}

function getFileName(comparison) {
  return `Vendor-Comparison-${safeName(comparison.prNo || comparison.id)}.xlsx`
}

export function downloadVendorComparisonExcel(input, { fileName } = {}) {
  const comparison = normalizeVendorComparison(input)
  const workbook = XLSX.utils.book_new()

  const comparisonTableSheet = XLSX.utils.aoa_to_sheet(buildComparisonTableRows(comparison))
  setComparisonTableColumns(comparisonTableSheet, Math.max(comparison.vendorDetails.length, 1))
  configureComparisonTableSheet(comparisonTableSheet, comparison)
  XLSX.utils.book_append_sheet(workbook, comparisonTableSheet, 'Price Comparison')

  XLSX.writeFile(workbook, fileName || getFileName(comparison))
}
