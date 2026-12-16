// The "send by email" form shared by the document screens.
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';

import '../../services/file_service.dart';
import 'parity_actions.dart';
import 'parity_kit.dart';

typedef SendEmail = Future<Map<String, dynamic>> Function(String to, List<String> cc, String message, List<File> files);

Future<void> showEmailSheet(
  BuildContext context, {
  required String title,
  required String intro,
  required SendEmail onSend,
  String to = '',
  String contactLabel = 'Vendor',
  Future<List<ParityOption>> Function()? contacts,
  VoidCallback? onDownload,
}) =>
    showParitySheet<void>(
      context,
      title: title,
      builder: (_) => _EmailSheet(
          intro: intro, onSend: onSend, to: to, contactLabel: contactLabel, contacts: contacts, onDownload: onDownload),
    );

class _EmailSheet extends StatefulWidget {
  final String intro, to, contactLabel;
  final SendEmail onSend;
  final Future<List<ParityOption>> Function()? contacts;
  final VoidCallback? onDownload;
  const _EmailSheet({
    required this.intro,
    required this.onSend,
    required this.to,
    required this.contactLabel,
    this.contacts,
    this.onDownload,
  });

  @override
  State<_EmailSheet> createState() => _EmailSheetState();
}

class _EmailSheetState extends State<_EmailSheet> {
  List<ParityOption> _contacts = [];
  final List<File> _files = [];
  late String _to = widget.to;
  String _cc = '';
  String _message = '';
  String? _error;
  bool _sending = false;

  @override
  void initState() {
    super.initState();
    widget.contacts?.call().then((list) {
      if (mounted) setState(() => _contacts = list);
    });
  }

  Future<void> _send() async {
    if (_to.trim().isEmpty) {
      setState(() => _error = '${widget.contactLabel} email is required.');
      return;
    }
    setState(() {
      _sending = true;
      _error = null;
    });
    final cc = _cc.split(RegExp(r'[,\n]')).map((e) => e.trim()).where((e) => e.isNotEmpty).toList();
    final res = await widget.onSend(_to.trim(), cc, _message.trim(), _files);
    if (!mounted) return;
    if (res['success'] == true) {
      paritySnack(context, 'Email sent.');
      Navigator.of(context).pop();
    } else {
      setState(() {
        _sending = false;
        _error = apiError(res, 'Unable to send the email.');
      });
    }
  }

  @override
  Widget build(BuildContext context) => Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
        Text(widget.intro, style: TextStyle(color: context.mutedFg)),
        const SizedBox(height: 12),
        if (_error != null) ParityMessage(message: _error!, error: true),
        if (_contacts.isNotEmpty)
          ParityDropdown(
            label: widget.contactLabel,
            value: _contacts.any((c) => c.value == _to) ? _to : null,
            hint: 'Choose one or type an email below',
            options: _contacts,
            onChanged: (v) => setState(() => _to = v ?? ''),
          ),
        ParityField(label: 'To *', value: _to, hint: 'Enter email', onChanged: (v) => setState(() => _to = v)),
        ParityField(label: 'CC', value: _cc, hint: 'Comma-separated emails', onChanged: (v) => _cc = v),
        ParityField(label: 'Message', value: _message, maxLines: 4, onChanged: (v) => _message = v),
        for (final f in _files)
          Row(children: [
            const Icon(LucideIcons.paperclip, size: 16),
            const SizedBox(width: 8),
            Expanded(child: Text(fileNameOf(f.path), overflow: TextOverflow.ellipsis)),
            IconButton(
              tooltip: 'Remove',
              icon: const Icon(LucideIcons.x, size: 16),
              onPressed: () => setState(() => _files.remove(f)),
            ),
          ]),
        Align(
          alignment: Alignment.centerLeft,
          child: TextButton.icon(
            onPressed: () async {
              final files = await FileService.pickMultipleFilesWithSource(context: context);
              if (mounted) setState(() => _files.addAll(files));
            },
            icon: const Icon(LucideIcons.upload, size: 16),
            label: const Text('Add attachments'),
          ),
        ),
        const SizedBox(height: 8),
        Row(children: [
          if (widget.onDownload != null) ...[
            Expanded(
              child: OutlinedButton.icon(
                onPressed: widget.onDownload,
                icon: const Icon(LucideIcons.download, size: 16),
                label: const Text('Download'),
              ),
            ),
            const SizedBox(width: 10),
          ],
          Expanded(
            child: FilledButton.icon(
              onPressed: _sending ? null : _send,
              icon: const Icon(LucideIcons.mail, size: 16),
              label: Text(_sending ? 'Sending...' : 'Send Email'),
            ),
          ),
        ]),
      ]);
}
