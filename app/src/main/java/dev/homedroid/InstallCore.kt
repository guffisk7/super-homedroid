package dev.homedroid

/**
 * What to make of an install script that failed: whether trying again is worth it, because the network let it down, and
 * what to tell the user when it isn't. Pure, so it can be tested without a phone.
 */
object InstallCore {
    /** How often a script runs at most. */
    const val TRIES = 3

    /** How many of a script's last lines are looked at. */
    const val LINES = 40

    /** The pause after the [tries]th try: 5 seconds, then 20. */
    fun waitMs(tries: Int): Long = 5_000L * tries * tries

    /** As wget, curl and apk say it, and our own scripts after them. A cut-off file shows up as a wrong checksum. */
    private val NETWORK = Regex(
        "download failed|checksum mismatch|download timed out|bad address|temporary error|network (error|is unreachable|connection aborted)|DNS.*(transient|lookup|error)|" +
            "can't connect|could(n't| not) (connect|resolve)|connection (reset|refused|aborted|closed|timed out)|(operation|request) timed out|no route to host|unexpected end of file",
        RegexOption.IGNORE_CASE,
    )
    private val LASTING = Regex("no space left|read-only file system|not found \\(404\\)|404 not found|no build for", RegexOption.IGNORE_CASE)

    /** Whether the last [lines] of a failed script point at the network, which often works again a moment later. */
    fun passing(lines: Collection<String>): Boolean = lines.any(NETWORK::containsMatchIn) && lines.none(LASTING::containsMatchIn)

    private val SAYS_WHY = Regex("fail|error|can't|cannot|mismatch|incomplete|no build|denied|no space|not (found|enough)|unable", RegexOption.IGNORE_CASE)

    /** The script's own words for what went wrong: the last of its [lines] that sounds like a reason, or null. */
    fun reason(lines: Collection<String>): String? =
        lines.lastOrNull { SAYS_WHY.containsMatchIn(it) }?.trim()?.let { if (it.length > 240) it.take(239) + "…" else it }
}
