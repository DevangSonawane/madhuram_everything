// Reads and writes item lists as spreadsheets, ported from the web app's
// installationExcel.js (same header names and fallbacks).
import 'dart:convert';
import 'dart:io';

import 'package:excel/excel.dart';

import '../components/parity/parity_kit.dart';
import 'xlsx_reader.dart';

/// Row keys in column order, with their headings.
const itemSheetColumns = <(String, String)>[
  ('sr_no', 'Sr No'),
  ('item_no', 'Item No'),
  ('description', 'Description'),
  ('item_code', 'Item Code'),
  ('brand_name', 'Brand Name'),
  ('specification', 'Specification'),
  ('unit', 'Unit'),
  ('quantity', 'Quantity'),
  ('value', 'Value'),
  ('total_quantity', 'Total Quantity'),
];

const _aliases = <String, List<String>>{
  'sr_no': ['sr no', 'sr', 's no', 'sl no', 'serial no', 'serial number', 'sno', 'srno', 'no'],
  'item_no': ['item no', 'item number', 'boq item no', 'boq no', 'boq sr no'],
  'description': [
    'description', 'item description', 'description of item', 'particulars', //
    'item name', 'item', 'material', 'material description',
  ],
  'item_code': ['item code', 'code', 'material code', 'hsn', 'hsn code'],
  'brand_name': ['brand', 'brand name', 'make'],
  'specification': ['specification', 'specifications', 'spec', 'size'],
  'unit': ['unit', 'units', 'uom'],
  'quantity': ['quantity', 'qty'],
  'value': ['value', 'rate', 'amount', 'unit price', 'price'],
  'total_quantity': ['total quantity', 'total qty', 'direct total qty', 'direct total quantity', 'total'],
};

String? matchItemHeader(String text) {
  final h = text.toLowerCase().replaceAll(RegExp('[^a-z0-9]+'), ' ').trim();
  if (h.isEmpty) return null;
  for (final e in _aliases.entries) {
    if (e.value.contains(h)) return e.key;
  }
  bool has(List<String> words) => words.any(h.contains);
  if (has(['total']) && has(['qty', 'quantity'])) return 'total_quantity';
  if (has(['description', 'particular'])) return 'description';
  if (has(['brand', 'make'])) return 'brand_name';
  if (has(['spec'])) return 'specification';
  if (has(['rate', 'price', 'amount', 'value'])) return 'value';
  if (has(['qty', 'quantity'])) return 'quantity';
  if (has(['uom']) || h.startsWith('unit')) return 'unit';
  if (has(['code'])) return 'item_code';
  if (h.startsWith('item no') || h.startsWith('boq')) return 'item_no';
  if (RegExp('^(sr|sl|s|serial) (no|number)').hasMatch(h)) return 'sr_no';
  return null;
}

/// Every sheet of an .xlsx workbook (or the one table in a .csv) as plain text.
List<(String, List<List<String>>)> readSheetTables(File file, {bool fillMerged = false}) {
  final bytes = file.readAsBytesSync();
  if (file.path.toLowerCase().endsWith('.csv')) {
    return [('Sheet1', parseCsv(utf8.decode(bytes, allowMalformed: true)))];
  }
  if (file.path.toLowerCase().endsWith('.xls')) {
    throw const FormatException('Old .xls files cannot be read on mobile. Save the file as .xlsx and try again.');
  }
  return [for (final s in readXlsx(bytes)) (s.name, fillMerged ? s.unmerged : s.rows)];
}

List<List<String>> parseCsv(String text) {
  final rows = <List<String>>[];
  var row = <String>[];
  final cell = StringBuffer();
  var quoted = false;
  void endCell() {
    row.add(cell.toString().trim());
    cell.clear();
  }

  for (var i = 0; i < text.length; i++) {
    final ch = text[i];
    if (quoted) {
      if (ch == '"') {
        if (i + 1 < text.length && text[i + 1] == '"') {
          cell.write('"');
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell.write(ch);
      }
    } else if (ch == '"') {
      quoted = true;
    } else if (ch == ',') {
      endCell();
    } else if (ch == '\n') {
      endCell();
      rows.add(row);
      row = [];
    } else if (ch != '\r') {
      cell.write(ch);
    }
  }
  if (cell.isNotEmpty || row.isNotEmpty) {
    endCell();
    rows.add(row);
  }
  return rows;
}

/// Item rows from the first sheet that has a recognisable header row.
List<Map<String, dynamic>> itemsFromTables(List<(String, List<List<String>>)> tables) {
  for (final (_, rows) in tables) {
    Map<String, int>? columns;
    var headerRow = -1;
    for (var r = 0; r < rows.length && r < 40; r++) {
      final found = <String, int>{};
      for (var c = 0; c < rows[r].length; c++) {
        final key = matchItemHeader(rows[r][c]);
        if (key != null) found.putIfAbsent(key, () => c);
      }
      if (found.containsKey('description') && found.length >= 2 && found.length > (columns?.length ?? 0)) {
        columns = found;
        headerRow = r;
      }
    }
    if (columns == null) continue;
    final items = <Map<String, dynamic>>[];
    for (final row in rows.skip(headerRow + 1)) {
      String read(String key) {
        final c = columns![key];
        return c == null || c >= row.length ? '' : row[c];
      }

      if (read('description').isEmpty && read('item_no').isEmpty) continue;
      items.add({
        for (final (key, _) in itemSheetColumns)
          key: const ['quantity', 'value', 'total_quantity'].contains(key) ? read(key).replaceAll(',', '') : read(key),
      });
    }
    return items;
  }
  return const [];
}

List<int> itemsToXlsx(List<Map<String, dynamic>> items, {String sheetName = 'Items'}) {
  final book = Excel.createExcel();
  final first = book.getDefaultSheet()!;
  if (first != sheetName) book.rename(first, sheetName);
  final sheet = book[sheetName];
  final header = CellStyle(bold: true, backgroundColorHex: ExcelColor.fromHexString('#EEF2FF'));
  const widths = [8.0, 12.0, 46.0, 14.0, 18.0, 22.0, 10.0, 12.0, 12.0, 15.0];
  for (var c = 0; c < itemSheetColumns.length; c++) {
    sheet.cell(CellIndex.indexByColumnRow(columnIndex: c, rowIndex: 0))
      ..value = TextCellValue(itemSheetColumns[c].$2)
      ..cellStyle = header;
    sheet.setColumnWidth(c, widths[c]);
  }
  for (var r = 0; r < items.length; r++) {
    for (var c = 0; c < itemSheetColumns.length; c++) {
      final key = itemSheetColumns[c].$1;
      final text = pickFirst([items[r][key], if (key == 'sr_no') r + 1]);
      if (text.isEmpty) continue;
      final number = const ['quantity', 'value', 'total_quantity'].contains(key) ? num.tryParse(text) : null;
      sheet.cell(CellIndex.indexByColumnRow(columnIndex: c, rowIndex: r + 1)).value =
          number == null ? TextCellValue(text) : DoubleCellValue(number.toDouble());
    }
  }
  return book.encode()!;
}
