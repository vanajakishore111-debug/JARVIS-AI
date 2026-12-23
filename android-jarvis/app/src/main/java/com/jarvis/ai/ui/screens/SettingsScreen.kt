package com.jarvis.ai.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FilterChipDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.jarvis.ai.data.model.ConnectionMode
import com.jarvis.ai.data.model.LanguageMode
import com.jarvis.ai.data.model.UserSettings
import com.jarvis.ai.ui.AssistantUiState
import com.jarvis.ai.ui.theme.JarvisColors
import java.util.Locale

@Composable
fun SettingsScreen(
    settings: UserSettings,
    assistantState: AssistantUiState,
    onOwnerNameSave: (String) -> Unit,
    onLanguageModeChange: (LanguageMode) -> Unit,
    onAutoSpeakChange: (Boolean) -> Unit,
    onHandsFreeWakeChange: (Boolean) -> Unit,
    onSpeechRateChange: (Float) -> Unit,
    onConnectionModeChange: (ConnectionMode) -> Unit,
    onBackendUrlSave: (String) -> Unit,
    onSaveLocalApiKey: (String) -> Boolean,
    onClearLocalApiKey: () -> Unit,
    onClearChatHistory: () -> Unit,
    modifier: Modifier = Modifier
) {
    var ownerDraft by remember(settings.ownerName) { mutableStateOf(settings.ownerName) }
    var backendDraft by remember(settings.backendUrl) { mutableStateOf(settings.backendUrl) }
    var apiKeyDraft by remember { mutableStateOf("") }
    var feedbackMessage by remember { mutableStateOf("") }

    Column(
        modifier = modifier
            .fillMaxSize()
            .background(JarvisColors.VoidBlack)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 12.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        Column {
            Text(
                text = "Settings",
                color = JarvisColors.TextPrimary,
                fontSize = 22.sp,
                fontWeight = FontWeight.SemiBold
            )
            Text(
                text = "Personalize voice, Tamil/English language, and secure API connection.",
                color = JarvisColors.TextMuted,
                fontSize = 13.sp
            )
        }

        // Identity & Language
        SettingsCard(title = "Identity & Voice") {
            OutlinedTextField(
                value = ownerDraft,
                onValueChange = { ownerDraft = it },
                label = { Text("Owner Display Name") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(10.dp),
                colors = settingsTextFieldColors()
            )
            Button(
                onClick = {
                    onOwnerNameSave(ownerDraft)
                    feedbackMessage = "Owner name saved."
                },
                colors = ButtonDefaults.buttonColors(
                    containerColor = JarvisColors.ElectricCyan,
                    contentColor = Color.Black
                ),
                shape = RoundedCornerShape(10.dp)
            ) {
                Text("Save Name", fontWeight = FontWeight.SemiBold)
            }

            Spacer(modifier = Modifier.height(6.dp))
            Text("Voice & Reply Language", color = JarvisColors.SkyGlow, fontSize = 12.sp, fontFamily = FontFamily.Monospace)
            Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                LanguageMode.entries.forEach { mode ->
                    FilterChip(
                        selected = settings.languageMode == mode,
                        onClick = { onLanguageModeChange(mode) },
                        label = { Text(mode.label, fontSize = 12.sp) },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = JarvisColors.ElectricCyan.copy(alpha = 0.22f),
                            selectedLabelColor = JarvisColors.BrightIce
                        )
                    )
                }
            }

            SettingToggleRow(
                title = "Auto-Speak Responses",
                subtitle = "Automatically read every new JARVIS answer aloud.",
                checked = settings.autoSpeak,
                onCheckedChange = onAutoSpeakChange
            )
            SettingToggleRow(
                title = "Wake Greeting (\"Hey JARVIS\")",
                subtitle = "Respond with \"Hi ${settings.ownerName}!\" when addressed directly.",
                checked = settings.handsFreeWakeWord,
                onCheckedChange = onHandsFreeWakeChange
            )

            Column {
                Text(
                    text = "Speech Rate: ${String.format(Locale.US, "%.2fx", settings.speechRate)}",
                    color = JarvisColors.TextPrimary,
                    fontSize = 13.sp
                )
                Slider(
                    value = settings.speechRate,
                    onValueChange = onSpeechRateChange,
                    valueRange = 0.75f..1.30f,
                    colors = SliderDefaults.colors(
                        thumbColor = JarvisColors.ElectricCyan,
                        activeTrackColor = JarvisColors.ElectricCyan
                    )
                )
            }
        }

        // Secure API Connection
        SettingsCard(title = "Secure API Connection") {
            Text(
                text = "Recommended: connect to your deployed HTTPS JARVIS server so your Gemini API key never lives on the phone. For personal local builds, you may also store a key encrypted inside Android Keystore.",
                color = JarvisColors.TextMuted,
                fontSize = 12.sp,
                lineHeight = 18.sp
            )

            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                ConnectionMode.entries.forEach { mode ->
                    FilterChip(
                        selected = settings.connectionMode == mode,
                        onClick = { onConnectionModeChange(mode) },
                        label = {
                            Text(
                                if (mode == ConnectionMode.BACKEND_PROXY) "Server Proxy" else "Local Key",
                                fontSize = 12.sp
                            )
                        },
                        colors = FilterChipDefaults.filterChipColors(
                            selectedContainerColor = JarvisColors.ElectricCyan.copy(alpha = 0.22f),
                            selectedLabelColor = JarvisColors.BrightIce
                        )
                    )
                }
            }

            if (settings.connectionMode == ConnectionMode.BACKEND_PROXY) {
                OutlinedTextField(
                    value = backendDraft,
                    onValueChange = { backendDraft = it },
                    label = { Text("HTTPS Backend Server URL") },
                    placeholder = { Text("https://your-jarvis-server.example.com") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(10.dp),
                    colors = settingsTextFieldColors()
                )
                Button(
                    onClick = {
                        onBackendUrlSave(backendDraft)
                        feedbackMessage = "Backend server URL updated."
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = JarvisColors.ElectricCyan,
                        contentColor = Color.Black
                    ),
                    shape = RoundedCornerShape(10.dp)
                ) {
                    Text("Save Server URL", fontWeight = FontWeight.SemiBold)
                }
            } else {
                val statusText = when {
                    assistantState.storedKeyPresent -> "Encrypted local key saved in Android Keystore."
                    assistantState.buildConfigKeyPresent -> "Using GEMINI_API_KEY from local.properties BuildConfig."
                    else -> "No local API key configured yet."
                }
                Text(
                    text = statusText,
                    color = if (assistantState.storedKeyPresent || assistantState.buildConfigKeyPresent) {
                        JarvisColors.SuccessEmerald
                    } else {
                        JarvisColors.SkyGlow
                    },
                    fontSize = 12.sp
                )
                if (!assistantState.secureStorageReady) {
                    Text(
                        text = "Android Keystore encrypted storage is unavailable on this device.",
                        color = JarvisColors.ErrorRose,
                        fontSize = 12.sp
                    )
                }
                OutlinedTextField(
                    value = apiKeyDraft,
                    onValueChange = { apiKeyDraft = it },
                    label = { Text("Personal Gemini API Key (Encrypted)") },
                    visualTransformation = PasswordVisualTransformation(),
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(10.dp),
                    colors = settingsTextFieldColors()
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        enabled = apiKeyDraft.isNotBlank() && assistantState.secureStorageReady,
                        onClick = {
                            val saved = onSaveLocalApiKey(apiKeyDraft)
                            apiKeyDraft = ""
                            feedbackMessage = if (saved) "API key encrypted and stored locally." else "Could not store key securely."
                        },
                        colors = ButtonDefaults.buttonColors(
                            containerColor = JarvisColors.ElectricCyan,
                            contentColor = Color.Black
                        ),
                        shape = RoundedCornerShape(10.dp)
                    ) {
                        Text("Save Encrypted")
                    }
                    if (assistantState.storedKeyPresent) {
                        OutlinedButton(
                            onClick = {
                                onClearLocalApiKey()
                                feedbackMessage = "Stored local API key cleared."
                            },
                            border = BorderStroke(1.dp, JarvisColors.ErrorRose.copy(alpha = 0.6f)),
                            shape = RoundedCornerShape(10.dp)
                        ) {
                            Text("Clear Key", color = JarvisColors.ErrorRose)
                        }
                    }
                }
            }

            if (feedbackMessage.isNotBlank()) {
                Text(text = feedbackMessage, color = JarvisColors.BrightIce, fontSize = 12.sp)
            }
        }

        // Data Management
        SettingsCard(title = "Data & Privacy") {
            Text(
                text = "Cloud backup is disabled for encrypted secrets and local chat history.",
                color = JarvisColors.TextMuted,
                fontSize = 12.sp
            )
            OutlinedButton(
                onClick = {
                    onClearChatHistory()
                    feedbackMessage = "Chat history cleared."
                },
                border = BorderStroke(1.dp, JarvisColors.ErrorRose.copy(alpha = 0.5f)),
                shape = RoundedCornerShape(10.dp)
            ) {
                Text("Clear Saved Chat History", color = JarvisColors.ErrorRose)
            }
        }

        Spacer(modifier = Modifier.height(10.dp))
    }
}

