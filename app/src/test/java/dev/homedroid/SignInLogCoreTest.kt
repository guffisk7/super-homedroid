package dev.homedroid

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class SignInLogCoreTest {
    private fun List<String>.events() = map { SignInLogCore.parse(it)!! }

    @Test fun aRowOfWrongPasswordsIsOneLineAndLoginsAreNot() {
        var lines = emptyList<String>()
        repeat(5) { lines = SignInLogCore.add(lines, 1_000L + it, SignInLogCore.WRONG_PASSWORD, "10.0.0.9", "a$it") }
        repeat(2) { lines = SignInLogCore.add(lines, 2_000L + it, SignInLogCore.LOGIN, "10.0.0.9", "a") }
        assertEquals(listOf("wrong-password", "login", "login"), lines.events().map { it.getString("what") })
        assertEquals(5, lines.events()[0].getInt("count"))
        assertEquals(1_004L, lines.events()[0].getLong("time"))
        // Another address, or much later: a line of its own.
        lines = SignInLogCore.add(lines, 3_000, SignInLogCore.WRONG_PASSWORD, "10.0.0.10")
        lines = SignInLogCore.add(lines, 1_005 + SignInLogCore.SAME_MS, SignInLogCore.WRONG_PASSWORD, "10.0.0.9")
        assertEquals(5, lines.size)
        assertFalse(lines.events().last().has("count"))
    }

    @Test fun someoneTryingPasswordsCannotPushOutWhoGotIn() {
        var lines = SignInLogCore.add(emptyList(), 1, SignInLogCore.LOGIN, "10.0.0.2")
        for (i in 1..500) lines = SignInLogCore.add(lines, 1L + i, SignInLogCore.WRONG_PASSWORD, "cf:192.0.2.$i")
        assertEquals("10.0.0.2", lines.events().first().getString("from"))
        assertEquals(SignInLogCore.KEEP + 1, lines.size)
        for (i in 1..500) lines = SignInLogCore.add(lines, 1_000L + i, SignInLogCore.LOGIN, "10.0.0.3")
        assertEquals(2 * SignInLogCore.KEEP, lines.size)
        assertEquals(lines.events().map { it.getLong("time") }.sorted(), lines.events().map { it.getLong("time") })
    }

    @Test fun whatABrowserSaysOfItselfStaysOneShortLine() {
        val line = SignInLogCore.add(emptyList(), 1, SignInLogCore.LOGIN, "10.0.0.2", "evil\r\n{\"time\":1}\u202e" + "x".repeat(900), "a\u0000b").single()
        assertFalse(line.contains('\n'))
        val e = SignInLogCore.parse(line)!!
        assertEquals(200, e.getString("agent").length)
        assertTrue(e.getString("agent").startsWith("evil{\"time\":1}x"))
        assertEquals("ab", e.getString("detail"))
    }

    @Test fun aDamagedLineIsSkipped() {
        assertEquals(1, SignInLogCore.add(listOf("{", "", "{\"time\":0,\"what\":\"login\"}", "nonsense"), 5, SignInLogCore.LOGIN, "x").size)
    }
}
