package dev.homedroid

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class PageSecurityCoreTest {
    @Test fun hashesWhatABrowserHashes() {
        // The example every browser's documentation uses.
        assertEquals("'sha256-qznLcsROx4GACP2dm0UCKCzCG+HiZ1guq6ZZDob/Tng='", PageSecurityCore.hash("alert('Hello, world.');"))
        assertEquals(PageSecurityCore.hash("a\nb"), PageSecurityCore.hash("a\r\nb"))
        assertEquals(listOf("one", "\ntwo\n"), PageSecurityCore.scripts("<p><script data-x>one</script><script>\ntwo\n</script></p><script>cut off"))
        assertEquals(emptyList<String>(), PageSecurityCore.scripts("<p>none</p>"))
    }

    @Test fun theDashboardRunsItsOwnScriptsAndNoOthers() {
        val page = listOf("src/main/assets/dashboard.html", "app/src/main/assets/dashboard.html").map(::File).first { it.exists() }.readText()
        val policy = PageSecurityCore.headers(page).getValue("Content-Security-Policy")
        val scripts = policy.split("; ").single { it.startsWith("script-src ") }
        assertEquals(4, scripts.split(' ').size) // script-src, 'self' and the two scripts of the page
        assertFalse(scripts.contains("unsafe"))
        assertTrue(policy.contains("object-src 'none'"))
    }
}
