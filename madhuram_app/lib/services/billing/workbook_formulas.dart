// Recalculates every formula in a bill, across its tabs, ported from the web app's
// workbookFormulas.js. Formulas it does not know keep the value the sheet already shows.
import 'dart:math';

import 'bill_grid.dart';
import 'sheet_builder.dart';

const _errors = {'#VALUE!', '#REF!', '#NAME?', '#DIV/0!', '#NUM!', '#N/A', '#NULL!', '#ERROR!'};
bool _isError(dynamic v) => v is String && _errors.contains(v);

class _FormulaError implements Exception {
  final String code;
  const _FormulaError(this.code);
}

class _Unsupported implements Exception {
  const _Unsupported();
}

num _num(dynamic v) {
  if (v == null || v == '') return 0;
  if (v is num) return v;
  if (v is bool) return v ? 1 : 0;
  if (_isError(v)) throw _FormulaError(v as String);
  final s = '$v'.trim();
  if (s.isEmpty) return 0;
  return num.tryParse(s) ?? (throw const _FormulaError('#VALUE!'));
}

String _text(dynamic v) {
  if (v == null) return '';
  if (_isError(v)) throw _FormulaError(v as String);
  if (v is bool) return v ? 'TRUE' : 'FALSE';
  return v is num ? '${tidy(v)}' : '$v';
}

bool _truthy(dynamic v) {
  if (v is bool) return v;
  if (v is String && !_isError(v)) {
    final s = v.trim().toUpperCase();
    if (s == 'TRUE') return true;
    if (s == 'FALSE' || s.isEmpty) return false;
  }
  return _num(v) != 0;
}

bool _compare(dynamic left, dynamic right, String op) {
  dynamic a = left ?? '', b = right ?? '';
  if (a == '' && b is num) a = 0;
  if (b == '' && a is num) b = 0;
  if (a is String) a = a.toUpperCase();
  if (b is String) b = b.toUpperCase();
  if (op == '=') return a == b;
  if (op == '<>') return a != b;
  // Excel orders numbers before text before logical values.
  int rank(dynamic v) => v is num ? 0 : v is String ? 1 : 2;
  final order = rank(a) != rank(b)
      ? rank(a) - rank(b)
      : a is num
          ? a.compareTo(b as num)
          : '$a'.compareTo('$b');
  return switch (op) { '<' => order < 0, '>' => order > 0, '<=' => order <= 0, _ => order >= 0 };
}

dynamic _input(dynamic v) {
  if (v is! String) return v;
  final s = v.trim();
  if (s.isEmpty) return null;
  return num.tryParse(s) ?? v;
}

class _Sheet {
  final Object? id;
  final BillGrid grid;
  final List<List<dynamic>> values;
  _Sheet(this.id, this.grid)
      : values = List.generate(grid.maxRow + 1, (_) => List<dynamic>.filled(grid.maxCol + 1, null)) {
    grid.cells.forEach((at, c) => values[at.$1][at.$2] = cellValue(c['v']));
  }
  dynamic at(int r, int c) => r < values.length && c < values[r].length ? values[r][c] : null;
}

class _Range {
  final _Sheet sheet;
  final int r1, c1, r2, c2;
  const _Range(this.sheet, this.r1, this.c1, this.r2, this.c2);
  dynamic valueAt(int r, int c) => _input(sheet.at(r1 + r, c1 + c));
  void each(void Function(dynamic v, int r, int c) run) {
    final lastRow = min(r2, sheet.values.length - 1);
    for (var r = r1; r <= lastRow; r++) {
      final lastCol = min(c2, sheet.values[r].length - 1);
      for (var c = c1; c <= lastCol; c++) {
        run(_input(sheet.values[r][c]), r - r1, c - c1);
      }
    }
  }
}

class _Env {
  final _Sheet sheet;
  final Map<String, _Sheet> byName;
  const _Env(this.sheet, this.byName);
  _Sheet find(String? name) =>
      name == null ? sheet : byName[name.toUpperCase()] ?? (throw const _FormulaError('#REF!'));
}

