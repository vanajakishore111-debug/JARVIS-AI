package com.jarvis.ai.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.GraphicEq
import androidx.compose.material.icons.filled.Mic
import androidx.compose.material.icons.filled.MicOff
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.filled.VolumeUp
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jarvis.ai.data.model.ChatMessageItem
import com.jarvis.ai.data.model.CoreStatus
import com.jarvis.ai.data.model.MicState
import com.jarvis.ai.data.model.UserSettings
import com.jarvis.ai.ui.AssistantUiState
import com.jarvis.ai.ui.components.ArcReactorVisualizer
import com.jarvis.ai.ui.theme.JarvisColors

@Composable
fun AssistantScreen(
    coreStatus: CoreStatus,
    micState: MicState,
    energyLevel: Float,
    partialTranscript: String,
    assistantState: AssistantUiState,
    settings: UserSettings,
    latestAssistantMessage: ChatMessageItem?,
    ttsError: String?,
    onCoreClick: () -> Unit,
    onRequestMicPermission: () -> Unit,
    onSendText: (String) -> Unit,
    onReplayMessage: (ChatMessageItem) -> Unit,
    onStopSpeaking: () -> Unit,
    onDismissError: () -> Unit,
    modifier: Modifier = Modifier
) {
    var inputText by remember { mutableStateOf("") }
    val scrollState = rememberScrollState()

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(
                Brush.radialGradient(
                    colors = listOf(Color(0x240094FF), Color(0x0D0052B4), JarvisColors.VoidBlack),
                    radius = 900f
                )
            )
            .padding(horizontal = 18.dp, vertical = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally
    ) {
        // Minimal top HUD header
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column {
                Text(
                    text = "J.A.R.V.I.S.",
                    color = JarvisColors.BrightIce,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    fontSize = 18.sp,
                    letterSpacing = 3.sp
                )
                Text(
                    text = "Owner: ${settings.ownerName}",
                    color = JarvisColors.TextMuted,
                    fontSize = 12.sp
                )
            }
            Text(
                text = "Mic: ${micState.label}",
                color = when (micState) {
                    MicState.LISTENING -> JarvisColors.ElectricCyan
                    MicState.SPEAKING -> JarvisColors.BrightIce
                    MicState.READY -> JarvisColors.SkyGlow
                    MicState.PERMISSION_REQUIRED, MicState.UNAVAILABLE -> JarvisColors.ErrorRose
                },
                fontFamily = FontFamily.Monospace,
                fontSize = 12.sp,
                letterSpacing = 0.8.sp
            )
        }

        Column(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
                .verticalScroll(scrollState),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            ArcReactorVisualizer(
                status = coreStatus,
                energyLevel = energyLevel,
                onCoreClick = {
                    if (!assistantState.hasMicPermission) {
                        onRequestMicPermission()
                    } else {
                        onCoreClick()
                    }
                },
                modifier = Modifier
                    .fillMaxWidth()
                    .height(290.dp)
            )

            Text(
                text = if (partialTranscript.isNotBlank()) "“$partialTranscript”" else assistantState.statusNote,
                color = if (partialTranscript.isNotBlank()) JarvisColors.BrightIce else JarvisColors.TextMuted,
                fontSize = 13.sp,
                textAlign = TextAlign.Center,
                modifier = Modifier.padding(horizontal = 16.dp)
            )

            Spacer(modifier = Modifier.height(14.dp))

            if (!assistantState.hasMicPermission) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = JarvisColors.SurfaceElevated,
                    border = BorderStroke(1.dp, JarvisColors.ElectricCyan.copy(alpha = 0.45f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Text(
                            text = "Enable microphone for Tamil & English voice commands.",
                            color = JarvisColors.TextPrimary,
                            fontSize = 12.sp,
                            modifier = Modifier.weight(1f)
                        )
                        TextButton(
                            onClick = onRequestMicPermission,
                            colors = ButtonDefaults.textButtonColors(contentColor = JarvisColors.ElectricCyan)
                        ) {
                            Text("Allow Mic")
                        }
                    }
                }
                Spacer(modifier = Modifier.height(12.dp))
            }

            val errorMsg = assistantState.lastError ?: ttsError
            if (!errorMsg.isNullOrBlank()) {
                Surface(
                    shape = RoundedCornerShape(12.dp),
                    color = Color(0xFF1F0911),
                    border = BorderStroke(1.dp, JarvisColors.ErrorRose.copy(alpha = 0.5f)),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = errorMsg,
                            color = JarvisColors.ErrorRose,
                            fontSize = 12.sp,
                            modifier = Modifier.weight(1f)
                        )
                        TextButton(onClick = onDismissError) {
                            Text("Dismiss", color = JarvisColors.TextMuted, fontSize = 12.sp)
                        }
                    }
                }
                Spacer(modifier = Modifier.height(12.dp))
            }

            // Latest JARVIS answer card
            Surface(
                shape = RoundedCornerShape(16.dp),
                color = JarvisColors.SurfaceDark,
                border = BorderStroke(1.dp, JarvisColors.SurfaceBorder),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(16.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            if (coreStatus == CoreStatus.SPEAKING) {
                                Icon(
                                    imageVector = Icons.Default.GraphicEq,
                                    contentDescription = "Speaking",
                                    tint = JarvisColors.ElectricCyan,
                                    modifier = Modifier.size(16.dp)
                                )
                                Spacer(modifier = Modifier.width(6.dp))
                                Text(
                                    text = "SPEAKING",
                                    color = JarvisColors.ElectricCyan,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 11.sp,
                                    letterSpacing = 1.2.sp
                                )
                            } else {
                                Text(
                                    text = if (latestAssistantMessage != null) {
                                        "JARVIS · ${if (latestAssistantMessage.language == "ta-IN") "தமிழ்" else "EN"}"
                                    } else {
                                        "JARVIS READY"
                                    },
                                    color = JarvisColors.SkyGlow,
                                    fontFamily = FontFamily.Monospace,
                                    fontSize = 11.sp,
                                    letterSpacing = 1.1.sp
                                )
                            }
                        }

                        if (coreStatus == CoreStatus.SPEAKING) {
                            TextButton(onClick = onStopSpeaking) {
                                Icon(Icons.Default.Stop, contentDescription = null, tint = JarvisColors.ElectricCyan, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Stop", color = JarvisColors.ElectricCyan, fontSize = 12.sp)
                            }
                        } else if (latestAssistantMessage != null) {
                            TextButton(onClick = { onReplayMessage(latestAssistantMessage) }) {
                                Icon(Icons.Default.VolumeUp, contentDescription = null, tint = JarvisColors.ElectricCyan, modifier = Modifier.size(16.dp))
                                Spacer(modifier = Modifier.width(4.dp))
                                Text("Replay Voice", color = JarvisColors.ElectricCyan, fontSize = 12.sp)
                            }
                        }
                    }

                    Spacer(modifier = Modifier.height(6.dp))

                    Text(
                        text = latestAssistantMessage?.text
                            ?: "Hi ${settings.ownerName}! I am JARVIS. Tap the glowing core and speak in English or தமிழ், or type a Maths, Science, or English question below.",
                        color = JarvisColors.TextPrimary,
                        fontSize = 14.sp,
                        lineHeight = 22.sp
                    )
                }
            }
            Spacer(modifier = Modifier.height(14.dp))
        }

        // Bottom prompt composer + voice trigger
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(top = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedTextField(
                value = inputText,
                onValueChange = { inputText = it },
                modifier = Modifier.weight(1f),
                placeholder = {
                    Text(
                        text = "Ask JARVIS in English or தமிழ்...",
                        color = JarvisColors.TextMuted,
                        fontSize = 13.sp
                    )
                },
                singleLine = true,
                shape = RoundedCornerShape(14.dp),
                colors = OutlinedTextFieldDefaults.colors(
                    focusedBorderColor = JarvisColors.ElectricCyan,
                    unfocusedBorderColor = JarvisColors.SurfaceBorder,
                    focusedContainerColor = JarvisColors.SurfaceDark,
                    unfocusedContainerColor = JarvisColors.SurfaceDark,
                    focusedTextColor = JarvisColors.TextPrimary,
                    unfocusedTextColor = JarvisColors.TextPrimary,
                    cursorColor = JarvisColors.ElectricCyan
                ),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Send),
                keyboardActions = KeyboardActions(onSend = {
                    if (inputText.isNotBlank()) {
                        onSendText(inputText)
                        inputText = ""
                    }
                })
            )

            Box(
                modifier = Modifier
                    .size(48.dp)
                    .background(
                        if (coreStatus == CoreStatus.LISTENING) JarvisColors.ElectricCyan else JarvisColors.SurfaceElevated,
                        CircleShape
                    ),
                contentAlignment = Alignment.Center
            ) {
                IconButton(
                    onClick = {
                        if (!assistantState.hasMicPermission) onRequestMicPermission() else onCoreClick()
                    }
                ) {
                    Icon(
                        imageVector = if (!assistantState.hasMicPermission) Icons.Default.MicOff else Icons.Default.Mic,
                        contentDescription = "Voice input",
                        tint = if (coreStatus == CoreStatus.LISTENING) Color.Black else JarvisColors.ElectricCyan
                    )
                }
            }

            Box(
                modifier = Modifier
                    .size(48.dp)
                    .background(
                        if (inputText.isNotBlank() && !assistantState.isThinking) JarvisColors.ElectricCyan
                        else JarvisColors.SurfaceElevated,
                        CircleShape
                    ),
                contentAlignment = Alignment.Center
            ) {
                IconButton(
                    enabled = inputText.isNotBlank() && !assistantState.isThinking,
                    onClick = {
                        onSendText(inputText)
                        inputText = ""
                    }
                ) {
                    Icon(
                        imageVector = Icons.AutoMirrored.Filled.Send,
                        contentDescription = "Send message",
                        tint = if (inputText.isNotBlank()) Color.Black else JarvisColors.TextMuted
                    )
                }
            }
        }
    }
}
