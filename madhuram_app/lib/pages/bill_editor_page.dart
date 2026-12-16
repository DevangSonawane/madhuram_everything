// One RA bill: its sheets, editing with autosave, and its status, ported from the web app's
// BillEditor.jsx. Saves go out one at a time and carry the version they were based on, so a
// save that lost a race with someone else's comes back as a conflict.
import 'dart:async';

import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../components/layout/main_layout.dart';
import '../components/parity/bill_sheet_view.dart';
import '../components/parity/parity_actions.dart';
import '../components/parity/parity_kit.dart';
import '../services/api_client.dart';
import '../services/billing/bill_excel.dart';
import '../services/billing/bill_grid.dart';
import '../services/billing/bill_workbook.dart';
import '../services/file_service.dart';

const billStatusLabels = {'draft': 'Draft', 'submitted': 'Submitted', 'certified': 'Certified', 'paid': 'Paid'};

const _nextStatuses = {
  'draft': [('submitted', 'Mark submitted')],
  'submitted': [('draft', 'Back to draft'), ('certified', 'Mark certified')],
  'certified': [('paid', 'Mark paid')],
};

enum _Save { idle, pending, saving, saved, error, conflict }

class BillEditorPage extends StatefulWidget {
  final String billId, builder;
  final bool allowEdit, allowStatus;
  final BoqLookup findBoqId;

  /// Builds fresh sheets from the project and its BOQ; null for uploaded formats.
  final Future<List<SheetMap>> Function()? rebuild;

  const BillEditorPage({
    super.key,
    required this.billId,
    required this.builder,
    required this.allowEdit,
    required this.allowStatus,
    required this.findBoqId,
    this.rebuild,
  });

  @override
  State<BillEditorPage> createState() => _BillEditorPageState();
}

class _BillEditorPageState extends State<BillEditorPage> {
  final _input = TextEditingController();
  final _focus = FocusNode();
  Map<String, dynamic>? _bill;
  List<SheetMap> _sheets = [];
  List<BillGrid> _grids = [];
  int _tab = 0, _revision = 0;
  (int, int) _at = (0, 0);
  double _zoom = 0.9;
  String? _loadError;
  bool _busy = false;

  _Save _state = _Save.idle;
  String _saveError = '';
  dynamic _version, _theirVersion;
  bool _sheetsDirty = false;
  Map<String, dynamic> _details = {};
  Timer? _timer;
  Future<void>? _inFlight;

