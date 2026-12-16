// Reads a vendor comparison sheet (items down, vendors across as Rate / Amount
// pairs), ported from the web app's vendorComparisonParser.js.

class QuotedVendor {
  final String name;
  final int rateColumn;
  const QuotedVendor(this.name, this.rateColumn);
}

class QuotedItem {
  final String srNo;
  final String itemNo;
  final String hsnCode;
  String description;
  final num? quantity;
  final String unit;

  /// One entry per vendor, in [QuotationSheet.vendors] order.
  final List<({num? rate, num? amount})> prices;
  QuotedItem(this.srNo, this.itemNo, this.hsnCode, this.description, this.quantity, this.unit, this.prices);
}

class QuotationSheet {
  final List<QuotedVendor> vendors;
  final List<QuotedItem> items;

  /// Label ("Subtotal", "Discount", "GST", "Total Value") → amount per vendor.
  final Map<String, List<num?>> summary;
  const QuotationSheet(this.vendors, this.items, this.summary);
}

String normalizeForMatch(dynamic value) =>
    (value ?? '').toString().toLowerCase().replaceAll(RegExp('[^a-z0-9]+'), ' ').trim();

num? sheetNumber(String value) => num.tryParse(value.replaceAll(RegExp(r'[,\s₹]'), ''));

const _summaryWords = ['subtotal', 'sub total', 'discount', 'gst', 'net amount', 'total value'];

/// Parses the first comparison block of a sheet (rows with merged cells filled).
QuotationSheet parseQuotationSheet(List<List<String>> rows) {
  String at(int r, int c) => r >= 0 && r < rows.length && c >= 0 && c < rows[r].length ? rows[r][c].trim() : '';
  List<String> norm(int r) => r < rows.length ? [for (final c in rows[r]) normalizeForMatch(c)] : const [];
  bool isCompany(int r) => normalizeForMatch(at(r, 0)).startsWith('company name');

  final starts = [for (var r = 0; r < rows.length; r++) if (isCompany(r)) r];
  final start = starts.isEmpty ? 0 : starts.first;
  final end = starts.length > 1 ? starts[1] - 1 : rows.length - 1;

  var header = -1;
  for (var r = start; r <= end && r <= start + 15; r++) {
    final cells = norm(r);
    if (cells.any((c) => const {'sr no', 'srno', 's no'}.contains(c)) &&
        cells.any((c) => const {'uom', 'unit'}.contains(c)) &&
        cells.any((c) => const {'qty', 'quantity', 'total qty', 'totalqty'}.contains(c))) {
      header = r;
      break;
    }
  }
  if (header < 0) {
    throw const FormatException('No item table found. The sheet needs a header row with Sr No, Qty and UOM columns.');
  }

  final names = norm(header);
  int column(List<String> labels) => names.indexWhere(labels.contains);
  final sr = column(['sr no', 'srno', 's no']);
  final itemNo = column(['item no', 'item number']);
  final hsn = column(['hsn code', 'hsn']);
  final desc = column(['item description', 'description', 'material description']);
  final qty = column(['qty', 'quantity', 'total qty', 'totalqty']);
  final uom = column(['uom', 'unit']);

  // Vendor names sit in the rows just above the Rate / Amount headings.
  final vendors = <QuotedVendor>[];
  final seen = <String, int>{};
  for (var c = 0; c + 1 < names.length; c++) {
    if (names[c] != 'rate' || names[c + 1] != 'amount') continue;
    var name = '';
    for (var r = header - 1; r >= start && r >= header - 3 && name.isEmpty; r--) {
      if (normalizeForMatch(at(r, 0)).startsWith('comparison date')) break;
      name = at(r, c).isNotEmpty ? at(r, c) : at(r, c + 1);
    }
    if (name.isEmpty) name = 'Vendor ${vendors.length + 1}';
    final count = seen.update(normalizeForMatch(name), (n) => n + 1, ifAbsent: () => 1);
    vendors.add(QuotedVendor(count > 1 ? '$name (Option $count)' : name, c));
    c++;
  }
  if (vendors.isEmpty) {
    throw const FormatException('No vendors found. Each vendor needs a Rate and an Amount column next to each other.');
  }

  final items = <QuotedItem>[];
  final summary = <String, List<num?>>{};
  var inSummary = false;
  for (var r = header + 1; r <= end; r++) {
    final label = normalizeForMatch([for (var c = 0; c < 5; c++) at(r, c)].toSet().join(' '));
    final number = sheetNumber(at(r, sr));
    final isItem = !inSummary && number != null && number > 0 && number == number.roundToDouble();
    if (!isItem && _summaryWords.any(label.contains)) {
      inSummary = true;
      final key = label.contains('discount')
          ? 'Discount'
          : label.contains('gst')
              ? 'GST'
              : label.contains('total value')
                  ? 'Total Value'
                  : label.contains('net amount')
                      ? 'Net Amount'
                      : 'Subtotal';
      summary.putIfAbsent(key, () => [for (final v in vendors) sheetNumber(at(r, v.rateColumn + 1))]);
      continue;
    }
    if (inSummary) continue;
    final text = [desc, itemNo, hsn].map((c) => at(r, c)).firstWhere((t) => t.isNotEmpty, orElse: () => '');
    if (isItem) {
      items.add(QuotedItem(
        at(r, sr),
        at(r, itemNo),
        at(r, hsn),
        text,
        sheetNumber(at(r, qty)),
        at(r, uom),
        [for (final v in vendors) (rate: sheetNumber(at(r, v.rateColumn)), amount: sheetNumber(at(r, v.rateColumn + 1)))],
      ));
    } else if (RegExp(r'^[A-Z]$').hasMatch(at(r, sr))) {
      continue; // Section heading.
    } else if (text.isNotEmpty && items.isNotEmpty && at(r, sr).isEmpty) {
      items.last.description = '${items.last.description} $text'.trim();
    }
  }
  return QuotationSheet(vendors, items, summary);
}
