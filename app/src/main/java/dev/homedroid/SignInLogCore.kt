package dev.homedroid

import org.json.JSONException
import org.json.JSONObject

/**
 * The rules of the login history (Settings → Login history), without Android: who got in, who was turned away and
 * what changed about the ways in. One JSON object per line, oldest first.
 */
object SignInLogCore {
    const val LOGIN = "login"
    const val VIEWER = "viewer"
    const val WRONG_PASSWORD = "wrong-password"
    const val WRONG_CODE = "wrong-code"
    const val BLOCKED = "blocked"

    /** Someone was turned away, as against someone who was in already. */
    private val REFUSED = setOf(WRONG_PASSWORD, WRONG_CODE, BLOCKED)

    /** Kept of each kind, so that someone trying passwords can't push out who really got in. */
    const val KEEP = 100

    /** The same thing from the same place within this time is one line with a count. */
    const val SAME_MS = 60 * 60_000L

    /** [lines] with one more event. [detail] is a name to show with it, [agent] the browser's own description. */
    fun add(lines: List<String>, now: Long, what: String, from: String, agent: String = "", detail: String = ""): List<String> {
        val events = lines.mapNotNull(::parse)
        val event = JSONObject().put("time", now).put("what", what).put("from", clean(from, 60))
        if (agent.isNotEmpty()) event.put("agent", clean(agent, 200))
        if (detail.isNotEmpty()) event.put("detail", clean(detail, 60))
        val same = if (what in REFUSED) events.lastOrNull {
            it.optString("what") == what && it.optString("from") == event.getString("from") && now - it.optLong("time") in 0..SAME_MS
        } else null
        if (same != null) event.put("count", same.optInt("count", 1) + 1)
        val all = events.filter { it !== same } + event
        val (refused, rest) = all.partition { it.optString("what") in REFUSED }
        val keep = (refused.takeLast(KEEP) + rest.takeLast(KEEP)).toSet()
        return all.filter { it in keep }.map { it.toString() }
    }

    fun parse(line: String): JSONObject? = try {
        JSONObject(line).takeIf { it.optLong("time") > 0 && it.optString("what").isNotEmpty() }
    } catch (_: JSONException) {
        null
    }

    /** It comes from whoever tries to log in: one short line, nothing that could disguise itself. */
    private fun clean(s: String, max: Int) = s.filter { !it.isISOControl() && it.category != CharCategory.FORMAT }.take(max)
}