  String get _status => pickOr([_bill?['status']], 'draft').toLowerCase();
  bool get _readOnly => !widget.allowEdit || _status == 'certified' || _status == 'paid';
  bool get _waiting => _sheetsDirty || _details.isNotEmpty;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _timer?.cancel();
    _input.dispose();
    _focus.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final res = await ApiClient.getJson('/api/billing/${widget.billId}');
    if (!mounted) return;
    setState(() {
      if (res['success'] != true) {
        _loadError = apiError(res, 'Unable to open this bill.');
        return;
      }
      _loadError = null;
      final record = extractRecord(res['data'], ['bill']);
      _version = record['version'];
      _sheetsDirty = false;
      _details = {};
      _state = _Save.idle;
      _bill = record;
      _show(storableSheets(record.remove('sheets')));
    });
  }

  void _show(List<SheetMap> sheets) {
    _sheets = sheets..sort((a, b) => ((a['order'] as num?) ?? 0).compareTo((b['order'] as num?) ?? 0));
    _grids = [for (final s in sheets) BillGrid(s)];
    if (_tab >= _grids.length) _tab = 0;
    _revision++;
    _select(0, 0);
  }

  void _select(int r, int c) {
    _at = (r, c);
    if (_grids.isEmpty) return;
    final g = _grids[_tab];
    _input.text = g.formula(r, c) ?? '${cellValue(g.get(r, c)) ?? ''}';
  }

  void _commit({bool moveDown = false}) {
    if (_readOnly || _grids.isEmpty) return;
    final (r, c) = _at;
    final g = _grids[_tab];
    final text = _input.text.trim();
    final before = g.formula(r, c) ?? '${cellValue(g.get(r, c)) ?? ''}';
    if (text != before.trim()) {
      if (text.startsWith('=') && text.length > 1) {
        g.putFormula(r, c, text);
      } else {
        g.put(r, c, num.tryParse(text.replaceAll(',', '')) ?? text);
      }
      recalculateSheets(_sheets);
      _revision++;
      _queue(sheets: true);
    }
    setState(() => _select(moveDown ? r + 1 : r, c));
  }

  void _queue({bool sheets = false, Map<String, dynamic> details = const {}}) {
    _sheetsDirty |= sheets;
    _details.addAll(details);
    if (_state == _Save.conflict) return;
    _state = _Save.pending;
    _timer?.cancel();
    _timer = Timer(const Duration(milliseconds: 1200), _flush);
  }

  Future<void> _flush() async {
    _timer?.cancel();
    while (_inFlight != null) {
      await _inFlight;
    }
    if (!mounted || !_waiting || _state == _Save.conflict) return;
    final run = _inFlight = _send();
    await run;
    _inFlight = null;
    // After a failure the changes wait for Retry, or the next edit, instead of looping.
    if (mounted && _waiting && _state == _Save.pending) _queue();
  }

  Future<void> _send() async {
    final sheets = _sheetsDirty, details = _details;
    _sheetsDirty = false;
    _details = {};
    setState(() => _state = _Save.saving);
    final res = await ApiClient.sendJson('PUT', '/api/billing/${widget.billId}', body: {
      ...details,
      'version': _version,
      if (sheets) ...{'sheets': _sheets, ...extractBillData(widget.builder, _sheets, widget.findBoqId)},
      ...context.auditFields,
    });
    if (!mounted) return;
    setState(() {
      if (res['success'] == true) {
        final saved = extractRecord(res['data'], ['bill'])..remove('sheets');
        _version = saved['version'] ?? _version;
        _bill = {...?_bill, ...saved, ..._details};
        _state = _waiting ? _Save.pending : _Save.saved;
        return;
      }
      // Put the changes back, newer edits first, so a retry sends them.
      _sheetsDirty |= sheets;
      _details = {...details, ..._details};
      final current = asMap(res['body'])['current_version'];
      if (res['status'] == 409 && current != null) {
        _theirVersion = current;
        _state = _Save.conflict;
      } else {
        _saveError = apiError(res, 'Unable to save.');
        _state = _Save.error;
      }
    });
  }

  Future<void> _run(Future<void> Function() task) async {
    setState(() => _busy = true);
    await task();
    if (mounted) setState(() => _busy = false);
  }

  /// Saves what is waiting; false when it could not be saved.
  Future<bool> _settled() async {
    _commit();
    await _flush();
    return !_waiting;
  }

  Future<void> _leave() async {
    final ok = await _settled();
    if (!mounted) return;
    if (!ok &&
        !await confirmParity(context,
            title: 'Leave without saving?',
            message: 'Your latest changes could not be saved.',
            confirmText: 'Leave',
            destructive: true)) {
      return;
    }
    if (mounted) Navigator.of(context).pop(true);
  }

  Future<void> _changeStatus(String status) async {
    final ra = pickOr([_bill?['ra_no']]);
    final body = <String, dynamic>{'status': status};
    if (status == 'certified') {
      var answer = pickFirst([_bill?['total_with_gst']]);
      final ok = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: Text('Certify RA $ra'),
          content: ParityField(
              label: 'Amount certified by the client',
              hint: 'Leave blank if not known yet',
              value: answer,
              number: true,
              onChanged: (v) => answer = v),
          actions: [
            TextButton(onPressed: () => Navigator.of(ctx).pop(false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.of(ctx).pop(true), child: const Text('Mark certified')),
          ],
        ),
      );
      if (ok != true || !mounted) return;
      final amount = num.tryParse(answer.replaceAll(',', '').trim());
      if (answer.trim().isNotEmpty && amount == null) {
        paritySnack(context, 'Enter the certified amount as a number.', error: true);
        return;
      }
      body['certified_amount'] = amount;
    } else if (status == 'paid' &&
        !await confirmParity(context,
            title: 'Mark as paid', message: 'Mark RA $ra as paid? Paid bills cannot be changed.', confirmText: 'Mark paid')) {
      return;
    }
    await _run(() async {
      final ok = await _settled();
      if (!mounted) return;
      if (!ok) {
        paritySnack(context, 'Save the latest changes before changing the status.', error: true);
        return;
      }
      final res = await ApiClient.sendJson('PATCH', '/api/billing/${widget.billId}/status',
          body: {...body, ...context.auditFields});
      if (!mounted) return;
      if (res['success'] != true) {
        paritySnack(context, apiError(res, 'Unable to change the status.'), error: true);
        return;
      }
      paritySnack(context, 'RA $ra is now ${billStatusLabels[status]}.');
      await _load();
    });
  }

  Future<void> _rebuild() async {
    final ra = toNum(_bill?['ra_no']).toInt();
    if (!await confirmParity(context,
        title: 'Rebuild RA $ra',
        message: 'Rebuild from the latest project details and BOQ? Changes made in this bill\'s sheet will be replaced. '
            'Previous quantities are filled from the earlier bills.',
        confirmText: 'Rebuild',
        destructive: true)) {
      return;
    }
    await _run(() async {
      if (!await _settled() || !mounted) return;
      try {
        final fresh = await widget.rebuild!();
        final project = pickFirst([_bill?['project_id']]);
        final res = await ApiClient.getJson('/api/billing/project/$project/cumulative', query: {'before_ra': '$ra'});
        if (!mounted) return;
        if (res['success'] != true) throw apiError(res, 'Unable to load the earlier quantities.');
        final done = extractList(asMap(res['data'])['items'] ?? res['data'], ['items']);
        setState(() => _show(applyPreviousQuantities(widget.builder, fresh, done, ra)));
        _queue(sheets: true);
        await _flush();
      } catch (e) {
        if (mounted) paritySnack(context, e is String ? e : 'Unable to rebuild the bill.', error: true);
      }
    });
  }

  Future<void> _excel() async {
    final name = pdfName('${billBuilders[widget.builder] ?? 'Bill'} RA ${pickOr([_bill?['ra_no']])}');
    final file =
        await FileService.saveFile(filename: '$name.xlsx', bytes: buildBillExcel(_sheets), subfolder: 'temp');
    if (file != null) await FileService.shareFile(file, subject: name);
  }

  static String pdfName(String v) => v.replaceAll(RegExp(r'[^\w .-]'), '_');

  @override
  Widget build(BuildContext context) {
    final bill = _bill;
    final title = bill == null ? 'RA Bill' : '${billBuilders[widget.builder]} Bill · RA ${pickOr([bill['ra_no']])}';
    return PopScope(
      canPop: false,
      onPopInvokedWithResult: (popped, _) {
        if (!popped) _leave();
      },
      child: ProtectedRoute(
        title: title,
        route: '/billing',
        headerLeadingIcon: LucideIcons.arrowLeft,
        onHeaderLeadingPressed: _leave,
        child: bill == null
            ? (_loadError == null
                ? const ParityLoading(label: 'Opening the bill...')
                : ParityMessage(message: _loadError!, error: true, onRetry: _load))
            : Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                _toolbar(bill),
                _saveNotice(),
                if (_grids.isEmpty)
                  const ParityMessage(message: 'This bill has no sheet.')
                else ...[
                  _formulaBar(),
                  Expanded(
                    child: DecoratedBox(
                      decoration: BoxDecoration(border: Border.all(color: context.parityBorder)),
                      child: BillSheetView(
                        key: ValueKey(_tab),
                        grid: _grids[_tab],
                        selected: _at,
                        zoom: _zoom,
                        revision: _revision,
                        onTap: (r, c) {
                          if (_at == (r, c)) {
                            if (!_readOnly) _focus.requestFocus();
                            return;
                          }
                          _commit();
                          setState(() => _select(r, c));
                        },
                      ),
                    ),
                  ),
                  _tabs(),
                ],
              ]),
      ),
    );
  }

  Widget _toolbar(Map<String, dynamic> bill) => SingleChildScrollView(
        scrollDirection: Axis.horizontal,
        child: Row(children: [
          ParityPill.status(billStatusLabels[_status] ?? _status),
          if (_readOnly) ...[
            const SizedBox(width: 8),
            Icon(LucideIcons.lock, size: 14, color: context.mutedFg),
            Text(' Read only', style: TextStyle(fontSize: 12, color: context.mutedFg)),
          ],
          TextButton.icon(
            onPressed: _readOnly
                ? null
                : () async {
                    final day = await showDatePicker(
                        context: context,
                        initialDate: parseDate(bill['bill_date']) ?? DateTime.now(),
                        firstDate: DateTime(2015),
                        lastDate: DateTime(2100));
                    if (day == null || !mounted) return;
                    setState(() {
                      _bill = {...bill, 'bill_date': dateKey(day.toIso8601String())};
                      _queue(details: {'bill_date': _bill!['bill_date']});
                    });
                  },
            icon: const Icon(LucideIcons.calendar, size: 15),
            label: Text(formatDate(bill['bill_date'])),
          ),
          Text('This bill ${money(bill['this_bill_amount'])}', style: TextStyle(fontSize: 13, color: context.fg)),
          const SizedBox(width: 8),
          if (widget.allowStatus)
            for (final (status, label) in _nextStatuses[_status] ?? const <(String, String)>[])
              TextButton(onPressed: _busy ? null : () => _changeStatus(status), child: Text(label)),
          if (widget.rebuild != null && !_readOnly)
            TextButton.icon(
                onPressed: _busy ? null : _rebuild,
                icon: const Icon(LucideIcons.refreshCw, size: 15),
                label: const Text('Rebuild')),
          TextButton.icon(
              onPressed: _excel, icon: const Icon(LucideIcons.download, size: 15), label: const Text('Excel')),
        ]),
      );

  Widget _saveNotice() {
    final text = switch (_state) {
      _Save.idle => '',
      _Save.pending => 'Unsaved changes',
      _Save.saving => 'Saving...',
      _Save.saved => 'Saved',
      _Save.error => 'Not saved: $_saveError',
      _Save.conflict => 'Someone else saved this bill while you were editing.',
    };
    if (text.isEmpty) return const SizedBox(height: 4);
    final bad = _state == _Save.error || _state == _Save.conflict;
    return Wrap(crossAxisAlignment: WrapCrossAlignment.center, children: [
      Text(text, style: TextStyle(fontSize: 12, color: bad ? dangerColor : _state == _Save.saved ? successColor : context.mutedFg)),
      if (_state == _Save.error) TextButton(onPressed: _flush, child: const Text('Retry')),
      if (_state == _Save.conflict) ...[
        TextButton(onPressed: _load, child: const Text('Load their version')),
        TextButton(
            onPressed: () {
              _version = _theirVersion;
              setState(() => _state = _Save.pending);
              _flush();
            },
            child: const Text('Keep mine')),
      ],
    ]);
  }

  Widget _formulaBar() => Padding(
        padding: const EdgeInsets.symmetric(vertical: 6),
        child: Row(children: [
          SizedBox(
            width: 52,
            child: Text(cellLabel(_at.$1, _at.$2), style: TextStyle(fontWeight: FontWeight.w700, color: context.fg)),
          ),
          Expanded(
            child: TextField(
              controller: _input,
              focusNode: _focus,
              readOnly: _readOnly,
              textInputAction: TextInputAction.next,
              onEditingComplete: () => _commit(moveDown: true),
              style: const TextStyle(fontSize: 14),
              decoration: const InputDecoration(
                  isDense: true, hintText: 'Value or =formula', border: OutlineInputBorder(), contentPadding: EdgeInsets.all(10)),
            ),
          ),
          if (!_readOnly)
            IconButton(
              tooltip: 'Apply',
              icon: const Icon(LucideIcons.check, size: 18),
              onPressed: () {
                _commit();
                _focus.unfocus();
              },
            ),
        ]),
      );

  Widget _tabs() => Row(children: [
        Expanded(
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(children: [
              for (final (i, g) in _grids.indexed)
                Padding(
                  padding: const EdgeInsets.only(right: 6),
                  child: ChoiceChip(
                    label: Text(g.name),
                    selected: i == _tab,
                    onSelected: (_) {
                      _commit();
                      setState(() {
                        _tab = i;
                        _select(0, 0);
                      });
                    },
                  ),
                ),
            ]),
          ),
        ),
        for (final (icon, tip, step) in [(LucideIcons.zoomOut, 'Zoom out', -0.15), (LucideIcons.zoomIn, 'Zoom in', 0.15)])
          IconButton(
            tooltip: tip,
            icon: Icon(icon, size: 18),
            onPressed: () => setState(() => _zoom = (_zoom + step).clamp(0.45, 1.8)),
          ),
      ]);
}
