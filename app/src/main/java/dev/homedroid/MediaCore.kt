package dev.homedroid

import org.json.JSONArray
import org.json.JSONObject

/**
 * The rules of the Media page, free of Android: which apps a choice needs and whether they fit on the phone, how the
 * answers of Radarr, Sonarr and Lidarr become one list, how far a title is, and what a quality choice means to them.
 */
object MediaCore {
    /** What can be asked for: the app that finds it, that app's API version, its folder and the category Prowlarr knows it by. */
    enum class Kind(val id: String, val app: String, val api: String, val folder: String) {
        MOVIE("movie", "radarr", "v3", "/media/Movies"),
        SHOW("show", "sonarr", "v3", "/media/Shows"),
        MUSIC("music", "lidarr", "v1", "/media/Music");

        companion object { fun of(id: String?): Kind? = entries.firstOrNull { it.id == id } }
    }

    /** How good a file has to be. [min] and [max] are picture heights; for music see [music]. */
    enum class Level(val id: String, val min: Int, val max: Int) {
        SMALL("small", 480, 720),
        GOOD("good", 720, 1080),
        BEST("best", 720, 2160);

        companion object { fun of(id: String?): Level = entries.firstOrNull { it.id == id } ?: GOOD }
    }

    fun kinds(ids: String?): Set<Kind> = ids.orEmpty().split(',').mapNotNull { Kind.of(it.trim()) }.toSortedSet()

    /**
     * The apps for [kinds], in the order they are installed. Jellyfin comes after the ones that fill it: it reads its
     * libraries when it starts, so it finds them all on its first start.
     */
    fun apps(kinds: Set<Kind>): List<String> = if (kinds.isEmpty()) emptyList() else
        listOf("qbittorrent", "prowlarr") + kinds.sorted().map { it.app } + "jellyfin" + (if (Kind.MUSIC in kinds) listOf("navidrome") else emptyList())

    /** Megabytes in a text such as "≈ 420 MB" or "180–300 MB": the middle of the first two numbers, or the only one. */
    fun megabytes(text: String?): Int {
        val n = Regex("\\d+").findAll(text.orEmpty()).map { it.value.toInt() }.take(2).toList()
        return if (n.isEmpty()) 0 else n.sum() / n.size
    }

    /** Room that has to be left after installing, so that at least one film can be downloaded. */
    const val SPARE_MB = 3000

    /** "space" when [diskMb] doesn't fit beside [SPARE_MB], "memory" when [ramMb] is more than 40% of the phone's, else "ok". */
    fun fits(diskMb: Int, ramMb: Int, freeMb: Long, totalRamMb: Long): String = when {
        freeMb < diskMb + SPARE_MB -> "space"
        ramMb > totalRamMb * 0.4 -> "memory"
        else -> "ok"
    }

    private fun year(date: String): Int = date.take(4).toIntOrNull() ?: 0

    /** The number or MusicBrainz id by which the three name a title everywhere. */
    fun ref(kind: Kind, o: JSONObject): String = when (kind) {
        Kind.MOVIE -> o.optInt("tmdbId").takeIf { it > 0 }?.toString().orEmpty()
        Kind.SHOW -> o.optInt("tvdbId").takeIf { it > 0 }?.toString().orEmpty()
        Kind.MUSIC -> o.optString("foreignAlbumId")
    }

    fun validRef(kind: Kind, ref: String): Boolean =
        if (kind == Kind.MUSIC) Regex("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}").matches(ref) else Regex("[1-9][0-9]{0,9}").matches(ref)