typedef _Node = dynamic Function(_Env env);

List<dynamic> _flat(List<dynamic> args) {
  final out = <dynamic>[];
  for (final a in args) {
    a is _Range ? a.each((v, _, _) => out.add(v)) : out.add(a);
  }
  return out;
}

Iterable<num> _numbers(List<dynamic> args) => _flat(args).whereType<num>();

num _scaled(List<dynamic> a, num Function(num magnitude) run) {
  final factor = pow(10, a.length > 1 ? _num(a[1]) : 0);
  final n = _num(a[0]) * factor;
  return n.sign * run(n.abs()) / factor;
}

bool Function(dynamic) _criteria(dynamic criteria) {
  if (criteria is num) return (v) => v is num && v == criteria;
  final m = RegExp(r'^(<=|>=|<>|=|<|>)?(.*)$').firstMatch(_text(criteria))!;
  final op = m[1] ?? '=';
  final dynamic target = m[2]!.trim().isEmpty ? m[2] : num.tryParse(m[2]!.trim()) ?? m[2];
  return (v) {
    final c = target is num && v is String ? num.tryParse(v.trim()) ?? v : v;
    if (target is num && c is! num) return op == '<>';
    return _compare(c ?? '', target, op);
  };
}

final Map<String, dynamic Function(List<dynamic>)> _functions = {
  'SUM': (a) => _flat(a).fold<num>(0, (t, v) {
        if (_isError(v)) throw _FormulaError(v as String);
        return v is num ? t + v : t;
      }),
  'MIN': (a) => _numbers(a).fold<num?>(null, (t, v) => t == null ? v : min(t, v)) ?? 0,
  'MAX': (a) => _numbers(a).fold<num?>(null, (t, v) => t == null ? v : max(t, v)) ?? 0,
  'AVERAGE': (a) {
    final n = _numbers(a).toList();
    if (n.isEmpty) throw const _FormulaError('#DIV/0!');
    return n.reduce((x, y) => x + y) / n.length;
  },
  'COUNT': (a) => _numbers(a).length,
  'ABS': (a) => _num(a[0]).abs(),
  'INT': (a) => _num(a[0]).floor(),
  'ROUND': (a) => _scaled(a, (m) => (m + 1e-9).round()),
  'ROUNDUP': (a) => _scaled(a, (m) => (m - 1e-9).ceil()),
  'ROUNDDOWN': (a) => _scaled(a, (m) => (m + 1e-9).floor()),
  'SUMIF': (a) {
    final range = a[0];
    if (range is! _Range) throw const _FormulaError('#VALUE!');
    final target = a.length > 2 && a[2] is _Range ? a[2] as _Range : range;
    final matches = _criteria(a[1]);
    num total = 0;
    range.each((v, r, c) {
      if (!matches(v)) return;
      final summed = target.valueAt(r, c);
      if (summed is num) total += summed;
    });
    return total;
  },
  'AND': (a) => _flat(a).every(_truthy),
  'OR': (a) => _flat(a).any(_truthy),
  'NOT': (a) => !_truthy(a[0]),
  'CONCATENATE': (a) => _flat(a).map(_text).join(),
};

int _column(String letters) => letters.codeUnits.fold(0, (t, ch) => t * 26 + ch - 64) - 1;

(int, int) _cellLabel(String label) {
  final m = RegExp(r'^([A-Z]+)(\d+)$').firstMatch(label.replaceAll(r'$', ''))!;
  return (int.parse(m[2]!) - 1, _column(m[1]!));
}

final _space = RegExp(r'\s+');
final _number = RegExp(r'(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?');
final _string = RegExp('"((?:[^"]|"")*)"');
final _call = RegExp(r'([A-Za-z][A-Za-z0-9.]*)\(');
final _ref = RegExp(
    r"(?:'((?:[^']|'')+)'!|([A-Za-z_][A-Za-z0-9_.]*)!)?(\$?[A-Z]{1,3}\$?\d+)(?::(\$?[A-Z]{1,3}\$?\d+))?");
