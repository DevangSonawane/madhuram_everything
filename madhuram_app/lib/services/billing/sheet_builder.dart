// Shared pieces for the builder-specific bill workbooks, ported from the web app's
// billSheetBuilder.js. Sheets use the web editor's cell-list format, so a bill made on
// either side opens on the other.
// ignore_for_file: constant_identifier_names
import '../../components/parity/parity_kit.dart';

abstract final class COMPANY {
  static const name = 'Madhuram Enterprises';
  static const address = '401, SUJATA BLDG, RAM NAGAR, OPP PARWANA BLDG, BORIVALI WEST. MUMBAI - 400092';
  static const contact = 'Cell no. +919819408257, Email Id manish.plumbing@gmail.com';
  static const website = 'Website: www.madhuramrealtors.com';
  static const gstin = '27AESPN7117D1ZA';
  static const pan = 'AESPN7117D';
  static const pf = 'KDMAL1528370000';
  static const esic = '35000379650001009';
  static const ptr = '27501078216P';
  static const mlwf = 'MUMUMM000664';
}

// The web's sheet engine reads a blank cell as text in arithmetic, while SUM() counts it as 0,
// so every single-cell reference in arithmetic is wrapped in SUM().
const AMOUNT_FORMAT = '#,##0.00';
const HEADER_BG = '#f2f2f2';
const INPUT_BG = '#fff2cc';

String columnName(int index) {
  var name = '';
  for (var n = index + 1; n > 0; n = (n - 1) ~/ 26) {
    name = String.fromCharCode(65 + (n - 1) % 26) + name;
  }
  return name;
}

class SheetBuilder {
  final Map<String, dynamic> sheet;
  final _cells = <(int, int), Map<String, dynamic>>{};
  int _maxRow = 0;

  SheetBuilder(String id, String name, int order)
      : sheet = {
          'id': id,
          'name': name,
          'order': order,
          'status': order == 0 ? 1 : 0,
          'config': <String, dynamic>{
            'merge': <String, dynamic>{},
            'borderInfo': <dynamic>[],
            'columnlen': <String, dynamic>{},
            'rowlen': <String, dynamic>{},
          },
        };

  Map<String, dynamic> get _config => sheet['config'] as Map<String, dynamic>;

  SheetBuilder set(int r, int c, dynamic value,
      {bool bold = false, int? size, String? align, String? valign, bool wrap = false, String? bg, String? format, String? display}) {
    final formula = value is String && value.startsWith('=');
    final fa = format ?? 'General';
    final cell = <String, dynamic>{
      if (formula) ...{
        'f': value,
        'ct': {'fa': fa, 't': 'n'},
      } else ...{
        'v': value,
        'm': value == '' || value == null ? '' : display ?? '$value',
        'ct': {'fa': fa, 't': value is num ? 'n' : 'g'},
      },
      if (bold) 'bl': 1,
      if (size != null) 'fs': size,
      if (align != null) 'ht': const {'center': 0, 'left': 1, 'right': 2}[align],
      'vt': valign == 'top' ? 1 : 0,
      if (wrap) 'tb': '2',
      if (bg != null) 'bg': bg,
    };
    (_cells[(r, c)] ??= {}).addAll(cell);
    if (r > _maxRow) _maxRow = r;
    return this;
  }

  SheetBuilder merge(int r1, int c1, int r2, int c2) {
    final rs = r2 - r1 + 1, cs = c2 - c1 + 1;
    (_config['merge'] as Map)['${r1}_$c1'] = {'r': r1, 'c': c1, 'rs': rs, 'cs': cs};
    for (var r = r1; r <= r2; r++) {
      for (var c = c1; c <= c2; c++) {
        (_cells[(r, c)] ??= {})['mc'] = {'r': r1, 'c': c1, if (r == r1 && c == c1) ...{'rs': rs, 'cs': cs}};
      }
    }
    return this;
  }

  SheetBuilder border(int r1, int c1, int r2, int c2) {
    (_config['borderInfo'] as List).add({
      'rangeType': 'range',
      'borderType': 'border-all',
      'style': 1,
      'color': '#000000',
      'range': [
        {
          'row': [r1, r2],
          'column': [c1, c2],
        },
      ],
    });
    return this;
  }

  SheetBuilder height(int r, num value) {
    (_config['rowlen'] as Map)['$r'] = value;
    return this;
  }

  SheetBuilder hideRow(int r) {
    ((_config['rowhidden'] ??= <String, dynamic>{}) as Map)['$r'] = 0;
    return this;
  }

  SheetBuilder widths(List<int> list) {
    for (final (i, w) in list.indexed) {
      (_config['columnlen'] as Map)['$i'] = w;
    }
    return this;
  }

  Map<String, dynamic> build(int columnCount) => {
        ...sheet,
        'row': _maxRow + 30,
        'column': columnCount < 26 ? 26 : columnCount,
        'celldata': [
          for (final e in _cells.entries) {'r': e.key.$1, 'c': e.key.$2, 'v': e.value},
        ],
      };
}

String text(dynamic value) => value == null ? '' : '$value'.trim();

/// A number, or '' when there is none. Whole numbers stay integers, as in the web's JSON.
dynamic toNumberOrBlank(dynamic value) {
  if (value == '' || value == null) return '';
  final raw = '$value'.replaceAll(',', '').trim();
  if (raw.isEmpty) return 0;
  final n = num.tryParse(raw);
  return n == null || !n.isFinite ? '' : tidy(n);
}

num tidy(num n) => n == n.roundToDouble() && n.abs() < 1e15 ? n.round() : n;

class BoqLine {
  final int srNo;
  final String itemNo, description, section, unit;
  final dynamic quantity, rate;
  const BoqLine(this.srNo, this.itemNo, this.description, this.section, this.unit, this.quantity, this.rate);
}

class BoqGroup {
  final String section;
  final List<BoqLine> items;
  const BoqGroup(this.section, this.items);
}

/// The BOQ in order, numbered, split wherever its section changes.
List<BoqGroup> boqGroups(List<Map<String, dynamic>> boqItems) {
  final groups = <BoqGroup>[];
  var srNo = 0;
  for (final i in boqItems) {
    final description = pickFirst([i['description'], i['item_name'], i['name']]);
    if (description.isEmpty) continue;
    final line = BoqLine(
      ++srNo,
      text(i['item_no'] ?? i['itemNo'] ?? i['sap_no']),
      description,
      pickFirst([i['category'], i['section']]),
      pickFirst([i['unit'], i['uom']]),
      toNumberOrBlank(i['quantity'] ?? i['qty']),
      toNumberOrBlank(i['rate'] ?? i['unit_price']),
    );
    if (groups.isEmpty || groups.last.section != line.section) groups.add(BoqGroup(line.section, []));
    groups.last.items.add(line);
  }
  return groups;
}

extension EachIndexed<T> on List<T> {
  void eachI(void Function(T item, int index) run) {
    for (var i = 0; i < length; i++) {
      run(this[i], i);
    }
  }
}
