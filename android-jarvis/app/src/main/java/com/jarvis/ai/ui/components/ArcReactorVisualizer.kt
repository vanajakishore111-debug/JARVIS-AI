package com.jarvis.ai.ui.components

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jarvis.ai.data.model.CoreStatus
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sin

private const val TWO_PI = (PI * 2.0).toFloat()
private const val TICK_COUNT = 72
private const val BAR_COUNT = 72
private const val LOOP_POINTS = 72

private val COS_TABLE = FloatArray(TICK_COUNT) { i -> cos((i.toFloat() / TICK_COUNT) * TWO_PI) }
private val SIN_TABLE = FloatArray(TICK_COUNT) { i -> sin((i.toFloat() / TICK_COUNT) * TWO_PI) }
private val LOOP_COS = FloatArray(LOOP_POINTS + 1) { i -> cos((i.toFloat() / LOOP_POINTS) * TWO_PI) }
private val LOOP_SIN = FloatArray(LOOP_POINTS + 1) { i -> sin((i.toFloat() / LOOP_POINTS) * TWO_PI) }
private val LOOP_THETA = FloatArray(LOOP_POINTS + 1) { i -> (i.toFloat() / LOOP_POINTS) * TWO_PI }

private data class CorePalette(
    val core: Color,
    val mid: Color,
    val deep: Color,
    val glow: Color,
    val wave: Color,
    val textColor: Color
)

private fun paletteFor(status: CoreStatus): CorePalette = when (status) {
    CoreStatus.STANDBY -> CorePalette(
        core = Color(0xFF38BDF8),
        mid = Color(0xFF0EA5E9).copy(alpha = 0.55f),
        deep = Color(0xFF0284C7).copy(alpha = 0.30f),
        glow = Color(0xFF0EA5E9).copy(alpha = 0.24f),
        wave = Color(0xFF38BDF8),
        textColor = Color(0xFFBAE6FD)
    )
    CoreStatus.LISTENING -> CorePalette(
        core = Color(0xFF00E0FF),
        mid = Color(0xFF00AEFF).copy(alpha = 0.80f),
        deep = Color(0xFF0066FF).copy(alpha = 0.44f),
        glow = Color(0xFF00D4FF).copy(alpha = 0.42f),
        wave = Color(0xFF00E0FF),
        textColor = Color(0xFFCFFAFE)
    )
    CoreStatus.THINKING -> CorePalette(
        core = Color(0xFF00C4FF),
        mid = Color(0xFF2563EB).copy(alpha = 0.84f),
        deep = Color(0xFF1D4ED8).copy(alpha = 0.48f),
        glow = Color(0xFF00A0FF).copy(alpha = 0.42f),
        wave = Color(0xFF38BDF8),
        textColor = Color(0xFFE0F2FE)
    )
    CoreStatus.SPEAKING -> CorePalette(
        core = Color(0xFFA5F3FC),
        mid = Color(0xFF00D4FF).copy(alpha = 0.90f),
        deep = Color(0xFF0284C7).copy(alpha = 0.46f),
        glow = Color(0xFF00E0FF).copy(alpha = 0.50f),
        wave = Color(0xFF22D3EE),
        textColor = Color(0xFFECFEFF)
    )
}

/**
 * Native 60fps Jetpack Compose Canvas port of the JARVIS Iron Man holographic arc reactor core.
 * Reacts smoothly to live microphone RMS levels and speaking pulse intensity without per-frame bitmaps.
 */
