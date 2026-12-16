// The scrolling grid of a bill sheet. Only the cells on screen are painted, so sheets with
// a hundred columns stay smooth.
import 'dart:math';

import 'package:flutter/material.dart';

import '../../services/billing/bill_excel.dart';
import '../../services/billing/bill_grid.dart';
import '../../services/billing/sheet_builder.dart';

const _headW = 38.0, _headH = 22.0;

/// Pixel edges of every row and column, with merges resolved.
class SheetGeometry {
  final List<double> x, y;
  final Map<(int, int), (int, int)> mergeRoot = {};
  final Map<(int, int), (int, int)> mergeSize = {};
  final List<(int, int, int, int)> borders;

  SheetGeometry._(this.x, this.y, this.borders);

  factory SheetGeometry(BillGrid g) {
    final config = g.config;
    Map part(String k) => config[k] is Map ? config[k] as Map : const {};
    final widths = part('columnlen'), heights = part('rowlen');
    final hiddenRows = part('rowhidden'), hiddenCols = part('colhidden');
    final cols = max(g.maxCol + 2, 12), rows = g.maxRow + 12;
    double size(dynamic v, double fallback) => v is num ? v.toDouble() : fallback;
    final x = [_headW];
    for (var c = 0; c < cols; c++) {
      x.add(x.last + (hiddenCols.containsKey('$c') ? 0 : size(widths['$c'], 73)));
    }
    final y = [_headH];
    final tall = <int, double>{};
    g.cells.forEach((at, cell) {
      final v = cell['v'];
      if (v is! Map || '${v['tb']}' != '2' || v['mc'] != null || at.$2 >= cols) return;
      final lines = (cellText(v).length * 6.2 / max(x[at.$2 + 1] - x[at.$2] - 6, 20)).ceil();
      tall[at.$1] = max(tall[at.$1] ?? 0, lines * 14 + 6);
    });
    for (var r = 0; r < rows; r++) {
      y.add(y.last + (hiddenRows.containsKey('$r') ? 0 : size(heights['$r'], max(tall[r] ?? 0, 22))));
    }
    final out = SheetGeometry._(x, y, borderRanges(config));
    for (final m in part('merge').values) {
      if (m is! Map || m['r'] is! num || m['rs'] is! num) continue;
      final r = (m['r'] as num).toInt(), c = (m['c'] as num).toInt();
      final rs = (m['rs'] as num).toInt(), cs = (m['cs'] as num).toInt();
      out.mergeSize[(r, c)] = (rs, cs);
      for (var i = r; i < r + rs; i++) {
        for (var j = c; j < c + cs; j++) {
          out.mergeRoot[(i, j)] = (r, c);
        }
      }
    }
    return out;
  }

  int _at(List<double> edges, double v) {
    var lo = 0, hi = edges.length - 2;
    while (lo < hi) {
      final mid = (lo + hi + 1) >> 1;
      edges[mid] <= v ? lo = mid : hi = mid - 1;
    }
    return lo;
  }

  int rowAt(double v) => _at(y, v);
  int colAt(double v) => _at(x, v);

  Rect rect(int r, int c) {
    final (rs, cs) = mergeSize[(r, c)] ?? (1, 1);
    return Rect.fromLTRB(x[min(c, x.length - 1)], y[min(r, y.length - 1)], x[min(c + cs, x.length - 1)], y[min(r + rs, y.length - 1)]);
  }
}

class BillSheetView extends StatefulWidget {
  final BillGrid grid;
  final (int, int) selected;
  final double zoom;

  /// Changes whenever cell values change.
  final int revision;
  final void Function(int r, int c) onTap;
  const BillSheetView({
    super.key,
    required this.grid,
    required this.selected,
    required this.zoom,
    required this.revision,
    required this.onTap,
  });

  @override
  State<BillSheetView> createState() => _BillSheetViewState();
}

class _BillSheetViewState extends State<BillSheetView> {
  final _h = ScrollController(), _v = ScrollController();
  late SheetGeometry _geometry = SheetGeometry(widget.grid);

  @override
  void didUpdateWidget(BillSheetView old) {
    super.didUpdateWidget(old);
    if (old.grid != widget.grid || old.revision != widget.revision) _geometry = SheetGeometry(widget.grid);
  }

  @override
  void dispose() {
    _h.dispose();
    _v.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => LayoutBuilder(
        builder: (context, box) => ColoredBox(
          color: Colors.white,
          child: SingleChildScrollView(
            controller: _v,
            child: SingleChildScrollView(
              controller: _h,
              scrollDirection: Axis.horizontal,
              child: GestureDetector(
                onTapUp: (d) {
                  final p = d.localPosition / widget.zoom;
                  // Taps on the fixed row and column labels are not cells.
                  if (p.dx * widget.zoom - _h.offset < _headW * widget.zoom ||
                      p.dy * widget.zoom - _v.offset < _headH * widget.zoom) {
                    return;
                  }
                  final at = (_geometry.rowAt(p.dy), _geometry.colAt(p.dx));
                  final (r, c) = _geometry.mergeRoot[at] ?? at;
                  widget.onTap(r, c);
                },
                child: CustomPaint(
                  size: Size(_geometry.x.last, _geometry.y.last) * widget.zoom,
                  painter: _SheetPainter(widget, _geometry, _h, _v, box.biggest),
                ),
              ),
            ),
          ),
        ),
      );
}

class _SheetPainter extends CustomPainter {
  final BillSheetView view;
  final SheetGeometry geo;
  final ScrollController h, v;
  final Size viewport;
  _SheetPainter(this.view, this.geo, this.h, this.v, this.viewport) : super(repaint: Listenable.merge([h, v]));

