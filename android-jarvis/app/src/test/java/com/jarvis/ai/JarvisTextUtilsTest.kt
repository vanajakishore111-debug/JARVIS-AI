package com.jarvis.ai

import com.jarvis.ai.data.model.LanguageMode
import com.jarvis.ai.data.util.JarvisTextUtils
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class JarvisTextUtilsTest {

    @Test
    fun detectsTamilAndEnglishProperly() {
        assertTrue(JarvisTextUtils.containsTamil("நியூட்டன் விதிகள்"))
        assertFalse(JarvisTextUtils.containsTamil("Newton's Laws of Motion"))
        assertEquals("ta-IN", JarvisTextUtils.detectReplyLanguage("Explain Newton's laws in Tamil", LanguageMode.AUTO))
        assertEquals("en-US", JarvisTextUtils.detectReplyLanguage("What is photosynthesis?", LanguageMode.AUTO))
        assertEquals("ta-IN", JarvisTextUtils.detectReplyLanguage("Hello", LanguageMode.TA_IN))
    }

    @Test
    fun matchesEnglishAndTamilWakePhrases() {
        val en = JarvisTextUtils.matchWakePhrase("Hey JARVIS explain Newton's laws")
        assertTrue(en.matched)
        assertEquals("explain Newton's laws", en.command)

        val enOnly = JarvisTextUtils.matchWakePhrase("Hello JARVIS")
        assertTrue(enOnly.matched)
        assertEquals("", enOnly.command)

        val taOnly = JarvisTextUtils.matchWakePhrase("வணக்கம் ஜார்விஸ்")
        assertTrue(taOnly.matched)
        assertEquals("", taOnly.command)

        val miss = JarvisTextUtils.matchWakePhrase("Solve 2x + 5 = 17")
        assertFalse(miss.matched)
    }

    @Test
    fun cleansMathSymbolsForNaturalSpeech() {
        val spoken = JarvisTextUtils.cleanTextForSpeech("**Solve:** 2x + 5 = 17 => √9 = 3")
        assertFalse(spoken.contains("**"))
        assertTrue(spoken.contains("plus"))
        assertTrue(spoken.contains("equals"))
        assertTrue(spoken.contains("square root of"))
        assertTrue(spoken.contains("gives"))
    }

    @Test
    fun extractsJsonFromWrappedOutput() {
        val raw = "Here is JSON:\n```json\n{\"reply\":\"6\",\"speechLang\":\"en-US\"}\n```"
        assertEquals("{\"reply\":\"6\",\"speechLang\":\"en-US\"}", JarvisTextUtils.extractJsonObject(raw))
    }

    @Test
    fun validatesHttpsUrlsOnly() {
        assertTrue(JarvisTextUtils.isValidHttpsUrl("https://jarvis.example.com"))
        assertFalse(JarvisTextUtils.isValidHttpsUrl("http://insecure.example.com"))
        assertFalse(JarvisTextUtils.isValidHttpsUrl(""))
    }

    @Test
    fun resolvesDefaultOwnerAndGreeting() {
        assertEquals("Harish", JarvisTextUtils.resolveOwnerName(""))
        assertEquals("Harish", JarvisTextUtils.resolveOwnerName("Owner"))
        assertEquals("Hi Harish! I am JARVIS. How can I help you?", JarvisTextUtils.buildGreeting("Harish", "en-US"))
    }
}
