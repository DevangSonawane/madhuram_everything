import 'package:flutter_test/flutter_test.dart';
import 'package:madhuram_app/utils/access_control.dart';

Map<String, dynamic> userWith({String role = 'labour', Map? pages, Map? functions}) => {
      'id': 7,
      'role': role,
      'access_control': {'pages': pages ?? {}, 'functions': functions ?? {}},
    };

void main() {
  test('admin roles can do everything', () {
    for (final role in ['admin', 'Super Admin', 'site-admin']) {
      final u = userWith(role: role);
      expect(isAdminUser(u), isTrue, reason: role);
      expect(canDelete(u, 'purchase_order'), isTrue);
      expect(canViewModule(u, 'access_control'), isTrue);
    }
  });

  test('everyone can view project pages, admin pages need a grant', () {
    final u = userWith();
    expect(hasRouteAccess(u, '/samples'), isTrue);
    expect(hasRouteAccess(u, '/billing'), isTrue);
    expect(hasRouteAccess(u, '/user-management'), isFalse);
    expect(hasRouteAccess(u, '/live-location'), isFalse);
    final granted = userWith(pages: {'/live-location': true});
    expect(hasRouteAccess(granted, '/live-location'), isTrue);
  });

  test('create/edit/delete need an explicit function grant', () {
    expect(canCreate(userWith(), 'sample'), isFalse);
    final u = userWith(functions: {'sample_add': true, 'samples_edit': false, 'purchase_request_delete': true});
    expect(canCreate(u, 'sample'), isTrue);
    expect(canEdit(u, 'sample'), isFalse);
    expect(canDelete(u, 'purchase_request'), isTrue);
    expect(canDelete(u, 'purchase_order'), isFalse);
  });

  test('any granted alias wins over a denied one', () {
    final u = userWith(functions: {'samples.create': false, 'sample_add': true});
    expect(canCreate(u, 'sample'), isTrue);
  });

  test('po officer can manage vendor comparisons', () {
    expect(canApprove(userWith(role: 'po_officer'), 'vendor_comparison'), isTrue);
    expect(canApprove(userWith(role: 'po_officer'), 'itr'), isFalse);
  });
}
