package dev.homedroid

import org.json.JSONArray
import org.json.JSONObject
import java.net.URLEncoder
import java.security.MessageDigest
import java.security.SecureRandom
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/** One-time codes as authenticator apps make them (RFC 6238: SHA-1, 6 digits, 30 seconds). */
object TotpCore {
    private const val ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
    const val STEP_MS = 30_000L

    fun base32(bytes: ByteArray): String {
        val sb = StringBuilder()
        var buffer = 0
        var bits = 0
        for (b in bytes) {
            buffer = (buffer shl 8) or (b.toInt() and 0xff)
            bits += 8
            while (bits >= 5) { bits -= 5; sb.append(ALPHABET[(buffer shr bits) and 31]) }
        }
        if (bits > 0) sb.append(ALPHABET[(buffer shl (5 - bits)) and 31])
        return sb.toString()
    }

    fun unbase32(text: String): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        var buffer = 0
        var bits = 0
        for (c in text.uppercase()) {
            val v = ALPHABET.indexOf(c)
            require(v >= 0) { "not base32" }
            buffer = (buffer shl 5) or v
            bits += 5
            if (bits >= 8) { bits -= 8; out.write((buffer shr bits) and 0xff) }
        }
        return out.toByteArray()
    }

    fun newSecret(): String = base32(ByteArray(20).also(SecureRandom()::nextBytes))

    fun code(secret: ByteArray, step: Long): String {
        val h = Mac.getInstance("HmacSHA1").run {
            init(SecretKeySpec(secret, "HmacSHA1"))
            doFinal(ByteArray(8) { i -> (step shr (56 - 8 * i)).toByte() })
        }
        val at = h.last().toInt() and 15
        val n = ((h[at].toInt() and 0x7f) shl 24) or ((h[at + 1].toInt() and 0xff) shl 16) or ((h[at + 2].toInt() and 0xff) shl 8) or (h[at + 3].toInt() and 0xff)
        return (n % 1_000_000).toString().padStart(6, '0')
    }

    /**
     * The time step [given] belongs to, or null. One step either way forgives clocks that are a
     * little apart; steps up to [last] were used already, and a code works only once.
     */
    fun match(secret: String, given: String, now: Long, last: Long): Long? {
        if (!Regex("[0-9]{6}").matches(given)) return null
        val key = unbase32(secret)
        val current = now / STEP_MS
        var found: Long? = null
        for (step in current - 1..current + 1) {
            val same = MessageDigest.isEqual(code(key, step).toByteArray(), given.toByteArray())
            if (same && step > last && found == null) found = step
        }
        return found
    }

    /** What the QR code says. */
    fun uri(secret: String, phone: String): String {
        fun enc(s: String) = URLEncoder.encode(s, "UTF-8").replace("+", "%20")
        return "otpauth://totp/${enc("Super Homedroid")}:${enc(phone.replace(":", " ").take(40))}?secret=$secret&issuer=${enc("Super Homedroid")}"
    }
}

/**
 * Two-step login: whether it is on, checking codes and one-time recovery codes. [saved] is what
 * [persist] was last given; it holds the secret, so it belongs with the encrypted settings.
 */
class TwoStep(saved: String, private val clock: () -> Long = System::currentTimeMillis, private val persist: (String) -> Unit) {
    private var state: JSONObject? = runCatching { JSONObject(saved) }.getOrNull()?.takeIf { it.optString("secret").isNotEmpty() }
    private var pending: Pair<String, Long>? = null

    val on: Boolean @Synchronized get() = state != null
    val recoveryLeft: Int @Synchronized get() = state?.optJSONArray("recovery")?.length() ?: 0

    private fun save(o: JSONObject?) { state = o; persist(o?.toString().orEmpty()) }

    /** A secret to put into the authenticator app; nothing changes until [confirm]. */
    @Synchronized fun begin(): String = TotpCore.newSecret().also { pending = it to clock() + SETUP_MS }

    /** Turns it on if [code] shows that the app has the secret. Returns the recovery codes, or null. */
    @Synchronized fun confirm(code: String): List<String>? {
        val (secret, until) = pending ?: return null
        if (clock() > until) { pending = null; return null }
        val step = TotpCore.match(secret, clean(code), clock(), 0) ?: return null
        pending = null
        val codes = newCodes()
        save(JSONObject().put("secret", secret).put("last", step).put("recovery", hashes(codes)))
        return codes
    }

    /** Checks a code from the app, or a recovery code; either works once. */
    @Synchronized fun check(given: String): Boolean {
        val s = state ?: return false
        val code = clean(given)
        TotpCore.match(s.getString("secret"), code, clock(), s.optLong("last"))?.let { step -> save(s.put("last", step)); return true }
        if (code.length != RECOVERY_LENGTH) return false
        val hash = sha256(code.toByteArray())
        val left = s.optJSONArray("recovery") ?: return false
        val at = (0 until left.length()).firstOrNull { MessageDigest.isEqual(left.getString(it).toByteArray(), hash.toByteArray()) } ?: return false
        left.remove(at)
        save(s)
        return true
    }

    /** New recovery codes; the old ones stop working. */
    @Synchronized fun renewRecovery(): List<String>? {
        val s = state ?: return null
        return newCodes().also { save(s.put("recovery", hashes(it))) }
    }

    @Synchronized fun off() { pending = null; save(null) }

    private fun newCodes() = List(RECOVERY_COUNT) {
        val random = SecureRandom()
        String(CharArray(RECOVERY_LENGTH) { LETTERS[random.nextInt(LETTERS.length)] }).chunked(5).joinToString("-")
    }

    private fun hashes(codes: List<String>) = JSONArray(codes.map { sha256(clean(it).toByteArray()) })

    /** People type "123 456" and "ABCDE-FGHJK". */
    private fun clean(code: String) = code.filterNot { it.isWhitespace() || it == '-' }.lowercase()

    companion object {
        const val RECOVERY_COUNT = 10
        private const val RECOVERY_LENGTH = 10
        /** Without the ones that look alike; ten of them are 49 bits. */
        private const val LETTERS = "abcdefghjkmnpqrstuvwxyz23456789"
        private const val SETUP_MS = 10 * 60_000L
    }
}
