package dev.homedroid

import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject
import java.security.GeneralSecurityException
import java.security.KeyFactory
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.Base64

/**
 * What an app from the store carries beyond a built-in one. [rev] identifies the definition it installs
 * from (images, commands, folders): another [rev] in the list means there is an update.
 */
class StoreInfo(
    val version: String,
    val rev: String,
    val website: String,
    /** An icon name from the dashboard's own set. */
    val icon: String,
    val resources: ModuleResources,
    /** `{"de": {"description": "…", "note": "…"}, …}` for the dashboard. */
    val translations: JSONObject,
)

/**
 * The app store's list: reading, checking and combining it, without Android. The list comes with the app
 * (assets/store.json) and, if the user turns that on, newer ones from the internet, which count only with
 * a valid signature (tools/store.mjs makes both, and applies the same rules).
 *
 * A store app can only be a set of container images pinned by digest: it has no install script, runs
 * nothing in Alpine, and mounts only its own data folder and the library folder the user picks for it.
 */
object StoreCore {
    const val FORMAT = 1
    const val MAX_BYTES = 2 * 1024 * 1024
    private const val MAX_APPS = 500

    /** Mixed into what is signed, so a signature made for something else can never pass as one for the store. */
    private const val CONTEXT = "super-homedroid-store-1\n"

    /** One app of the list: its definition, and [json], the text it was read from, kept when it is installed. */
    class Entry(val app: AppDef, val info: StoreInfo, val json: String) {
        val id get() = app.id
    }

    /** [newer]: how many apps were left out because they need a newer Super Homedroid. */
    class Index(val serial: Long, val entries: List<Entry>, val newer: Int)

    // --- signature --------------------------------------------------------------------------------

    private val PEM = Regex("-----BEGIN PUBLIC KEY-----([A-Za-z0-9+/=\\s]+)-----END PUBLIC KEY-----")

    /** The list inside [envelope] if any key in [pem] signed it; throws [IllegalArgumentException] otherwise. */
    fun open(envelope: String, pem: String): String {
        val payload: ByteArray
        val signature: ByteArray
        try {
            val o = JSONObject(envelope)
            payload = Base64.getDecoder().decode(o.getString("payload"))
            signature = Base64.getDecoder().decode(o.getString("signature"))
        } catch (_: JSONException) {
            throw IllegalArgumentException("The app list could not be read")
        } catch (_: IllegalArgumentException) {
            throw IllegalArgumentException("The app list could not be read")
        }
        val good = PEM.findAll(pem).any { m ->
            try {
                val key = KeyFactory.getInstance("EC")
                    .generatePublic(X509EncodedKeySpec(Base64.getMimeDecoder().decode(m.groupValues[1].trim())))
                Signature.getInstance("SHA256withECDSA").run {
                    initVerify(key)
                    update(CONTEXT.toByteArray(Charsets.UTF_8))
                    update(payload)
                    verify(signature)
                }
            } catch (_: GeneralSecurityException) {
                false
            } catch (_: IllegalArgumentException) {
                false
            }
        }
        if (!good) throw IllegalArgumentException("The app list is not signed by Super Homedroid, so it was not used")
        return payload.toString(Charsets.UTF_8)
    }

    // --- reading ----------------------------------------------------------------------------------

    /**
     * Reads a list. An app that breaks a rule is left out and the others are kept; so is one whose id
     * is [reserved] by a built-in module (which then wins), and one that needs a newer app than [appVersion].
     */
    fun parse(text: String, appVersion: Long, reserved: Set<String>): Index {
        val o = try {
            JSONObject(text)
        } catch (_: JSONException) {
            throw IllegalArgumentException("The app list could not be read")
        }
        if (o.optInt("format") != FORMAT) throw IllegalArgumentException("The app list needs a newer Super Homedroid")
        val serial = o.optLong("serial", -1)
        val list = o.optJSONArray("modules")
        if (serial < 0 || list == null || list.length() > MAX_APPS) throw IllegalArgumentException("The app list could not be read")
        val entries = LinkedHashMap<String, Entry>()
        var newer = 0
        for (i in 0 until list.length()) {
            val m = list.optJSONObject(i) ?: continue
            if (m.optLong("minApp", 0) > appVersion) { newer++; continue }
            val entry = entryOrNull(m) ?: continue
            if (entry.id !in reserved) entries.putIfAbsent(entry.id, entry)
        }
        return Index(serial, entries.values.toList(), newer)
    }