@Composable
fun ArcReactorVisualizer(
    status: CoreStatus,
    energyLevel: Float,
    onCoreClick: () -> Unit,
    modifier: Modifier = Modifier
) {
    val palette = remember(status) { paletteFor(status) }
    val infiniteTransition = rememberInfiniteTransition(label = "jarvis_core")
    val phase by infiniteTransition.animateFloat(
        initialValue = 0f,
        targetValue = 360f,
        animationSpec = infiniteRepeatable(
            animation = tween(durationMillis = 12000, easing = LinearEasing),
            repeatMode = RepeatMode.Restart
        ),
        label = "jarvis_phase"
    )
    val speedMultiplier = when (status) {
        CoreStatus.THINKING -> 2.8f
        CoreStatus.SPEAKING -> 2.1f
        CoreStatus.LISTENING -> 1.5f
        CoreStatus.STANDBY -> 1.0f
    }
    val energy = energyLevel.coerceIn(0f, 1f)
    val wavePath = remember { Path() }
    val interactionSource = remember { MutableInteractionSource() }

    Box(
        modifier = modifier,
        contentAlignment = Alignment.Center
    ) {
        Canvas(modifier = Modifier.fillMaxSize()) {
            val cx = size.width / 2f
            val cy = size.height / 2f
            val center = Offset(cx, cy)
            val baseRadius = min(size.width * 0.30f, size.height * 0.36f).coerceAtLeast(88.dp.toPx())
            val rad = Math.toRadians((phase * speedMultiplier).toDouble()).toFloat()

            // 1. Deep radial electric-blue glow
            val haloRadius = baseRadius * (2.05f + energy * 0.45f)
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(palette.glow, palette.deep.copy(alpha = 0.14f), Color.Transparent),
                    center = center,
                    radius = haloRadius
                ),
                radius = haloRadius,
                center = center
            )

            // 2. Side holographic sound waves
            val waveSpan = (cx - baseRadius - 12.dp.toPx()).coerceAtLeast(0f)
            if (waveSpan > 24.dp.toPx()) {
                val activeWave = status == CoreStatus.LISTENING || status == CoreStatus.SPEAKING || status == CoreStatus.THINKING
                val ampBoost = when (status) {
                    CoreStatus.SPEAKING -> 1.25f + energy * 0.7f
                    CoreStatus.LISTENING -> 0.95f + energy * 1.15f
                    CoreStatus.THINKING -> 0.65f
                    CoreStatus.STANDBY -> 0.25f
                }
                for (side in intArrayOf(-1, 1)) {
                    val steps = 28
                    wavePath.reset()
                    for (s in 0..steps) {
                        val t = s.toFloat() / steps
                        val x = cx + side * (baseRadius + 10.dp.toPx() + t * waveSpan)
                        val env = sin(t * PI).toFloat()
                        val yOffset = sin(t * 11f - rad * 3.2f * side) * 26.dp.toPx() * env * ampBoost
                        if (s == 0) wavePath.moveTo(x, cy + yOffset) else wavePath.lineTo(x, cy + yOffset)
                    }
                    if (activeWave) {
                        drawPath(
                            path = wavePath,
                            color = palette.wave.copy(alpha = 0.20f),
                            style = Stroke(width = 5.dp.toPx(), cap = StrokeCap.Round)
                        )
                    }
                    drawPath(
                        path = wavePath,
                        color = palette.wave.copy(alpha = if (activeWave) 0.78f else 0.30f),
                        style = Stroke(width = 1.6.dp.toPx(), cap = StrokeCap.Round)
                    )
                }
            }

            // 3. Outer compass ring and precision degree ticks
            val outerR = baseRadius * 1.28f
            drawCircle(
                color = palette.mid.copy(alpha = 0.22f),
                radius = outerR,
                center = center,
                style = Stroke(width = 1.dp.toPx())
            )
            val tickRotCos = cos(rad * 0.25f)
            val tickRotSin = sin(rad * 0.25f)
            for (i in 0 until TICK_COUNT) {
                val c = COS_TABLE[i] * tickRotCos - SIN_TABLE[i] * tickRotSin
                val s = SIN_TABLE[i] * tickRotCos + COS_TABLE[i] * tickRotSin
                val isMajor = i % 6 == 0
                val innerOff = if (isMajor) 9.dp.toPx() else if (i % 3 == 0) 5.dp.toPx() else 2.5.dp.toPx()
                val outerOff = if (isMajor) 3.dp.toPx() else 0f
                drawLine(
                    color = if (isMajor) palette.core.copy(alpha = 0.65f) else palette.mid.copy(alpha = 0.28f),
                    start = Offset(cx + c * (outerR - innerOff), cy + s * (outerR - innerOff)),
                    end = Offset(cx + c * (outerR + outerOff), cy + s * (outerR + outerOff)),
                    strokeWidth = if (isMajor) 1.5.dp.toPx() else 0.9.dp.toPx()
                )
            }

            // 4. Radial reactive spectrum bars
            val barInner = baseRadius * 1.07f
            val reactive = status == CoreStatus.LISTENING || status == CoreStatus.SPEAKING
            val barRotCos = cos(-rad * 0.30f)
            val barRotSin = sin(-rad * 0.30f)
            for (i in 0 until BAR_COUNT step 2) {
                val c = COS_TABLE[i] * barRotCos - SIN_TABLE[i] * barRotSin
                val s = SIN_TABLE[i] * barRotCos + COS_TABLE[i] * barRotSin
                val synthWave = 0.5f + 0.5f * sin(rad * 2.5f + i * 0.42f)
                val barLen = if (reactive) {
                    (4.dp.toPx() + (0.28f + energy * 0.72f) * synthWave * baseRadius * 0.20f)
                } else {
                    (3.dp.toPx() + synthWave * baseRadius * 0.05f)
                }
                drawLine(
                    color = if (i % 4 == 0) palette.core.copy(alpha = if (reactive) 0.80f else 0.32f)
                    else palette.mid.copy(alpha = if (reactive) 0.55f else 0.20f),
                    start = Offset(cx + c * barInner, cy + s * barInner),
                    end = Offset(cx + c * (barInner + barLen), cy + s * (barInner + barLen)),
                    strokeWidth = 1.8.dp.toPx(),
                    cap = StrokeCap.Round
                )
            }

            // 5. Counter-rotating segmented arc rings
            drawSegmentedRing(center, baseRadius * 1.02f, 4, 2.2.dp.toPx(), -rad * 0.75f, 0.24f, palette.core, 0.92f, palette.wave)
            drawSegmentedRing(center, baseRadius * 0.92f, 3, 4.2.dp.toPx(), rad * 1.05f, 0.36f, palette.mid, 0.68f, null)
            drawSegmentedRing(center, baseRadius * 0.84f, 8, 1.6.dp.toPx(), -rad * 1.45f, 0.42f, palette.core, 0.76f, null)
            drawSegmentedRing(center, baseRadius * 0.75f, 6, 2.0.dp.toPx(), rad * 1.2f, 0.26f, palette.core, 0.86f, palette.wave)

            // 6. Hairline enclosure ring
            drawCircle(
                color = palette.deep,
                radius = baseRadius * 0.68f,
                center = center,
                style = Stroke(width = 1.dp.toPx())
            )

            // 7. Living circular voice-wave membrane
            val rippleAmp = when (status) {
                CoreStatus.SPEAKING -> (6.dp.toPx() + energy * 10.dp.toPx())
                CoreStatus.LISTENING -> (4.dp.toPx() + energy * 11.dp.toPx())
                CoreStatus.THINKING -> 4.dp.toPx()
                CoreStatus.STANDBY -> 1.8.dp.toPx()
            }
            wavePath.reset()
            for (i in 0..LOOP_POINTS) {
                val ripple = sin(LOOP_THETA[i] * 6f + rad * 3.1f) * rippleAmp +
                    cos(LOOP_THETA[i] * 3f - rad * 2.0f) * rippleAmp * 0.35f
                val r = baseRadius * 0.56f + ripple
                val x = cx + LOOP_COS[i] * r
                val y = cy + LOOP_SIN[i] * r
                if (i == 0) wavePath.moveTo(x, y) else wavePath.lineTo(x, y)
            }
            wavePath.close()
            drawPath(
                path = wavePath,
                color = palette.wave.copy(alpha = 0.22f),
                style = Stroke(width = 7.dp.toPx())
            )
            drawPath(
                path = wavePath,
                color = palette.core,
                style = Stroke(width = 2.dp.toPx())
            )

            // 8. Dark translucent inner core chamber
            val coreR = baseRadius * 0.52f
            drawCircle(
                brush = Brush.radialGradient(
                    colors = listOf(palette.glow.copy(alpha = 0.30f), Color(0xCC000A18), Color(0xF0001834)),
                    center = center,
                    radius = coreR
                ),
                radius = coreR,
                center = center
            )

            // 9. Orbiting glint nodes when active
            if (status == CoreStatus.THINKING || status == CoreStatus.SPEAKING) {
                for (n in 0 until 3) {
                    val ang = rad * (1.8f + n * 0.5f) + n * (TWO_PI / 3f)
                    val orbR = baseRadius * (0.92f + (n % 2) * 0.09f)
                    val node = Offset(cx + cos(ang) * orbR, cy + sin(ang) * orbR)
                    drawCircle(color = palette.core.copy(alpha = 0.26f), radius = 6.dp.toPx(), center = node)
                    drawCircle(color = palette.core, radius = 2.4.dp.toPx(), center = node)
                }
            }
        }

        // Interactive center touch target
        Box(
            modifier = Modifier
                .size(144.dp)
                .clip(CircleShape)
                .clickable(
                    interactionSource = interactionSource,
                    indication = null,
                    onClick = onCoreClick
                ),
            contentAlignment = Alignment.Center
        ) {
            Text(
                text = status.label,
                color = palette.textColor,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.SemiBold,
                fontSize = 13.sp,
                letterSpacing = 3.2.sp
            )
        }
    }
}

