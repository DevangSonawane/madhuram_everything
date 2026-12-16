// Hiranandani BOQ text parser, ported from the web app's boqPdf.js.
import 'boq_extractor.dart';

String _clean(String v) => v.replaceAll(RegExp(r'\s+'), ' ').trim();

String _itemText(String v) => _clean(v)
    .replaceAllMapped(RegExp(r'\(\s*(\d+)\s*\)'), (m) => '(${m[1]})')
    .replaceFirstMapped(RegExp(r'^(\d+)\)'), (m) => '(${m[1]})')
    .replaceAll(RegExp(r'\bS\.?A\.?C\.?\b', caseSensitive: false), 'Sac');

// "M3" is a unit, not the number 3, so a number must be the whole token.
final _pureNumber = RegExp(r'^-?\d[\d,]*(?:\.\d+)?$');
double _num(String v) => double.parse(v.replaceAll(',', ''));

RegExp _i(String pattern) => RegExp(pattern, caseSensitive: false);

final _section = RegExp(r'^\d+\s+[A-Za-z].+');
final _itemStart = RegExp(r'^(?:\(\s*\d+\s*\)|\d+\))');
final _lumpSum = _i(r'^\d+\s+AU\s+[\d,]+(\.\d+)?\b');
final _building = _i(r'^Building\s*:');
final _tableEnd = _i(r'^Gross\s*Price\b|TERMS\s*(&|AND)\s*CONDITIONS');
final _header =
    _i(r'Sr\s*No\.?\s*Service\s*Description|^Building\s*:|Corporate\s*Addr|Page\s*No\.?\s*:|^Mumbai-');
final _noise = _i(r'\b(CGST|SGST|INR)\b|Sr\s*No\.?\s*Service\s*Description|^Building\s*:|Corporate\s*Addr|'
    r'Page\s*No\.?\s*:|^Mumbai-|Tel\s*No\.?|FAX\s*:');

ExtractedBOQItem? _parseItem(String joined, String itemNo, String section) {
  final sac = _i(r'Sac(?:\s*Code)?\s*[:\-]?\s*(\d[\d\s]{5,10})\b').firstMatch(joined);
  var sacCode = sac == null ? '' : sac.group(1)!.replaceAll(RegExp(r'\s+'), '');
  final rest = sac == null ? joined.replaceFirst(RegExp(r'^\(\d+\)\s*'), '') : joined.substring(sac.end);
  final tokens = rest.split(RegExp(r'\s+')).where((t) => t.isNotEmpty).toList();

  // The row ends "qty unit rate amount" or "unit qty rate amount".
  for (var t = tokens.length - 1; t >= 3; t--) {
    if (!_pureNumber.hasMatch(tokens[t]) || !_pureNumber.hasMatch(tokens[t - 1])) continue;
    final firstIsNumber = _pureNumber.hasMatch(tokens[t - 3]);
    if (firstIsNumber == _pureNumber.hasMatch(tokens[t - 2])) continue;
    final qty = _num(firstIsNumber ? tokens[t - 3] : tokens[t - 2]);
    final unit = firstIsNumber ? tokens[t - 2] : tokens[t - 3];

    var words = tokens.sublist(0, t - 3);
    if (sacCode.isEmpty) {
      final at = words.lastIndexWhere((w) => RegExp(r'^\d{4,10}$').hasMatch(w));
      if (at >= 0) {
        sacCode = words[at];
        words = [...words.sublist(0, at), ...words.sublist(at + 1)];
      }
    }
    final description = _clean(words.join(' '))
        .replaceFirst(RegExp(r'\(\d+\)\s*'), '')
        .replaceFirst(_i(r'Sac\s*:\s*\d{6}\s*-\s*'), '')
        .replaceFirst(RegExp(r'^-\s*'), '')
        .trim();
    if (description.isEmpty) return null;
    return ExtractedBOQItem(
      itemNo: itemNo,
      description: description,
      unit: unit,
      quantity: '$qty',
      category: section.isEmpty ? 'General' : section,
      sacCode: sacCode.isEmpty ? null : sacCode,
      rate: _num(tokens[t - 1]),
      amount: _num(tokens[t]),
      qtyText: '$qty',
      rateText: _num(tokens[t - 1]).toStringAsFixed(2),
      amountText: _num(tokens[t]).toStringAsFixed(2),
    );
  }
  return null;
}

ExtractedBOQItem _withDescription(ExtractedBOQItem item, String description) => ExtractedBOQItem(
      itemNo: item.itemNo,
      description: description,
      unit: item.unit,
      quantity: item.quantity,
      category: item.category,
      sacCode: item.sacCode,
      rate: item.rate,
      amount: item.amount,
      qtyText: item.qtyText,
      rateText: item.rateText,
      amountText: item.amountText,
    );

BOQExtractionResult parseHiranandaniText(String rawText) {
  final lines = rawText.split(RegExp(r'\r?\n')).map(_itemText).where((l) => l.isNotEmpty).toList();
  final items = <ExtractedBOQItem>[];
  var section = '';

  for (var i = 0; i < lines.length; i++) {
    final line = lines[i];
    if (_tableEnd.hasMatch(line)) break;
    if (_header.hasMatch(line)) continue;

    if (_section.hasMatch(line) && !_itemStart.hasMatch(line) && !_lumpSum.hasMatch(line)) {
      // Section rows carry their own "1 AU 11,456,384.75" tail.
      section = line
          .replaceFirst(RegExp(r'^\d+\s+'), '')
          .replaceFirst(RegExp(r'\s+[\d,]+(?:\.\d+)?\s+[A-Za-z]+\s+[\d,]+\.\d{2}\s*$'), '')
          .trim();
      continue;
    }
    final isItem = _itemStart.hasMatch(line) || _i(r'\bSac\s*:\s*\d[\d\s]{5,10}\b').hasMatch(line);
    if (_lumpSum.hasMatch(line) || !isItem) continue;

    final number = RegExp(r'^\(?(\d+)\)?').firstMatch(line)?.group(1);
    // Quantity, unit, rate and amount are always on the item's first line;
    // only the description wraps onto the lines after it.
    var item = _parseItem(line, number == null ? '' : '($number)', section);
    if (item == null) continue;
    for (var consumed = 0; i + 1 < lines.length && consumed < 20; consumed++) {
      final next = lines[i + 1];
      if (_itemStart.hasMatch(next) || _tableEnd.hasMatch(next)) break;
      if (_section.hasMatch(next) && !_building.hasMatch(next) && !_lumpSum.hasMatch(next)) break;
      i++;
      if (_noise.hasMatch(next) || _lumpSum.hasMatch(next)) continue;
      item = _withDescription(item!, _clean('${item.description} $next'));
    }
    items.add(item!);
  }

  return items.isEmpty
      ? const BOQExtractionResult(error: 'No BOQ items found in the PDF. The format may not be supported.')
      : BOQExtractionResult(items: items);
}
