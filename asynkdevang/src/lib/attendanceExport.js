import * as XLSX from 'xlsx'
import { jsPDF } from 'jspdf'
import autoTable from 'jspdf-autotable'
import headerUrl from '../assets/attendance-header.jpeg'
import { todayKey } from './dates'

export async function exportAttendance({
  kind,
  title,
  metadata,
  columns,
  rows,
}) {
  if (!rows.length)
    throw new Error('No records to export. Adjust your filters and try again.')
  const filename = `${title.replace(/[^a-zA-Z0-9-]/g, '-')}-${todayKey()}`
  const generated = new Date().toLocaleString()
  if (kind === 'excel') {
    const sheet = XLSX.utils.aoa_to_sheet([
      [title],
      ['Generated', generated],
      ...Object.entries(metadata),
      [],
      columns,
      ...rows,
    ])
    sheet['!cols'] = columns.map((column, index) => ({
      wch: Math.min(
        45,
        rows.reduce(
          (width, row) => Math.max(width, String(row[index] ?? '').length + 2),
          column.length + 2,
        ),
      ),
    }))
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, sheet, 'Attendance')
    XLSX.writeFile(workbook, `${filename}.xlsx`)
    return
  }
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' })
  const response = await fetch(headerUrl)
  if (!response.ok) throw new Error('Could not load attendance report header.')
  const bytes = new Uint8Array(await response.arrayBuffer())
  const info = doc.getImageProperties(bytes)
  const width = doc.internal.pageSize.getWidth() - 20
  const height = Math.min(34, (width * info.height) / info.width)
  doc.addImage(bytes, 'JPEG', 10, 10, width, height)
  doc.setFontSize(14)
  doc.text(title, 10, height + 18)
  doc.setFontSize(8)
  const filters = Object.entries(metadata)
    .map(([label, value]) => `${label}: ${value}`)
    .join(' | ')
  const lines = doc.splitTextToSize(
    `${filters}\nGenerated: ${generated}`,
    width,
  )
  doc.text(lines, 10, height + 24)
  autoTable(doc, {
    startY: height + 28 + lines.length * 4,
    head: [columns],
    body: rows,
    styles: { fontSize: 8, overflow: 'linebreak' },
    margin: { left: 10, right: 10, bottom: 15 },
    didDrawPage: () => {
      doc.setFontSize(8)
      doc.text(
        `Page ${doc.internal.getNumberOfPages()}`,
        10,
        doc.internal.pageSize.getHeight() - 7,
      )
    },
  })
  doc.save(`${filename}.pdf`)
}
