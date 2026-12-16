// A small drawing layer with the same primitives the web app uses (jsPDF +
// jspdf-autotable), so each printed form can be ported line for line and come
// out identical. Coordinates are millimetres from the top-left corner.
import 'dart:math' as math;
import 'dart:typed_data';

import 'package:flutter/services.dart' show rootBundle;
import 'package:pdf/pdf.dart';
import 'package:printing/printing.dart';

import '../../components/parity/parity_kit.dart';
import '../file_service.dart';

enum PdfAlign { left, center, right }

enum PdfVAlign { top, middle, bottom }

const _k = PdfPageFormat.mm;
const _lineHeight = 1.15;
const beigeFill = PdfColor.fromInt(0xFFC6C3A0);
const greenFill = PdfColor.fromInt(0xFF92D000);
const greyFill = PdfColor.fromInt(0xFFF0F0F0);

/// Built-in PDF fonts only cover Latin-1, so swap the characters people type.
String pdfSafe(String text) {
  const swaps = {
    '₹': 'Rs. ',
    '–': '-',
    '—': '-',
    '‘': "'",
    '’': "'",
    '“': '"',
    '”': '"',
    '•': '-',
    '…': '...',
    '″': '"',
    '′': "'",
    'Ø': 'Ø',
    '\t': ' ',
    '\r': '',
  };
  final out = StringBuffer();
  for (final rune in text.runes) {
    final ch = String.fromCharCode(rune);
    final swap = swaps[ch];
    if (swap != null) {
      out.write(swap);
    } else {
      out.write(rune < 256 ? ch : '?');
    }
  }
  return out.toString();
}

String pdfText(dynamic value, [String fallback = '-']) {
  final text = value == null ? '' : value.toString().trim();
  return text.isEmpty ? fallback : text;
}

/// File-name safe version of [value], at most 80 characters.
String pdfSafeName(dynamic value, String fallback) {
  var name = pdfText(value, fallback)
      .replaceAll(RegExp(r'[^\w.-]+'), '-')
      .replaceAll(RegExp(r'-+'), '-')
      .replaceAll(RegExp(r'^-|-$'), '');
  if (name.length > 80) name = name.substring(0, 80);
  return name.isEmpty ? fallback : name;
}

/// "31.12.2026" ("-" when empty, the text itself when it is not a date).
String pdfDate(dynamic value, {String separator = '.', String empty = '-'}) {
  final text = value == null ? '' : value.toString().trim();
  if (text.isEmpty) return empty;
  final d = parseDate(text);
  if (d == null) return text;
  String two(int n) => n.toString().padLeft(2, '0');
  return [two(d.day), two(d.month), '${d.year}'].join(separator);
}

class PdfCol {
  final String label;
  final double? width;
  final PdfAlign align;
  const PdfCol(this.label, {this.width, this.align = PdfAlign.left});
}

class SheetPdf {
  final bool landscape;
  final PdfDocument _doc = PdfDocument();
  final Map<String, PdfFont> _fonts = {};
  late PdfGraphics _g;
  int pageNumber = 0;

  String _family = 'helvetica';
  String _style = 'normal';
  double _size = 10;
  double _lineWidth = 0.2;

  /// Bottom of the last table drawn.
  double tableEndY = 0;

  SheetPdf({this.landscape = false}) {
    addPage();
  }

  PdfPageFormat get _format => landscape ? PdfPageFormat.a4.landscape : PdfPageFormat.a4;
  double get pageWidth => _format.width / _k;
  double get pageHeight => _format.height / _k;

  void addPage() {
    _g = PdfPage(_doc, pageFormat: _format).getGraphics();
    _g.setColor(PdfColors.black);
    pageNumber++;
  }

  double _y(double y) => _format.height - y * _k;

  PdfFont get _font => _fonts.putIfAbsent('$_family/$_style', () {
        final times = _family == 'times';
        switch (_style) {
          case 'bold':
            return times ? PdfFont.timesBold(_doc) : PdfFont.helveticaBold(_doc);
          case 'italic':
            return times ? PdfFont.timesItalic(_doc) : PdfFont.helveticaOblique(_doc);
          case 'bolditalic':
            return times ? PdfFont.timesBoldItalic(_doc) : PdfFont.helveticaBoldOblique(_doc);
          default:
            return times ? PdfFont.times(_doc) : PdfFont.helvetica(_doc);
        }
      });

