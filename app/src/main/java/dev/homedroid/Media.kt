package dev.homedroid

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder

/**
 * The Media page: installs the apps for films, shows and music in one go, looks a title up in them, asks for it and
 * tells how far it is. The apps do the work; this only talks to them on the phone itself, with the keys they keep in
 * Alpine. The rules are in [MediaCore]. Where to look for files is up to the user: no search site is set up here.
 */
class Media(
    private val ctx: Context,
    private val cfg: Config,
    private val paths: Paths,
    private val apps: Apps,
    private val alpine: Alpine,
    /** An app's state for the page ("running", "stopped", …). */
    private val stateOf: (AppDef) -> String,
) {
    /** What the page shows as the answer, instead of a crash report. */
    private class Trouble(val status: Int, message: String) : Exception(message)

    /** One title that was asked for. [app] is its number in Radarr, Sonarr or Lidarr. */
    private class Item(
        val kind: MediaCore.Kind, val ref: String, val title: String, val year: Int, val by: String, val poster: String,
        val app: Int, val at: Long, @Volatile var done: Boolean,
    ) {
        fun json(): JSONObject = JSONObject().put("kind", kind.id).put("ref", ref).put("title", title).put("year", year).put("by", by)
            .put("poster", poster).put("app", app).put("at", at).put("done", done)
    }

    private val file = File(ctx.filesDir, "media.json")
    private val lock = Any()
    private var kinds: Set<MediaCore.Kind> = emptySet()
    private var level = MediaCore.Level.GOOD
    private val items = ArrayList<Item>()

    init {
        runCatching {
            val o = JSONObject(file.readText())
            kinds = MediaCore.kinds(o.optString("kinds"))
            level = MediaCore.Level.of(o.optString("level"))
            val a = o.optJSONArray("items") ?: JSONArray()
            for (i in 0 until a.length()) a.getJSONObject(i).let { x ->
                items += Item(MediaCore.Kind.of(x.getString("kind")) ?: return@let, x.getString("ref"), x.getString("title"), x.optInt("year"),
                    x.optString("by"), x.optString("poster"), x.getInt("app"), x.optLong("at"), x.optBoolean("done"))
            }
        }
    }

    private fun save() = synchronized(lock) {
        writeDurably(file, JSONObject().put("kinds", kinds.joinToString(",") { it.id }).put("level", level.id)
            .put("items", JSONArray(items.map { it.json() })).toString().toByteArray())
    }

    fun handle(r: Request, seg: List<String>): Response = try {
        when {
            r.method == "GET" && seg.isEmpty() -> Response.json(state())
            r.method == "GET" && seg == listOf("search") -> search(r.query["q"].orEmpty().trim(), kind(r.query["kind"]))
            r.method == "GET" && seg == listOf("poster") -> poster(kind(r.query["kind"]), r.query["ref"].orEmpty())
            r.method == "POST" && seg == listOf("install") -> install(r.json())
            r.method == "POST" && seg == listOf("add") -> r.json().let { add(kind(it.optString("kind")), it.optString("ref"), it.optString("episodes", "latest")) }
            r.method == "POST" && seg == listOf("again") -> r.json().let { again(item(it)) }
            r.method == "POST" && seg == listOf("remove") -> r.json().let { remove(item(it)) }
            r.method == "POST" && seg == listOf("quality") -> quality(r.json().optString("level"))
            r.method == "POST" && seg == listOf("demo") -> demo()
            else -> Response.error(404, "No such media endpoint")
        }
    } catch (e: Trouble) {
        Response.error(e.status, e.message.orEmpty())
    }

    private fun kind(id: String?) = MediaCore.Kind.of(id) ?: throw Trouble(400, "Choose movies, shows or music")

    private fun item(o: JSONObject): Item = synchronized(lock) {
        items.firstOrNull { it.kind.id == o.optString("kind") && it.ref == o.optString("ref") }
    } ?: throw Trouble(404, "That title isn't on the list any more")

    private fun app(id: String): AppDef? = apps.catalog.firstOrNull { it.id == id }

    // --- the state of the page ---------------------------------------------------------------------

    private val arch: String? by lazy { runCatching { Oci.archFor(paths.libDir) }.getOrNull() }

    private fun runsHere(a: AppDef) = a.arches.isEmpty() || arch in a.arches

    private fun available(kind: MediaCore.Kind) = app(kind.app)?.let(::runsHere) == true

    /** The apps for [chosen] that exist for this phone; Jellyfin has no 32-bit version. */
    private fun wanted(chosen: Set<MediaCore.Kind>) = MediaCore.apps(chosen).mapNotNull(::app).filter(::runsHere)

    private fun missing(chosen: Set<MediaCore.Kind>) = wanted(chosen).filterNot(apps::isInstalled)

    private fun state(): JSONObject {
        val dev = Device(ctx)
        val all = MediaCore.Kind.entries
        val plans = JSONObject()
        for (bits in 1 until (1 shl all.size)) {
            val chosen = all.filterIndexed { i, _ -> bits shr i and 1 == 1 }.toSet()
            if (chosen.all(::available)) plans.put(chosen.joinToString(",") { it.id }, plan(chosen, dev))
        }
        val chosen = synchronized(lock) { kinds }
        return JSONObject()
            .put("kinds", jsonArray(all.map { JSONObject().put("id", it.id).put("available", available(it)).put("chosen", it in chosen).put("ready", it in chosen && apps.isInstalled(app(it.app)!!)) }))
            .put("level", level.id)
            .put("apps", jsonArray(wanted(all.toSet()).map { a ->
                JSONObject().put("id", a.id).put("name", a.name).put("port", a.port).put("https", a.https).put("installed", apps.isInstalled(a))
                    .put("enabled", !cfg.isDisabled(a.id)).put("state", if (apps.isInstalled(a)) stateOf(a) else "missing")
            }))
            .put("plans", plans)
            .put("freeMb", dev.storageFreeMb).put("ramTotalMb", dev.ramTotalMb)
            .put("setup", setup?.json() ?: JSONObject.NULL)
            .put("sources", sources() ?: JSONObject.NULL)
            .put("items", shown())
    }

    private fun plan(chosen: Set<MediaCore.Kind>, dev: Device): JSONObject {
        val need = missing(chosen)
        val disk = need.sumOf { MediaCore.megabytes(it.size) }
        val ram = wanted(chosen).sumOf { MediaCore.megabytes(ModuleResources.of(ctx, it.id)?.ram) }
        return JSONObject().put("apps", jsonArray(wanted(chosen).map { it.name })).put("missing", jsonArray(need.map { it.name }))
            .put("diskMb", disk).put("ramMb", ram).put("fits", if (need.isEmpty()) "ok" else MediaCore.fits(disk, ram, dev.storageFreeMb, dev.ramTotalMb))
    }

    // --- talking to the apps -------------------------------------------------------------------------

    private fun address(id: String): Pair<String, String> {
        val a = app(id) ?: throw Trouble(404, "No app $id")
        if (!apps.isInstalled(a)) throw Trouble(409, "Install ${a.name} first")
        if (cfg.isDisabled(id)) throw Trouble(409, "Turn ${a.name} on first")
        val xml = File(alpine.root, "var/lib/$id/config.xml").takeIf { it.length() in 1..65_536 }?.let { runCatching { it.readText() }.getOrNull() }
        return xml?.let { MediaCore.address(it, a.port) } ?: throw Trouble(503, "${a.name} is still starting. Try again in a minute")
    }

    /** Asks an app on this phone; an empty answer comes back as an empty text. */
    private fun ask(id: String, method: String, path: String, body: Any? = null, timeout: Int = 15_000): String {
        val (base, key) = address(id)
        val name = app(id)!!.name
        val c = URL("$base/api/$path").openConnection() as HttpURLConnection
        try {
            c.requestMethod = method
            c.connectTimeout = 3000
            c.readTimeout = timeout
            c.instanceFollowRedirects = false
            c.setRequestProperty("X-Api-Key", key)
            c.setRequestProperty("Accept", "application/json")
            if (body != null) {
                c.doOutput = true
                c.setRequestProperty("Content-Type", "application/json")
                c.outputStream.use { it.write(body.toString().toByteArray()) }
            }
            val code = c.responseCode
            val text = (if (code < 400) c.inputStream else c.errorStream)?.use { String(it.readUpTo(MAX_ANSWER)) }.orEmpty()
            if (code == 404) throw Trouble(404, "$name doesn't know this title")
            // Its own words, but as our error: the page must not take a 401 for its own login.
            if (code >= 300) throw Trouble(502, "$name: ${MediaCore.complaint(text, code)}")
            return text
        } catch (e: java.net.SocketTimeoutException) {
            throw Trouble(504, "$name took too long to answer. Try again")
        } catch (e: IOException) {
            throw Trouble(503, "$name isn't answering. It may still be starting")
        } finally {
            c.disconnect()
        }
    }

    private fun java.io.InputStream.readUpTo(max: Int): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(1 shl 16)
        while (true) {
            val n = read(buf)
            if (n < 0) return out.toByteArray()
            if (out.size() + n > max) throw IOException("the answer is too long")
            out.write(buf, 0, n)
        }
    }

    private fun <T> parsed(name: String, block: () -> T): T = try { block() } catch (_: org.json.JSONException) { throw Trouble(502, "$name gave an answer this page doesn't understand") }

    private fun list(id: String, path: String, timeout: Int = 15_000): List<JSONObject> = ask(id, "GET", path, timeout = timeout).let { text ->
        parsed(app(id)!!.name) { JSONArray(text).let { a -> (0 until a.length()).mapNotNull(a::optJSONObject) } }
    }

    private fun one(id: String, method: String, path: String, body: Any? = null, timeout: Int = 15_000): JSONObject = ask(id, method, path, body, timeout).let { text ->
        parsed(app(id)!!.name) { JSONObject(text.ifBlank { "{}" }) }
    }

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    /** The word each app uses for a title in its addresses. */
    private val MediaCore.Kind.path get() = api + "/" + when (this) { MediaCore.Kind.MOVIE -> "movie"; MediaCore.Kind.SHOW -> "series"; MediaCore.Kind.MUSIC -> "album" }

    // --- search ------------------------------------------------------------------------------------------

    /** The newest search results in full, as adding one sends the app's own answer back to it. */
    private val found = object : LinkedHashMap<String, JSONObject>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, JSONObject>) = size > 120
    }

    private fun lookup(kind: MediaCore.Kind, term: String): List<JSONObject> = list(kind.app, "${kind.path}/lookup?term=${enc(term)}", LOOKUP_MS)

    private fun search(q: String, kind: MediaCore.Kind): Response {
        if (q.length !in 2..120) throw Trouble(400, "Type at least two letters")
        val hits = lookup(kind, q).take(MAX_RESULTS)
        synchronized(found) { for (h in hits) MediaCore.ref(kind, h).ifEmpty { null }?.let { found["${kind.id}:$it"] = h } }
        return Response.json(JSONObject().put("results", JSONArray(hits.mapNotNull { MediaCore.result(kind, it) })))
    }

    private fun title(kind: MediaCore.Kind, ref: String): JSONObject {
        if (!MediaCore.validRef(kind, ref)) throw Trouble(400, "That isn't a title")
        synchronized(found) { found["${kind.id}:$ref"] }?.let { return it }
        val term = when (kind) { MediaCore.Kind.MOVIE -> "tmdb:$ref"; MediaCore.Kind.SHOW -> "tvdb:$ref"; MediaCore.Kind.MUSIC -> "lidarr:$ref" }
        return lookup(kind, term).firstOrNull { MediaCore.ref(kind, it) == ref } ?: throw Trouble(404, "${app(kind.app)!!.name} can't find this title")
    }

    // --- quality ----------------------------------------------------------------------------------------

    private fun profile(kind: MediaCore.Kind): Int? = list(kind.app, "${kind.api}/qualityprofile").firstOrNull { it.optString("name") == MediaCore.PROFILE }?.getInt("id")

    /** Writes the chosen quality into the app, as a profile of its own that the user's others don't notice. */
    private fun setProfile(kind: MediaCore.Kind): Int {
        val a = kind.app
        val format = if (kind == MediaCore.Kind.MUSIC) null
            else (list(a, "${kind.api}/customformat").firstOrNull { it.optString("name") == MediaCore.FORMAT } ?: one(a, "POST", "${kind.api}/customformat", MediaCore.format())).getInt("id")
        val old = profile(kind)
        val p = MediaCore.profile(kind, one(a, "GET", "${kind.api}/qualityprofile/schema"), level, format, old)
        return (if (old == null) one(a, "POST", "${kind.api}/qualityprofile", p) else one(a, "PUT", "${kind.api}/qualityprofile/$old", p)).optInt("id", old ?: 0)
    }

    private fun quality(id: String): Response {
        if (MediaCore.Level.entries.none { it.id == id }) throw Trouble(400, "Choose one of the three qualities")
        level = MediaCore.Level.of(id)
        save()
        val inUse = synchronized(lock) { kinds }.filter { apps.isInstalled(app(it.app)!!) && !cfg.isDisabled(it.app) }
        // One that doesn't answer gets it with the next title, so the others aren't held up; but it is said.
        val left = inUse.mapNotNull { k -> try { setProfile(k); null } catch (e: Trouble) { app(k.app)!!.name.also { stale += k } } }
        return Response.json(JSONObject().put("ok", true).put("later", jsonArray(left)))
    }

    /** Apps that were away when the quality was changed. */
    private val stale: MutableSet<MediaCore.Kind> = java.util.concurrent.ConcurrentHashMap.newKeySet()

    private fun readyProfile(kind: MediaCore.Kind): Int =
        (if (stale.remove(kind)) null else profile(kind)) ?: try { setProfile(kind) } catch (e: Trouble) { stale += kind; throw e }

    // --- asking for a title --------------------------------------------------------------------------------

    private fun folder(kind: MediaCore.Kind): String {
        val roots = list(kind.app, "${kind.api}/rootfolder").map { it.optString("path") }.filter { it.isNotEmpty() }
        return roots.firstOrNull { it.trimEnd('/') == kind.folder } ?: roots.firstOrNull()
            ?: throw Trouble(503, "${app(kind.app)!!.name} is still being set up. Try again in a minute")
    }

    private fun inLibrary(kind: MediaCore.Kind, ref: String): JSONObject? {
        val by = when (kind) { MediaCore.Kind.MOVIE -> "tmdbId"; MediaCore.Kind.SHOW -> "tvdbId"; MediaCore.Kind.MUSIC -> "foreignAlbumId" }
        return list(kind.app, "${kind.path}?$by=${enc(ref)}").firstOrNull { MediaCore.ref(kind, it) == ref }
    }

    private fun add(kind: MediaCore.Kind, ref: String, episodes: String): Response {
        if (episodes !in MediaCore.EPISODES) throw Trouble(400, "Choose which episodes to get")
        val hit = title(kind, ref)
        val known = inLibrary(kind, ref)
        val o = known ?: order(kind, hit, episodes, search = true)
        // Asked for again: Lidarr keeps albums of an artist it knows without looking for them.
        if (known != null && !known.optBoolean("monitored")) one(kind.app, "PUT", "${kind.path}/${known.getInt("id")}", known.put("monitored", true))
        if (known != null && MediaCore.files(kind, known).let { (have, all) -> all == 0 || have < all }) command(kind, known.getInt("id"))
        remember(kind, ref, hit, o.getInt("id"))
        return Response.json(JSONObject().put("ok", true))
    }

    private fun order(kind: MediaCore.Kind, hit: JSONObject, episodes: String, search: Boolean): JSONObject {
        val metadata = if (kind == MediaCore.Kind.MUSIC) list(kind.app, "v1/metadataprofile").let { l -> (l.firstOrNull { it.optString("name") == "Standard" } ?: l.firstOrNull())?.getInt("id") } else null
        // The free film comes in a small size on purpose, which the chosen quality may not take: Radarr's own "Any" does.
        val profile = (if (search) null else list(kind.app, "${kind.api}/qualityprofile").firstOrNull { it.optString("name") == "Any" }?.getInt("id")) ?: readyProfile(kind)
        val body = MediaCore.order(kind, hit, profile, metadata, folder(kind), episodes)
        if (!search) body.getJSONObject("addOptions").put("searchForMovie", false)
        return one(kind.app, "POST", kind.path, body, LOOKUP_MS)
    }

    private fun remember(kind: MediaCore.Kind, ref: String, hit: JSONObject, app: Int) {
        val r = MediaCore.result(kind, hit) ?: throw Trouble(502, "This title has no name")
        synchronized(lock) {
            items.removeAll { it.kind == kind && it.ref == ref }
            items.add(0, Item(kind, ref, r.getString("title"), r.getInt("year"), r.getString("by"), MediaCore.poster(hit).orEmpty(), app, System.currentTimeMillis(), false))
            while (items.size > MAX_ITEMS) items.removeAt(items.indexOfLast { it.done }.takeIf { it >= 0 } ?: items.lastIndex)
            shownAt = 0
        }
        save()
    }

    private fun command(kind: MediaCore.Kind, id: Int) {
        val c = when (kind) {
            MediaCore.Kind.MOVIE -> JSONObject().put("name", "MoviesSearch").put("movieIds", JSONArray().put(id))
            MediaCore.Kind.SHOW -> JSONObject().put("name", "SeriesSearch").put("seriesId", id)
            MediaCore.Kind.MUSIC -> JSONObject().put("name", "AlbumSearch").put("albumIds", JSONArray().put(id))
        }
        ask(kind.app, "POST", "${kind.api}/command", c)
    }

    private fun again(i: Item): Response {
        if (free(i)) return demo()
        command(i.kind, i.app)
        // Counts as asked for now, so the page says "searching" again.
        synchronized(lock) { items.replaceAll { if (it === i) Item(i.kind, i.ref, i.title, i.year, i.by, i.poster, i.app, System.currentTimeMillis(), false) else it }; shownAt = 0 }
        save()
        return Response.ok()
    }

    /** Takes a title off the list. One that isn't there yet is no longer looked for and its download stops; files that are filed stay. */
    private fun remove(i: Item): Response {
        if (!i.done) try {
            for (q in queue(i.kind).filter { of(i.kind, it) == i.app }) ask(i.kind.app, "DELETE", "${i.kind.api}/queue/${q.getInt("id")}?removeFromClient=true&blocklist=false")
            val o = one(i.kind.app, "GET", "${i.kind.path}/${i.app}")
            // What is partly there (a show's first episodes) stays in the library, and only the search ends.
            if (MediaCore.files(i.kind, o).first == 0) ask(i.kind.app, "DELETE", "${i.kind.path}/${i.app}?deleteFiles=false")
            else one(i.kind.app, "PUT", "${i.kind.path}/${i.app}", o.put("monitored", false))
        } catch (e: Trouble) {
            if (e.status != 404) throw e
        }
        synchronized(lock) { items.remove(i); shownAt = 0 }
        save()
        return Response.ok()
    }

    // --- progress ---------------------------------------------------------------------------------------------

    private var shown = JSONArray()
    @Volatile private var shownAt = 0L
    private val refreshed = java.util.concurrent.ConcurrentHashMap<MediaCore.Kind, Long>()

    private fun queue(kind: MediaCore.Kind): List<JSONObject> = one(kind.app, "GET", "${kind.api}/queue?page=1&pageSize=200").optJSONArray("records")
        ?.let { a -> (0 until a.length()).mapNotNull(a::optJSONObject) }.orEmpty()

    /** The title a download in [kind]'s queue belongs to. */
    private fun of(kind: MediaCore.Kind, q: JSONObject) = q.optInt(when (kind) { MediaCore.Kind.MOVIE -> "movieId"; MediaCore.Kind.SHOW -> "seriesId"; MediaCore.Kind.MUSIC -> "albumId" })

    /** The free film to try it with, which needs no search site. */
    private fun free(i: Item) = i.kind == MediaCore.Kind.MOVIE && i.ref == MediaCore.DEMO_REF

    private val progress = Any()

    /** The titles and how far they are, asked at most every few seconds however many pages are open. */
    private fun shown(): JSONArray = synchronized(progress) {
        val now = System.currentTimeMillis()
        if (now - shownAt in 0..FRESH_MS) return shown
        val list = synchronized(lock) { items.toList() }
        val sites = sources()
        val out = JSONArray()
        val gone = ArrayList<Item>()
        val queues = HashMap<MediaCore.Kind, List<JSONObject>?>()
        var finished = false
        for (i in list) {
            val stage = if (i.done) JSONObject().put("stage", "ready") else {
                val q = queues.getOrPut(i.kind) {
                    try {
                        // The apps look at the download program once a minute by themselves.
                        if (now - (refreshed[i.kind] ?: 0) > 10_000) { refreshed[i.kind] = now; ask(i.kind.app, "POST", "${i.kind.api}/command", JSONObject().put("name", "RefreshMonitoredDownloads")) }
                        queue(i.kind)
                    } catch (_: Trouble) { null }
                }
                if (q == null) JSONObject().put("stage", "away")
                else try {
                    MediaCore.stage(i.kind, one(i.kind.app, "GET", "${i.kind.path}/${i.app}"), q.filter { of(i.kind, it) == i.app }, if (free(i)) null else sites, now - i.at)
                } catch (e: Trouble) {
                    if (e.status == 404) { gone += i; continue }
                    JSONObject().put("stage", "away")
                }
            }
            // A show can get new episodes, so it is asked about again; a film or an album is finished.
            if (!i.done && stage.getString("stage") == "ready" && i.kind != MediaCore.Kind.SHOW) { i.done = true; finished = true }
            out.put(stage.put("kind", i.kind.id).put("ref", i.ref).put("title", i.title).put("year", i.year).put("by", i.by)
                .put("poster", MediaCore.posterAllowed(i.poster)).put("at", i.at).put("demo", free(i)))
        }
        if (gone.isNotEmpty()) synchronized(lock) { items.removeAll(gone.toSet()) }
        if (gone.isNotEmpty() || finished) save()
        shown = out
        shownAt = System.currentTimeMillis()
        out
    }

    private var sites: Int? = null
    private var sitesAt = 0L

    /** How many search sites the user has added to Prowlarr, or null when it can't be asked. */
    @Synchronized private fun sources(): Int? {
        val now = System.currentTimeMillis()
        if (now - sitesAt in 0..10_000) return sites
        sites = try { list("prowlarr", "v1/indexer", 5000).count { it.optBoolean("enable", true) } } catch (_: Trouble) { null }
        sitesAt = now
        return sites
    }

    // --- covers ---------------------------------------------------------------------------------------------------

    private class Picture(val type: String, val bytes: ByteArray)

    private val pictures = object : LinkedHashMap<String, Picture>(64, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Picture>) = size > 80
    }

    /**
     * A title's cover, fetched by the phone, as the page may only load pictures from the phone itself. Only of titles
     * that were found or asked for, so nobody can make the phone fetch an address of their choice.
     */
    private fun poster(kind: MediaCore.Kind, ref: String): Response {
        val key = "${kind.id}:$ref"
        val url = synchronized(found) { found[key] }?.let(MediaCore::poster) ?: synchronized(lock) { items.firstOrNull { it.kind == kind && it.ref == ref } }?.poster?.ifEmpty { null }
            ?: throw Trouble(404, "No cover")
        val have = synchronized(pictures) { pictures[url] }
        val p = have ?: (try { fetchPicture(url) } catch (_: IOException) { null } ?: throw Trouble(404, "No cover")).also { synchronized(pictures) { pictures[url] = it } }
        return Response(200, p.bytes, p.type, mapOf("Cache-Control" to "private, max-age=86400"))
    }

    private fun fetchPicture(first: String): Picture? {
        var url = first
        repeat(4) {
            if (!MediaCore.posterAllowed(url)) return null
            val c = URL(url).openConnection() as HttpURLConnection
            try {
                c.connectTimeout = 5000
                c.readTimeout = 10_000
                c.instanceFollowRedirects = false
                if (c.responseCode in 300..399) { url = URL(URL(url), c.getHeaderField("Location") ?: return null).toString(); return@repeat }
                val type = c.contentType.orEmpty().substringBefore(';').trim()
                // No SVG: it could carry a script.
                if (c.responseCode != 200 || type !in setOf("image/jpeg", "image/png", "image/webp")) return null
                return Picture(type, c.inputStream.use { it.readUpTo(MAX_PICTURE) })
            } finally {
                c.disconnect()
            }
        }
        return null
    }

    // --- installing the set ----------------------------------------------------------------------------------------

    /** What the installation of the set is doing; kept after it ended when something failed. */
    private class Setup(val app: String?, val done: Int, val all: Int, val failed: List<Pair<String, String>>, val running: Boolean) {
        fun json(): JSONObject = JSONObject().put("app", app ?: JSONObject.NULL).put("done", done).put("all", all).put("running", running)
            .put("percent", Jobs.progress?.takeIf { running && app != null }?.percent ?: JSONObject.NULL)
            .put("failed", jsonArray(failed.map { JSONObject().put("name", it.first).put("error", it.second) }))
    }

    @Volatile private var setup: Setup? = null

    private fun install(o: JSONObject): Response = synchronized(lock) {
        val chosen = MediaCore.kinds(o.optString("kinds")).filter(::available).toSortedSet()
        if (chosen.isEmpty()) throw Trouble(400, "Choose movies, shows or music")
        if (setup?.running == true || Jobs.running) throw Trouble(409, "Another install is running")
        val plan = plan(chosen, Device(ctx))
        if (plan.getString("fits") == "space") throw Trouble(409, "Not enough free space for these apps")
        kinds = kinds.filter { apps.isInstalled(app(it.app)!!) }.toSet() + chosen
        save()
        val todo = missing(chosen)
        setup = Setup(todo.firstOrNull()?.name, 0, todo.size, emptyList(), true)
        Thread({ setUp(chosen, todo) }, "media-setup").apply { isDaemon = true }.start()
        Response.ok()
    }

    private fun setUp(chosen: Set<MediaCore.Kind>, todo: List<AppDef>) {
        val failed = ArrayList<Pair<String, String>>()
        try {
            val hadJellyfin = app("jellyfin")?.let(apps::isInstalled) == true
            for (a in wanted(chosen)) if (cfg.isDisabled(a.id)) cfg.setDisabled(a.id, false)
            todo.forEachIndexed { n, a ->
                setup = Setup(a.name, n, todo.size, failed.toList(), true)
                if (a.id == "navidrome") shareMusic(a)
                val error = try { ServerService.installJob(a.id)?.get() ?: if (apps.isInstalled(a)) null else "The server is off" } catch (e: Exception) { (e.cause ?: e).message ?: "It failed" }
                if (error != null) failed += a.name to error
            }
            // Their own scripts connect them with each other; here they only get the quality that was chosen.
            setup = Setup(null, todo.size, todo.size, failed.toList(), true)
            ServerService.reconcile(ctx)
            for (k in chosen) if (apps.isInstalled(app(k.app)!!)) {
                val error = whenUp(k)
                if (error != null) failed += app(k.app)!!.name to error
            }
            // Jellyfin reads its libraries when it starts, and there are new ones now.
            if (hadJellyfin && todo.isNotEmpty()) ServerService.reconcile(ctx, listOf("jellyfin"))
        } catch (e: Exception) {
            failed += "Super Homedroid" to (e.message ?: e.toString())
        }
        setup = if (failed.isEmpty()) null else Setup(null, todo.size - failed.size, todo.size, failed.toList(), false)
    }

    /** Gives [kind]'s app its quality profile as soon as it is connected to a downloader and has its folder, or says what is missing. */
    private fun whenUp(kind: MediaCore.Kind): String? {
        val end = System.currentTimeMillis() + START_MS
        while (true) {
            try {
                folder(kind)
                if (list(kind.app, "${kind.api}/downloadclient").none { it.optBoolean("enable", true) }) throw Trouble(503, "It isn't connected to a downloader")
                setProfile(kind)
                return null
            }
            catch (e: Trouble) { if (System.currentTimeMillis() > end) { stale += kind; return e.message } }
            Thread.sleep(3000)
        }
    }

    /** A new Navidrome plays the folder Lidarr fills, unless the user already gave it one. */
    private fun shareMusic(navidrome: AppDef) {
        if (cfg.storageDir(navidrome) != null || apps.dataDir(navidrome).exists()) return
        val dir = musicOf(apps, cfg, alpine) ?: return
        if (dir.isDirectory || dir.mkdirs()) cfg.setStorageDir(navidrome, dir.path)
    }

    // --- trying it with a free film ---------------------------------------------------------------------------------

    /**
     * Sends Big Buck Bunny through the whole chain: Radarr is asked for it and handed where it is, as a search site
     * would, and everything after that is as with any other film.
     */
    private fun demo(): Response {
        val kind = MediaCore.Kind.MOVIE
        val ref = MediaCore.DEMO_REF
        val hit = title(kind, ref)
        val o = inLibrary(kind, ref) ?: order(kind, hit, "latest", search = false)
        remember(kind, ref, hit, o.getInt("id"))
        if (o.optBoolean("hasFile")) return Response.ok()
        val now = java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", java.util.Locale.US).apply { timeZone = java.util.TimeZone.getTimeZone("UTC") }.format(java.util.Date())
        val answer = ask(kind.app, "POST", "v3/release/push", MediaCore.demoRelease(cfg.dashboardPort, now), LOOKUP_MS)
        parsed("Radarr") { MediaCore.refused(JSONArray(answer)) }?.let { throw Trouble(502, "Radarr: $it") }
        return Response.ok()
    }

    companion object {
        /** The folder Lidarr files its music in, seen from Android. */
        private fun musicOf(apps: Apps, cfg: Config, alpine: Alpine): File? =
            apps.catalog.firstOrNull { it.id == MediaCore.Kind.MUSIC.app }?.let { apps.libraryDir(it, cfg, alpine) }?.let { File(it, "Music") }

        /** Changes where [app] keeps its files ([dir], or null for inside Alpine). A Navidrome that plays the music in there goes along. */
        fun moveLibrary(apps: Apps, cfg: Config, alpine: Alpine, app: AppDef, dir: String?) {
            val navidrome = apps.catalog.firstOrNull { it.id == "navidrome" }
            val follows = navidrome != null && navidrome.id != app.id && cfg.storageDir(navidrome)?.let { it == musicOf(apps, cfg, alpine)?.path } == true
            cfg.setStorageDir(app, dir)
            if (follows) musicOf(apps, cfg, alpine)?.takeIf { it.isDirectory || it.mkdirs() }?.let { cfg.setStorageDir(navidrome!!, it.path) }
        }

        private const val LOOKUP_MS = 45_000
        /** The apps connect themselves when they start and try again every five minutes. */
        private const val START_MS = 400_000L
        private const val FRESH_MS = 3000L
        private const val MAX_RESULTS = 24
        private const val MAX_ITEMS = 60
        private const val MAX_ANSWER = 24 shl 20
        private const val MAX_PICTURE = 3 shl 20
    }
}