    /** A definition saved when its app was installed; null if it can't be used any more. */
    fun parseSaved(text: String): Entry? = try {
        entryOrNull(JSONObject(text))
    } catch (_: JSONException) {
        null
    }

    private fun entryOrNull(m: JSONObject): Entry? = try {
        entry(m)
    } catch (_: JSONException) {
        null
    } catch (_: IllegalArgumentException) {
        null
    }

    private val KEYS = setOf(
        "id", "name", "version", "icon", "website", "description", "port", "openable", "https", "size", "arches", "images",
        "services", "storage", "connection", "setupNotice", "resources", "translations", "minApp", "rev",
    )
    private val SERVICE_KEYS = setOf("name", "image", "run", "args", "env", "binds", "sysvipc")
    private val ID = Regex("[a-z0-9][a-z0-9-]{1,39}")
    private val KEY = Regex("[a-z0-9]{1,20}")
    private val VERSION = Regex("[0-9A-Za-z][0-9A-Za-z.+_-]{0,39}")
    private val REV = Regex("[0-9a-f]{16}")
    private val ICON = Regex("[a-z0-9-]{1,32}")
    private val WEBSITE = Regex("https://[^\\s\"<>]{3,200}")
    private val ENV = Regex("[A-Za-z_][A-Za-z0-9_]*")
    private val DATA_FOLDER = Regex("@data/[a-z0-9][a-z0-9_-]{0,31}")
    private val DATA_FILE = Regex("@data/[A-Za-z0-9._/-]+")
    private val GUEST = Regex("(?:/[A-Za-z0-9._-]+)+")
    private val DIGEST = Regex(".+@sha256:[0-9a-f]{64}")
    private val SYSTEM_TREES = setOf("proc", "sys", "dev", "system", "apex", "vendor", "product")
    private val SYSTEM_DIRS = setOf(
        "/etc", "/bin", "/sbin", "/usr", "/lib", "/lib64", "/var", "/opt", "/home", "/root", "/tmp", "/run", "/mnt",
    )

    private fun entry(m: JSONObject): Entry {
        // An unknown field may matter for how the app has to run: better not offered than run wrong.
        require(m.keys().asSequence().all { it in KEYS }) { "unknown field" }
        val id = m.getString("id")
        require(ID.matches(id) && !id.startsWith(CustomAppsCore.ID_PREFIX) && id !in CustomAppsCore.RESERVED_IDS) { "id" }
        line(m.getString("name"), 60)
        line(m.getString("description"), 400)
        line(m.getString("size"), 20)
        val version = m.getString("version").also { require(VERSION.matches(it)) { "version" } }
        val rev = m.getString("rev").also { require(REV.matches(it)) { "rev" } }
        val website = m.getString("website").also { require(WEBSITE.matches(it)) { "website" } }
        val icon = m.getString("icon").also { require(ICON.matches(it)) { "icon" } }
        require(m.getInt("port") in 1024..65535 && m.getInt("port") !in CustomAppsCore.RESERVED_PORTS) { "port" }
        val arches = m.getJSONArray("arches")
        require(arches.length() > 0) { "arches" }

        val images = m.getJSONObject("images")
        require(images.length() > 0) { "images" }
        for (key in images.keys()) {
            val ref = images.getString(key)
            require(KEY.matches(key) && CustomAppsCore.validImageRef(ref) && DIGEST.matches(ref)) { "image" }
        }
        m.optJSONObject("storage")?.let {
            guestPath(it.getString("path"))
            line(it.getString("label"), 40)
            // "shared" would hand it another app's folder.
            require(it.length() == 2) { "storage" }
        }
        val services = m.getJSONArray("services")
        require(services.length() > 0) { "services" }
        val names = HashSet<String>()
        for (i in 0 until services.length()) {
            val s = services.getJSONObject(i)
            require(s.keys().asSequence().all { it in SERVICE_KEYS }) { "unknown service field" }
            require(KEY.matches(s.getString("name")) && names.add(s.getString("name"))) { "service name" }
            require(images.has(s.getString("image"))) { "a service must run in an image" }
            s.optJSONArray("run")?.let { run ->
                // proot would read a leading "-" as its own option, and env a "=" as a variable.
                require(run.length() > 0 && run.getString(0).startsWith("/") && '=' !in run.getString(0)) { "run" }
                texts(run)
            }
            s.optJSONArray("args")?.let(::texts)
            s.optJSONObject("env")?.let { env ->
                for (k in env.keys()) require(ENV.matches(k) && '\u0000' !in env.getString(k)) { "env" }
            }
            s.optJSONArray("binds")?.let { binds ->
                for (b in 0 until binds.length()) {
                    val bind = binds.getJSONArray(b)
                    val host = bind.getString(0)
                    require(bind.length() == 2 && (DATA_FOLDER.matches(host) || (host == "@storage" && m.has("storage")))) { "binds" }
                    guestPath(bind.getString(1))
                }
            }
        }
        m.optJSONObject("connection")?.let {
            line(it.getString("username"), 60)
            val file = it.getString("passwordFile")
            require(DATA_FILE.matches(file) && ".." !in file.split('/')) { "connection" }
        }
        val r = m.getJSONObject("resources")
        val resources = ModuleResources(line(r.getString("ram"), 40), r.getString("cpu"), line(r.getString("note"), 200))
        require(resources.cpu in setOf("low", "medium", "high")) { "resources" }

        val text = m.toString()
        // From here on it is an ordinary catalog app without scripts of its own.
        val def = JSONObject(text).put("install", "true").put("uninstall", "true").put("run", JSONArray())
            .put("update", JSONObject().put("kind", KIND))
        val info = StoreInfo(version, rev, website, icon, resources, m.optJSONObject("translations") ?: JSONObject())
        return Entry(Apps.parse(JSONArray().put(def).toString()) { info }.single(), info, text)
    }

