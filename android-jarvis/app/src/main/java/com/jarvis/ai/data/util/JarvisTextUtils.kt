package com.jarvis.ai.data.util

import com.jarvis.ai.data.model.LanguageMode

object JarvisTextUtils {

    private val TAMIL_CHAR_REGEX = Regex("[\\u0B80-\\u0BFF]")
    private val ASKS_FOR_TAMIL_REGEX = Regex(
        "\\bin\\s+tamil\\b|தமிழில்|தமிழ்ல|tamil\\s+explanation|explain\\s+.*tamil",
        RegexOption.IGNORE_CASE
    )
    private val MATH_STEM_REGEX = Regex(
        "(\\d\\s*[+\\-*/×÷^=%]\\s*\\d|=|\\b(solve|calculate|compute|simplify|evaluate|factor|integrate|differentiate|derive|equation|algebra|quadratic|linear|fraction|percent|percentage|ratio|area|volume|perimeter|triangle|circle|radius|diameter|probability|mean|median|mode|matrix|vector|trigonometry|sine|cosine|tangent|logarithm|square root|prime|lcm|gcd|pythagoras|newton|velocity|acceleration|momentum|force|ohms?|voltage|current|resistance|stoichiometry|molarity|math|maths|step by step)\\b|கணக்கு|சமன்பாடு|தீர்க்க|கூட்டு|கழி|பெருக்கு|வகு|சதவீதம்|பரப்பளவு|சுற்றளவு|படிப்படியாக)",
        RegexOption.IGNORE_CASE
    )
    private val QUICK_CASUAL_REGEX = Regex(
        "^(hi|hello|hey|ok|okay|thanks|thank you|good\\s+(morning|afternoon|evening|night)|who are you|what is your name|what's your name|how are you|bye|goodbye|வணக்கம்|ஹலோ|நன்றி|உன் பெயர் என்ன)[.!?,'\\s]*$",
        RegexOption.IGNORE_CASE
    )
    private val WAKE_PREFIX_REGEX = Regex(
        "^(?:hey|hi|hello|ok|okay|yo|vanakkam|வணக்கம்|ஹலோ|ஹேய்)?[\\s,.!?-]*?(?:jarvis|jarves|jarvish|charvis|garvis|ஜார்விஸ்|ஜாவிஸ்|சார்விஸ்)[\\s,.!?-]*",
        RegexOption.IGNORE_CASE
    )

    data class WakeMatch(
        val matched: Boolean,
        val command: String
    )

    fun containsTamil(text: String): Boolean = TAMIL_CHAR_REGEX.containsMatchIn(text)

    fun detectReplyLanguage(text: String, preferred: LanguageMode): String {
        if (ASKS_FOR_TAMIL_REGEX.containsMatchIn(text)) return "ta-IN"
        if (containsTamil(text)) return "ta-IN"
        return when (preferred) {
            LanguageMode.TA_IN -> "ta-IN"
            LanguageMode.EN_IN, LanguageMode.AUTO -> "en-US"
        }
    }

    fun detectSpeechLanguage(text: String, preferred: LanguageMode, hint: String? = null): String {
        if (containsTamil(text)) return "ta-IN"
        if (hint == "ta-IN") return "ta-IN"
        if (preferred == LanguageMode.TA_IN) return "ta-IN"
        return "en-US"
    }

    fun isMathOrStemRequest(text: String): Boolean = MATH_STEM_REGEX.containsMatchIn(text)

    fun isQuickCasualRequest(text: String): Boolean {
        val trimmed = text.trim()
        return trimmed.length <= 48 && QUICK_CASUAL_REGEX.containsMatchIn(trimmed)
    }

    fun matchWakePhrase(transcript: String): WakeMatch {
        val cleaned = transcript.trim()
        val match = WAKE_PREFIX_REGEX.find(cleaned)
        return if (match != null) {
            val rest = cleaned.substring(match.range.last + 1).trim()
            WakeMatch(matched = true, command = rest)
        } else {
            WakeMatch(matched = false, command = cleaned)
        }
    }

    fun resolveOwnerName(raw: String?): String {
        val trimmed = raw?.trim().orEmpty()
        return if (trimmed.isEmpty() || trimmed.equals("owner", ignoreCase = true)) {
            "Harish"
        } else {
            trimmed.take(60)
        }
    }

    fun buildGreeting(ownerName: String, speechLang: String): String {
        val safeOwner = resolveOwnerName(ownerName)
        return if (speechLang == "ta-IN") {
            "வணக்கம் $safeOwner! நான் ஜார்விஸ். உங்களுக்கு நான் எவ்வாறு உதவலாம்?"
        } else {
            "Hi $safeOwner! I am JARVIS. How can I help you?"
        }
    }

    /**
     * Converts Markdown and common Maths/Science notation into natural spoken text.
     */
    fun cleanTextForSpeech(raw: String): String {
        var text = raw
        text = text.replace(Regex("```[\\s\\S]*?```"), " Code block omitted. ")
        text = text.replace(Regex("`([^`]+)`"), "$1")
        text = text.replace(Regex("https?://\\S+"), "")
        text = text.replace(Regex("\\^2\\b"), " squared ")
        text = text.replace(Regex("\\^3\\b"), " cubed ")
        text = text.replace(Regex("\\^\\(([^)]+)\\)"), " to the power of $1 ")
        text = text.replace(Regex("\\^(\\d+)"), " to the power of $1 ")
        text = text.replace("²", " squared ")
        text = text.replace("³", " cubed ")
        text = text.replace(Regex("√\\s*"), " square root of ")
        text = text.replace("π", " pi ")
        text = text.replace("°", " degrees ")
        text = text.replace("≤", " less than or equal to ")
        text = text.replace("≥", " greater than or equal to ")
        text = text.replace("≠", " not equal to ")
        text = text.replace("×", " times ")
        text = text.replace("÷", " divided by ")
        text = text.replace(Regex("(\\d|\\w)\\s*\\*\\s*(\\d|\\w)"), "$1 times $2")
        text = text.replace(Regex("(\\d|\\w)\\s*\\+\\s*(\\d|\\w)"), "$1 plus $2")
        text = text.replace(Regex("\\s*(?:=>|->|→)\\s*"), ", gives ")
        text = text.replace(Regex("\\s*=\\s*"), " equals ")
        text = text.replace("%", " percent")
        text = text.replace(Regex("[*#_~>]+"), " ")
        text = text.replace(Regex("^\\s*[-•]\\s+", RegexOption.MULTILINE), "")
        text = text.replace(Regex("\\s+"), " ").trim()
        return text.take(1400)
    }

    /**
     * Extracts the first balanced JSON object from raw model output if wrapped in prose or fences.
     */
    fun extractJsonObject(raw: String): String {
        val trimmed = raw.trim()
        if (trimmed.startsWith("{") && trimmed.endsWith("}")) return trimmed
        val start = trimmed.indexOf('{')
        val end = trimmed.lastIndexOf('}')
        return if (start != -1 && end > start) {
            trimmed.substring(start, end + 1)
        } else {
            trimmed
        }
    }

    fun isValidHttpsUrl(url: String): Boolean {
        val trimmed = url.trim()
        return trimmed.startsWith("https://", ignoreCase = true) && trimmed.length > 10
    }
}
