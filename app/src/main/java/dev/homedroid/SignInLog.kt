package dev.homedroid

import android.content.Context
import org.json.JSONArray
import java.io.File
import java.io.IOException

/** The login history on this phone; see [SignInLogCore]. With logs kept in memory only, it is gone after a restart. */
class SignInLog(ctx: Context) {
    private val file = File(Paths(ctx).logs, "sign-ins.jsonl")

    fun add(what: String, from: String, agent: String = "", detail: String = "") = synchronized(LOCK) {
        val now = System.currentTimeMillis()
        lines = SignInLogCore.add(read(), now, what, from, agent, detail)
        // A program that keeps trying passwords must not wear out the storage: the rest of a burst is written together.
        if (now - written !in 0..EVERY_MS) save()
        else if (!waiting) {
            waiting = true
            Thread({ Thread.sleep(EVERY_MS); synchronized(LOCK) { waiting = false; save() } }, "sign-ins").apply { isDaemon = true; start() }
        }
    }

    /** Newest first. */
    fun list(): JSONArray = synchronized(LOCK) { JSONArray(read().mapNotNull(SignInLogCore::parse).asReversed()) }

    private fun read(): List<String> = lines ?: (try {
        file.readLines()
    } catch (_: IOException) {
        emptyList()
    }).also { lines = it }

    private fun save() {
        if (LogStore.memoryOnly) return
        written = System.currentTimeMillis()
        try {
            file.parentFile?.mkdirs()
            val next = File(file.path + ".new")
            next.writeText(lines.orEmpty().joinToString("\n", postfix = "\n"))
            if (!next.renameTo(file)) throw IOException("could not replace ${file.name}")
        } catch (_: IOException) {
            // Full storage must not keep anyone from logging in; the next event tries again.
        }
    }

    private companion object {
        const val EVERY_MS = 5_000L
        val LOCK = Any()
        var lines: List<String>? = null
        var written = 0L
        var waiting = false
    }
}
