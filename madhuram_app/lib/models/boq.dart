class BOQItem {
  final String id;
  final String? projectId;
  final String? code;
  final String? itemNo;
  final String? itemCode;
  final String? hsn;
  final String? sacCode;
  final String category;
  final String description;
  final String? floor;
  final String unit;
  final double quantity;
  final double? usedQuantity;
  final double? remainingQuantity;
  final double? rate;
  final double? amount;
  final String? boqFile;
  final String? client;
  final DateTime? createdAt;

  /// The record exactly as the API sent it.
  final Map<String, dynamic> raw;

  const BOQItem({
    required this.id,
    this.projectId,
    this.code,
    this.itemNo,
    this.itemCode,
    this.hsn,
    this.sacCode,
    required this.category,
    required this.description,
    this.floor,
    required this.unit,
    required this.quantity,
    this.usedQuantity,
    this.remainingQuantity,
    this.rate,
    this.amount,
    this.boqFile,
    this.client,
    this.createdAt,
    this.raw = const {},
  });

  factory BOQItem.fromJson(Map<String, dynamic> json) {
    return BOQItem(
      id: (json['boq_id'] ?? json['id'] ?? '').toString(),
      raw: json,
      projectId: json['project_id']?.toString(),
      code: json['code']?.toString() ?? json['item_no']?.toString(),
      itemNo: json['item_no']?.toString(),
      itemCode: json['item_code']?.toString(),
      hsn: json['hsn']?.toString(),
      sacCode: json['sac_code']?.toString(),
      category: _firstText([json['section'], json['category']]),
      description: _firstText([json['description'], json['item_description']]),
      floor: json['floor']?.toString(),
      unit: json['unit']?.toString() ?? '',
      quantity: _parseDouble(json['quantity']),
      usedQuantity: _parseNullableDouble(
        json['used_quantity'] ?? json['usedQty'] ?? json['used'],
      ),
      remainingQuantity: _parseNullableDouble(
        json['remaining_quantity'] ?? json['remainingQty'] ?? json['remaining'],
      ),
      rate: json['rate'] != null ? _parseDouble(json['rate']) : null,
      amount: json['amount'] != null ? _parseDouble(json['amount']) : null,
      boqFile: json['boq_file']?.toString(),
      client: (json['client'] ?? json['boq_client'] ?? json['client_format'])
          ?.toString()
          .trim()
          .toLowerCase(),
      createdAt: json['created_at'] != null
          ? DateTime.tryParse(json['created_at'].toString())
          : null,
    );
  }

  Map<String, dynamic> toJson() => {
    'boq_id': id,
    'project_id': projectId,
    'code': code,
    'item_no': itemNo,
    'item_code': itemCode,
    'hsn': hsn,
    'sac_code': sacCode,
    'category': category,
    'description': description,
    'floor': floor,
    'unit': unit,
    'quantity': quantity,
    'used_quantity': usedQuantity,
    'remaining_quantity': remainingQuantity,
    'rate': rate,
    'amount': amount,
    'boq_file': boqFile,
    'client': client,
  };

  static String _firstText(List<dynamic> values) {
    for (final value in values) {
      final text = value?.toString().trim() ?? '';
      if (text.isNotEmpty) return text;
    }
    return '';
  }

  static double _parseDouble(dynamic value) {
    if (value == null) return 0;
    if (value is double) return value;
    if (value is int) return value.toDouble();
    if (value is String) return double.tryParse(value.replaceAll(',', '')) ?? 0;
    return 0;
  }

  static double? _parseNullableDouble(dynamic value) {
    if (value == null || value == '') return null;
    if (value is num) return value.toDouble();
    if (value is String) {
      final cleaned = value.replaceAll(',', '').trim();
      if (cleaned.isEmpty) return null;
      return double.tryParse(cleaned);
    }
    return null;
  }

  BOQItem copyWith({
    String? id,
    String? projectId,
    String? code,
    String? itemNo,
    String? itemCode,
    String? hsn,
    String? sacCode,
    String? category,
    String? description,
    String? floor,
    String? unit,
    double? quantity,
    double? usedQuantity,
    double? remainingQuantity,
    double? rate,
    double? amount,
    String? boqFile,
    String? client,
  }) {
    return BOQItem(
      id: id ?? this.id,
      projectId: projectId ?? this.projectId,
      code: code ?? this.code,
      itemNo: itemNo ?? this.itemNo,
      itemCode: itemCode ?? this.itemCode,
      hsn: hsn ?? this.hsn,
      sacCode: sacCode ?? this.sacCode,
      category: category ?? this.category,
      description: description ?? this.description,
      floor: floor ?? this.floor,
      unit: unit ?? this.unit,
      quantity: quantity ?? this.quantity,
      usedQuantity: usedQuantity ?? this.usedQuantity,
      remainingQuantity: remainingQuantity ?? this.remainingQuantity,
      rate: rate ?? this.rate,
      amount: amount ?? this.amount,
      boqFile: boqFile ?? this.boqFile,
      client: client ?? this.client,
      createdAt: createdAt,
      raw: raw,
    );
  }
}
