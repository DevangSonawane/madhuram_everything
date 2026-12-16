// Writes bill sheets to .xlsx with their formulas, results and formatting, and turns an
// uploaded Excel into bill sheets.
import 'dart:convert';

import 'package:archive/archive.dart';

import '../xlsx_reader.dart';
import 'bill_grid.dart';
import 'sheet_builder.dart';

String _xml(Object? v) => const HtmlEscape(HtmlEscapeMode.attribute)
    .convert('$v')
    .replaceAll(RegExp(r'[\x00-\x08\x0B\x0C\x0E-\x1F]'), '');

const _head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const _ns = 'xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"';
const _rel = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

/// Ranges with a border, from the web editor's border list.
List<(int, int, int, int)> borderRanges(Map<String, dynamic> config) {
  final out = <(int, int, int, int)>[];
  for (final b in config['borderInfo'] is List ? config['borderInfo'] as List : const []) {
    if (b is! Map) continue;
    final cell = b['value'];
    if (b['rangeType'] == 'cell' && cell is Map && cell['row_index'] is num && cell['col_index'] is num) {
      final r = (cell['row_index'] as num).toInt(), c = (cell['col_index'] as num).toInt();
      out.add((r, c, r, c));
    } else if (b['range'] is List && b['borderType'] != 'border-none') {
      for (final g in b['range'] as List) {
        final row = g is Map ? g['row'] : null, col = g is Map ? g['column'] : null;
        if (row is List && col is List && row.length > 1 && col.length > 1) {
          out.add(((row[0] as num).toInt(), (col[0] as num).toInt(), (row[1] as num).toInt(), (col[1] as num).toInt()));
        }
      }
    }
  }
  return out;
}

