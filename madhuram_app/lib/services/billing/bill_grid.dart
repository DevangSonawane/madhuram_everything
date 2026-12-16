// Cells of one bill sheet, stored the way the web's sheet editor stores them.
import 'sheet_builder.dart';

typedef SheetMap = Map<String, dynamic>;

dynamic cellValue(dynamic cell) {
  if (cell is! Map) return cell;
  final ct = cell['ct'];
  if (ct is Map && ct['s'] is List) return (ct['s'] as List).map((p) => p is Map ? p['v'] ?? '' : '').join();
  return cell['v'];
}

num? cellNumber(dynamic cell) {
  final v = cellValue(cell);
  if (v is num) return v;
  if (v == null || v == '') return null;
  final raw = '$v'.replaceAll(',', '').trim();
  return raw.isEmpty ? 0 : num.tryParse(raw);
}

String cellText(dynamic cell) => '${cellValue(cell) ?? ''}'.trim();

dynamic _copy(dynamic v) => switch (v) {
      Map() => <String, dynamic>{for (final e in v.entries) '${e.key}': _copy(e.value)},
      List() => <dynamic>[for (final e in v) _copy(e)],
      _ => v,
    };

/// A deep copy with every sheet in cell-list form, as the API stores it.
List<SheetMap> storableSheets(dynamic sheets) => [
      for (final s in sheets is List ? sheets : const [])
        if (s is Map)
          () {
            final out = _copy(s) as SheetMap;
            final data = out.remove('data');
            if (data is List) {
              out['celldata'] = [
                for (final (r, row) in data.indexed)
                  for (final (c, cell) in (row is List ? row : const []).indexed)
                    if (cell != null) {'r': r, 'c': c, 'v': cell},
              ];
              out['row'] = data.length;
              if (data.isNotEmpty && data.first is List && (data.first as List).isNotEmpty) {
                out['column'] = (data.first as List).length;
              }
            }
            return out;
          }(),
    ];

class BillGrid {
  final SheetMap sheet;
  final cells = <(int, int), Map>{};
  int maxRow = 0, maxCol = 0;

  BillGrid(this.sheet) {
    if (sheet['celldata'] is! List) sheet['celldata'] = <dynamic>[];
    for (final c in sheet['celldata'] as List) {
      if (c is Map) _index(c);
    }
  }

  void _index(Map c) {
    final r = (c['r'] as num).toInt(), col = (c['c'] as num).toInt();
    cells[(r, col)] = c;
    if (r > maxRow) maxRow = r;
    if (col > maxCol) maxCol = col;
  }

  String get name => '${sheet['name'] ?? ''}';
  SheetMap get config => sheet['config'] is Map ? Map<String, dynamic>.from(sheet['config'] as Map) : const {};
  List<int> get rows => (cells.keys.map((k) => k.$1).toSet().toList())..sort();

  dynamic get(int r, int c) => cells[(r, c)]?['v'];
  String? formula(int r, int c) {
    final v = get(r, c);
    final f = v is Map ? v['f'] : null;
    return f is String && f.startsWith('=') ? f : null;
  }

  Map<String, dynamic> _cell(int r, int c) {
    var entry = cells[(r, c)];
    if (entry == null) {
      entry = <String, dynamic>{'r': r, 'c': c, 'v': <String, dynamic>{}};
      sheet['celldata'] = [...sheet['celldata'] as List, entry];
      _index(entry);
    }
    final v = entry['v'];
    if (v is Map<String, dynamic>) return v;
    return entry['v'] = v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{if (v != null) 'v': v, 'm': '${v ?? ''}'};
  }

  /// Writes a plain value, keeping the cell's formatting and merge.
  void put(int r, int c, dynamic value) {
    final cell = _cell(r, c)..remove('f');
    final ct = cell['ct'];
    final fa = ct is Map ? ct['fa'] ?? 'General' : 'General';
    cell
      ..['v'] = value
      ..['m'] = value == null || value == '' ? '' : formatCell(value, '$fa')
      ..['ct'] = {'fa': fa, 't': value is num ? 'n' : 'g'};
  }

  void putFormula(int r, int c, String formula) {
    final cell = _cell(r, c);
    final ct = cell['ct'];
    cell
      ..['f'] = formula
      ..['ct'] = {'fa': ct is Map ? ct['fa'] ?? 'General' : 'General', 't': 'n'};
  }
}

String formatCell(dynamic value, String? format) {
  if (value is! num || format == null || !format.contains('0.00')) return '$value';
  final parts = value.abs().toStringAsFixed(2).split('.');
  final whole = format.contains(',')
      ? parts[0].replaceAllMapped(RegExp(r'\B(?=(\d{3})+(?!\d))'), (_) => ',')
      : parts[0];
  return '${value < 0 ? '-' : ''}$whole.${parts[1]}';
}

num roundTo(num v, int places) => tidy(num.parse(v.toStringAsFixed(places)));