    /** The address of the poster or cover on the web, or null. Radarr's covers on TMDb come in a small size as well. */
    fun poster(o: JSONObject): String? {
        val images = o.optJSONArray("images") ?: JSONArray()
        val listed = (0 until images.length()).mapNotNull { images.optJSONObject(it) }
            .sortedBy { listOf("poster", "cover").indexOf(it.optString("coverType")).let { i -> if (i < 0) 9 else i } }
            .firstNotNullOfOrNull { i -> listOf("remoteUrl", "url").map(i::optString).firstOrNull { it.startsWith("https://") } }
        val url = listOf(o.optString("remotePoster"), o.optString("remoteCover"), listed.orEmpty()).firstOrNull { it.startsWith("https://") } ?: return null
        return url.replace("//image.tmdb.org/t/p/original/", "//image.tmdb.org/t/p/w185/")
    }

    private val POSTER_HOSTS = listOf("tmdb.org", "thetvdb.com", "lidarr.audio", "servarr.com", "fanart.tv", "coverartarchive.org", "archive.org")

    /** Whether the phone may fetch a cover from [url]: only over HTTPS and only from where the three keep theirs. */
    fun posterAllowed(url: String): Boolean {
        val u = try { java.net.URI(url) } catch (_: Exception) { return false }
        val host = u.host?.lowercase() ?: return false
        return u.scheme == "https" && u.userInfo == null && u.port in setOf(-1, 443) && POSTER_HOSTS.any { host == it || host.endsWith(".$it") }
    }

    /** One search result, or null for one without a name or number. */
    fun result(kind: Kind, o: JSONObject): JSONObject? {
        val ref = ref(kind, o).ifEmpty { return null }
        val title = o.optString("title").ifEmpty { return null }
        val by = o.optJSONObject("artist")?.optString("artistName").orEmpty()
        return JSONObject().put("kind", kind.id).put("ref", ref).put("title", title)
            .put("year", if (kind == Kind.MUSIC) year(o.optString("releaseDate")) else o.optInt("year"))
            .put("by", by).put("about", o.optString("overview").let { if (it == "null") "" else it.take(240) })
            .put("poster", poster(o)?.let(::posterAllowed) == true)
            .put("have", if (o.optInt("id") <= 0) "no" else if (complete(kind, o)) "ready" else "added")
    }

    /** What is there of a title in the library, and how much there will be: files, episodes or tracks. */
    fun files(kind: Kind, o: JSONObject): Pair<Int, Int> {
        val s = o.optJSONObject("statistics")
        return when (kind) {
            Kind.MOVIE -> (if (o.optBoolean("hasFile")) 1 else 0) to 1
            Kind.SHOW -> (s?.optInt("episodeFileCount") ?: 0) to (s?.optInt("episodeCount") ?: 0)
            Kind.MUSIC -> (s?.optInt("trackFileCount") ?: 0) to (s?.optInt("totalTrackCount") ?: 0)
        }
    }

    private fun complete(kind: Kind, o: JSONObject) = files(kind, o).let { (have, all) -> all > 0 && have >= all }

    /** After this long without a find, a search counts as done: the apps then only look at what sites add. */
    const val SEARCHING_MS = 10 * 60_000L

    /**
     * How far a title is. [o] is what its app says about it, [queue] its downloads there, [sources] how many search
     * sites Prowlarr has (null when that isn't known) and [age] how long ago it was asked for. The stages: "ready",
     * "stuck" (with the app's own words in "why"), "filing", "downloading" (with "percent" and what [pace] adds),
     * "source" (there is no search site), "later" (not out yet), "waiting" (nothing found so far) and "searching".
     */
    fun stage(kind: Kind, o: JSONObject, queue: List<JSONObject>, sources: Int?, age: Long): JSONObject {
        val (have, all) = files(kind, o)
        val out = JSONObject().put("have", have).put("all", all)
        val problem = queue.firstNotNullOfOrNull(::problem)
        return when {
            problem != null -> out.put("stage", "stuck").put("why", problem)
            queue.isNotEmpty() && queue.all { it.optString("trackedDownloadState") in setOf("importPending", "importing", "imported") || it.optString("status") == "completed" } ->
                out.put("stage", "filing")
            queue.isNotEmpty() -> pace(queue, out.put("stage", "downloading").put("percent", percent(queue)))
            all > 0 && have >= all -> out.put("stage", "ready")
            sources == 0 -> out.put("stage", "source")
            kind == Kind.MOVIE && o.has("isAvailable") && !o.optBoolean("isAvailable") -> out.put("stage", "later")
            age > SEARCHING_MS -> out.put("stage", "waiting")
            else -> out.put("stage", "searching")
        }
    }

