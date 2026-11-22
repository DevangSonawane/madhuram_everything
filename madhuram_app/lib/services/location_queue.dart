import 'dart:convert';

import 'package:sqflite/sqflite.dart';

/// A queued location point, waiting to be sent to `/api/location/track`.
class QueuedPoint {
  final int id;
  final int? attendanceId;
  final Map<String, dynamic> payload;

  const QueuedPoint({
    required this.id,
    required this.attendanceId,
    required this.payload,
  });
}

/// Durable offline queue for location points (SQLite).
///
/// Points survive app restarts and network loss. Each row is tagged with the
/// attendance (check-in) it belongs to, so leftovers from an old session are
/// never sent under a new one.
class LocationQueue {
  LocationQueue._();
  static final LocationQueue instance = LocationQueue._();

  static const _table = 'location_queue';
  Database? _db;

  Future<Database> _open() async {
    final existing = _db;
    if (existing != null) return existing;
    final dir = await getDatabasesPath();
    final db = await openDatabase(
      '$dir/location_queue.db',
      version: 1,
      onCreate: (db, _) async {
        await db.execute('''
          CREATE TABLE $_table (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            attendance_id INTEGER,
            recorded_at TEXT NOT NULL UNIQUE,
            payload TEXT NOT NULL
          )
        ''');
      },
    );
    _db = db;
    return db;
  }

  Future<void> add(int? attendanceId, Map<String, dynamic> point) async {
    final db = await _open();
    await db.insert(_table, {
      'attendance_id': attendanceId,
      'recorded_at': point['recorded_at'],
      'payload': jsonEncode(point),
    }, conflictAlgorithm: ConflictAlgorithm.ignore);
  }

  /// Oldest points first.
  Future<List<QueuedPoint>> peek({int? attendanceId, int limit = 500}) async {
    final db = await _open();
    final rows = await db.query(
      _table,
      where: attendanceId == null ? null : 'attendance_id = ?',
      whereArgs: attendanceId == null ? null : [attendanceId],
      orderBy: 'id ASC',
      limit: limit,
    );
    return rows
        .map(
          (r) => QueuedPoint(
            id: r['id'] as int,
            attendanceId: r['attendance_id'] as int?,
            payload: Map<String, dynamic>.from(
              jsonDecode(r['payload'] as String) as Map,
            ),
          ),
        )
        .toList();
  }

  Future<void> remove(Iterable<QueuedPoint> points) async {
    final ids = points.map((e) => e.id).toList();
    if (ids.isEmpty) return;
    final db = await _open();
    await db.delete(
      _table,
      where: 'id IN (${List.filled(ids.length, '?').join(',')})',
      whereArgs: ids,
    );
  }

  /// Drop points that belong to any other check-in.
  Future<void> removeOtherAttendances(int attendanceId) async {
    final db = await _open();
    await db.delete(
      _table,
      where: 'attendance_id IS NULL OR attendance_id != ?',
      whereArgs: [attendanceId],
    );
  }

  Future<int> count() async {
    final db = await _open();
    return Sqflite.firstIntValue(
          await db.rawQuery('SELECT COUNT(*) FROM $_table'),
        ) ??
        0;
  }

  Future<void> clear() async {
    final db = await _open();
    await db.delete(_table);
  }
}