final _bool = RegExp(r'(TRUE|FALSE)\b', caseSensitive: false);
final _op = RegExp(r'<=|>=|<>|[-+*/^&=<>(),%]');

class _Compiler {
  final String text;
  int _at = 0;
  _Compiler(this.text);

  Match? _take(RegExp pattern) {
    final space = _space.matchAsPrefix(text, _at);
    if (space != null) _at = space.end;
    final m = pattern.matchAsPrefix(text, _at);
    if (m != null) _at = m.end;
    return m;
  }

  bool _is(String op) {
    final was = _at;
    if (_take(_op)?[0] == op) return true;
    _at = was;
    return false;
  }

  String? _any(Set<String> ops) => ops.where(_is).firstOrNull;

  _Node compile() {
    final root = _comparison();
    _take(_space);
    if (_at != text.length) throw const _Unsupported();
    return root;
  }

  _Node _comparison() {
    var node = _concat();
    for (var op = _any(const {'=', '<>', '<', '>', '<=', '>='}); op != null; op = _any(const {'=', '<>', '<', '>', '<=', '>='})) {
      final left = node, right = _concat(), o = op;
      node = (env) {
        final a = left(env), b = right(env);
        if (_isError(a)) throw _FormulaError(a as String);
        if (_isError(b)) throw _FormulaError(b as String);
        return _compare(a, b, o);
      };
    }
    return node;
  }

  _Node _concat() {
    var node = _additive();
    while (_is('&')) {
      final left = node, right = _additive();
      node = (env) => _text(left(env)) + _text(right(env));
    }
    return node;
  }

  _Node _additive() {
    var node = _multiplicative();
    for (var op = _any(const {'+', '-'}); op != null; op = _any(const {'+', '-'})) {
      final left = node, right = _multiplicative();
      node = op == '+' ? (env) => _num(left(env)) + _num(right(env)) : (env) => _num(left(env)) - _num(right(env));
    }
    return node;
  }

  _Node _multiplicative() {
    var node = _power();
    for (var op = _any(const {'*', '/'}); op != null; op = _any(const {'*', '/'})) {
      final left = node, right = _power();
      node = op == '*'
          ? (env) => _num(left(env)) * _num(right(env))
          : (env) {
              final divisor = _num(right(env));
              if (divisor == 0) throw const _FormulaError('#DIV/0!');
              return _num(left(env)) / divisor;
            };
    }
    return node;
  }

  _Node _power() {
    var node = _unary();
    while (_is('^')) {
      final left = node, right = _unary();
      node = (env) => pow(_num(left(env)), _num(right(env)));
    }
    return node;
  }

  _Node _unary() {
    if (_is('-')) {
      final inner = _unary();
      return (env) => -_num(inner(env));
    }
    if (_is('+')) {
      final inner = _unary();
      return (env) => _num(inner(env));
    }
    var node = _primary();
    while (_is('%')) {
      final inner = node;
      node = (env) => _num(inner(env)) / 100;
    }
    return node;
  }

  _Node _primary() {
    if (_is('(')) {
      final inner = _comparison();
      if (!_is(')')) throw const _Unsupported();
      return inner;
    }
    if (_take(_string) case final m?) {
      final value = m[1]!.replaceAll('""', '"');
      return (_) => value;
    }
    if (_take(_call) case final m?) return _function(m[1]!.toUpperCase());
    if (_take(_ref) case final m?) {
      final name = m[1]?.replaceAll("''", "'") ?? m[2];
      final (r, c) = _cellLabel(m[3]!);
      if (m[4] == null) return (env) => _input(env.find(name).at(r, c));
      final (r2, c2) = _cellLabel(m[4]!);
      return (env) => _Range(env.find(name), min(r, r2), min(c, c2), max(r, r2), max(c, c2));
    }
    if (_take(_bool) case final m?) {
      final value = m[1]!.toUpperCase() == 'TRUE';
      return (_) => value;
    }
    if (_take(_number) case final m?) {
      final value = num.parse(m[0]!.startsWith('.') ? '0${m[0]}' : m[0]!);
      return (_) => value;
    }
    throw const _Unsupported();
  }