    /** What a download needs help with, in its app's own words; null when it runs by itself. */
    private fun problem(q: JSONObject): String? {
        val blocked = q.optString("trackedDownloadState") in setOf("importBlocked", "failedPending", "failed") ||
            q.optString("trackedDownloadStatus") == "error" || q.optString("status") in setOf("failed", "downloadClientUnavailable")
        if (!blocked) return null
        val said = q.optJSONArray("statusMessages") ?: JSONArray()
        val words = (0 until said.length()).firstNotNullOfOrNull { said.optJSONObject(it)?.optJSONArray("messages")?.optString(0)?.ifEmpty { null } }
        return (words ?: q.optString("errorMessage").takeIf { it.isNotEmpty() && it != "null" } ?: q.optString("status")).take(200)
    }

    private fun percent(queue: List<JSONObject>): Int {
        val size = queue.sumOf { it.optDouble("size", 0.0) }
        val left = queue.sumOf { it.optDouble("sizeleft", 0.0) }
        return if (size <= 0) 0 else ((size - left) * 100 / size).toInt().coerceIn(0, 100)
    }

    /** Seconds in a time as the apps write it, "00:08:12" or "1.02:03:04" with days; null when they don't know it. */
    fun seconds(time: String?): Long? {
        val m = Regex("(?:(\\d{1,5})\\.)?(\\d{1,2}):(\\d{2}):(\\d{2})(?:\\.\\d+)?").matchEntire(time.orEmpty()) ?: return null
        val (d, h, min, s) = m.destructured
        return (d.toLongOrNull() ?: 0) * 86_400 + h.toLong() * 3600 + min.toLong() * 60 + s.toLong()
    }

    /**
     * Adds to [out] how fast the downloads of a title run together ("speed", in bytes a second) and how long they will
     * take ("seconds"), from the time the app gives for each; or "stalled" when nobody is sending any of them.
     */
    private fun pace(queue: List<JSONObject>, out: JSONObject): JSONObject {
        val open = queue.filter { it.optDouble("sizeleft", 0.0) > 0 }
        val speed = open.sumOf { q -> seconds(q.optString("timeleft"))?.takeIf { it > 0 }?.let { q.optDouble("sizeleft") / it } ?: 0.0 }
        return when {
            speed >= 1 -> out.put("speed", speed.toLong()).put("seconds", (open.sumOf { it.optDouble("sizeleft") } / speed).toLong().coerceAtLeast(1))
            open.any { it.optString("status") == "warning" } -> out.put("stalled", true)
            else -> out
        }
    }

    // --- quality ---------------------------------------------------------------------------------

    const val PROFILE = "Super Homedroid"
    const val FORMAT = "Plays without converting"

    /** Never what a phone should fetch: untouched discs, cinema recordings and files nobody named properly. */
    private val AVOID = Regex("remux|raw|br-?disk|cam|telesync|telecine|workprint|dvdscr|regional|unknown", RegexOption.IGNORE_CASE)

    private fun height(item: JSONObject): Int {
        val inside = item.optJSONArray("items") ?: JSONArray()
        return if (inside.length() > 0) height(inside.getJSONObject(0)) else item.optJSONObject("quality")?.optInt("resolution") ?: 0
    }

    private fun name(item: JSONObject) = item.optString("name").takeIf { it.isNotEmpty() && it != "null" } ?: item.optJSONObject("quality")?.optString("name").orEmpty()

    private fun webRelease(item: JSONObject) = name(item).startsWith("WEB", ignoreCase = true)

