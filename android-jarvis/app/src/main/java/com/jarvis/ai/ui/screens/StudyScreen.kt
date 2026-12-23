package com.jarvis.ai.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CheckCircle
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.VolumeUp
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateMapOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jarvis.ai.data.model.DifficultyLevel
import com.jarvis.ai.data.model.StudyMode
import com.jarvis.ai.ui.StudyUiState
import com.jarvis.ai.ui.theme.JarvisColors

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun StudyScreen(
    state: StudyUiState,
    onTopicChange: (String) -> Unit,
    onModeChange: (StudyMode) -> Unit,
    onLanguageChange: (String) -> Unit,
    onLevelChange: (DifficultyLevel) -> Unit,
    onGenerate: () -> Unit,
    onReadAloud: (String, String) -> Unit,
    modifier: Modifier = Modifier
) {
    val scroll = rememberScrollState()
    val flippedCards = remember(state.result) { mutableStateMapOf<Int, Boolean>() }
    val pickedAnswers = remember(state.result) { mutableStateMapOf<Int, Int>() }

    val presets = if (state.language == "ta-IN") {
        listOf(
            "இருபடிச் சமன்பாடு (Maths)",
            "நியூட்டன் விதிகள் (Science)",
            "English Grammar Tenses",
            "ஒளிச்சேர்க்கை"
        )
    } else {
        listOf(
            "Linear Equations: 2x + 5 = 17",
            "Newton's Laws of Motion",
            "English Tenses & Grammar",
            "Photosynthesis"
        )
    }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(JarvisColors.VoidBlack)
            .verticalScroll(scroll)
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Column {
            Text(
                text = "Study Assistant",
                color = JarvisColors.TextPrimary,
                fontSize = 22.sp,
                fontWeight = FontWeight.SemiBold
            )
            Text(
                text = "Maths step-by-step, Science, and English in English or தமிழ்.",
                color = JarvisColors.TextMuted,
                fontSize = 13.sp
            )
        }

        Surface(
            shape = RoundedCornerShape(16.dp),
            color = JarvisColors.SurfaceDark,
            border = BorderStroke(1.dp, JarvisColors.SurfaceBorder),
            modifier = Modifier.fillMaxWidth()
        ) {
            Column(
                modifier = Modifier.padding(14.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    StudyMode.entries.forEach { mode ->
                        FilterChip(
                            selected = state.mode == mode,
                            onClick = { onModeChange(mode) },
                            label = { Text(mode.label, fontSize = 12.sp) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = JarvisColors.ElectricCyan.copy(alpha = 0.22f),
                                selectedLabelColor = JarvisColors.BrightIce,
                                labelColor = JarvisColors.TextMuted
                            )
                        )
                    }
                }

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = state.language == "en-US",
                        onClick = { onLanguageChange("en-US") },
                        label = { Text("English", fontSize = 12.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = JarvisColors.SkyGlow.copy(alpha = 0.22f),
                            selectedLabelColor = JarvisColors.BrightIce
                        )
                    )
                    FilterChip(
                        selected = state.language == "ta-IN",
                        onClick = { onLanguageChange("ta-IN") },
                        label = { Text("தமிழ்", fontSize = 12.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = JarvisColors.SkyGlow.copy(alpha = 0.22f),
                            selectedLabelColor = JarvisColors.BrightIce
                        )
                    )
                }

                Row(
                    modifier = Modifier.horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    DifficultyLevel.entries.forEach { lvl ->
                        FilterChip(
                            selected = state.level == lvl,
                            onClick = { onLevelChange(lvl) },
                            label = { Text(lvl.label, fontSize = 11.sp) },
                            colors = FilterChipDefaults.filterChipColors(
                                selectedContainerColor = JarvisColors.DeepBlue.copy(alpha = 0.35f),
                                selectedLabelColor = JarvisColors.TextPrimary
                            )
                        )
                    }
                }

                OutlinedTextField(
                    value = state.topic,
                    onValueChange = onTopicChange,
                    modifier = Modifier.fillMaxWidth(),
                    placeholder = {
                        Text(
                            text = if (state.language == "ta-IN") {
                                "உதாரணம்: ஒளிச்சேர்க்கை, 2x + 5 = 17..."
                            } else {
                                "Enter Maths problem, Science, or English topic..."
                            },
                            color = JarvisColors.TextMuted,
                            fontSize = 13.sp
                        )
                    },
                    singleLine = false,
                    maxLines = 3,
                    shape = RoundedCornerShape(12.dp),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = JarvisColors.ElectricCyan,
                        unfocusedBorderColor = JarvisColors.SurfaceBorder,
                        focusedContainerColor = JarvisColors.VoidBlack,
                        unfocusedContainerColor = JarvisColors.VoidBlack,
                        focusedTextColor = JarvisColors.TextPrimary,
                        unfocusedTextColor = JarvisColors.TextPrimary
                    )
                )

                Button(
                    onClick = onGenerate,
                    enabled = state.topic.isNotBlank() && !state.isLoading,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = JarvisColors.ElectricCyan,
                        contentColor = Color.Black
                    )
                ) {
                    if (state.isLoading) {
                        CircularProgressIndicator(
                            modifier = Modifier.size(18.dp),
                            strokeWidth = 2.dp,
                            color = Color.Black
                        )
                        Spacer(modifier = Modifier.width(8.dp))
                        Text("Generating...", fontWeight = FontWeight.SemiBold)
                    } else {
                        Text("Generate Lesson", fontWeight = FontWeight.SemiBold)
                    }
                }

                if (!state.error.isNullOrBlank()) {
                    Text(text = state.error, color = JarvisColors.ErrorRose, fontSize = 12.sp)
                }
            }
        }

        // Quick Maths/Science/English presets
        if (state.result == null && !state.isLoading) {
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                presets.forEach { preset ->
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = JarvisColors.SurfaceElevated,
                        border = BorderStroke(1.dp, JarvisColors.SurfaceBorder),
                        modifier = Modifier.clickable { onTopicChange(preset) }
                    ) {
                        Text(
                            text = preset,
                            color = JarvisColors.SkyGlow,
                            fontSize = 12.sp,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                        )
                    }
                }
            }
        }

        val result = state.result
        if (result != null) {
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = JarvisColors.SurfaceDark,
                border = BorderStroke(1.dp, JarvisColors.ElectricCyan.copy(alpha = 0.25f)),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(
                    modifier = Modifier.padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.Top
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                text = result.mode.uppercase(),
                                color = JarvisColors.ElectricCyan,
                                fontFamily = FontFamily.Monospace,
                                fontSize = 11.sp
                            )
                            Text(
                                text = result.title,
                                color = JarvisColors.TextPrimary,
                                fontSize = 18.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                        TextButton(
                            onClick = {
                                val textToSpeak = result.explanation?.takeIf { it.isNotBlank() }
                                    ?: "${result.title}. ${result.spokenIntro}"
                                onReadAloud(textToSpeak.take(1100), result.speechLang)
                            }
                        ) {
                            Icon(Icons.Default.VolumeUp, contentDescription = null, tint = JarvisColors.ElectricCyan, modifier = Modifier.size(16.dp))
                            Spacer(modifier = Modifier.width(4.dp))
                            Text("Read", color = JarvisColors.ElectricCyan, fontSize = 12.sp)
                        }
                    }

                    if (!result.explanation.isNullOrBlank()) {
                        Text(
                            text = result.explanation,
                            color = JarvisColors.TextPrimary,
                            fontSize = 14.sp,
                            lineHeight = 22.sp
                        )
                    }

                    if (!result.keyPoints.isNullOrEmpty()) {
                        Text(
                            text = "Key Takeaways",
                            color = JarvisColors.SkyGlow,
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 14.sp
                        )
                        result.keyPoints.forEachIndexed { idx, pt ->
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    text = "0${idx + 1}",
                                    color = JarvisColors.ElectricCyan,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 12.sp
                                )
                                Text(
                                    text = pt,
                                    color = JarvisColors.TextPrimary,
                                    fontSize = 13.sp,
                                    lineHeight = 20.sp
                                )
                            }
                        }
                    }

                    if (!result.example.isNullOrBlank()) {
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = JarvisColors.VoidBlack,
                            border = BorderStroke(1.dp, JarvisColors.SurfaceBorder),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(12.dp)) {
                                Text("Example & Analogy", color = JarvisColors.TextMuted, fontFamily = FontFamily.Monospace, fontSize = 11.sp)
                                Spacer(modifier = Modifier.height(4.dp))
                                Text(result.example, color = JarvisColors.TextPrimary, fontSize = 13.sp, lineHeight = 19.sp)
                            }
                        }
                    }

                    // Flashcards mode
                    result.flashcards?.forEachIndexed { idx, card ->
                        val isFlipped = flippedCards[idx] == true
                        Surface(
                            shape = RoundedCornerShape(12.dp),
                            color = if (isFlipped) JarvisColors.ElectricCyan.copy(alpha = 0.10f) else JarvisColors.VoidBlack,
                            border = BorderStroke(
                                1.dp,
                                if (isFlipped) JarvisColors.ElectricCyan.copy(alpha = 0.55f) else JarvisColors.SurfaceBorder
                            ),
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable { flippedCards[idx] = !isFlipped }
                        ) {
                            Column(modifier = Modifier.padding(14.dp)) {
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = "Card ${idx + 1} · ${if (isFlipped) "Answer" else "Question"}",
                                        color = JarvisColors.SkyGlow,
                                        fontFamily = FontFamily.Monospace,
                                        fontSize = 11.sp
                                    )
                                    Icon(
                                        imageVector = Icons.Default.Refresh,
                                        contentDescription = "Flip card",
                                        tint = JarvisColors.ElectricCyan,
                                        modifier = Modifier.size(16.dp)
                                    )
                                }
                                Spacer(modifier = Modifier.height(8.dp))
                                Text(
                                    text = if (isFlipped) card.answer else card.question,
                                    color = JarvisColors.TextPrimary,
                                    fontSize = 14.sp,
                                    lineHeight = 20.sp
                                )
                                if (!isFlipped && !card.hint.isNullOrBlank()) {
                                    Spacer(modifier = Modifier.height(6.dp))
                                    Text("Hint: ${card.hint}", color = JarvisColors.TextMuted, fontSize = 12.sp)
                                }
                            }
                        }
                    }

                    // Quiz mode
                    val quizItems = result.quiz
                    if (!quizItems.isNullOrEmpty()) {
                        val answeredCount = pickedAnswers.size
                        val score = quizItems.indices.count { pickedAnswers[it] == quizItems[it].correctIndex }
                        if (answeredCount == quizItems.size) {
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = JarvisColors.ElectricCyan.copy(alpha = 0.14f),
                                border = BorderStroke(1.dp, JarvisColors.ElectricCyan.copy(alpha = 0.45f)),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Row(
                                    modifier = Modifier.padding(12.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Text(
                                        text = "Quiz Score: $score / ${quizItems.size}",
                                        color = JarvisColors.BrightIce,
                                        fontWeight = FontWeight.SemiBold,
                                        fontSize = 14.sp
                                    )
                                    TextButton(onClick = { pickedAnswers.clear() }) {
                                        Text("Retry", color = JarvisColors.ElectricCyan)
                                    }
                                }
                            }
                        }

                        quizItems.forEachIndexed { qIdx, q ->
                            val picked = pickedAnswers[qIdx]
                            val answered = picked != null
                            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    text = "Q${qIdx + 1}. ${q.question}",
                                    color = JarvisColors.TextPrimary,
                                    fontWeight = FontWeight.Medium,
                                    fontSize = 14.sp
                                )
                                q.options.forEachIndexed { optIdx, opt ->
                                    val isRight = optIdx == q.correctIndex
                                    val isPicked = optIdx == picked
                                    val borderColor = when {
                                        answered && isRight -> JarvisColors.SuccessEmerald
                                        answered && isPicked && !isRight -> JarvisColors.ErrorRose
                                        else -> JarvisColors.SurfaceBorder
                                    }
                                    val bgColor = when {
                                        answered && isRight -> JarvisColors.SuccessEmerald.copy(alpha = 0.12f)
                                        answered && isPicked && !isRight -> JarvisColors.ErrorRose.copy(alpha = 0.12f)
                                        else -> JarvisColors.VoidBlack
                                    }
                                    Surface(
                                        shape = RoundedCornerShape(10.dp),
                                        color = bgColor,
                                        border = BorderStroke(1.dp, borderColor),
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clickable(enabled = !answered) { pickedAnswers[qIdx] = optIdx }
                                    ) {
                                        Row(
                                            modifier = Modifier.padding(12.dp),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(opt, color = JarvisColors.TextPrimary, fontSize = 13.sp, modifier = Modifier.weight(1f))
                                            if (answered && isRight) {
                                                Icon(Icons.Default.CheckCircle, contentDescription = null, tint = JarvisColors.SuccessEmerald, modifier = Modifier.size(18.dp))
                                            } else if (answered && isPicked && !isRight) {
                                                Icon(Icons.Default.Close, contentDescription = null, tint = JarvisColors.ErrorRose, modifier = Modifier.size(18.dp))
                                            }
                                        }
                                    }
                                }
                                if (answered && q.explanation.isNotBlank()) {
                                    Text(
                                        text = q.explanation,
                                        color = JarvisColors.TextMuted,
                                        fontSize = 12.sp,
                                        lineHeight = 18.sp
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
        Spacer(modifier = Modifier.height(12.dp))
    }
}
