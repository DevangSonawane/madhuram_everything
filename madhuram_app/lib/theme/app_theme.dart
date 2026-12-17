import 'package:flutter/material.dart';
import 'package:google_fonts/google_fonts.dart';

/// App theme using the web app's palette and fonts (asynkdevang/tailwind.config.js).
class AppTheme {
  // Primary color from React app
  static const Color primaryColor = Color(0xFF4A5FE0);

  // Light theme colors matching React's CSS variables
  static const Color lightBackground = Color(0xFFFAFAF8); // warm off-white
  static const Color lightForeground = Color(0xFF131729); // deep blue-grey
  static const Color lightCard = Colors.white;
  static const Color lightMuted = Color(0xFFF4F4F1);
  static const Color lightMutedForeground = Color(0xFF565D85);
  static const Color lightBorder = Color(0xFFEBEBE6);
  static const Color lightDestructive = Color(0xFFE15C74);

  // Dark theme colors
  static const Color darkBackground = Color(0xFF0B0E1A);
  static const Color darkForeground = Color(0xFFF4F4F1);
  static const Color darkCard = Color(0xFF131729);
  static const Color darkMuted = Color(0xFF1B2036);
  static const Color darkMutedForeground = Color(0xFF9CA3C4);
  static const Color darkBorder = Color(0xFF262C47);

  // Sidebar colors
  static const Color sidebarBackground = Color(0xFF0B0E1A);
  static const Color sidebarDarkBackground = Color(0xFF0B0E1A);

  // Web palette names
  static const Color ink950 = Color(0xFF0B0E1A);
  static const Color ink800 = Color(0xFF1B2036);
  static const Color ink500 = Color(0xFF565D85);
  static const Color ink300 = Color(0xFF9CA3C4);
  static const Color brand50 = Color(0xFFEEF1FF);
  static const Color brand200 = Color(0xFFB9C4FF);
  static const Color brand300 = Color(0xFF8E9FFF);
  static const Color brand400 = Color(0xFF6478F5);
  static const Color brand600 = Color(0xFF3B4AC2);
  static const Color brand700 = Color(0xFF2F3B9C);

  static const List<BoxShadow> cardShadow = [
    BoxShadow(color: Color(0x0A0B0E1A), blurRadius: 2, offset: Offset(0, 1)),
    BoxShadow(
      color: Color(0x140B0E1A),
      blurRadius: 24,
      spreadRadius: -8,
      offset: Offset(0, 8),
    ),
  ];

  static const TextStyle _buttonText = TextStyle(
    fontFamily: 'Inter',
    fontSize: 14,
    fontWeight: FontWeight.w600,
    letterSpacing: 0,
  );

  /// Enables bundled Inter fallback for display/number typography in tests.
  static bool useBundledFallbackFontsForTest = false;

  /// Headings: Plus Jakarta Sans, like the web's `font-display`.
  static TextStyle display({
    double size = 18,
    FontWeight weight = FontWeight.w700,
    Color? color,
  }) => useBundledFallbackFontsForTest
      ? TextStyle(
          fontFamily: 'Inter',
          fontSize: size,
          fontWeight: weight,
          color: color,
          letterSpacing: -0.025 * size,
        )
      : GoogleFonts.plusJakartaSans(
          fontSize: size,
          fontWeight: weight,
          color: color,
          letterSpacing: -0.025 * size,
        );

  /// Figures: JetBrains Mono, like the web's `.num`.
  static TextStyle number({
    double size = 14,
    FontWeight weight = FontWeight.w700,
    Color? color,
  }) => useBundledFallbackFontsForTest
      ? TextStyle(
          fontFamily: 'Inter',
          fontSize: size,
          fontWeight: weight,
          color: color,
          fontFeatures: const [FontFeature.tabularFigures()],
        )
      : GoogleFonts.jetBrainsMono(
          fontSize: size,
          fontWeight: weight,
          color: color,
          fontFeatures: const [FontFeature.tabularFigures()],
        );

  /// Small uppercase field label, like the web's `.label`.
  static TextStyle label(bool dark) => TextStyle(
    fontSize: 12,
    fontWeight: FontWeight.w600,
    letterSpacing: 0.3,
    color: dark ? darkMutedForeground : lightMutedForeground,
  );