class _Styles {
  final fonts = <String>['<font><sz val="10"/><name val="Calibri"/></font>'];
  final fills = <String>['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  final formats = <String>[];
  final xfs = <String>['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];

  int _id(List<String> list, String xml) {
    final at = list.indexOf(xml);
    if (at >= 0) return at;
    list.add(xml);
    return list.length - 1;
  }

  final _known = <String, int>{};
  int of(Map cell, bool border) {
    final ct = cell['ct'];
    final fa = ct is Map ? '${ct['fa'] ?? 'General'}' : 'General';
    final key = [cell['bl'], cell['fs'], cell['ht'], cell['vt'], cell['tb'], cell['bg'], fa, border].join('|');
    return _known.putIfAbsent(key, () {
      final bg = '${cell['bg'] ?? ''}';
      final font = _id(fonts, '<font>${'${cell['bl']}' == '1' ? '<b/>' : ''}<sz val="${cell['fs'] ?? 10}"/><name val="Calibri"/></font>');
      final fill = RegExp(r'^#[0-9a-fA-F]{6}$').hasMatch(bg)
          ? _id(fills, '<fill><patternFill patternType="solid"><fgColor rgb="FF${bg.substring(1).toUpperCase()}"/></patternFill></fill>')
          : 0;
      final fmt = fa == 'General' ? 0 : 164 + _id(formats, fa);
      final h = switch ('${cell['ht']}') { '0' => ' horizontal="center"', '1' => ' horizontal="left"', '2' => ' horizontal="right"', _ => '' };
      final v = switch ('${cell['vt']}') { '1' => 'top', '2' => 'bottom', _ => 'center' };
      return _id(
          xfs,
          '<xf numFmtId="$fmt" fontId="$font" fillId="$fill" borderId="${border ? 1 : 0}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">'
          '<alignment$h vertical="$v"${'${cell['tb']}' == '2' ? ' wrapText="1"' : ''}/></xf>');
    });
  }

  String get xml => '$_head<styleSheet $_ns>'
      '${formats.isEmpty ? '' : '<numFmts count="${formats.length}">${[for (final (i, f) in formats.indexed) '<numFmt numFmtId="${164 + i}" formatCode="${_xml(f)}"/>'].join()}</numFmts>'}'
      '<fonts count="${fonts.length}">${fonts.join()}</fonts><fills count="${fills.length}">${fills.join()}</fills>'
      '<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>'
      '${[for (final s in ['left', 'right', 'top', 'bottom']) '<$s style="thin"><color rgb="FF000000"/></$s>'].join()}<diagonal/></border></borders>'
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
      '<cellXfs count="${xfs.length}">${xfs.join()}</cellXfs></styleSheet>';
}

String _sheetXml(BillGrid g, _Styles styles) {
  final config = g.config;
  Map part(String k) => config[k] is Map ? config[k] as Map : const {};
  final borders = borderRanges(config);
  bool bordered(int r, int c) => borders.any((b) => r >= b.$1 && r <= b.$3 && c >= b.$2 && c <= b.$4);
  final heights = part('rowlen'), hidden = part('rowhidden'), widths = part('columnlen');
  final keys = g.cells.keys.toList()..sort((a, b) => a.$1 != b.$1 ? a.$1 - b.$1 : a.$2 - b.$2);
  final rows = StringBuffer();
  var open = -1;
  for (final (r, c) in keys) {
    if (r != open) {
      if (open >= 0) rows.write('</row>');
      final h = heights['$r'];
      rows.write('<row r="${r + 1}"${h is num ? ' ht="${h * 0.75}" customHeight="1"' : ''}${hidden.containsKey('$r') ? ' hidden="1"' : ''}>');
      open = r;
    }
    final cell = g.get(r, c);
    final v = cellValue(cell);
    final f = g.formula(r, c);
    final at = '${cellAddress(r, c)}" s="${styles.of(cell is Map ? cell : const {}, bordered(r, c))}';
    if (f != null) {
      rows.write('<c r="$at"${v is num ? '' : ' t="str"'}><f>${_xml(f.substring(1))}</f><v>${_xml(v ?? '')}</v></c>');
    } else if (v is num) {
      rows.write('<c r="$at"><v>$v</v></c>');
    } else if (v == null || v == '') {
      rows.write('<c r="$at"/>');
    } else {
      rows.write('<c r="$at" t="inlineStr"><is><t xml:space="preserve">${_xml(v)}</t></is></c>');
    }
  }
  if (open >= 0) rows.write('</row>');
  final cols = widths.entries.where((e) => e.value is num && int.tryParse('${e.key}') != null).toList()
    ..sort((a, b) => int.parse('${a.key}') - int.parse('${b.key}'));
  final merges = [
    for (final m in part('merge').values)
      if (m is Map && m['rs'] is num && m['cs'] is num && ((m['rs'] as num) > 1 || (m['cs'] as num) > 1))
        '<mergeCell ref="${cellAddress((m['r'] as num).toInt(), (m['c'] as num).toInt())}:'
            '${cellAddress((m['r'] + m['rs'] - 1 as num).toInt(), (m['c'] + m['cs'] - 1 as num).toInt())}"/>',
  ];
  return '$_head<worksheet $_ns>'
      '${cols.isEmpty ? '' : '<cols>${[for (final e in cols) '<col min="${int.parse('${e.key}') + 1}" max="${int.parse('${e.key}') + 1}" width="${(e.value as num) / 7}" customWidth="1"/>'].join()}</cols>'}'
      '<sheetData>$rows</sheetData>'
      '${merges.isEmpty ? '' : '<mergeCells count="${merges.length}">${merges.join()}</mergeCells>'}</worksheet>';
}

String cellAddress(int r, int c) => '${columnName(c)}${r + 1}';

List<int> buildBillExcel(List<SheetMap> sheets) {
  final ordered = [...sheets]..sort((a, b) => ((a['order'] as num?) ?? 0).compareTo((b['order'] as num?) ?? 0));
  final styles = _Styles();
  final n = [for (var i = 1; i <= ordered.length; i++) i];
  final files = {
    for (final (i, s) in ordered.indexed) 'xl/worksheets/sheet${i + 1}.xml': _sheetXml(BillGrid(s), styles),
  };
  files.addAll({
    '[Content_Types].xml': '$_head<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        '${[for (final i in n) '<Override PartName="/xl/worksheets/sheet$i.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'].join()}</Types>',
    '_rels/.rels': '$_head<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="$_rel/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': '$_head<workbook $_ns xmlns:r="$_rel"><sheets>'
        '${[for (final (i, s) in ordered.indexed) '<sheet name="${_xml(s['name'] ?? 'Sheet${i + 1}')}" sheetId="${i + 1}" r:id="rId${i + 1}"/>'].join()}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>',
    'xl/_rels/workbook.xml.rels': '$_head<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '${[for (final i in n) '<Relationship Id="rId$i" Type="$_rel/worksheet" Target="worksheets/sheet$i.xml"/>'].join()}'
        '<Relationship Id="rId${n.length + 1}" Type="$_rel/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml': styles.xml,
  });
  final zip = Archive();
  files.forEach((name, body) {
    final bytes = utf8.encode(body);
    zip.addFile(ArchiveFile(name, bytes.length, bytes));
  });
  return ZipEncoder().encode(zip)!;
}

/// An uploaded workbook as bill sheets: values, formulas and merged cells.
List<SheetMap> sheetsFromExcel(List<XlsxSheet> workbook) => [
      for (final (order, s) in workbook.indexed)
        () {
          final b = SheetBuilder('sheet_${order + 1}', s.name, order);
          for (final (r, row) in s.rows.indexed) {
            for (final (c, value) in row.indexed) {
              final n = num.tryParse(value);
              final f = s.formulas['$r:$c'];
              if (value.isEmpty && f == null) continue;
              b.set(r, c, n != null && '$n' == value ? n : value);
            }
          }
          for (final (r1, c1, r2, c2) in s.merges) {
            b.merge(r1, c1, r2, c2);
          }
          final sheet = b.build(s.rows.isEmpty ? 0 : s.rows.first.length);
          final grid = BillGrid(sheet);
          s.formulas.forEach((at, f) {
            final [r, c] = at.split(':').map(int.parse).toList();
            grid.putFormula(r, c, '=$f');
          });
          return sheet;
        }(),
    ];

/// A .csv file as one bill sheet.
List<SheetMap> sheetsFromCsv(String text) {
  final rows = <List<String>>[[]];
  var cell = '', quoted = false;
  for (var i = 0; i < text.length; i++) {
    final ch = text[i];
    if (quoted) {
      if (ch != '"') {
        cell += ch;
      } else if (i + 1 < text.length && text[i + 1] == '"') {
        cell += '"';
        i++;
      } else {
        quoted = false;
      }
    } else if (ch == '"') {
      quoted = true;
    } else if (ch == ',' || ch == '\n') {
      rows.last.add(cell.trim());
      cell = '';
      if (ch == '\n') rows.add([]);
    } else {
      cell += ch;
    }
  }
  rows.last.add(cell.trim());
  return sheetsFromExcel([XlsxSheet('Sheet1', rows, const [], const {})]);
}