    /** Lidarr's groups that a level takes, and the one after which it stops looking for a better file. */
    private fun music(level: Level): Pair<Set<String>, String> = when (level) {
        Level.SMALL -> setOf("Low Quality Lossy", "Mid Quality Lossy", "High Quality Lossy") to "Low Quality Lossy"
        Level.GOOD -> setOf("Low Quality Lossy", "Mid Quality Lossy", "High Quality Lossy") to "High Quality Lossy"
        Level.BEST -> setOf("Mid Quality Lossy", "High Quality Lossy", "Lossless") to "Lossless"
    }

    /**
     * [schema] (an empty profile from the app) made into the profile for [level]: which qualities are taken, and a
     * better file replaces a worse one only up to a limit, so that nothing is downloaded over and over. For films and
     * shows that limit is a release made for the web in the best height taken: a disc's is several times the size and
     * looks the same on most screens. [format] (the id of [FORMAT]) decides between files that are otherwise alike.
     * [id] is the profile's own when it exists already.
     */
    fun profile(kind: Kind, schema: JSONObject, level: Level, format: Int?, id: Int?): JSONObject {
        val p = JSONObject(schema.toString())
        val items = p.getJSONArray("items")
        val (groups, enough) = music(level)
        var cutoff = 0
        for (i in 0 until items.length()) {
            val item = items.getJSONObject(i)
            val take = if (kind == Kind.MUSIC) name(item) in groups else height(item) in level.min..level.max && !AVOID.containsMatchIn(name(item))
            item.put("allowed", take)
            val inside = item.optJSONArray("items") ?: JSONArray()
            for (j in 0 until inside.length()) inside.getJSONObject(j).put("allowed", take)
            // The list goes from worst to best.
            val stop = if (kind == Kind.MUSIC) name(item) == enough else webRelease(item) || cutoff == 0
            if (take && stop) cutoff = if (inside.length() > 0) item.optInt("id") else item.getJSONObject("quality").getInt("id")
        }
        require(cutoff > 0) { "No suitable quality for ${level.id}" }
        val formats = p.optJSONArray("formatItems") ?: JSONArray()
        for (i in 0 until formats.length()) formats.getJSONObject(i).let { if (format != null && it.optInt("format") == format) it.put("score", 100) }
        if (id != null) p.put("id", id) else p.remove("id")
        return p.put("name", PROFILE).put("upgradeAllowed", true).put("cutoff", cutoff).put("formatItems", formats)
    }

    /** The custom format that prefers H.264, which nearly every screen plays as it is, so that the phone needn't convert it. */
    fun format(): JSONObject = JSONObject().put("name", FORMAT).put("includeCustomFormatWhenRenaming", false).put("specifications", JSONArray().put(
        JSONObject().put("name", "H.264").put("implementation", "ReleaseTitleSpecification").put("negate", false).put("required", true)
            .put("fields", JSONArray().put(JSONObject().put("name", "value").put("value", "\\b[xh][ ._-]?264\\b|\\bAVC\\b")))))

    // --- talking to the apps ---------------------------------------------------------------------

    /** Where an app answers and its key, from its config.xml ([port] when it names none); null while there is no key yet. */
    fun address(xml: String, port: Int): Pair<String, String>? {
        fun value(tag: String) = Regex("<$tag>([^<]*)</$tag>").find(xml)?.groupValues?.get(1)?.trim().orEmpty()
        val key = value("ApiKey").takeIf { Regex("[0-9A-Za-z]{16,64}").matches(it) } ?: return null
        val base = value("UrlBase").trim('/').takeIf { Regex("[A-Za-z0-9._~/-]*").matches(it) }.orEmpty()
        return "http://127.0.0.1:${value("Port").toIntOrNull()?.takeIf { it in 1..65535 } ?: port}" + (if (base.isEmpty()) "" else "/$base") to key
    }

