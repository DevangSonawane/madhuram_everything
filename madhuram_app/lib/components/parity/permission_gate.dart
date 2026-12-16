import 'package:flutter/widgets.dart';

/// Shows [child] only when [allowed]. Used to hide create / edit / delete
/// controls the admin has not granted in Access Control.
class PermissionGate extends StatelessWidget {
  final bool allowed;
  final Widget child;

  const PermissionGate({super.key, required this.allowed, required this.child});

  @override
  Widget build(BuildContext context) => allowed ? child : const SizedBox.shrink();
}