  static final _gridLine = Paint()
    ..color = const Color(0xFFE2E8F0)
    ..style = PaintingStyle.stroke;
  static final _border = Paint()
    ..color = const Color(0xFF334155)
    ..style = PaintingStyle.stroke;

  void _text(Canvas canvas, Rect box, String text,
      {bool bold = false, double size = 10, int align = 1, bool wrap = false, bool top = false, Color color = const Color(0xFF0F172A)}) {
    if (text.isEmpty || box.width < 4 || box.height < 4) return;
    final p = TextPainter(
      text: TextSpan(
          text: text,
          style: TextStyle(fontSize: size + 2, color: color, fontWeight: bold ? FontWeight.w700 : FontWeight.w400, height: 1.15)),
      textDirection: TextDirection.ltr,
      textAlign: const [TextAlign.center, TextAlign.left, TextAlign.right][align],
      maxLines: wrap ? null : 1,
    )..layout(minWidth: max(0, box.width - 6), maxWidth: wrap ? max(0, box.width - 6) : double.infinity);
    final dx = align == 1 || wrap ? box.left + 3 : align == 2 ? box.right - 3 - p.width : box.center.dx - p.width / 2;
    final dy = top || p.height > box.height ? box.top + 2 : box.center.dy - p.height / 2;
    canvas
      ..save()
      ..clipRect(box);
    p.paint(canvas, Offset(dx, dy));
    canvas.restore();
    p.dispose();
  }

  @override
  void paint(Canvas canvas, Size size) {
    final zoom = view.zoom;
    canvas.scale(zoom);
    final left = (h.hasClients ? h.offset : 0.0) / zoom, top = (v.hasClients ? v.offset : 0.0) / zoom;
    final window = Rect.fromLTWH(left, top, viewport.width / zoom, viewport.height / zoom);
    canvas
      ..save()
      ..clipRect(window);
    final r1 = geo.rowAt(window.top + _headH), r2 = geo.rowAt(window.bottom);
    final c1 = geo.colAt(window.left + _headW), c2 = geo.colAt(window.right);
    final g = view.grid;
    final drawn = <(int, int)>{};
    for (var r = r1; r <= r2; r++) {
      if (geo.y[r + 1] == geo.y[r]) continue;
      for (var c = c1; c <= c2; c++) {
        final root = geo.mergeRoot[(r, c)] ?? (r, c);
        if (!drawn.add(root)) continue;
        final box = geo.rect(root.$1, root.$2);
        final cell = g.get(root.$1, root.$2);
        final map = cell is Map ? cell : const {};
        final bg = RegExp(r'^#([0-9a-fA-F]{6})$').firstMatch('${map['bg'] ?? ''}');
        if (bg != null) canvas.drawRect(box, Paint()..color = Color(0xFF000000 | int.parse(bg[1]!, radix: 16)));
        final bordered = geo.borders.any((b) => r >= b.$1 && r <= b.$3 && c >= b.$2 && c <= b.$4);
        canvas.drawRect(box, bordered ? _border : _gridLine);
        if (cell == null) continue;
        final value = cellValue(cell);
        final ht = int.tryParse('${map['ht']}');
        _text(
          canvas,
          box,
          value == null ? '' : map['m'] is String && value is num ? '${map['m']}' : '$value',
          bold: '${map['bl']}' == '1',
          size: map['fs'] is num ? (map['fs'] as num).toDouble() : 10,
          align: ht != null && ht >= 0 && ht <= 2 ? ht : value is num ? 2 : 1,
          wrap: '${map['tb']}' == '2',
          top: '${map['vt']}' == '1',
        );
      }
    }
    final (sr, sc) = view.selected;
    if (sr < geo.y.length - 1 && sc < geo.x.length - 1) {
      canvas.drawRect(
          geo.rect(sr, sc).deflate(1),
          Paint()
            ..color = const Color(0xFF2563EB)
            ..strokeWidth = 2
            ..style = PaintingStyle.stroke);
    }
    final head = Paint()..color = const Color(0xFFF1F5F9);
    void label(Rect box, String text, bool on) {
      canvas
        ..drawRect(box, on ? (Paint()..color = const Color(0xFFDBEAFE)) : head)
        ..drawRect(box, _gridLine);
      _text(canvas, box, text, align: 0, size: 9, bold: on, color: const Color(0xFF475569));
    }

    for (var c = c1; c <= c2; c++) {
      label(Rect.fromLTRB(geo.x[c], top, geo.x[c + 1], top + _headH), columnName(c), c == sc);
    }
    for (var r = r1; r <= r2; r++) {
      if (geo.y[r + 1] > geo.y[r]) label(Rect.fromLTRB(left, geo.y[r], left + _headW, geo.y[r + 1]), '${r + 1}', r == sr);
    }
    canvas
      ..drawRect(Rect.fromLTWH(left, top, _headW, _headH), head)
      ..restore();
  }

  @override
  bool shouldRepaint(_SheetPainter old) => true;
}