    private fun line(s: String, max: Int): String {
        require(s.isNotBlank() && s.length <= max && s.none { it.isISOControl() }) { "text" }
        return s
    }

    private fun texts(a: JSONArray) {
        for (i in 0 until a.length()) require('\u0000' !in a.getString(i)) { "text" }
    }

    /** A mount point that hides nothing the program or the phone needs. */
    private fun guestPath(p: String) {
        val parts = p.split('/')
        require(GUEST.matches(p) && "." !in parts && ".." !in parts) { "path" }
        require(parts[1] !in SYSTEM_TREES && p !in SYSTEM_DIRS && !p.startsWith("/mnt/homedroid") && !p.startsWith("/data/data")) { "path" }
    }

    // --- installed apps ---------------------------------------------------------------------------

    /** `update.kind` of store apps. */
    const val KIND = "store"

    /**
     * The apps to show: what [offered] has, except that an installed one ([installed] holds the definition
     * it was installed with) stays exactly as installed until the user updates it, and stays when the list
     * no longer has it. Without a change to what it runs, newer texts are used at once.
     */
    fun merge(offered: List<Entry>, installed: Map<String, Entry>): List<Entry> {
        val ids = offered.map { it.id }.toSet()
        return offered.map { e -> installed[e.id]?.takeIf { it.info.rev != e.info.rev } ?: e } +
            installed.values.filter { it.id !in ids }.sortedBy { it.id }
    }

    /**
     * Whether the installed app has an update: [offered] is its entry in the list now, or null when that is
     * gone. [imagesCurrent] is false when its images aren't the ones it should have (an update that failed).
     */
    fun update(installed: StoreInfo, offered: StoreInfo?, imagesCurrent: Boolean, nowSec: Long): AppUpdatesCore.UpdateInfo {
        val outdated = offered != null && (offered.rev != installed.rev || !imagesCurrent)
        return AppUpdatesCore.UpdateInfo(
            status = if (offered == null) AppUpdatesCore.STATUS_UNKNOWN else if (outdated) AppUpdatesCore.STATUS_OUTDATED else AppUpdatesCore.STATUS_CURRENT,
            installedVersion = installed.version,
            // Repackaged under the same version: "1.2 → 1.2" would only confuse.
            availableVersion = offered?.version?.takeIf { !outdated || it != installed.version },
            checkedAt = nowSec,
        )
    }
}