  /// Light theme
  static ThemeData lightTheme() {
    return ThemeData(
      useMaterial3: true,
      fontFamily: 'Inter',
      brightness: Brightness.light,
      primaryColor: primaryColor,
      scaffoldBackgroundColor: lightBackground,
      colorScheme: ColorScheme.light(
        primary: primaryColor,
        onPrimary: Colors.white,
        secondary: lightMuted,
        onSecondary: lightForeground,
        surface: lightCard,
        onSurface: lightForeground,
        error: lightDestructive,
        onError: Colors.white,
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: Colors.transparent,
        elevation: 0,
        centerTitle: false,
        iconTheme: const IconThemeData(color: lightForeground),
        titleTextStyle: display(color: lightForeground),
      ),
      cardTheme: CardThemeData(
        color: lightCard,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: const BorderSide(color: lightBorder),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: lightCard,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: const BorderSide(color: lightBorder),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: const BorderSide(color: lightBorder),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: const BorderSide(width: 1.5, color: brand400),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: BorderSide(width: 1, color: lightDestructive),
        ),
        focusedErrorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: BorderSide(width: 1, color: lightDestructive),
        ),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 14,
        ),
        hintStyle: TextStyle(color: lightMutedForeground.withValues(alpha: 0.6)),
        // Labels stay visible above the field, as on the web.
        floatingLabelBehavior: FloatingLabelBehavior.always,
        labelStyle: const TextStyle(
          color: lightMutedForeground,
          fontWeight: FontWeight.w600,
        ),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: primaryColor,
          foregroundColor: Colors.white,
          minimumSize: const Size(44, 44),
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          textStyle: _buttonText,
          elevation: 0,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: primaryColor,
          foregroundColor: Colors.white,
          minimumSize: const Size(44, 44),
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          textStyle: _buttonText,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        ),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: lightCard,
        surfaceTintColor: Colors.transparent,
        titleTextStyle: display(color: lightForeground),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: const BorderSide(color: lightBorder),
        ),
      ),
      bottomSheetTheme: const BottomSheetThemeData(
        backgroundColor: lightCard,
        surfaceTintColor: Colors.transparent,
      ),
      popupMenuTheme: PopupMenuThemeData(
        color: lightCard,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: const BorderSide(color: lightBorder),
        ),
      ),
      chipTheme: ChipThemeData(
        backgroundColor: lightCard,
        selectedColor: brand50,
        side: const BorderSide(color: lightBorder),
        labelStyle: const TextStyle(
          fontFamily: 'Inter',
          fontSize: 13,
          fontWeight: FontWeight.w600,
          color: lightForeground,
        ),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          backgroundColor: lightCard,
          foregroundColor: lightForeground,
          minimumSize: const Size(44, 44),
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          textStyle: _buttonText,
          side: const BorderSide(color: lightBorder),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: primaryColor,
          minimumSize: const Size(0, 40),
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          textStyle: _buttonText,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        ),
      ),
      dividerTheme: DividerThemeData(color: lightBorder, thickness: 1),
      drawerTheme: const DrawerThemeData(backgroundColor: sidebarBackground),
      textTheme: TextTheme(
        headlineLarge: display(size: 30, color: lightForeground),
        headlineMedium: display(size: 24, color: lightForeground),
        titleLarge: display(color: lightForeground),
        titleMedium: const TextStyle(letterSpacing: 0, 
          fontSize: 16,
          fontWeight: FontWeight.w500,
          color: lightForeground,
        ),
        bodyLarge: const TextStyle(letterSpacing: 0, fontSize: 16, color: lightForeground),
        bodyMedium: const TextStyle(letterSpacing: 0, fontSize: 14, color: lightForeground),
        bodySmall: const TextStyle(letterSpacing: 0, fontSize: 12, color: lightMutedForeground),
        labelLarge: const TextStyle(letterSpacing: 0, 
          fontSize: 14,
          fontWeight: FontWeight.w500,
          color: lightForeground,
        ),
        labelSmall: const TextStyle(
          fontSize: 10,
          fontWeight: FontWeight.w600,
          color: lightMutedForeground,
          letterSpacing: 0.5,
        ),
      ),
    );
  }

  /// Dark theme
  static ThemeData darkTheme() {
    return ThemeData(
      useMaterial3: true,
      fontFamily: 'Inter',
      brightness: Brightness.dark,
      primaryColor: primaryColor,
      scaffoldBackgroundColor: darkBackground,
      colorScheme: ColorScheme.dark(
        primary: primaryColor,
        onPrimary: Colors.white,
        secondary: darkMuted,
        onSecondary: darkForeground,
        surface: darkCard,
        onSurface: darkForeground,
        error: lightDestructive,
        onError: Colors.white,
      ),
      appBarTheme: AppBarTheme(
        backgroundColor: Colors.transparent,
        elevation: 0,
        centerTitle: false,
        iconTheme: const IconThemeData(color: darkForeground),
        titleTextStyle: const TextStyle(
          color: darkForeground,
          fontSize: 20,
          fontWeight: FontWeight.w600,
        ),
      ),
      cardTheme: CardThemeData(
        color: darkCard,
        elevation: 0,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: const BorderSide(color: darkBorder),
        ),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: darkCard,
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: const BorderSide(color: darkBorder),
        ),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: const BorderSide(color: darkBorder),
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: const BorderSide(width: 1.5, color: brand400),
        ),
        errorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: BorderSide(width: 1, color: lightDestructive),
        ),
        focusedErrorBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(8),
          borderSide: BorderSide(width: 1, color: lightDestructive),
        ),
        contentPadding: const EdgeInsets.symmetric(
          horizontal: 16,
          vertical: 14,
        ),
        hintStyle: const TextStyle(color: darkMutedForeground),
      ),
      elevatedButtonTheme: ElevatedButtonThemeData(
        style: ElevatedButton.styleFrom(
          backgroundColor: primaryColor,
          foregroundColor: Colors.white,
          minimumSize: const Size(44, 44),
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          textStyle: _buttonText,
          elevation: 0,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: primaryColor,
          foregroundColor: Colors.white,
          minimumSize: const Size(44, 44),
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          textStyle: _buttonText,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        ),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: darkCard,
        surfaceTintColor: Colors.transparent,
        titleTextStyle: display(color: darkForeground),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: const BorderSide(color: darkBorder),
        ),
      ),
      bottomSheetTheme: const BottomSheetThemeData(
        backgroundColor: darkCard,
        surfaceTintColor: Colors.transparent,
      ),
      popupMenuTheme: PopupMenuThemeData(
        color: darkCard,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: const BorderSide(color: darkBorder),
        ),
      ),
      chipTheme: ChipThemeData(
        backgroundColor: darkCard,
        selectedColor: darkMuted,
        side: const BorderSide(color: darkBorder),
        labelStyle: const TextStyle(
          fontFamily: 'Inter',
          fontSize: 13,
          fontWeight: FontWeight.w600,
          color: darkForeground,
        ),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          backgroundColor: darkCard,
          foregroundColor: darkForeground,
          minimumSize: const Size(44, 44),
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          textStyle: _buttonText,
          side: const BorderSide(color: darkBorder),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: primaryColor,
          minimumSize: const Size(0, 40),
          tapTargetSize: MaterialTapTargetSize.shrinkWrap,
          textStyle: _buttonText,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
        ),
      ),
      dividerTheme: DividerThemeData(color: darkBorder, thickness: 1),
      drawerTheme: const DrawerThemeData(
        backgroundColor: sidebarDarkBackground,
      ),
      textTheme: TextTheme(
        headlineLarge: display(size: 30, color: darkForeground),
        headlineMedium: display(size: 24, color: darkForeground),
        titleLarge: display(color: darkForeground),
        titleMedium: const TextStyle(letterSpacing: 0, 
          fontSize: 16,
          fontWeight: FontWeight.w500,
          color: darkForeground,
        ),
        bodyLarge: const TextStyle(letterSpacing: 0, fontSize: 16, color: darkForeground),
        bodyMedium: const TextStyle(letterSpacing: 0, fontSize: 14, color: darkForeground),
        bodySmall: const TextStyle(letterSpacing: 0, fontSize: 12, color: darkMutedForeground),
        labelLarge: const TextStyle(letterSpacing: 0, 
          fontSize: 14,
          fontWeight: FontWeight.w500,
          color: darkForeground,
        ),
        labelSmall: const TextStyle(
          fontSize: 10,
          fontWeight: FontWeight.w600,
          color: darkMutedForeground,
          letterSpacing: 0.5,
        ),
      ),
    );
  }
}

/// Extension for easy color access
extension ThemeExtensions on BuildContext {
  ThemeData get theme => Theme.of(this);
  ColorScheme get colorScheme => Theme.of(this).colorScheme;
  TextTheme get textTheme => Theme.of(this).textTheme;

  Color get primaryColor => AppTheme.primaryColor;
  bool get isDark => Theme.of(this).brightness == Brightness.dark;

  Color get mutedColor => isDark ? AppTheme.darkMuted : AppTheme.lightMuted;
  Color get mutedForeground =>
      isDark ? AppTheme.darkMutedForeground : AppTheme.lightMutedForeground;
  Color get borderColor => isDark ? AppTheme.darkBorder : AppTheme.lightBorder;
}