private fun DrawScope.drawSegmentedRing(
    center: Offset,
    radius: Float,
    segments: Int,
    strokeWidth: Float,
    rotationRad: Float,
    gapRatio: Float,
    color: Color,
    alpha: Float,
    haloColor: Color?
) {
    val segDeg = 360f / segments
    val sweepDeg = segDeg * (1f - gapRatio)
    val rotDeg = Math.toDegrees(rotationRad.toDouble()).toFloat()
    val topLeft = Offset(center.x - radius, center.y - radius)
    val arcSize = Size(radius * 2f, radius * 2f)

    for (i in 0 until segments) {
        val start = rotDeg + i * segDeg
        if (haloColor != null) {
            drawArc(
                color = haloColor.copy(alpha = alpha * 0.22f),
                startAngle = start,
                sweepAngle = sweepDeg,
                useCenter = false,
                topLeft = topLeft,
                size = arcSize,
                style = Stroke(width = strokeWidth + 4.dp.toPx(), cap = StrokeCap.Round)
            )
        }
        drawArc(
            color = color.copy(alpha = alpha),
            startAngle = start,
            sweepAngle = sweepDeg,
            useCenter = false,
            topLeft = topLeft,
            size = arcSize,
            style = Stroke(width = strokeWidth, cap = StrokeCap.Round)
        )
    }
}