  _Node _function(String name) {
    final args = <_Node>[];
    if (!_is(')')) {
      do {
        args.add(_comparison());
      } while (_is(','));
      if (!_is(')')) throw const _Unsupported();
    }
    if (name == 'IF') {
      return (env) {
        final test = args[0](env);
        if (_isError(test)) throw _FormulaError(test as String);
        if (_truthy(test)) return args.length > 1 ? args[1](env) : true;
        return args.length > 2 ? args[2](env) : false;
      };
    }
    final run = _functions[name];
    if (run == null) throw const _Unsupported();
    return (env) => run([for (final a in args) a(env)]);
  }
}

final _cache = <String, _Node?>{};
_Node? _compiled(String formula) => _cache.putIfAbsent(formula, () {
      try {
        return _Compiler(formula.substring(1).trim()).compile();
      } on _Unsupported {
        return null;
      }
    });

final _plainRef = RegExp(r"^=(?:'?([^'!]+)'?!)?\$?([A-Z]+)\$?(\d+)$");

dynamic _clean(dynamic v) {
  if (v is num) return v.isFinite ? tidy(num.parse(v.toStringAsPrecision(12))) : '#NUM!';
  if (v is bool) return v ? 'TRUE' : 'FALSE';
  return v ?? '';
}

/// Recalculates the sheets in place.
void recalculate(List<BillGrid> grids) {
  final sheets = [for (final g in grids) _Sheet(g.sheet['id'], g)]
    ..sort((a, b) => ((a.grid.sheet['order'] as num?) ?? 0).compareTo((b.grid.sheet['order'] as num?) ?? 0));
  final byName = {for (final s in sheets) s.grid.name.toUpperCase(): s};
  final formulas = <(_Sheet, _Env, int, int, _Node)>[];
  for (final s in sheets) {
    final env = _Env(s, byName);
    final keys = s.grid.cells.keys.toList()..sort((a, b) => a.$1 != b.$1 ? a.$1 - b.$1 : a.$2 - b.$2);
    for (final (r, c) in keys) {
      final f = s.grid.formula(r, c);
      if (f == null) continue;
      final plain = _plainRef.firstMatch(f);
      _Node? node;
      if (plain != null) {
        final row = int.parse(plain[3]!) - 1, col = _column(plain[2]!);
        node = (env) {
          final v = env.find(plain[1]).at(row, col);
          return v == null || v == '' ? 0 : v;
        };
      } else {
        node = _compiled(f);
      }
      if (node != null) formulas.add((s, env, r, c, node));
    }
  }
  // A cell can depend on one further right or further down, so repeat until nothing changes.
  for (var pass = 0; pass < 6; pass++) {
    var changed = false;
    for (final (s, env, r, c, node) in formulas) {
      dynamic v;
      try {
        v = node(env);
        if (v is _Range) v = v.valueAt(0, 0);
      } on _FormulaError catch (e) {
        v = e.code;
      } on RangeError {
        v = '#VALUE!';
      }
      v = _clean(v);
      if (s.values[r][c] != v) {
        s.values[r][c] = v;
        changed = true;
      }
    }
    if (!changed) break;
  }
  for (final (s, _, r, c, _) in formulas) {
    final cell = s.grid.get(r, c) as Map;
    final v = s.values[r][c];
    if (cell['v'] == v && cell['m'] != null) continue;
    final ct = cell['ct'];
    cell['v'] = v;
    cell['m'] = formatCell(v, ct is Map ? '${ct['fa']}' : null);
  }
}
