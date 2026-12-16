// Price rows, PR quantity limits and item matching for vendor comparisons,
// ported from the web app's CreateVendorComparison.jsx.
import '../components/parity/parity_kit.dart';
import '../services/vendor_comparison_parser.dart';
import 'boq_usage.dart';

/// Recalculates amounts after [changed] was edited. Discount can be entered as a
/// percentage or an amount; taxes are always percentages.
void recalculatePriceRow(Map<String, dynamic> row, [String changed = 'discount']) {
  final base = toNum(row['quantity']) * toNum(row['rate']);
  if (changed == 'discount_amount') {
    row['discount'] = base > 0 ? qtyText(toNum(row['discount_amount']) * 100 / base) : '0';
  } else {
    row['discount_amount'] = base * toNum(row['discount']) / 100;
  }
  final net = base - toNum(row['discount_amount']);
  final taxable = net < 0 ? 0 : net;
  row['sgst_amount'] = taxable * toNum(row['sgst']) / 100;
  row['cgst_amount'] = taxable * toNum(row['cgst']) / 100;
  row['amount'] = taxable + toNum(row['sgst_amount']) + toNum(row['cgst_amount']);
}

String _plain(dynamic value) {
  final text = normalizeForMatch(value);
  return text == '-' ? '' : text;
}

/// The PR line a quoted row belongs to. Several PR lines can share an item no,
/// so the description decides first, then the item no.
Map<String, dynamic>? matchPrItem({
  required String itemNo,
  required String description,
  required List<Map<String, dynamic>> prItems,
}) {
  final no = _plain(itemNo), text = _plain(description);
  final same = prItems.where((i) => text.isNotEmpty && _plain(i['description']) == text).toList();
  if (same.isNotEmpty) {
    return same.where((i) => no.isNotEmpty && _plain(i['item_no']) == no).firstOrNull ?? same.first;
  }
  final numbered = prItems.where((i) => no.isNotEmpty && _plain(i['item_no']) == no).toList();
  return numbered.length == 1 ? numbered.first : null;
}

// --- PR quantity limits: all comparisons of one PR together may not go over the
// PR quantity of an item. ---

String _limitKey(Map<String, dynamic> i) {
  String t(dynamic v) {
    final s = (v ?? '').toString().replaceAll(' ', ' ').trim().replaceAll(RegExp(r'\s+'), ' ').toLowerCase();
    return s == '-' ? '' : s;
  }

  final no = t(i['item_no']);
  final description = t(i['description'] ?? i['item_description'] ?? i['material_description']);
  return no.isEmpty && description.isEmpty ? '' : '$no|$description';
}

Map<String, num> _sum(List<Map<String, dynamic>> lines, num Function(Map<String, dynamic>) quantity) {
  final out = <String, num>{};
  for (final line in lines) {
    final key = _limitKey(line);
    if (key.isNotEmpty) out[key] = (out[key] ?? 0) + quantity(line);
  }
  return out;
}

num _compared(Map<String, dynamic> i) => toNum(i['total_qty'] ?? i['quantity'] ?? i['qty']);

/// What one saved comparison takes from its PR: the approved vendor's lines once
/// a vendor is chosen, otherwise the largest quantity any vendor quoted.
Map<String, num> comparisonUsage(Map<String, dynamic> c) {
  final approved = pickFirst([c['approved_vendor']]);
  final prices = extractList(c['pricelist']);
  final vendors = extractList(c['vendorlist']);
  bool chosen(Map<String, dynamic> e) => pickFirst([e['vendor_id']]) == approved;
  if (approved.isNotEmpty) {
    if (prices.isNotEmpty) {
      final own = prices.where(chosen).toList();
      return _sum(own.isEmpty ? prices : own, _compared);
    }
    final vendor = vendors.where(chosen).firstOrNull;
    if (vendor != null) return _sum(extractList(vendor['pricelist']), _compared);
  }
  if (vendors.isEmpty) return _sum(prices, _compared);
  final out = <String, num>{};
  for (final v in vendors) {
    _sum(extractList(v['pricelist']), _compared).forEach((key, quantity) {
      if (quantity > (out[key] ?? 0)) out[key] = quantity;
    });
  }
  return out;
}

class PrLimits {
  final Map<String, num> limit;
  final Map<String, num> used;
  const PrLimits(this.limit, this.used);

  factory PrLimits.of(List<Map<String, dynamic>> prLines, Iterable<Map<String, dynamic>> comparisons) {
    final used = <String, num>{};
    for (final c in comparisons) {
      comparisonUsage(c).forEach((key, quantity) => used[key] = (used[key] ?? 0) + quantity);
    }
    return PrLimits(_sum(prLines, (i) => toNum(i['req_qty'] ?? i['issued_qty'] ?? i['quantity'])), used);
  }

  /// Quantity still free for this item, or null when the PR does not list it.
  num? remaining(Map<String, dynamic> item) => _left(_limitKey(item));

  num? _left(String key) {
    final max = limit[key];
    if (max == null) return null;
    final left = max - (used[key] ?? 0);
    return left < 0 ? 0 : left;
  }

  /// Why a vendor's rows go over the PR, or null when they fit.
  String? check(String vendorName, List<Map<String, dynamic>> rows) {
    for (final entry in _sum(rows, _compared).entries) {
      final left = _left(entry.key);
      if (left == null || entry.value <= left + 1e-9) continue;
      final row = rows.firstWhere((r) => _limitKey(r) == entry.key);
      final taken = used[entry.key] ?? 0;
      return '${pickFirst([row['item_no']])} ${pickFirst([row['description']])}'.trim() +
          ' ($vendorName): the PR quantity is ${qtyText(limit[entry.key]!)}'
              '${taken > 0 ? ', other comparisons of this PR already use ${qtyText(taken)}' : ''}, '
              'so at most ${qtyText(left)} can be used here, but ${qtyText(entry.value)} is entered.';
    }
    return null;
  }
}
