import 'dart:io';

import 'package:flutter/material.dart';
import 'package:geolocator/geolocator.dart';
import 'package:lucide_icons_flutter/lucide_icons.dart';
import 'package:permission_handler/permission_handler.dart';

import '../../services/location_tracking_service.dart';

/// Shows a "Location sharing on" chip while checked in, or a red banner with a
/// fix-it button when location permission / GPS is off. Renders nothing when
/// the user is not checked in.
class LocationSharingStatus extends StatelessWidget {
  final EdgeInsetsGeometry padding;

  const LocationSharingStatus({
    super.key,
    this.padding = const EdgeInsets.only(bottom: 12),
  });

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<LocationTrackingStatus>(
      valueListenable: LocationTrackingService.instance.status,
      builder: (context, status, _) {
        switch (status) {
          case LocationTrackingStatus.idle:
            return const SizedBox.shrink();
          case LocationTrackingStatus.tracking:
            return Padding(padding: padding, child: const _SharingChip());
          case LocationTrackingStatus.permissionDenied:
            return Padding(
              padding: padding,
              child: _ProblemBanner(
                message:
                    'Location permission is off. Your admins can\'t see your location while you are checked in.',
                actionLabel: 'Allow location',
                onAction: () async {
                  final p = await Geolocator.requestPermission();
                  if (p == LocationPermission.denied ||
                      p == LocationPermission.deniedForever) {
                    await Geolocator.openAppSettings();
                  }
                },
              ),
            );
          case LocationTrackingStatus.gpsOff:
            return Padding(
              padding: padding,
              child: _ProblemBanner(
                message:
                    'Location (GPS) is turned off. Turn it on so your admins can see your location while you are checked in.',
                actionLabel: 'Turn on GPS',
                onAction: () => Geolocator.openLocationSettings(),
              ),
            );
        }
      },
    );
  }
}

class _SharingChip extends StatelessWidget {
  const _SharingChip();

  @override
  Widget build(BuildContext context) {
    const green = Color(0xFF16A34A);
    return Align(
      alignment: Alignment.centerLeft,
      child: InkWell(
        borderRadius: BorderRadius.circular(999),
        onTap: () => _showHelp(context),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
          decoration: BoxDecoration(
            color: green.withValues(alpha: 0.12),
            borderRadius: BorderRadius.circular(999),
            border: Border.all(color: green.withValues(alpha: 0.4)),
          ),
          child: const Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(LucideIcons.mapPin, size: 14, color: green),
              SizedBox(width: 6),
              Text(
                'Location sharing on',
                style: TextStyle(
                  color: green,
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                ),
              ),
              SizedBox(width: 4),
              Icon(LucideIcons.info, size: 12, color: green),
            ],
          ),
        ),
      ),
    );
  }

  void _showHelp(BuildContext context) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      showDragHandle: true,
      builder: (sheetContext) {
        return SafeArea(
          child: SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(20, 0, 20, 20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Location sharing',
                  style: Theme.of(sheetContext).textTheme.titleMedium,
                ),
                const SizedBox(height: 8),
                const Text(
                  'While you are checked in, your location is shared with your '
                  'project admins. It stops automatically when you check out.',
                ),
                if (Platform.isAndroid) ...[
                  const SizedBox(height: 12),
                  const Text(
                    'Some phones stop location sharing to save battery. If your '
                    'location stops updating, allow Madhuram to run without '
                    'battery restrictions.',
                  ),
                  const SizedBox(height: 12),
                  OutlinedButton.icon(
                    icon: const Icon(LucideIcons.batteryCharging, size: 16),
                    label: const Text('Battery settings'),
                    // App info → Battery → Unrestricted / No restrictions.
                    onPressed: () => openAppSettings(),
                  ),
                ],
              ],
            ),
          ),
        );
      },
    );
  }
}

class _ProblemBanner extends StatelessWidget {
  final String message;
  final String actionLabel;
  final Future<void> Function() onAction;

  const _ProblemBanner({
    required this.message,
    required this.actionLabel,
    required this.onAction,
  });

  @override
  Widget build(BuildContext context) {
    const red = Color(0xFFC43F58);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: red.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: red.withValues(alpha: 0.4)),
      ),
      child: Row(
        children: [
          const Icon(LucideIcons.mapPinOff, size: 18, color: red),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              message,
              style: const TextStyle(color: red, fontSize: 13),
            ),
          ),
          const SizedBox(width: 8),
          TextButton(
            onPressed: () => onAction(),
            child: Text(actionLabel),
          ),
        ],
      ),
    );
  }
}
