package dev.homedroid

import android.content.Context
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL

/**
 * The Android side of [StoreCore]: which list is in use, the definitions of installed store apps, and the
 * optional check for a newer list. Nothing here touches the network unless the user turned that on
 * ([Config.storeOnline]), and only a list signed with a key in assets/store-keys.pem is accepted.
 */
object Store {
    private const val LIST_URL = "https://raw.githubusercontent.com/guffisk7/super-homedroid/store/index.json"
    private const val CHECK_EVERY_MS = 24 * 3600_000L
    private const val RETRY_AFTER_MS = 3600_000L

    @Volatile var checking = false; private set

    private val lock = Any()
    private var bundled: StoreCore.Index? = null
    private var saved: Pair<String, StoreCore.Index?>? = null
    private var installedCache: Pair<String, Map<String, StoreCore.Entry>>? = null

    private fun dir(ctx: Context) = File(ctx.filesDir, "store")
    private fun listFile(ctx: Context) = File(dir(ctx), "index.json")
    private fun installedDir(ctx: Context) = File(dir(ctx), "installed")

    private fun appVersion(ctx: Context): Long {
        val info = ctx.packageManager.getPackageInfo(ctx.packageName, 0)
        return if (android.os.Build.VERSION.SDK_INT >= 28) info.longVersionCode else @Suppress("DEPRECATION") info.versionCode.toLong()
    }

    /** The public keys lists may be signed with; null in a build made without any. */
    private fun keys(ctx: Context): String? = try {
        ctx.assets.open("store-keys.pem").use { it.readBytes().toString(Charsets.UTF_8) }
    } catch (_: IOException) {
        null
    }

    /** The list that came with the app, or the downloaded one if that is newer. [reserved]: ids of built-in modules. */
    private fun index(ctx: Context, reserved: Set<String>): StoreCore.Index = synchronized(lock) {
        val own = bundled ?: runCatching {
            StoreCore.parse(ctx.assets.open("store.json").use { it.readBytes().toString(Charsets.UTF_8) }, appVersion(ctx), reserved)
        }.getOrElse { StoreCore.Index(0, emptyList(), 0) }.also { bundled = it }
        val file = listFile(ctx)
        val stamp = "${file.lastModified()}:${file.length()}"
        if (saved?.first != stamp) {
            // Checked again on reading: a key that was withdrawn with an app update no longer counts.
            saved = stamp to (if (file.isFile) runCatching { StoreCore.parse(StoreCore.open(file.readText(), keys(ctx).orEmpty()), appVersion(ctx), reserved) }.getOrNull() else null)
        }
        saved?.second?.takeIf { it.serial > own.serial } ?: own
    }

    /** Definitions of installed store apps, as they were installed. */
    private fun installed(ctx: Context): Map<String, StoreCore.Entry> = synchronized(lock) {
        val files = installedDir(ctx).listFiles { f -> f.name.endsWith(".json") }.orEmpty().sortedBy { it.name }
        val stamp = files.joinToString("|") { "${it.name}:${it.lastModified()}:${it.length()}" }
        installedCache?.takeIf { it.first == stamp }?.second
            ?: files.mapNotNull { f -> runCatching { StoreCore.parseSaved(f.readText()) }.getOrNull()?.takeIf { "${it.id}.json" == f.name } }
                .associateBy { it.id }.also { installedCache = stamp to it }
    }

    /** Store apps for the catalog; a built-in module with the same id ([reserved]) wins. */
    fun apps(ctx: Context, reserved: Set<String>): List<AppDef> =
        StoreCore.merge(index(ctx, reserved).entries, installed(ctx).filterKeys { it !in reserved }).map { it.app }

    /** [id] as the store offers it now; null when it no longer does. */
    fun offered(ctx: Context, reserved: Set<String>, id: String): AppDef? = index(ctx, reserved).entries.firstOrNull { it.id == id }?.app

    /** Remembers the definition [app] was installed with; called before it counts as installed. */
    fun remember(ctx: Context, reserved: Set<String>, app: AppDef) = synchronized(lock) {
        val rev = app.store?.rev
        val entry = (index(ctx, reserved).entries + installed(ctx).values).firstOrNull { it.id == app.id && it.info.rev == rev }
            ?: throw IOException("${app.name} is no longer in the store")
        write(File(installedDir(ctx), "${app.id}.json"), entry.json)
    }

    fun forget(ctx: Context, app: AppDef) { synchronized(lock) { File(installedDir(ctx), "${app.id}.json").delete() } }

    private fun write(file: File, text: String) {
        file.parentFile?.mkdirs()
        val tmp = File(file.path + ".tmp")
        tmp.writeText(text)
        if (!tmp.renameTo(file)) { tmp.delete(); throw IOException("Could not save ${file.name}") }
    }

    /** For the Modules page. */
    fun json(ctx: Context, reserved: Set<String>): JSONObject {
        val cfg = Config(ctx)
        val index = index(ctx, reserved)
        return JSONObject().put("serial", index.serial).put("newer", index.newer)
            .put("available", keys(ctx) != null).put("online", cfg.storeOnline).put("checking", checking)
            .put("checkedAt", cfg.storeCheckedAt / 1000).put("error", cfg.storeError.ifEmpty { null } ?: JSONObject.NULL)
    }

    /** Once a minute while the server runs: a check a day, if the user turned it on. */
    fun tick(ctx: Context) {
        val cfg = Config(ctx)
        val since = System.currentTimeMillis() - cfg.storeCheckedAt
        if (since !in 0L until (if (cfg.storeError.isEmpty()) CHECK_EVERY_MS else RETRY_AFTER_MS)) checkAsync(ctx)
    }

    /** Looks for a newer list in the background; does nothing unless the user turned that on. */
    fun checkAsync(context: Context) {
        val ctx = context.applicationContext
        val cfg = Config(ctx)
        val pem = keys(ctx)
        if (!cfg.storeOnline || pem == null) return
        synchronized(lock) { if (checking) return; checking = true }
        Thread({
            try {
                cfg.storeError = try {
                    fetch(ctx, pem)
                    ""
                } catch (e: Exception) {
                    e.message?.takeIf { it.isNotBlank() } ?: e.javaClass.simpleName
                }
                cfg.storeCheckedAt = System.currentTimeMillis()
            } finally {
                checking = false
            }
        }, "store-check").apply { isDaemon = true; start() }
    }

    private fun fetch(ctx: Context, pem: String) {
        val conn = (URL(LIST_URL).openConnection() as HttpURLConnection).apply {
            connectTimeout = 15_000
            readTimeout = 30_000
            setRequestProperty("User-Agent", "SuperHomedroid")
        }
        val text = try {
            if (conn.responseCode != 200) throw IOException("The app list could not be downloaded (HTTP ${conn.responseCode})")
            val out = java.io.ByteArrayOutputStream()
            // Base64 makes it a third larger than the list itself.
            val max = StoreCore.MAX_BYTES * 3 / 2
            conn.inputStream.use { input ->
                val buf = ByteArray(1 shl 14)
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n)
                    if (out.size() > max) throw IOException("The app list is too large")
                }
            }
            out.toString("UTF-8")
        } finally {
            conn.disconnect()
        }
        val reserved = Apps(ctx, Paths(ctx)).reservedIds
        val list = StoreCore.parse(StoreCore.open(text, pem), appVersion(ctx), reserved)
        synchronized(lock) {
            // An older list, even a genuine one, could bring back an app version that was replaced for a reason.
            if (list.serial > index(ctx, reserved).serial) write(listFile(ctx), text)
        }
    }
}