@Composable
private fun SettingsCard(
    title: String,
    content: @Composable () -> Unit
) {
    Surface(
        shape = RoundedCornerShape(16.dp),
        color = JarvisColors.SurfaceDark,
        border = BorderStroke(1.dp, JarvisColors.SurfaceBorder),
        modifier = Modifier.fillMaxWidth()
    ) {
        Column(
            modifier = Modifier.padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Text(
                text = title,
                color = JarvisColors.ElectricCyan,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.SemiBold,
                fontSize = 12.sp,
                letterSpacing = 1.sp
            )
            content()
        }
    }
}

@Composable
private fun SettingToggleRow(
    title: String,
    subtitle: String,
    checked: Boolean,
    onCheckedChange: (Boolean) -> Unit
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Text(text = title, color = JarvisColors.TextPrimary, fontSize = 14.sp)
            Text(text = subtitle, color = JarvisColors.TextMuted, fontSize = 12.sp)
        }
        Spacer(modifier = Modifier.width(8.dp))
        Switch(
            checked = checked,
            onCheckedChange = onCheckedChange,
            colors = SwitchDefaults.colors(
                checkedThumbColor = Color.Black,
                checkedTrackColor = JarvisColors.ElectricCyan
            )
        )
    }
}

@Composable
private fun settingsTextFieldColors() = OutlinedTextFieldDefaults.colors(
    focusedBorderColor = JarvisColors.ElectricCyan,
    unfocusedBorderColor = JarvisColors.SurfaceBorder,
    focusedContainerColor = JarvisColors.VoidBlack,
    unfocusedContainerColor = JarvisColors.VoidBlack,
    focusedTextColor = JarvisColors.TextPrimary,
    unfocusedTextColor = JarvisColors.TextPrimary,
    focusedLabelColor = JarvisColors.SkyGlow,
    unfocusedLabelColor = JarvisColors.TextMuted
)
