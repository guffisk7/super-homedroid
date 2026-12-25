package dev.homedroid

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class TwoStepTest {
    private var now = 1_800_000_000_000L
    private var saved = ""
    private fun open() = TwoStep(saved, { now }) { saved = it }
    private fun code(secret: String, steps: Int = 0) = TotpCore.code(TotpCore.unbase32(secret), now / TotpCore.STEP_MS + steps)

    @Test fun codesMatchTheStandard() {
        // RFC 6238, appendix B (the last six of its eight digits).
        val key = "12345678901234567890".toByteArray()
        for ((seconds, expected) in listOf(59L to "287082", 1111111109L to "081804", 1111111111L to "050471", 1234567890L to "005924", 2000000000L to "279037", 20000000000L to "353130"))
            assertEquals(expected, TotpCore.code(key, seconds / 30))
        assertEquals("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", TotpCore.base32(key))
        for (n in 0..21) { val b = ByteArray(n) { (it * 37 + 200).toByte() }; assertArrayEquals(b, TotpCore.unbase32(TotpCore.base32(b))) }
        assertEquals(32, TotpCore.newSecret().length)
        assertEquals("otpauth://totp/Super%20Homedroid:moto%20g82%205G?secret=ABC&issuer=Super%20Homedroid", TotpCore.uri("ABC", "moto g82 5G"))
    }

    @Test fun itTurnsOnOnlyWithACodeAndEveryCodeWorksOnce() {
        val t = open()
        assertFalse(t.on); assertFalse(t.check("000000")); assertNull(t.confirm("123456"))
        val secret = t.begin()
        assertNull(t.confirm("12345")); assertFalse(t.on); assertEquals("", saved)
        val recovery = t.confirm(" ${code(secret).chunked(3).joinToString(" ")} ")
        assertEquals(10, recovery!!.toSet().size)
        assertTrue(t.on)
        assertFalse("the code that turned it on is used up", t.check(code(secret)))
        now += 30_000
        assertTrue(t.check(code(secret))); assertFalse(t.check(code(secret)))
        assertTrue("a clock that is a little ahead", t.check(code(secret, 1)))
        assertFalse("an older code after a newer one", t.check(code(secret)))
        now += 90_000
        assertTrue("a clock that is a little behind", t.check(code(secret, -1)))
        assertFalse(t.check(code(secret, 2))); assertFalse(t.check(code(secret, -2)))
        assertFalse(t.check("")); assertFalse(t.check("abcdef"))
    }

    @Test fun aRestartForgetsNothing() {
        val secret = open().run { begin().also { assertNotNull(confirm(code(it))) } }
        now += 30_000
        val used = code(secret)
        assertTrue(open().check(used))
        assertFalse("a code can't be used again after a restart", open().check(used))
        assertTrue(open().on)
    }

    @Test fun recoveryCodesWorkOnceAndCanBeReplaced() {
        val t = open()
        val old = t.confirm(code(t.begin()))!!
        assertTrue(t.check(old[0].uppercase())); assertFalse(t.check(old[0]))
        assertTrue("without the dash", t.check(old[1].replace("-", "")))
        assertEquals(8, t.recoveryLeft)
        assertFalse("they are not kept readable", old.any { it.replace("-", "") in saved })
        val fresh = t.renewRecovery()!!
        assertEquals(10, t.recoveryLeft); assertFalse(t.check(old[2])); assertTrue(t.check(fresh[2]))
        t.off()
        assertFalse(t.on); assertEquals("", saved); assertFalse(t.check(fresh[3])); assertNull(t.renewRecovery())
    }

    @Test fun setupEndsAfterTenMinutes() {
        val t = open(); val secret = t.begin()
        now += 11 * 60_000
        assertNull(t.confirm(code(secret))); assertFalse(t.on)
    }

    @Test fun aRightPasswordWithoutACodeNeitherCountsNorClearsWrongTries() {
        val auth = AuthSecurity(clock = { now })
        repeat(4) { auth.password("p") { false } }
        repeat(20) { assertEquals(AuthSecurity.Result(false), auth.attempt("p") { AuthSecurity.Outcome.UNFINISHED }) }
        assertTrue("the fifth wrong one still locks", auth.password("p") { false }.retrySeconds > 0)
    }

    @Test fun rememberedBrowsersEndAndCanBeForgotten() {
        var state = "{}"
        val auth = AuthSecurity(clock = { now }, persist = { state = it })
        val token = auth.trust()
        assertTrue(auth.trusted(token)); assertFalse(auth.trusted("0".repeat(64))); assertFalse(auth.trusted(null))
        assertFalse("it is not a login", auth.session(token)); assertFalse(state.contains(token))
        assertTrue(AuthSecurity(state, { now }).trusted(token))
        now += AuthSecurity.TRUST_MS + 1
        assertFalse(auth.trusted(token)); assertEquals(0, auth.trustedBrowsers)
        val other = auth.trust(); auth.forgetBrowsers(); assertFalse(auth.trusted(other))
    }
}
