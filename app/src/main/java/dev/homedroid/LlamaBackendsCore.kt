package dev.homedroid

import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption
import org.json.JSONArray

/**
 * Which of the runtime's ggml backend libraries llama.cpp may find (#213).
 *
 * The runtime is built with GGML_BACKEND_DL: at startup every llama.cpp program calls
 * ggml_backend_load_all(), which loads each libggml-<name>*.so it finds in the executable's
 * folder and the working directory, before any `--device`/`-ngl` flag is looked at. The Vulkan
 * backend aborts (exit 134, "Vulkan 1.2 required") when it registers on a phone whose driver
 * is older, so CPU runs must not be able to find it at all.
 */
object LlamaBackendsCore {
    /** Folder inside the runtime that holds links to the CPU backends only; the working directory of CPU runs. */
    const val CPU_DIR = ".cpu-backends"

    private val CPU_BACKEND = Regex("^libggml-cpu.*\\.so$")

    /** The runtime files to link into [CPU_DIR]: the CPU backend variants, never a GPU backend. */
    fun cpuBackendFiles(names: List<String>): List<String> = names.filter { CPU_BACKEND.matches(it) }.sorted()

    /** Whether a run that ended with [exitCode] and [output] died because the GPU driver is too old for llama.cpp. */
    fun gpuUnsupported(exitCode: Int, output: String): Boolean =
        exitCode == 134 || output.contains("Vulkan 1.2 required", ignoreCase = true) || output.contains("does not support 16-bit storage")

    /**
     * llama-bench's JSON from [output], which also holds everything the backends log, also between its lines: from the
     * line that opens the list, only lines that can be part of it. Null when there is none.
     */
    fun benchJson(output: String): String? {
        val lines = output.lines()
        val start = lines.indexOfFirst { it.trim() == "[" }
        if (start < 0) return null
        return lines.drop(start).filter { it.trim().firstOrNull()?.let { c -> c in "[]{}\"," } ?: false }.joinToString("\n")
    }

    /** Reading and writing speed from llama-bench's [rows], which measure both with both numbers of [threads]. */
    fun benchSpeeds(rows: JSONArray, threads: CpuThreads): Pair<Double, Double> {
        var read = 0.0
        var write = 0.0
        for (i in 0 until rows.length()) {
            val row = rows.getJSONObject(i)
            val n = row.optInt("n_threads")
            if (row.optInt("n_prompt") > 0) { if (n == threads.read) read = row.optDouble("avg_ts") }
            else if (row.optInt("n_gen") > 0 && n == threads.write) write = row.optDouble("avg_ts")
        }
        return read to write
    }

    private val REASON = Regex("error|failed|abort|lost|terminat|assert|not support|out of|exceed|required", RegexOption.IGNORE_CASE)

    /**
     * The one line of a failed run's [output] that says most: the first of the last few that names an error (what
     * follows it is usually its consequence), else the exit code. For the dashboard and for bug reports.
     */
    fun failureReason(exitCode: Int, output: String): String {
        val lines = output.lines().map { it.trim() }.filter { it.isNotEmpty() && !it.startsWith("load_backend:") && !it.startsWith("warning:") }
        return (lines.takeLast(8).firstOrNull { REASON.containsMatchIn(it) } ?: "exit $exitCode").take(200)
    }

    /**
     * Makes [cpuDir] hold exactly the CPU backends of [runtimeDir]: a symlink to each, or, where
     * the filesystem refuses symlinks, a copy. Cheap enough to run on every reconcile: it only
     * touches what is wrong. A link that points anywhere but the current file, and a copy whose
     * size or modification time differs from it (the runtime was replaced), are rebuilt.
     */
    fun syncCpuDir(runtimeDir: File, cpuDir: File) {
        cpuDir.mkdirs()
        val want = cpuBackendFiles(runtimeDir.list().orEmpty().toList())
        cpuDir.listFiles()?.filter { it.name !in want }?.forEach { it.deleteRecursively() }
        for (name in want) {
            val src = File(runtimeDir, name)
            val link = File(cpuDir, name)
            if (isCurrent(src, link)) continue
            Files.deleteIfExists(link.toPath())
            try { Files.createSymbolicLink(link.toPath(), src.absoluteFile.toPath()) }
            catch (_: Exception) { Files.copy(src.toPath(), link.toPath(), StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.COPY_ATTRIBUTES) }
        }
    }

    private fun isCurrent(src: File, link: File): Boolean {
        val p = link.toPath()
        if (Files.isSymbolicLink(p)) return try { Files.readSymbolicLink(p) == src.absoluteFile.toPath() && src.exists() } catch (_: Exception) { false }
        return link.isFile && link.length() == src.length() && link.lastModified() == src.lastModified()
    }
}
