// Rustomjee BOQ table parser, ported from the web app's boqPdf.js.
// Columns are found from the header row's x positions, then wrapped lines are
// joined back into one row per item.
import 'package:syncfusion_flutter_pdf/pdf.dart';

import 'boq_extractor.dart';

class RustomjeeWord {
  final String text;
  final double x;
  final double right;

  /// Distance from the top of the page.
  final double y;
  const RustomjeeWord(this.text, this.x, this.right, this.y);
}

class _Row {
  String srNo, description, unit, qty, rate, amount;
  _Row(this.srNo, this.description, this.unit, this.qty, this.rate, this.amount);
  bool get hasMeasure => unit.isNotEmpty || qty.isNotEmpty || rate.isNotEmpty || amount.isNotEmpty;
}

String _clean(String v) => v.replaceAll(RegExp(r'\s+'), ' ').trim();

double? _number(String v) {
  final m = RegExp(r'-?\d+(?:\.\d+)?').firstMatch(v.replaceAll(',', ''));
  return m == null ? null : double.tryParse(m.group(0)!);
}

final _srHeader = RegExp(r'^Sr\.?\s*No\.?$', caseSensitive: false);
final _opener =
    RegExp(r'^(Supply|Supplying|Providing|SITC|Installation|Install|Making|ITC|Note)\b', caseSensitive: false);

List<_Row> _linesOf(List<RustomjeeWord> input) {
  final words = input.where((w) => w.text.trim().isNotEmpty).toList()
    ..sort((a, b) => (a.y - b.y).abs() > 0.5 ? a.y.compareTo(b.y) : a.x.compareTo(b.x));

  double? headerX(RegExp re) => words.where((w) => re.hasMatch(w.text.trim())).firstOrNull?.x;
  final unitX = headerX(RegExp(r'^Unit$', caseSensitive: false));
  final qtyX = headerX(RegExp(r'^Qty\.?$', caseSensitive: false));
  final rateX = headerX(RegExp(r'^Rate$', caseSensitive: false));
  final amountX = headerX(RegExp(r'^Amount$', caseSensitive: false));
  // "Sr. No." may arrive as one run or as separate words.
  final srX = headerX(_srHeader) ?? headerX(RegExp(r'^Sr\.?$', caseSensitive: false));
  if (srX == null || unitX == null || qtyX == null || rateX == null || amountX == null) return const [];

  int column(double x) {
    if (x >= amountX - 15) return 5;
    if (x >= rateX - 15) return 4;
    if (x >= qtyX - 15) return 3;
    if (x >= unitX - 30) return 2;
    if (x >= srX + 20) return 1;
    return 0;
  }

  final lines = <List<List<String>>>[];
  double? currentY;
  RustomjeeWord? previous;
  var previousColumn = 0;
  for (final w in words) {
    if (currentY == null || (w.y - currentY).abs() > 1.2) {
      lines.add(List.generate(6, (_) => <String>[]));
      currentY = w.y;
      previous = null;
    }
    // Words that follow with a normal space belong to the same cell, even when
    // a long description reaches close to the next column.
    final sameCell = previous != null && w.x - previous.right < 5;
    previousColumn = sameCell ? previousColumn : column(w.x);
    previous = w;
    lines.last[previousColumn].add(w.text);
  }

  var pastHeader = false;
  final rows = <_Row>[];
  for (final line in lines) {
    final cells = line.map((c) => _clean(c.join(' '))).toList();
    if (!pastHeader) {
      if (_srHeader.hasMatch(cells[0]) || RegExp(r'^Description$', caseSensitive: false).hasMatch(cells[1])) {
        pastHeader = true;
      }
      continue;
    }
    rows.add(_Row(cells[0], cells[1], cells[2], cells[3], cells[4], cells[5]));
  }
  return rows;
}

List<_Row> _mergeLines(List<_Row> lines) {
  bool isSection(_Row r) {
    if (r.hasMeasure) return false;
    if (RegExp(r'^[A-Za-z]$').hasMatch(r.srNo) && r.description.isNotEmpty) return true;
    final d = r.description;
    return r.srNo.isEmpty && d.length <= 90 && d == d.toUpperCase() && RegExp(r'[A-Z]').hasMatch(d);
  }

  final merged = <_Row>[];
  var pending = <String>[];
  _Row? current;

  void finish() {
    if (current != null) merged.add(current!);
    current = null;
  }

  void flushPending() {
    if (pending.isEmpty) return;
    merged.add(_Row('', _clean(pending.join(' ')), '', '', '', ''));
    pending = [];
  }

  for (final row in lines) {
    if (row.srNo.isEmpty && row.description.isEmpty && !row.hasMeasure) continue;
    if (isSection(row)) {
      finish();
      flushPending();
      merged.add(row);
      continue;
    }
    if (row.srNo.isNotEmpty || row.hasMeasure) {
      finish();
      current = row;
      if (pending.isNotEmpty) {
        row.description = _clean('${pending.join(' ')} ${row.description}');
        pending = [];
      }
      continue;
    }
    if (current != null && current!.hasMeasure && _opener.hasMatch(row.description)) {
      finish();
      pending = [row.description];
      continue;
    }
    if (current != null) {
      current!.description = _clean('${current!.description} ${row.description}');
    } else {
      pending.add(row.description);
    }
  }
  finish();
  flushPending();
  return merged;
}

/// Parses the words of each page into BOQ items.
List<ExtractedBOQItem> parseRustomjeeWords(List<List<RustomjeeWord>> pages) {
  final items = <ExtractedBOQItem>[];
  // A number heads a block of lettered rows, so "a" under "1" becomes "1a".
  var group = '';
  for (var p = 0; p < pages.length; p++) {
    for (final row in _mergeLines(_linesOf(pages[p]))) {
      if (RegExp(r'^\d+\.?$').hasMatch(row.srNo)) group = row.srNo.replaceAll('.', '');
      final letter = RegExp(r'^[a-zA-Z]{1,2}\.?$').hasMatch(row.srNo);
      final itemNo = group.isNotEmpty && letter ? '$group${row.srNo.replaceAll('.', '')}' : row.srNo;
      final qty = _number(row.qty), rate = _number(row.rate);
      if (qty == null && rate == null) continue;
      items.add(ExtractedBOQItem(
        itemNo: itemNo,
        description: row.description,
        unit: row.unit,
        quantity: '${qty ?? 0}',
        category: 'Page ${p + 1}',
        sacCode: '995462',
        rate: rate ?? 0,
        amount: _number(row.amount) ?? 0,
        qtyText: row.qty,
        rateText: row.rate,
        amountText: row.amount,
      ));
    }
  }
  return items;
}

BOQExtractionResult extractRustomjeeBoq(List<int> bytes) {
  final document = PdfDocument(inputBytes: bytes);
  try {
    final extractor = PdfTextExtractor(document);
    final pages = [
      for (var i = 0; i < document.pages.count; i++)
        [
          for (final line in extractor.extractTextLines(startPageIndex: i, endPageIndex: i))
            for (final word in line.wordCollection)
              // Baselines line up across a row even when font sizes differ.
              RustomjeeWord(word.text, word.bounds.left, word.bounds.right, word.bounds.bottom),
        ],
    ];
    final items = parseRustomjeeWords(pages);
    return items.isEmpty
        ? const BOQExtractionResult(error: 'The PDF was read, but no BOQ rows could be parsed from it.')
        : BOQExtractionResult(items: items, projectName: 'Rustomjee');
  } finally {
    document.dispose();
  }
}
