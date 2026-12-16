import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Workbook } from '@fortune-sheet/react'
import '@fortune-sheet/react/dist/index.css'
import { transformExcelToFortune, transformFortuneToExcel } from '@corbe30/fortune-excel'
import { ArrowLeftRight, ChevronDown, Download, FileSpreadsheet, Maximize2, Plus, Save, Upload, X } from 'lucide-react'
import {
  INSTALLATION_EXCEL_ACCEPT,
  boqItemToRowValues,
  createBlankInstallationSheets,
  extractInstallationItems,
  findRelatedBoqItems,
  getBoqItemKey,
  isSupportedInstallationExcel,
  sanitizeImportedSheets,
  withCellMatrices,
  toImportableExcelFile,
} from '../lib/installationExcel'
import { recalculateWorkbook } from '../lib/workbookFormulas'

export default function InstallationSheetEditor({
  initialFile,
  onItemsChange,
  onSave,
  saveLoading = false,
  title = 'Installation Sheet',
  showItemSummary = true,
  initialSheets,
  initialFileName = '',
  startFullscreen = false,
  onSheetsChange,
  boqItems,
  boqLoading = false,
  samples,
  samplesLoading = false,
  onLoadSample,
  readOnly = false,
  recalculateAcrossSheets = false,
  toolbar = null,
}) {
  const sheetRef = useRef(null)
  const fileInputRef = useRef(null)
  const changeTimerRef = useRef(null)
  const lastSignatureRef = useRef('')
  const onItemsChangeRef = useRef(onItemsChange)
  onItemsChangeRef.current = onItemsChange
  const onSheetsChangeRef = useRef(onSheetsChange)
  onSheetsChangeRef.current = onSheetsChange
  const fileNameRef = useRef(initialFileName)
  // Stays false until real content exists, so the placeholder sheet is never reported as the user's sheet.
  const hasContentRef = useRef(Boolean(initialSheets))

  const [sheets, setSheets] = useState(() =>
    initialSheets ? withCellMatrices(sanitizeImportedSheets(initialSheets)) : showItemSummary ? createBlankInstallationSheets() : [{ id: 'sheet-1', name: 'Sheet1', status: 1, order: 0, celldata: [] }]
  )
  const [workbookKey, setWorkbookKey] = useState(0)
  const [fileName, setFileName] = useState(initialFileName)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [extracted, setExtracted] = useState(() => extractInstallationItems([]))
  const [isFullscreen, setIsFullscreen] = useState(startFullscreen)
  const [boqQuery, setBoqQuery] = useState('')
  const [boqOpen, setBoqOpen] = useState(false)
  const [boqSelected, setBoqSelected] = useState(null)
  const [boqQuantity, setBoqQuantity] = useState('1')
  const [boqNotice, setBoqNotice] = useState('')
  const boqPickerRef = useRef(null)
  const [selectedSampleId, setSelectedSampleId] = useState('')
  const [sampleLoading, setSampleLoading] = useState(false)
  const [sampleNotice, setSampleNotice] = useState('')
  // Rows written from the selected sample, tracked so each one can be swapped for a BOQ item.
  const [sampleRows, setSampleRows] = useState([])
  const [replaceKey, setReplaceKey] = useState(null)
  const [replaceQuery, setReplaceQuery] = useState('')
  const [replacePosition, setReplacePosition] = useState(null)
  const replacePopoverRef = useRef(null)

  const boqOptions = useMemo(() => {
    const query = boqQuery.trim().toLowerCase()
    const list = Array.isArray(boqItems) ? boqItems : []
    const matches = query
      ? list.filter((item) =>
          `${item?.description || ''} ${item?.category || item?.section || ''} ${item?.item_no || ''} ${item?.item_code || ''} ${item?.unit || ''}`
            .toLowerCase()
            .includes(query)
        )
      : list
    return matches.slice(0, 100)
  }, [boqItems, boqQuery])

  useEffect(() => {
    if (!boqOpen) return undefined
    const handlePointerDown = (event) => {
      if (boqPickerRef.current && !boqPickerRef.current.contains(event.target)) setBoqOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    return () => document.removeEventListener('mousedown', handlePointerDown)
  }, [boqOpen])

  useEffect(() => {
    if (!replaceKey) return undefined
    const handlePointerDown = (event) => {
      if (replacePopoverRef.current && !replacePopoverRef.current.contains(event.target)) setReplaceKey(null)
    }
    // The popover is fixed to the viewport, so it closes instead of drifting when anything scrolls.
    const handleScroll = (event) => {
      if (!replacePopoverRef.current?.contains(event.target)) setReplaceKey(null)
    }
    document.addEventListener('mousedown', handlePointerDown)
    window.addEventListener('scroll', handleScroll, true)
    window.addEventListener('resize', handleScroll)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      window.removeEventListener('scroll', handleScroll, true)
      window.removeEventListener('resize', handleScroll)
    }
  }, [replaceKey])

  const writeRowValues = (api, table, rowIndex, values) => {
    const options = { id: table.sheetId }
    for (const [key, value] of Object.entries(values)) {
      const columnIndex = table.columnIndexes[key]
      if (columnIndex === undefined || value === undefined) continue
      if (value === '' || value === null) api.clearCell(rowIndex, columnIndex, options)
      else api.setCellValue(rowIndex, columnIndex, value, options)
    }
  }

  const readItemTable = () => {
    const table = extractInstallationItems(sheetRef.current?.getAllSheets() || [])
    return table.headerRow ? table : null
  }

  // Sample rows are found again by position first, then by description, because the user may have moved rows.
  const locateSampleRow = (table, sampleRow) => {
    const atPosition = table.rows.find((row) => row.id === `excel-row-${sampleRow.rowIndex}`)
    if (atPosition && atPosition.description === sampleRow.description) return sampleRow.rowIndex
    const byDescription = table.rows.find((row) => row.description === sampleRow.description)
    return byDescription ? Number(byDescription.id.replace('excel-row-', '')) : null
  }

  const handleSampleSelect = async (sampleId) => {
    setSelectedSampleId(sampleId)
    setSampleNotice('')
    setReplaceKey(null)
    if (!sampleId || !onLoadSample) return

    const api = sheetRef.current
    if (!api || !readItemTable()) {
      setSampleNotice('Add a header row with a Description column to the sheet first.')
      return
    }

    setSampleLoading(true)
    try {
      const items = await onLoadSample(sampleId)
      let table = readItemTable()

      // Picking another sample swaps out the rows the previous sample added.
      const previousRows = sampleRows
        .map((sampleRow) => locateSampleRow(table, sampleRow))
        .filter((rowIndex) => rowIndex !== null)
        .sort((a, b) => b - a)
      for (const rowIndex of previousRows) api.deleteRowOrColumn('row', rowIndex, rowIndex, { id: table.sheetId })
      // The sheet API does not reflect deletions until the next render, so shift the positions by hand.
      if (previousRows.length) {
        const removed = new Set(previousRows)
        table = {
          ...table,
          rows: table.rows.filter((row) => !removed.has(Number(row.id.replace('excel-row-', '')))),
          nextRowIndex: table.nextRowIndex - previousRows.filter((rowIndex) => rowIndex < table.nextRowIndex).length,
          rowCount: table.rowCount - previousRows.length,
        }
      }

      const startRow = table.nextRowIndex
      const neededRows = startRow + items.length - table.rowCount
      if (neededRows > 0) api.insertRowOrColumn('row', table.rowCount - 1, neededRows, 'rightbottom', { id: table.sheetId })

      const added = items.map((item, index) => {
        const rowIndex = startRow + index
        writeRowValues(api, table, rowIndex, {
          srNo: table.rows.length + index + 1,
          itemNo: item.itemNo || '',
          description: item.description || '',
          itemCode: item.itemCode || '',
          brandName: item.brandName || '',
          specification: item.specification || '',
          unit: item.unit || '',
          quantity: item.quantity === '' ? '' : Number(item.quantity) || item.quantity,
          totalQuantity: item.totalQuantity === '' ? '' : Number(item.totalQuantity) || item.totalQuantity,
          value: item.value === '' ? '' : Number(item.value) || item.value,
        })
        return {
          key: `sample-row-${sampleId}-${index}`,
          rowIndex,
          description: item.description || '',
          originalDescription: item.description || '',
          itemNo: item.itemNo || '',
          specification: item.specification || '',
          unit: item.unit || '',
          quantity: item.totalQuantity || item.quantity || '',
          replacedWith: null,
        }
      })

      setSampleRows(added)
      setSampleNotice(items.length ? `Added ${items.length} sample item(s) from row ${startRow + 1}.` : 'This sample has no items.')
    } catch (sampleError) {
      setSampleNotice(sampleError?.message || 'Unable to load the sample.')
    } finally {
      setSampleLoading(false)
    }
  }

  const handleReplaceWithBoq = (sampleRow, boqItem) => {
    const api = sheetRef.current
    const table = readItemTable()
    if (!api || !table) return

    const rowIndex = locateSampleRow(table, sampleRow)
    if (rowIndex === null) {
      setSampleNotice('That row is no longer in the sheet.')
      setReplaceKey(null)
      return
    }

    // Sr no and the sample's quantities stay; the item details come from the BOQ.
    const { srNo, quantity, ...values } = boqItemToRowValues(boqItem, '', 0)
    writeRowValues(api, table, rowIndex, values)

    setSampleRows((current) =>
      current.map((entry) =>
        entry.key === sampleRow.key
          ? { ...entry, rowIndex, description: values.description, itemNo: values.itemNo, unit: values.unit, replacedWith: boqItem }
          : entry
      )
    )
    setSampleNotice(`Row ${rowIndex + 1} replaced with BOQ item${values.itemNo ? ` ${values.itemNo}` : ''}.`)
    setReplaceKey(null)
    setReplaceQuery('')
  }

  const handleAddBoqItem = () => {
    const api = sheetRef.current
    if (!api || !boqSelected) return

    const table = extractInstallationItems(api.getAllSheets())
    if (!table.headerRow) {
      setBoqNotice('Add a header row with a Description column to the sheet first.')
      return
    }

    const options = { id: table.sheetId }
    if (table.nextRowIndex >= table.rowCount) {
      api.insertRowOrColumn('row', table.rowCount - 1, table.nextRowIndex - table.rowCount + 1, 'rightbottom', options)
    }

    const quantity = Number(boqQuantity) > 0 ? Number(boqQuantity) : 1
    const values = boqItemToRowValues(boqSelected, quantity, table.rows.length + 1)
    for (const [key, value] of Object.entries(values)) {
      const columnIndex = table.columnIndexes[key]
      if (columnIndex !== undefined && value !== '') api.setCellValue(table.nextRowIndex, columnIndex, value, options)
    }

    setBoqNotice(`Added to row ${table.nextRowIndex + 1}.`)
    setBoqSelected(null)
    setBoqQuery('')
    setBoqQuantity('1')
  }

  const publishItems = (nextSheets) => {
    if (hasContentRef.current) onSheetsChangeRef.current?.(nextSheets, fileNameRef.current)
    const result = extractInstallationItems(nextSheets)
    const signature = JSON.stringify(result)
    if (signature === lastSignatureRef.current) return
    lastSignatureRef.current = signature
    setExtracted(result)
    onItemsChangeRef.current?.(result.rows)
  }

  const loadFile = async (file) => {
    if (!file) return
    if (!isSupportedInstallationExcel(file)) {
      setError('Please upload an Excel file (.xlsx, .xls) or a .csv file.')
      return
    }

    setLoading(true)
    setError('')
    try {
      const importable = await toImportableExcelFile(file)
      await transformExcelToFortune(
        importable,
        (imported) => {
          fileNameRef.current = file.name
          hasContentRef.current = true
          setSheets(sanitizeImportedSheets(imported))
        },
        setWorkbookKey,
        sheetRef
      )
      setFileName(file.name)
    } catch (loadError) {
      setError(loadError?.message ? `Unable to read this Excel file: ${loadError.message}` : 'Unable to read this Excel file.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (initialFile) loadFile(initialFile)
  }, [initialFile])

  // The grid only recalculates formulas inside the sheet being edited. When formulas read other tabs
  // (the bill's ABST reads SUMM, INV reads ABST), every formula is worked out here and the changed
  // results are written back to their tabs.
  const applyFormulaResults = () => {
    const api = sheetRef.current
    if (!api?.getAllSheets || !api?.batchCallApis) return null
    let currentSheets
    try {
      currentSheets = api.getAllSheets()
    } catch {
      return null // The grid has not opened a tab yet.
    }
    if (!currentSheets?.length) return null
    const updates = recalculateWorkbook(currentSheets)
    if (updates.length) {
      api.batchCallApis(updates.map((update) => ({ name: 'setCellValue', args: [update.r, update.c, update.cell, undefined, { id: update.id }] })))
    }
    return updates.length
  }

  // Sheets built in code (not imported from Excel) carry formulas without results, so work them out
  // once the grid is ready.
  useEffect(() => {
    if (!initialSheets || !recalculateAcrossSheets) return undefined
    let attempts = 0
    let timer = null
    const start = () => {
      if (applyFormulaResults() === null && attempts < 60) {
        attempts += 1
        timer = setTimeout(start, 50)
      }
    }
    timer = setTimeout(start, 0)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    publishItems(sheets)
  }, [sheets])

  useEffect(() => () => clearTimeout(changeTimerRef.current), [])

  useEffect(() => {
    if (!isFullscreen) return undefined

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setIsFullscreen(false)
    }

    document.addEventListener('keydown', handleKeyDown)
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
    }
  }, [isFullscreen])

  const handleWorkbookChange = (nextSheets) => {
    clearTimeout(changeTimerRef.current)
    changeTimerRef.current = setTimeout(() => {
      // Writing recalculated results fires another change, which publishes the up-to-date sheets.
      if (recalculateAcrossSheets && applyFormulaResults()) return
      publishItems(nextSheets)
    }, 250)
  }

  const handleDownload = async () => {
    setError('')
    try {
      await transformFortuneToExcel(sheetRef, 'xlsx', true)
    } catch (downloadError) {
      setError(downloadError?.message || 'Unable to download the Excel file.')
    }
  }

  // The workbook is uncontrolled after mount, so it only needs a new element when a file is loaded.
  const workbook = useMemo(
    () => (
      <Workbook
        key={workbookKey}
        ref={sheetRef}
        data={sheets}
        onChange={handleWorkbookChange}
        allowEdit={!readOnly}
        lang="en"
      />
    ),
    [workbookKey, readOnly, sheets]
  )

  const boqPicker = boqItems ? (
    <div className="flex flex-col gap-2 rounded-xl border border-canvas-200 bg-canvas-50 px-3 py-3 lg:flex-row lg:items-center">
      <span className="shrink-0 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink-500">Add from BOQ</span>
      <div ref={boqPickerRef} className="relative min-w-0 flex-1">
        <input
          className="input h-10 pr-9 text-[14px]"
          value={boqSelected ? boqSelected.description || boqSelected.item_no || '' : boqQuery}
          onChange={(event) => {
            setBoqSelected(null)
            setBoqQuery(event.target.value)
            setBoqOpen(true)
          }}
          onFocus={() => setBoqOpen(true)}
          placeholder={boqLoading ? 'Loading BOQ items…' : boqItems.length ? 'Select or search a BOQ item' : 'No BOQ items in this project'}
          disabled={boqLoading || !boqItems.length}
        />
        <ChevronDown size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-500" />
        {boqOpen && !boqSelected ? (
          <div className="absolute left-0 right-0 top-full z-[120] mt-1 max-h-72 overflow-auto rounded-xl border border-canvas-200 bg-white py-1 shadow-popover">
            {boqOptions.length === 0 ? (
              <p className="px-4 py-3 text-[13px] text-ink-500">No BOQ items match.</p>
            ) : (
              boqOptions.map((item, index) => (
                <button
                  key={getBoqItemKey(item, index)}
                  type="button"
                  onClick={() => {
                    setBoqSelected(item)
                    setBoqOpen(false)
                    setBoqNotice('')
                  }}
                  className="block w-full px-4 py-2 text-left transition hover:bg-canvas-100"
                >
                  <span className="block truncate text-[14px] font-medium text-ink-900">{item?.description || '—'}</span>
                  <span className="block truncate text-[12px] text-ink-500">
                    {[item?.item_no, item?.category || item?.section, item?.unit, item?.quantity || item?.qty ? `Qty ${item?.quantity || item?.qty}` : '']
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </button>
              ))
            )}
          </div>
        ) : null}
      </div>
      <input
        type="number"
        min="0"
        className="input h-10 text-[14px] lg:w-28"
        value={boqQuantity}
        onChange={(event) => setBoqQuantity(event.target.value)}
        placeholder="Qty"
        aria-label="Quantity"
      />
      <button type="button" onClick={handleAddBoqItem} className="btn-primary px-4 py-2 text-sm" disabled={!boqSelected || loading}>
        <Plus size={16} />
        Add to sheet
      </button>
      {boqNotice ? <span className="shrink-0 text-[13px] text-ink-500">{boqNotice}</span> : null}
    </div>
  ) : null

  const replaceOptions = (sampleRow) => {
    const query = replaceQuery.trim().toLowerCase()
    if (!query) return findRelatedBoqItems({ ...sampleRow, description: sampleRow.originalDescription }, boqItems, 8)
    return (Array.isArray(boqItems) ? boqItems : [])
      .filter((item) => `${item?.description || ''} ${item?.category || item?.section || ''} ${item?.item_no || ''} ${item?.item_code || ''}`.toLowerCase().includes(query))
      .slice(0, 30)
  }

  const samplePanel = samples ? (
    <div className="rounded-xl border border-canvas-200 bg-canvas-50 px-3 py-3">
      <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
        <span className="shrink-0 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink-500">Add from sample</span>
        <select
          className="input h-10 min-w-0 flex-1 text-[14px]"
          value={selectedSampleId}
          onChange={(event) => handleSampleSelect(event.target.value)}
          disabled={samplesLoading || sampleLoading || loading}
        >
          <option value="">{samplesLoading ? 'Loading samples…' : samples.length ? 'Select a sample' : 'No samples in this project'}</option>
          {samples.map((sample, index) => {
            const sampleId = sample?.sample_id || sample?.id || sample?.uuid || `sample-${index + 1}`
            return (
              <option key={sampleId} value={sampleId}>
                {sample?.sample_id || sample?.sample_name || sample?.name || sampleId}
              </option>
            )
          })}
        </select>
        {sampleLoading ? <span className="shrink-0 text-[13px] text-ink-500">Loading sample…</span> : null}
        {!sampleLoading && sampleNotice ? <span className="shrink-0 text-[13px] text-ink-500">{sampleNotice}</span> : null}
      </div>

      {sampleRows.length ? (
        <div className="mt-3 max-h-60 overflow-auto rounded-lg border border-canvas-200 bg-white">
          {sampleRows.map((sampleRow) => (
            <div key={sampleRow.key} className="flex items-center gap-3 border-b border-canvas-200 px-3 py-2 last:border-b-0">
              <span className="num w-12 shrink-0 text-[12px] text-ink-500">Row {sampleRow.rowIndex + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-ink-900" title={sampleRow.description}>
                  {sampleRow.description || '—'}
                </p>
                <p className="truncate text-[12px] text-ink-500">
                  {sampleRow.replacedWith
                    ? `BOQ ${sampleRow.itemNo || ''} · replaced from sample item`
                    : [sampleRow.itemNo, sampleRow.unit, sampleRow.quantity ? `Qty ${sampleRow.quantity}` : ''].filter(Boolean).join(' · ') || 'Sample item'}
                </p>
              </div>
              <div className="relative shrink-0" ref={replaceKey === sampleRow.key ? replacePopoverRef : undefined}>
                <button
                  type="button"
                  onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect()
                    const width = Math.min(420, window.innerWidth - 32)
                    const openUp = rect.bottom + 340 > window.innerHeight
                    setReplacePosition({
                      left: Math.max(16, Math.min(rect.right - width, window.innerWidth - width - 16)),
                      width,
                      ...(openUp ? { bottom: window.innerHeight - rect.top + 4 } : { top: rect.bottom + 4 }),
                    })
                    setReplaceQuery('')
                    setReplaceKey(replaceKey === sampleRow.key ? null : sampleRow.key)
                  }}
                  className="btn-secondary btn-sm"
                  disabled={!boqItems?.length}
                >
                  <ArrowLeftRight size={13} />
                  {sampleRow.replacedWith ? 'Change BOQ item' : 'Replace with BOQ'}
                  <ChevronDown size={13} />
                </button>
                {replaceKey === sampleRow.key && replacePosition ? (
                  <div className="fixed z-[130] rounded-xl border border-canvas-200 bg-white shadow-popover" style={replacePosition}>
                    <div className="border-b border-canvas-200 p-2">
                      <input
                        autoFocus
                        className="input h-9 text-[13px]"
                        value={replaceQuery}
                        onChange={(event) => setReplaceQuery(event.target.value)}
                        placeholder="Search all BOQ items"
                      />
                      <p className="mt-1.5 px-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-500">
                        {replaceQuery.trim() ? 'Search results' : 'Related BOQ items'}
                      </p>
                    </div>
                    <div className="max-h-64 overflow-auto py-1">
                      {replaceOptions(sampleRow).length === 0 ? (
                        <p className="px-4 py-3 text-[13px] text-ink-500">
                          {replaceQuery.trim() ? 'No BOQ items match.' : 'No related BOQ items found. Search above.'}
                        </p>
                      ) : (
                        replaceOptions(sampleRow).map((item, index) => (
                          <button
                            key={getBoqItemKey(item, index)}
                            type="button"
                            onClick={() => handleReplaceWithBoq(sampleRow, item)}
                            className="block w-full px-4 py-2 text-left transition hover:bg-canvas-100"
                          >
                            <span className="block truncate text-[13px] font-medium text-ink-900" title={item?.description || ''}>
                              {item?.description || '—'}
                            </span>
                            <span className="block truncate text-[12px] text-ink-500">
                              {[item?.item_no, item?.category || item?.section, item?.unit].filter(Boolean).join(' · ')}
                            </span>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  ) : null

  if (isFullscreen) {
    return (
      <div className="fixed inset-0 z-[100] flex min-h-0 flex-col bg-white p-3 sm:p-4">
        <div className="mb-3 flex shrink-0 items-center justify-end gap-2">
          {toolbar ? <div className="mr-auto flex min-w-0 flex-wrap items-center gap-2">{toolbar}</div> : null}
          {onSave ? (
            <button type="button" onClick={onSave} className="btn-primary px-4 py-2 text-sm" disabled={saveLoading || loading}>
              <Save size={16} />
              {saveLoading ? 'Saving…' : 'Save'}
            </button>
          ) : null}
          <button type="button" onClick={() => setIsFullscreen(false)} className="btn-secondary px-3 py-2 text-sm" aria-label="Exit full screen">
            <X size={17} />
            Exit
          </button>
        </div>
        {samplePanel ? <div className="mb-3 shrink-0">{samplePanel}</div> : null}
        {boqPicker ? <div className="mb-3 shrink-0">{boqPicker}</div> : null}
        <div className="min-h-0 flex-1 overflow-hidden rounded-xl border border-canvas-200">{workbook}</div>
      </div>
    )
  }

  return (
    <div className="mt-5 rounded-[24px] border border-canvas-200 bg-white p-4">
      <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[18px] font-bold text-ink-950">
            <FileSpreadsheet size={18} className="text-brand-600" />
            {title}
          </h2>
          <p className="mt-1 truncate text-[14px] text-ink-500">
            {fileName ? `Editing ${fileName}.` : 'Blank sheet.'} Edit cells, formulas and formatting just like Excel.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {toolbar}
          {!readOnly ? (
            <button type="button" onClick={() => fileInputRef.current?.click()} className="btn-secondary px-3 py-2 text-sm" disabled={loading}>
              <Upload size={16} />
              {loading ? 'Loading…' : fileName ? 'Replace Excel' : 'Upload Excel'}
            </button>
          ) : null}
          <button type="button" onClick={handleDownload} className="btn-secondary px-3 py-2 text-sm" disabled={loading}>
            <Download size={16} />
            Download .xlsx
          </button>
          <button type="button" onClick={() => setIsFullscreen(true)} className="btn-secondary px-3 py-2 text-sm" disabled={loading}>
            <Maximize2 size={16} />
            Full Screen
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept={INSTALLATION_EXCEL_ACCEPT}
            className="hidden"
            onChange={(event) => {
              loadFile(event.target.files?.[0])
              event.target.value = ''
            }}
          />
        </div>
      </div>

      {error ? <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div> : null}

      {samplePanel ? <div className="mt-4">{samplePanel}</div> : null}
      {boqPicker ? <div className="mt-4">{boqPicker}</div> : null}

      <div className="mt-4 h-[68vh] min-h-[420px] overflow-hidden rounded-xl border border-canvas-200">{workbook}</div>

      {!showItemSummary ? null : extracted.headerRow ? (
        <div className="mt-4 rounded-xl border border-brand-100 bg-brand-50 px-4 py-3 text-[13px] text-brand-800">
          <span className="font-semibold">{extracted.rows.length} item row(s)</span> read from sheet “{extracted.sheetName}” (header on row {extracted.headerRow}).
          Columns used: {extracted.columns.join(', ')}.
        </div>
      ) : (
        <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[13px] text-amber-800">
          No item table found yet. Add a header row with a <span className="font-semibold">Description</span> column and at least one more of: Sr No, Item No,
          Item Code, Brand Name, Specification, Unit, Quantity, Value, Total Quantity.
        </div>
      )}
    </div>
  )
}
