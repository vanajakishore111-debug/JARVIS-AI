package com.jarvis.ai.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

object JarvisColors {
    val VoidBlack = Color(0xFF000000)
    val SurfaceDark = Color(0xFF040912)
    val SurfaceElevated = Color(0xFF081221)
    val SurfaceBorder = Color(0xFF122844)
    val ElectricCyan = Color(0xFF00D4FF)
    val SkyGlow = Color(0xFF38BDF8)
    val BrightIce = Color(0xFFA5F3FC)
    val DeepBlue = Color(0xFF0066FF)
    val TextPrimary = Color(0xFFE2E8F0)
    val TextMuted = Color(0xFF94A3B8)
    val SuccessEmerald = Color(0xFF34D399)
    val ErrorRose = Color(0xFFFB7185)
}

private val JarvisColorScheme = darkColorScheme(
    primary = JarvisColors.ElectricCyan,
    onPrimary = Color(0xFF001420),
    secondary = JarvisColors.SkyGlow,
    onSecondary = Color(0xFF001A2C),
    tertiary = JarvisColors.DeepBlue,
    background = JarvisColors.VoidBlack,
    onBackground = JarvisColors.TextPrimary,
    surface = JarvisColors.SurfaceDark,
    onSurface = JarvisColors.TextPrimary,
    surfaceVariant = JarvisColors.SurfaceElevated,
    onSurfaceVariant = JarvisColors.TextMuted,
    outline = JarvisColors.SurfaceBorder,
    error = JarvisColors.ErrorRose
)

private val JarvisTypography = Typography(
    headlineSmall = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 22.sp,
        letterSpacing = 0.6.sp,
        color = JarvisColors.TextPrimary
    ),
    titleMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.SemiBold,
        fontSize = 16.sp,
        letterSpacing = 0.5.sp,
        color = JarvisColors.TextPrimary
    ),
    bodyMedium = TextStyle(
        fontFamily = FontFamily.SansSerif,
        fontWeight = FontWeight.Normal,
        fontSize = 14.sp,
        lineHeight = 21.sp,
        color = JarvisColors.TextPrimary
    ),
    labelMedium = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontWeight = FontWeight.Medium,
        fontSize = 12.sp,
        letterSpacing = 0.8.sp,
        color = JarvisColors.SkyGlow
    ),
    labelSmall = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontWeight = FontWeight.Medium,
        fontSize = 10.sp,
        letterSpacing = 1.1.sp,
        color = JarvisColors.TextMuted
    )
)

@Composable
fun JarvisTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = JarvisColorScheme,
        typography = JarvisTypography,
        content = content
    )
}