  void font(String family, [String style = 'normal', double? size]) {
    _family = family;
    _style = style;
    if (size != null) _size = size;
  }

  void fontSize(double size) => _size = size;
  void lineWidth(double mm) => _lineWidth = mm;

  double textWidth(String text) {
    final safe = pdfSafe(text);
    return safe.isEmpty ? 0 : _font.stringMetrics(safe).advanceWidth * _size / _k;
  }

  /// Wraps on spaces, breaking words that are wider than [width] on their own.
  List<String> split(String text, double width) {
    final out = <String>[];
    for (final paragraph in pdfSafe(text).split('\n')) {
      var line = '';
      for (var word in paragraph.split(' ')) {
        final joined = line.isEmpty ? word : '$line $word';
        if (textWidth(joined) <= width) {
          line = joined;
          continue;
        }
        if (line.isNotEmpty) out.add(line);
        while (word.length > 1 && textWidth(word) > width) {
          var cut = word.length - 1;
          while (cut > 1 && textWidth(word.substring(0, cut)) > width) {
            cut--;
          }
          out.add(word.substring(0, cut));
          word = word.substring(cut);
        }
        line = word;
      }
      out.add(line);
    }
    return out;
  }

  /// Draws text with its first baseline at [y].
  void text(String value, double x, double y, {PdfAlign align = PdfAlign.left}) =>
      lines(pdfSafe(value).split('\n'), x, y, align: align);

  void lines(List<String> values, double x, double y, {PdfAlign align = PdfAlign.left}) {
    var baseline = y;
    for (final value in values) {
      final safe = pdfSafe(value);
      if (safe.trim().isNotEmpty) {
        final w = textWidth(safe);
        final left = switch (align) {
          PdfAlign.left => x,
          PdfAlign.center => x - w / 2,
          PdfAlign.right => x - w,
        };
        _g.drawString(_font, _size, safe, left * _k, _y(baseline));
      }
      baseline += _size * _lineHeight / _k;
    }
  }

  void line(double x1, double y1, double x2, double y2) {
    _g
      ..setLineWidth(_lineWidth * _k)
      ..drawLine(x1 * _k, _y(y1), x2 * _k, _y(y2))
      ..strokePath();
  }

  void rect(double x, double y, double w, double h, {PdfColor? fill}) {
    if (fill != null) {
      _g
        ..setFillColor(fill)
        ..drawRect(x * _k, _y(y + h), w * _k, h * _k)
        ..fillPath()
        ..setFillColor(PdfColors.black);
    }
    _g
      ..setLineWidth(_lineWidth * _k)
      ..drawRect(x * _k, _y(y + h), w * _k, h * _k)
      ..strokePath();
  }

  /// Draws a letterhead from assets/pdf at [w] wide and returns its height, or
  /// null when it cannot be loaded (the caller prints a text heading instead).
  Future<double?> header(String asset, double x, double y, double w, {double? h}) async {
    try {
      final data = await rootBundle.load('assets/pdf/$asset');
      final image = PdfImage.file(_doc, bytes: data.buffer.asUint8List(data.offsetInBytes, data.lengthInBytes));
      final height = h ?? image.height / image.width * w;
      _g.drawImage(image, x * _k, _y(y + height), w * _k, height * _k);
      return height;
    } catch (_) {
      return null;
    }
  }

