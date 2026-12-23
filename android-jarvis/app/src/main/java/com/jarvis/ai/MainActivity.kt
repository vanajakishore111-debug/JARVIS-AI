package com.jarvis.ai

import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ChatBubbleOutline
import androidx.compose.material.icons.filled.GraphicEq
import androidx.compose.material.icons.filled.MenuBook
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.Icon
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import com.jarvis.ai.data.model.CoreStatus
import com.jarvis.ai.ui.JarvisViewModel
import com.jarvis.ai.ui.screens.AssistantScreen
import com.jarvis.ai.ui.screens.ChatHistoryScreen
import com.jarvis.ai.ui.screens.SettingsScreen
import com.jarvis.ai.ui.screens.StudyScreen
import com.jarvis.ai.ui.theme.JarvisColors
import com.jarvis.ai.ui.theme.JarvisTheme

private sealed class NavDestination(val route: String, val label: String, val icon: ImageVector) {
    data object Core : NavDestination("core", "JARVIS", Icons.Default.GraphicEq)
    data object Chat : NavDestination("chat", "Chat", Icons.Default.ChatBubbleOutline)
    data object Study : NavDestination("study", "Study", Icons.Default.MenuBook)
    data object Settings : NavDestination("settings", "Settings", Icons.Default.Settings)
}

class MainActivity : ComponentActivity() {
    private val viewModel: JarvisViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            JarvisTheme {
                JarvisRootApp(viewModel = viewModel)
            }
        }
    }
}

@Composable
private fun JarvisRootApp(viewModel: JarvisViewModel) {
    val context = LocalContext.current
    val navController = rememberNavController()
    val backStack by navController.currentBackStackEntryAsState()
    val currentRoute = backStack?.destination?.route ?: NavDestination.Core.route

    val coreStatus by viewModel.coreStatus.collectAsStateWithLifecycle()
    val micState by viewModel.micState.collectAsStateWithLifecycle()
    val partialTranscript by viewModel.partialTranscript.collectAsStateWithLifecycle()
    val micRms by viewModel.micRmsLevel.collectAsStateWithLifecycle()
    val speechPulse by viewModel.speechPulse.collectAsStateWithLifecycle()
    val assistantState by viewModel.assistantState.collectAsStateWithLifecycle()
    val studyState by viewModel.studyState.collectAsStateWithLifecycle()
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val messages by viewModel.messages.collectAsStateWithLifecycle()
    val ttsError by viewModel.ttsError.collectAsStateWithLifecycle()

    val energyLevel = if (coreStatus == CoreStatus.SPEAKING) speechPulse else micRms
    val latestAssistantMessage = messages.lastOrNull { it.role == "assistant" }

    val micPermissionLauncher = rememberLauncherForActivityResult(
        contract = ActivityResultContracts.RequestPermission()
    ) { granted ->
        viewModel.setMicPermissionGranted(granted)
    }

    LaunchedEffect(Unit) {
        val alreadyGranted = ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED
        viewModel.setMicPermissionGranted(alreadyGranted)
    }

    val destinations = listOf(
        NavDestination.Core,
        NavDestination.Chat,
        NavDestination.Study,
        NavDestination.Settings
    )

    Scaffold(
        modifier = Modifier.fillMaxSize(),
        containerColor = JarvisColors.VoidBlack,
        bottomBar = {
            NavigationBar(containerColor = JarvisColors.SurfaceDark) {
                destinations.forEach { dest ->
                    val selected = currentRoute == dest.route
                    NavigationBarItem(
                        selected = selected,
                        onClick = {
                            navController.navigate(dest.route) {
                                popUpTo(NavDestination.Core.route) { saveState = true }
                                launchSingleTop = true
                                restoreState = true
                            }
                        },
                        icon = { Icon(dest.icon, contentDescription = dest.label) },
                        label = { Text(dest.label, fontSize = 11.sp) },
                        colors = NavigationBarItemDefaults.colors(
                            selectedIconColor = JarvisColors.ElectricCyan,
                            selectedTextColor = JarvisColors.BrightIce,
                            indicatorColor = JarvisColors.ElectricCyan.copy(alpha = 0.14f),
                            unselectedIconColor = JarvisColors.TextMuted,
                            unselectedTextColor = JarvisColors.TextMuted
                        )
                    )
                }
            }
        }
    ) { innerPadding ->
        NavHost(
            navController = navController,
            startDestination = NavDestination.Core.route,
            modifier = Modifier.padding(innerPadding)
        ) {
            composable(NavDestination.Core.route) {
                AssistantScreen(
                    coreStatus = coreStatus,
                    micState = micState,
                    energyLevel = energyLevel,
                    partialTranscript = partialTranscript,
                    assistantState = assistantState,
                    settings = settings,
                    latestAssistantMessage = latestAssistantMessage,
                    ttsError = ttsError,
                    onCoreClick = { viewModel.toggleListening() },
                    onRequestMicPermission = {
                        micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                    },
                    onSendText = { viewModel.sendUserMessage(it, source = "text") },
                    onReplayMessage = { viewModel.replayMessage(it) },
                    onStopSpeaking = { viewModel.stopSpeaking() },
                    onDismissError = { viewModel.clearError() }
                )
            }
            composable(NavDestination.Chat.route) {
                ChatHistoryScreen(
                    messages = messages,
                    isThinking = assistantState.isThinking,
                    onSendText = { viewModel.sendUserMessage(it, source = "text") },
                    onReplayMessage = { viewModel.replayMessage(it) },
                    onClearHistory = { viewModel.clearChatHistory() }
                )
            }
            composable(NavDestination.Study.route) {
                StudyScreen(
                    state = studyState,
                    onTopicChange = viewModel::updateStudyTopic,
                    onModeChange = viewModel::updateStudyMode,
                    onLanguageChange = viewModel::updateStudyLanguage,
                    onLevelChange = viewModel::updateStudyLevel,
                    onGenerate = viewModel::generateStudy,
                    onReadAloud = { text, lang -> viewModel.speakText(text, lang) }
                )
            }
            composable(NavDestination.Settings.route) {
                SettingsScreen(
                    settings = settings,
                    assistantState = assistantState,
                    onOwnerNameSave = viewModel::updateOwnerName,
                    onLanguageModeChange = viewModel::updateLanguageMode,
                    onAutoSpeakChange = viewModel::updateAutoSpeak,
                    onHandsFreeWakeChange = viewModel::updateHandsFreeWake,
                    onSpeechRateChange = viewModel::updateSpeechRate,
                    onConnectionModeChange = viewModel::updateConnectionMode,
                    onBackendUrlSave = viewModel::updateBackendUrl,
                    onSaveLocalApiKey = viewModel::saveLocalApiKey,
                    onClearLocalApiKey = viewModel::clearLocalApiKey,
                    onClearChatHistory = viewModel::clearChatHistory
                )
            }
        }
    }
}
