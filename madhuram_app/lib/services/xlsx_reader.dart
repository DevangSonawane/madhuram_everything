// Reads .xlsx cells as plain text. The `excel` package drops the saved result
// of formula cells, and most quotations and bills calculate their amounts, so
// this reads the sheet XML directly: saved formula results, merged cells and
// dates come out the way the sheet shows them.
import 'dart:convert';

import 'package:archive/archive.dart';
import 'package:xml/xml.dart';

class XlsxSheet {
  final String name;
  final List<List<String>> rows;

  /// Merged ranges as (top, left, bottom, right), 0-based and inclusive.
  final List<(int, int, int, int)> merges;

  /// Formula text by "row:column".
  final Map<String, String> formulas;
  const XlsxSheet(this.name, this.rows, this.merges, this.formulas);

  /// Rows where every cell of a merged range repeats the range's value.
  List<List<String>> get unmerged {
    final out = [for (final r in rows) [...r]];
    for (final (top, left, bottom, right) in merges) {
      if (top >= rows.length || left >= rows[top].length) continue;
      final value = rows[top][left];
      if (value.isEmpty) continue;
      for (var r = top; r <= bottom && r < out.length; r++) {
        for (var c = left; c <= right && c < out[r].length; c++) {
          out[r][c] = value;
        }
      }
    }
    return out;
  }
}

Iterable<XmlElement> _all(XmlNode node, String name) => node.descendantElements.where((e) => e.localName == name);
Iterable<XmlElement> _kids(XmlElement node, String name) => node.childElements.where((e) => e.localName == name);

/// Visible text of a shared or inline string (phonetic hints are skipped).
String _string(XmlElement node) => _all(node, 't')
    .where((t) => t.parentElement?.localName != 'rPh')
    .map((t) => t.innerText)
    .join();

/// "AB12" → (11, 27).
(int, int) cellRef(String ref) {
  var column = 0;
  var i = 0;
  for (; i < ref.length; i++) {
    final code = ref.codeUnitAt(i);
    if (code == 36) continue; // $
    if (code < 65 || code > 90) break;
    column = column * 26 + code - 64;
  }
  return (int.parse(ref.substring(i).replaceAll(r'$', '')) - 1, column - 1);
}

String _number(String raw) {
  final n = num.tryParse(raw);
  if (n == null) return raw;
  if (n == n.roundToDouble() && n.abs() < 1e15) return n.round().toString();
  // 0.1 + 0.2 is stored as 0.30000000000000004; Excel itself keeps 15 digits.
  return double.parse(n.toStringAsPrecision(15)).toString();
}

List<XlsxSheet> readXlsx(List<int> bytes) {
  final Archive archive;
  try {
    archive = ZipDecoder().decodeBytes(bytes);
  } catch (_) {
    throw const FormatException('This is not a readable .xlsx file.');
  }
  XmlDocument? part(String path) {
    final file = archive.findFile(path);
    return file == null ? null : XmlDocument.parse(utf8.decode(file.content as List<int>, allowMalformed: true));
  }

  final workbook = part('xl/workbook.xml');
  if (workbook == null) throw const FormatException('This is not a readable .xlsx file.');
  final targets = {
    for (final r in _all(part('xl/_rels/workbook.xml.rels') ?? XmlDocument(), 'Relationship'))
      r.getAttribute('Id'): r.getAttribute('Target') ?? '',
  };
  final shared = [for (final si in _all(part('xl/sharedStrings.xml') ?? XmlDocument(), 'si')) _string(si)];
  final date1904 = _all(workbook, 'workbookPr').any((e) => const {'1', 'true'}.contains(e.getAttribute('date1904')));
  final dateStyles = _dateStyles(part('xl/styles.xml'));

  String date(String raw) {
    final serial = num.tryParse(raw);
    if (serial == null) return raw;
    final day = DateTime.utc(date1904 ? 1904 : 1899, date1904 ? 1 : 12, date1904 ? 1 : 30)
        .add(Duration(days: serial.floor()));
    return day.toIso8601String().substring(0, 10);
  }

  final sheets = <XlsxSheet>[];
  for (final sheet in _all(workbook, 'sheet')) {
    final id = sheet.attributes.where((a) => a.localName == 'id').firstOrNull?.value;
    final target = targets[id] ?? '';
    final xml = part(target.startsWith('/') ? target.substring(1) : 'xl/$target');
    if (xml == null) continue;
    final cells = <(int, int), String>{};
    final formulas = <String, String>{};
    var lastRow = -1, lastColumn = -1, row = -1;
    for (final r in _all(xml, 'row')) {
      row = int.tryParse(r.getAttribute('r') ?? '') == null ? row + 1 : int.parse(r.getAttribute('r')!) - 1;
      var column = -1;
      for (final c in _kids(r, 'c')) {
        final ref = c.getAttribute('r');
        column = ref == null ? column + 1 : cellRef(ref).$2;
        final raw = _kids(c, 'v').firstOrNull?.innerText ?? '';
        final formula = _kids(c, 'f').firstOrNull?.innerText ?? '';
        if (formula.isNotEmpty) formulas['$row:$column'] = formula;
        final style = int.tryParse(c.getAttribute('s') ?? '') ?? 0;
        final text = switch (c.getAttribute('t')) {
          's' => shared.elementAtOrNull(int.tryParse(raw) ?? -1) ?? '',
          'inlineStr' => _string(c),
          'str' => raw,
          'b' => raw == '1' ? 'TRUE' : 'FALSE',
          'e' => '',
          _ => raw.isEmpty ? '' : (dateStyles.contains(style) ? date(raw) : _number(raw)),
        };
        if (text.trim().isEmpty) continue;
        cells[(row, column)] = text.replaceAll(' ', ' ').trim();
        if (row > lastRow) lastRow = row;
        if (column > lastColumn) lastColumn = column;
      }
    }
    final rows = List.generate(lastRow + 1, (_) => List.filled(lastColumn + 1, ''));
    cells.forEach((at, text) => rows[at.$1][at.$2] = text);
    sheets.add(XlsxSheet(
      sheet.getAttribute('name') ?? 'Sheet${sheets.length + 1}',
      rows,
      [
        for (final m in _all(xml, 'mergeCell'))
          if ((m.getAttribute('ref') ?? '').split(':') case [final a, final b])
            (cellRef(a).$1, cellRef(a).$2, cellRef(b).$1, cellRef(b).$2),
      ],
      formulas,
    ));
  }
  return sheets;
}

/// Cell style indexes whose number format is a date.
Set<int> _dateStyles(XmlDocument? styles) {
  if (styles == null) return const {};
  final custom = <int>{
    for (final f in _all(styles, 'numFmt'))
      if (RegExp('[dmyh]', caseSensitive: false).hasMatch(
          (f.getAttribute('formatCode') ?? '').replaceAll(RegExp(r'"[^"]*"|\[[^\]]*\]|\\.'), '')))
        int.parse(f.getAttribute('numFmtId') ?? '-1'),
  };
  final formats = _all(styles, 'cellXfs').firstOrNull;
  if (formats == null) return const {};
  final out = <int>{};
  for (final (i, xf) in _kids(formats, 'xf').indexed) {
    final id = int.tryParse(xf.getAttribute('numFmtId') ?? '') ?? 0;
    if ((id >= 14 && id <= 17) || id == 22 || custom.contains(id)) out.add(i);
  }
  return out;
}
