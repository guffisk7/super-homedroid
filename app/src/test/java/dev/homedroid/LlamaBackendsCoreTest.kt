package dev.homedroid

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.nio.file.Files

class LlamaBackendsCoreTest {
    @get:Rule val tmp = TemporaryFolder()

    private fun runtime(): File = tmp.newFolder("runtime").also {
        for (n in listOf("llama-server", "libggml-vulkan.so", "libggml-cpu-a.so", "libggml-cpu-b.so")) File(it, n).writeText(n)
    }

    @Test fun syncLinksOnlyCpuBackendsAndDropsStaleEntries() {
        assumeSymlinks()
        val rt = runtime(); val cpu = File(rt, LlamaBackendsCore.CPU_DIR)
        cpu.mkdirs(); File(cpu, "libggml-vulkan.so").writeText("old"); File(cpu, "libggml-cpu-gone.so").writeText("old")
        LlamaBackendsCore.syncCpuDir(rt, cpu)
        assertEquals(listOf("libggml-cpu-a.so", "libggml-cpu-b.so"), cpu.list()!!.sorted())
        assertEquals("libggml-cpu-a.so", File(cpu, "libggml-cpu-a.so").readText())
        assertTrue(Files.isSymbolicLink(File(cpu, "libggml-cpu-a.so").toPath()))
    }

    @Test fun syncReplacesStaleCopiesAndWrongLinks() {
        assumeSymlinks()
        val rt = runtime(); val cpu = File(rt, LlamaBackendsCore.CPU_DIR)
        cpu.mkdirs()
        File(cpu, "libggml-cpu-a.so").writeText("from an older runtime, longer")      // stale copy
        linkOrSkip(File(cpu, "libggml-cpu-b.so").toPath(), File(tmp.root, "elsewhere").toPath()) // wrong target
        LlamaBackendsCore.syncCpuDir(rt, cpu)
        assertEquals("libggml-cpu-a.so", File(cpu, "libggml-cpu-a.so").readText())
        assertEquals(File(rt, "libggml-cpu-b.so").toPath(), Files.readSymbolicLink(File(cpu, "libggml-cpu-b.so").toPath()))
        LlamaBackendsCore.syncCpuDir(rt, cpu) // idempotent
        assertEquals(2, cpu.list()!!.size)
    }

    @Test fun cpuModeExposesOnlyCpuBackends() {
        val files = listOf(
            "llama-server", "libllama.so", "libggml-base.so", "libggml.so", "libc++_shared.so",
            "libggml-vulkan.so", "libggml-opencl.so",
            "libggml-cpu-android_armv8.6_1.so", "libggml-cpu-android_armv8.0_1.so", ".sha256",
        )
        assertEquals(
            listOf("libggml-cpu-android_armv8.0_1.so", "libggml-cpu-android_armv8.6_1.so"),
            LlamaBackendsCore.cpuBackendFiles(files),
        )
        assertEquals(listOf("libggml-cpu.so"), LlamaBackendsCore.cpuBackendFiles(listOf("libggml-cpu.so", "libggml-vulkan.so")))
        assertEquals(emptyList<String>(), LlamaBackendsCore.cpuBackendFiles(listOf("libggml-vulkan.so", "libggml-opencl.so")))
    }

    @Test fun aFailedRunSaysWhy() {
        val out = "load_backend: loaded Vulkan backend from libggml-vulkan.so\nggml_vulkan: Found 1 device\n" +
            "ggml_vulkan: compute pipeline creation failed for mul_mat: ErrorUnknown\nlibc++abi: terminating due to uncaught exception\nAborted\n\n"
        assertEquals("ggml_vulkan: compute pipeline creation failed for mul_mat: ErrorUnknown", LlamaBackendsCore.failureReason(134, out))
        assertEquals("exit 139", LlamaBackendsCore.failureReason(139, "load_backend: failed to find a library\nloading the model\n"))
        assertEquals(200, LlamaBackendsCore.failureReason(1, "error ".repeat(100)).length)
    }

    @Test fun theBenchmarkIsReadFromBetweenLogLines() {
        val out = "driver [Adreno] 512\nload_backend: loaded CPU backend\n[\n  {\n    \"n_prompt\": 128,\nggml_vulkan: a warning [x]\n" +
            "    \"avg_ts\": 45.5,\n    \"samples_ns\": [ 1, 2 ]\n  }\n]\nbye [now]\n"
        val rows = org.json.JSONArray(LlamaBackendsCore.benchJson(out))
        assertEquals(1, rows.length())
        assertEquals(45.5, rows.getJSONObject(0).getDouble("avg_ts"), 0.0)
        assertEquals(null, LlamaBackendsCore.benchJson("nothing [here]"))
    }

    @Test fun theBenchmarkCountsTheThreadsTheServerUses() {
        val rows = org.json.JSONArray("""[{"n_threads":2,"n_prompt":128,"n_gen":0,"avg_ts":60.6},{"n_threads":2,"n_prompt":0,"n_gen":48,"avg_ts":29.1},
            {"n_threads":6,"n_prompt":128,"n_gen":0,"avg_ts":79.5},{"n_threads":6,"n_prompt":0,"n_gen":48,"avg_ts":24.0}]""")
        assertEquals(79.5 to 29.1, LlamaBackendsCore.benchSpeeds(rows, CpuThreads(write = 2, read = 6)))
    }

    @Test fun oldVulkanDriversAreRecognised() {
        assertTrue(LlamaBackendsCore.gpuUnsupported(134, ""))
        assertTrue(LlamaBackendsCore.gpuUnsupported(1, "ggml_vulkan: Error: Vulkan 1.2 required."))
        // A Moto G82 (Adreno 619, Vulkan 1.1).
        val adreno = "[\nggml_vulkan: device Vulkan0 does not support 16-bit storage.\nllama_model_load: error loading model: Unsupported device\n" +
            "llama_model_load_from_file_impl: failed to load model\nllama_bench: error: failed to load model 'm.gguf'\n"
        assertTrue(LlamaBackendsCore.gpuUnsupported(1, adreno))
        assertEquals("ggml_vulkan: device Vulkan0 does not support 16-bit storage.", LlamaBackendsCore.failureReason(1, adreno))
        assertFalse(LlamaBackendsCore.gpuUnsupported(1, "out of memory"))
        assertFalse(LlamaBackendsCore.gpuUnsupported(0, ""))
    }
}
