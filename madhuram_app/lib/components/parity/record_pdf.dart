// Generic record PDF: fetches a record (MIR, ITR, ...) and prints every field.
// Plain values go in a details table; lists of rows become their own tables.
import 'package:flutter/material.dart';
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

import '../../services/api_client.dart';
import '../../services/pdf_service.dart';
import 'parity_kit.dart';

const _skipKeys = {'password', 'token', 'user_id', 'project_id', 'id', '_id', 'uuid'};

String _label(String key) => titleCase(key.replaceAll(RegExp(r'[_\-.]+'), ' ').trim());

String _plain(dynamic v) {
  if (v == null) return '';
  if (v is bool) return v ? 'Yes' : 'No';
  if (v is List) return v.map(_plain).where((e) => e.isNotEmpty).join(', ');
  if (v is Map) {
    final name = pickFirst([v['name'], v['label'], v['title'], v['user_name']]);
    if (name.isNotEmpty) return name;
    return v.entries.map((e) => '${_label(e.key.toString())}: ${_plain(e.value)}').join('; ');
  }
  final text = v.toString();
  if (RegExp(r'^\d{4}-\d{2}-\d{2}T').hasMatch(text)) return formatDateTime(text);
  return text;
}

void _collect(Map<String, dynamic> data, String prefix, List<List<String>> info, Map<String, List<Map<String, dynamic>>> tables) {
  data.forEach((key, value) {
    if (_skipKeys.contains(key)) return;
    final name = prefix.isEmpty ? key : '$prefix $key';
    if (value is List && value.isNotEmpty && value.every((e) => e is Map)) {
      tables[name] = value.map((e) => Map<String, dynamic>.from(e as Map)).toList();
    } else if (value is Map && value.isNotEmpty && value.values.any((e) => e is Map || e is List)) {
      _collect(Map<String, dynamic>.from(value), name, info, tables);
    } else {
      final text = _plain(value);
      if (text.isNotEmpty) info.add([_label(name), text]);
    }
  });
}

/// Builds and shares a PDF of [record].
Future<void> shareRecordPdf({
  required String title,
  required Map<String, dynamic> record,
  required String fileName,
  String? projectName,
}) async {
  final info = <List<String>>[];
  final tables = <String, List<Map<String, dynamic>>>{};
  _collect(record, '', info, tables);
  final doc = await PdfService.createDocument();
  doc.addPage(pw.MultiPage(
    pageFormat: PdfPageFormat.a4,
    margin: const pw.EdgeInsets.all(28),
    footer: PdfService.buildFooter,
    build: (_) => [
      PdfService.buildHeader(title: title, projectName: projectName, date: formatDate(DateTime.now())),
      pw.SizedBox(height: 14),
      if (info.isNotEmpty) PdfService.buildTable(headers: const ['Field', 'Value'], rows: info),
      for (final entry in tables.entries) ...[
        pw.SizedBox(height: 16),
        pw.Text(_label(entry.key), style: pw.TextStyle(fontSize: 13, fontWeight: pw.FontWeight.bold)),
        pw.SizedBox(height: 6),
        () {
          final cols = <String>[];
          for (final row in entry.value) {
            for (final k in row.keys) {
              if (!_skipKeys.contains(k) && !cols.contains(k)) cols.add(k);
            }
          }
          return PdfService.buildTable(
            headers: ['#', ...cols.map(_label)],
            rows: [
              for (var i = 0; i < entry.value.length; i++) ['${i + 1}', ...cols.map((c) => _plain(entry.value[i][c]))],
            ],
          );
        }(),
      ],
    ],
  ));
  final safe = fileName.replaceAll(RegExp(r'[^A-Za-z0-9._-]+'), '_');
  await PdfService.sharePdf(doc, safe.endsWith('.pdf') ? safe : '$safe.pdf');
}

/// Fetches `/api/[entity]/[id]` and shares its PDF, showing errors as a snackbar.
Future<void> downloadEntityPdf(
  BuildContext context, {
  required String entity,
  required String id,
  required String title,
  required String fileName,
  String? projectName,
}) async {
  paritySnack(context, 'Preparing PDF...');
  final res = await ApiClient.getJson('/api/$entity/$id');
  if (!context.mounted) return;
  if (res['success'] != true) {
    paritySnack(context, res['error']?.toString() ?? 'Unable to load record.', error: true);
    return;
  }
  final record = extractRecord(res['data'], [entity, 'record', 'item']);
  try {
    await shareRecordPdf(title: title, record: record, fileName: fileName, projectName: projectName);
  } catch (e) {
    if (context.mounted) paritySnack(context, 'Unable to create PDF: $e', error: true);
  }
}