    /** What an app says is wrong with a request, in its own words. */
    fun complaint(body: String, code: Int): String {
        val said = try {
            if (body.trimStart().startsWith("[")) JSONArray(body).optJSONObject(0)?.optString("errorMessage")
            else JSONObject(body).let { it.optString("message").ifEmpty { it.optString("title") } }
        } catch (_: Exception) { null }
        return said?.lineSequence()?.firstOrNull()?.trim()?.take(200)?.takeIf { it.isNotEmpty() && it != "null" } ?: "answered $code"
    }

    /** Why Radarr turned down a release it was handed, or null when it took it. */
    fun refused(answer: JSONArray): String? {
        val r = answer.optJSONObject(0) ?: return "no answer"
        if (r.optBoolean("approved") || r.optBoolean("downloadAllowed") && (r.optJSONArray("rejections")?.length() ?: 0) == 0) return null
        return r.optJSONArray("rejections")?.optString(0)?.takeIf { it.isNotEmpty() } ?: "not accepted"
    }

    // --- the free film to try it with --------------------------------------------------------------

    /**
     * Big Buck Bunny (© 2008 Blender Foundation, CC BY 3.0): its number at TMDb, and the release Radarr is handed.
     * The torrent file is ours (assets/[DEMO_FILE]) and only points at the copy on our release page and at the one the
     * Internet Archive keeps.
     */
    const val DEMO_REF = "10378"
    const val DEMO_FILE = "big-buck-bunny.torrent"
    const val DEMO_PATH = "/demo/$DEMO_FILE"
    const val DEMO_NAME = "Big.Buck.Bunny.2008.360p.WEB-DL.H.264-Blender"

    fun demoRelease(dashboardPort: Int, now: String): JSONObject = JSONObject().put("title", DEMO_NAME).put("protocol", "torrent")
        .put("downloadUrl", "http://127.0.0.1:$dashboardPort$DEMO_PATH").put("publishDate", now)

    // --- adding ----------------------------------------------------------------------------------

    /** Which episodes of a show are fetched: a whole series can be hundreds of gigabytes. */
    val EPISODES = mapOf("latest" to "lastSeason", "all" to "all", "new" to "future")

    /**
     * What is sent to the app to add [found] (its own search result), with quality [profile], folder [root] and, for
     * music, the [metadata] profile. [episodes] is a key of [EPISODES].
     */
    fun order(kind: Kind, found: JSONObject, profile: Int, metadata: Int?, root: String, episodes: String): JSONObject {
        val o = JSONObject(found.toString())
        return when (kind) {
            Kind.MOVIE -> o.put("qualityProfileId", profile).put("rootFolderPath", root).put("monitored", true)
                .put("minimumAvailability", "released").put("addOptions", JSONObject().put("searchForMovie", true))
            Kind.SHOW -> o.put("qualityProfileId", profile).put("rootFolderPath", root).put("monitored", true).put("seasonFolder", true)
                .put("addOptions", JSONObject().put("monitor", EPISODES.getValue(episodes)).put("searchForMissingEpisodes", episodes != "new").put("searchForCutoffUnmetEpisodes", false))
            Kind.MUSIC -> {
                val artist = o.getJSONObject("artist")
                // Only this album: the artist's others are left alone unless they are asked for. Lidarr sets which
                // albums it looks for once it has read the artist, so it has to be told this one by its id.
                if (artist.optInt("id") <= 0) artist.put("qualityProfileId", profile).put("metadataProfileId", metadata ?: 1).put("rootFolderPath", root)
                    .put("monitored", true).put("monitorNewItems", "none").put("addOptions", JSONObject().put("monitor", "none")
                        .put("albumsToMonitor", JSONArray().put(found.getString("foreignAlbumId"))).put("searchForMissingAlbums", false))
                o.put("monitored", true).put("anyReleaseOk", true).put("addOptions", JSONObject().put("searchForNewAlbum", true))
            }
        }
    }
}