  /// Bordered box with wrapped text.
  void cell(
    double x,
    double y,
    double w,
    double h,
    String value, {
    PdfColor? fill,
    String family = 'helvetica',
    String style = 'normal',
    double size = 8,
    PdfAlign align = PdfAlign.left,
    PdfVAlign valign = PdfVAlign.middle,
    double border = 0.25,
  }) {
    const padding = 1.4;
    lineWidth(border);
    rect(x, y, w, h, fill: fill);
    font(family, style, size);
    final wrapped = split(value.trim(), math.max(1, w - padding * 2));
    final lh = size * 0.36;
    final tx = switch (align) {
      PdfAlign.left => x + padding,
      PdfAlign.center => x + w / 2,
      PdfAlign.right => x + w - padding,
    };
    final ty = switch (valign) {
      PdfVAlign.top => y + padding + lh,
      PdfVAlign.middle => y + (h - wrapped.length * lh) / 2 + lh * 0.8,
      PdfVAlign.bottom => y + h - padding,
    };
    lines(wrapped, tx, ty, align: align);
  }

  void check(double x, double y, bool checked) {
    rect(x, y, 3.2, 3.2);
    if (checked) {
      lineWidth(0.45);
      line(x + 0.6, y + 1.7, x + 1.4, y + 2.6);
      line(x + 1.4, y + 2.6, x + 2.8, y + 0.7);
    }
  }

  /// Grid table that repeats its heading on every page it runs onto.
  void table({
    required List<PdfCol> columns,
    required List<List<String>> rows,
    required double startY,
    required double x,
    required double width,
    double top = 14.1,
    double bottom = 14.1,
    String family = 'times',
    double size = 8,
    double? headSize,
    double padding = 1.5,
    double border = 0.2,
    double minHeight = 0,
    bool showHead = true,
    PdfColor? headFill,
    PdfAlign? headAlign,
    PdfVAlign valign = PdfVAlign.middle,
    void Function()? onPage,
  }) {
    final fixed = columns.fold<double>(0, (s, c) => s + (c.width ?? 0));
    final open = columns.where((c) => c.width == null).length;
    final share = open == 0 ? 0.0 : math.max(8.0, (width - fixed) / open);
    final widths = [for (final c in columns) c.width ?? share];
    var y = startY;

    double draw(List<String> values, {bool head = false}) {
      font(family, head ? 'bold' : 'normal', head ? (headSize ?? size) : size);
      final lh = _size * _lineHeight / _k;
      final wrapped = [
        for (var i = 0; i < columns.length; i++)
          split(i < values.length ? values[i] : '', math.max(1, widths[i] - padding * 2)),
      ];
      final tallest = wrapped.fold<int>(1, (m, l) => math.max(m, l.length));
      final h = math.max(minHeight, tallest * lh + padding * 2);
      if (!head && y + h > pageHeight - bottom) {
        onPage?.call();
        addPage();
        y = top;
        if (showHead) y += draw([for (final c in columns) c.label], head: true);
        font(family, 'normal', size);
      }
      var cx = x;
      for (var i = 0; i < columns.length; i++) {
        lineWidth(border);
        rect(cx, y, widths[i], h, fill: head ? headFill : null);
        final align = head ? (headAlign ?? columns[i].align) : columns[i].align;
        final tx = switch (align) {
          PdfAlign.left => cx + padding,
          PdfAlign.center => cx + widths[i] / 2,
          PdfAlign.right => cx + widths[i] - padding,
        };
        final textH = wrapped[i].length * lh;
        final ty = valign == PdfVAlign.middle ? y + (h - textH) / 2 : y + padding;
        lines(wrapped[i], tx, ty + lh * 0.78, align: align);
        cx += widths[i];
      }
      return h;
    }

    if (showHead) y += draw([for (final c in columns) c.label], head: true);
    for (final row in rows) {
      final h = draw(row);
      y += h;
    }
    onPage?.call();
    tableEndY = y;
  }

  Future<Uint8List> bytes() => _doc.save();

  /// Opens the system share sheet with the PDF (save to Files, WhatsApp, mail...).
  Future<void> share(String fileName) async => Printing.sharePdf(bytes: await bytes(), filename: fileName);

  /// Asks where to save; returns null when cancelled.
  Future<String?> saveAs(String fileName) async =>
      FileService.saveFileAs(filename: fileName, bytes: await bytes());

  Future<void> print(String name) async {
    final data = await bytes();
    await Printing.layoutPdf(onLayout: (_) async => data, name: name, format: _format);
  }
}
