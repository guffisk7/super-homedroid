package dev.homedroid

import dev.homedroid.MediaCore.Kind
import dev.homedroid.MediaCore.Level
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test

class MediaCoreTest {
    // --- the set of apps ---

    @Test fun installsWhatTheChoiceNeedsAndJellyfinAfterTheAppsThatFillIt() {
        assertEquals(listOf("qbittorrent", "prowlarr", "radarr", "jellyfin"), MediaCore.apps(setOf(Kind.MOVIE)))
        assertEquals(listOf("qbittorrent", "prowlarr", "lidarr", "jellyfin", "navidrome"), MediaCore.apps(setOf(Kind.MUSIC)))
        assertEquals(listOf("qbittorrent", "prowlarr", "radarr", "sonarr", "lidarr", "jellyfin", "navidrome"), MediaCore.apps(setOf(Kind.MUSIC, Kind.SHOW, Kind.MOVIE)))
        assertEquals(emptyList<String>(), MediaCore.apps(emptySet()))
    }

    @Test fun readsTheChoiceAndIgnoresWhatItDoesNotKnow() {
        assertEquals(setOf(Kind.MOVIE, Kind.MUSIC), MediaCore.kinds("music, movie,book"))
        assertTrue(MediaCore.kinds(null).isEmpty())
        assertEquals(Level.GOOD, Level.of("huge"))
        assertNull(Kind.of("book"))
    }

    @Test fun readsSizesFromTheTextsOnTheCards() {
        assertEquals(420, MediaCore.megabytes("≈ 420 MB"))
        assertEquals(240, MediaCore.megabytes("180–300 MB"))
        assertEquals(0, MediaCore.megabytes(null))
        assertEquals(0, MediaCore.megabytes("low"))
    }

    @Test fun saysWhenThePhoneIsTooFullOrTooSmall() {
        assertEquals("ok", MediaCore.fits(1700, 1400, 20_000, 8000))
        assertEquals("space", MediaCore.fits(1700, 1400, 4600, 8000))
        assertEquals("memory", MediaCore.fits(1700, 1400, 20_000, 3000))
        assertEquals("space comes first: it can't be ignored", "space", MediaCore.fits(1700, 1400, 1000, 2000))
    }

    /** Every app of the set is in the catalogue, with a size and a memory figure to add up. */
    @Test fun theCatalogueHasTheWholeSetWithItsFigures() {
        val catalog = JSONArray(java.io.File("src/main/assets/apps.json").readText()).let { a -> (0 until a.length()).map { a.getJSONObject(it) } }.associateBy { it.getString("id") }
        val use = ModuleResources.parse(java.io.File("src/main/assets/resources.json").readText())
        for (id in MediaCore.apps(Kind.entries.toSet())) {
            assertTrue(id, MediaCore.megabytes(catalog.getValue(id).getString("size")) > 0)
            assertTrue(id, MediaCore.megabytes(use.getValue(id).ram) > 0)
        }
        val script = java.io.File("src/main/assets/media-stack.sh").readText()
        for (k in Kind.entries) assertTrue("${k.folder} is the folder the script gives ${k.app}", k.folder.removePrefix("/media/") in script)
    }

    // --- search results ---

    private val movie = JSONObject("""{"title":"Big Buck Bunny","year":2008,"tmdbId":10378,"overview":"A rabbit.","hasFile":false,
        "images":[{"coverType":"fanart","remoteUrl":"https://image.tmdb.org/t/p/original/fan.jpg"},{"coverType":"poster","remoteUrl":"https://image.tmdb.org/t/p/original/abc.jpg"}]}""")
    private val album = JSONObject("""{"title":"The Slip","foreignAlbumId":"0b2f2d5e-1c5a-3b7b-9c5e-1f2a3b4c5d6e","releaseDate":"2008-05-05T00:00:00Z","artist":{"artistName":"Nine Inch Nails","foreignArtistId":"x"},
        "remoteCover":"https://imagecache.lidarr.audio/v1/caa/x/front-250.jpg","statistics":{"trackFileCount":0,"totalTrackCount":10}}""")

    @Test fun makesOneKindOfResultOfAllThree() {
        val m = MediaCore.result(Kind.MOVIE, movie)!!
        assertEquals("10378", m.getString("ref"))
        assertEquals(2008, m.getInt("year"))
        assertEquals("no", m.getString("have"))
        assertTrue(m.getBoolean("poster"))
        val a = MediaCore.result(Kind.MUSIC, album)!!
        assertEquals("Nine Inch Nails", a.getString("by"))
        assertEquals(2008, a.getInt("year"))
        val s = MediaCore.result(Kind.SHOW, JSONObject("""{"id":4,"title":"Pioneer One","year":2010,"tvdbId":170551,"statistics":{"episodeFileCount":6,"episodeCount":6}}"""))!!
        assertEquals("ready", s.getString("have"))
        assertFalse(s.getBoolean("poster"))
    }

    @Test fun leavesOutWhatHasNoNumberOrName() {
        assertNull(MediaCore.result(Kind.MOVIE, JSONObject("""{"title":"Nameless","tmdbId":0}""")))
        assertNull(MediaCore.result(Kind.MUSIC, JSONObject("""{"foreignAlbumId":"0b2f2d5e-1c5a-3b7b-9c5e-1f2a3b4c5d6e","title":""}""")))
    }

    @Test fun takesOnlyNumbersThatLookLikeOne() {
        assertTrue(MediaCore.validRef(Kind.MOVIE, "10378"))
        assertFalse(MediaCore.validRef(Kind.MOVIE, "0"))
        assertFalse(MediaCore.validRef(Kind.SHOW, "1&x=2"))
        assertTrue(MediaCore.validRef(Kind.MUSIC, "0b2f2d5e-1c5a-3b7b-9c5e-1f2a3b4c5d6e"))
        assertFalse(MediaCore.validRef(Kind.MUSIC, "../../system"))
    }

    @Test fun showsThePosterInASmallSizeAndOnlyFromWhereCoversAreKept() {
        assertEquals("https://image.tmdb.org/t/p/w185/abc.jpg", MediaCore.poster(movie))
        assertEquals("https://imagecache.lidarr.audio/v1/caa/x/front-250.jpg", MediaCore.poster(album))
        assertNull(MediaCore.poster(JSONObject("""{"images":[{"coverType":"poster","url":"/MediaCover/1/poster.jpg"}]}""")))
        for (ok in listOf("https://image.tmdb.org/t/p/w185/abc.jpg", "https://artworks.thetvdb.com/banners/x.jpg")) assertTrue(ok, MediaCore.posterAllowed(ok))
        for (bad in listOf("http://image.tmdb.org/x.jpg", "https://image.tmdb.org.evil.example/x.jpg", "https://127.0.0.1/x.jpg", "https://image.tmdb.org@127.0.0.1/x", "https://image.tmdb.org:8443/x", "file:///etc/passwd", "nonsense")) {
            assertFalse(bad, MediaCore.posterAllowed(bad))
        }
    }

    // --- progress ---

    private fun stage(o: String, queue: List<String> = emptyList(), sources: Int? = 2, age: Long = 1000, kind: Kind = Kind.MOVIE) =
        MediaCore.stage(kind, JSONObject(o), queue.map(::JSONObject), sources, age)

    @Test fun followsATitleFromSearchingToReady() {
        assertEquals("searching", stage("""{"hasFile":false,"isAvailable":true}""").getString("stage"))
        assertEquals("waiting", stage("""{"hasFile":false,"isAvailable":true}""", age = MediaCore.SEARCHING_MS + 1).getString("stage"))
        assertEquals("later", stage("""{"hasFile":false,"isAvailable":false}""").getString("stage"))
        assertEquals("source", stage("""{"hasFile":false,"isAvailable":true}""", sources = 0).getString("stage"))
        assertEquals("unknown sites are no reason to send someone to add one", "searching", stage("""{"hasFile":false,"isAvailable":true}""", sources = null).getString("stage"))
        val down = stage("""{"hasFile":false}""", listOf("""{"status":"downloading","trackedDownloadState":"downloading","trackedDownloadStatus":"ok","size":1000,"sizeleft":250}"""))
        assertEquals("downloading", down.getString("stage"))
        assertEquals(75, down.getInt("percent"))
        assertEquals("filing", stage("""{"hasFile":false}""", listOf("""{"status":"completed","trackedDownloadState":"importPending","trackedDownloadStatus":"ok","size":10,"sizeleft":0}""")).getString("stage"))
        assertEquals("ready", stage("""{"hasFile":true}""").getString("stage"))
    }

    @Test fun addsUpTheEpisodesOfAShow() {
        val s = """{"statistics":{"episodeFileCount":3,"episodeCount":10}}"""
        val q = stage(s, listOf("""{"status":"downloading","size":300,"sizeleft":300}""", """{"status":"downloading","size":100,"sizeleft":0}"""), kind = Kind.SHOW)
        assertEquals(25, q.getInt("percent"))
        assertEquals(3, q.getInt("have"))
        assertEquals(10, q.getInt("all"))
        assertEquals("searching", stage(s, kind = Kind.SHOW).getString("stage"))
        assertEquals("ready", stage("""{"statistics":{"episodeFileCount":10,"episodeCount":10}}""", kind = Kind.SHOW).getString("stage"))
        assertEquals("a show whose episodes aren't known yet isn't complete", "searching", stage("""{}""", kind = Kind.SHOW).getString("stage"))
    }

    @Test fun readsTheTimesTheAppsWrite() {
        assertEquals(492L, MediaCore.seconds("00:08:12"))
        assertEquals(93_784L, MediaCore.seconds("1.02:03:04"))
        assertEquals(59L, MediaCore.seconds("00:00:59.1234567"))
        assertEquals(0L, MediaCore.seconds("00:00:00"))
        for (none in listOf(null, "", "null", "soon", "8:12", "-00:08:12")) assertNull("$none", MediaCore.seconds(none))
    }

    @Test fun saysHowFastADownloadIsAndHowLongItTakes() {
        fun item(left: Long, time: String?, status: String = "downloading") = """{"status":"$status","size":100000,"sizeleft":$left${time?.let { ""","timeleft":"$it"""" } ?: ""}}"""
        val one = stage("""{"hasFile":false}""", listOf(item(60_000, "00:01:00")))
        assertEquals(1000L, one.getLong("speed"))
        assertEquals(60L, one.getLong("seconds"))
        // Three episodes: one runs, one runs slowly, one waits its turn, and all of them have to arrive.
        val show = stage("""{"statistics":{"episodeFileCount":0,"episodeCount":3}}""", listOf(item(60_000, "00:01:00"), item(50_000, "00:01:40"), item(100_000, null, "queued")), kind = Kind.SHOW)
        assertEquals(1500L, show.getLong("speed"))
        assertEquals(140L, show.getLong("seconds"))
        val unknown = stage("""{"hasFile":false}""", listOf(item(100_000, null, "queued")))
        for (k in listOf("speed", "seconds", "stalled")) assertFalse(k, unknown.has(k))
        assertTrue(stage("""{"hasFile":false}""", listOf(item(100_000, null, "warning"))).getBoolean("stalled"))
        assertFalse("one that still moves isn't stalled", stage("""{"hasFile":false}""", listOf(item(100_000, null, "warning"), item(60_000, "00:01:00"))).has("stalled"))
        assertFalse("nothing is left to send", stage("""{"hasFile":false}""", listOf(item(0, "00:00:00"))).has("speed"))
    }

    @Test fun saysInTheAppsWordsWhatADownloadNeeds() {
        val s = stage("""{"hasFile":false}""", listOf("""{"status":"completed","trackedDownloadState":"importBlocked","trackedDownloadStatus":"warning","statusMessages":[{"title":"x","messages":["No files found are eligible for import"]}]}"""))
        assertEquals("stuck", s.getString("stage"))
        assertEquals("No files found are eligible for import", s.getString("why"))
        assertEquals("disk full", stage("""{"hasFile":false}""", listOf("""{"status":"failed","errorMessage":"disk full"}""")).getString("why"))
        assertEquals("a warning alone is not a stop", "downloading",
            stage("""{"hasFile":false}""", listOf("""{"status":"warning","trackedDownloadState":"downloading","trackedDownloadStatus":"warning","errorMessage":"stalled","size":10,"sizeleft":5}""")).getString("stage"))
    }

    // --- quality ---

    private fun q(id: Int, name: String, resolution: Int) = """{"quality":{"id":$id,"name":"$name","resolution":$resolution},"items":[],"allowed":false}"""
    private fun group(id: Int, name: String, vararg inside: String) = """{"id":$id,"name":"$name","items":[${inside.joinToString(",")}],"allowed":false}"""

    /** The order and the names of Radarr 6 and Sonarr 5, from worst to best. */
    private val video = JSONObject("""{"name":"","upgradeAllowed":false,"cutoff":0,"items":[${listOf(
        q(0, "Unknown", 0), q(24, "WORKPRINT", 0), q(25, "CAM", 0), q(28, "DVDSCR", 480), q(29, "REGIONAL", 480), q(1, "SDTV", 480), q(2, "DVD", 0),
        group(1000, "WEB 480p", q(8, "WEBDL-480p", 480), q(12, "WEBRip-480p", 480)), q(20, "Bluray-480p", 480), q(4, "HDTV-720p", 720),
        group(1001, "WEB 720p", q(5, "WEBDL-720p", 720), q(14, "WEBRip-720p", 720)), q(6, "Bluray-720p", 720), q(9, "HDTV-1080p", 1080),
        group(1002, "WEB 1080p", q(3, "WEBDL-1080p", 1080), q(15, "WEBRip-1080p", 1080)), q(7, "Bluray-1080p", 1080), q(30, "Remux-1080p", 1080),
        group(1003, "WEB 2160p", q(18, "WEBDL-2160p", 2160), q(17, "WEBRip-2160p", 2160)), q(19, "Bluray-2160p", 2160), q(31, "Remux-2160p", 2160), q(22, "BR-DISK", 1080), q(10, "Raw-HD", 1080),
    ).joinToString(",")}],"formatItems":[{"format":3,"name":"Mine","score":0},{"format":7,"name":"${MediaCore.FORMAT}","score":0}]}""")

    private fun taken(p: JSONObject): List<String> {
        val items = p.getJSONArray("items")
        return (0 until items.length()).map { items.getJSONObject(it) }.filter { it.getBoolean("allowed") }.map { it.optString("name").ifEmpty { it.getJSONObject("quality").getString("name") } }
    }

    @Test fun turnsAChoiceIntoAProfile() {
        val small = MediaCore.profile(Kind.MOVIE, video, Level.SMALL, 7, null)
        assertEquals(listOf("SDTV", "WEB 480p", "Bluray-480p", "HDTV-720p", "WEB 720p", "Bluray-720p"), taken(small))
        assertEquals(1001, small.getInt("cutoff"))
        assertTrue(small.getBoolean("upgradeAllowed"))
        assertFalse(small.has("id"))
        val good = MediaCore.profile(Kind.SHOW, video, Level.GOOD, 7, 12)
        assertEquals(listOf("HDTV-720p", "WEB 720p", "Bluray-720p", "HDTV-1080p", "WEB 1080p", "Bluray-1080p"), taken(good))
        assertEquals("stops at a web release, not at a disc's several times the size", 1002, good.getInt("cutoff"))
        assertEquals(12, good.getInt("id"))
        assertEquals(1003, MediaCore.profile(Kind.MOVIE, video, Level.BEST, 7, null).getInt("cutoff"))
    }

    @Test fun neverTakesCinemaRecordingsOrUntouchedDiscs() {
        for (l in Level.entries) for (name in taken(MediaCore.profile(Kind.MOVIE, video, l, null, null))) {
            assertFalse(name, Regex("CAM|DVDSCR|REGIONAL|Remux|BR-DISK|Raw|WORKPRINT|Unknown").containsMatchIn(name))
        }
    }

    @Test fun prefersWhatPlaysWithoutConvertingAndLeavesOtherFormatsAlone() {
        val f = MediaCore.profile(Kind.MOVIE, video, Level.GOOD, 7, null).getJSONArray("formatItems")
        assertEquals(0, f.getJSONObject(0).getInt("score"))
        assertEquals(100, f.getJSONObject(1).getInt("score"))
        val pattern = Regex(MediaCore.format().getJSONArray("specifications").getJSONObject(0).getJSONArray("fields").getJSONObject(0).getString("value"), RegexOption.IGNORE_CASE)
        for (ok in listOf("Film.2008.720p.WEB-DL.H.264-X", "Film.2008.1080p.BluRay.x264-X", "Film 2008 1080p h264")) assertTrue(ok, pattern.containsMatchIn(ok))
        for (no in listOf("Film.2008.1080p.WEB-DL.H.265-X", "Film.2008.2160p.HEVC", "Film.2008.AV1")) assertFalse(no, pattern.containsMatchIn(no))
    }

    @Test fun picksMusicByItsGroups() {
        val schema = JSONObject("""{"items":[${q(0, "Unknown", 0)},${listOf("Trash Quality Lossy", "Poor Quality Lossy", "Low Quality Lossy", "Mid Quality Lossy", "High Quality Lossy", "Lossless")
            .mapIndexed { i, n -> group(1000 + i, n, q(10 + i, "x$i", 0)) }.joinToString(",")}]}""")
        assertEquals(listOf("Low Quality Lossy", "Mid Quality Lossy", "High Quality Lossy"), taken(MediaCore.profile(Kind.MUSIC, schema, Level.GOOD, null, null)))
        assertEquals(1002, MediaCore.profile(Kind.MUSIC, schema, Level.SMALL, null, null).getInt("cutoff"))
        val best = MediaCore.profile(Kind.MUSIC, schema, Level.BEST, null, null)
        assertTrue("Lossless" in taken(best))
        assertEquals(1005, best.getInt("cutoff"))
    }

    // --- adding ---

    @Test fun ordersAFilmAndAShow() {
        val m = MediaCore.order(Kind.MOVIE, movie, 9, null, "/media/Movies", "latest")
        assertEquals(9, m.getInt("qualityProfileId"))
        assertEquals("/media/Movies", m.getString("rootFolderPath"))
        assertTrue(m.getJSONObject("addOptions").getBoolean("searchForMovie"))
        assertFalse("the search result itself stays as it is", movie.has("addOptions"))
        val s = MediaCore.order(Kind.SHOW, JSONObject("""{"title":"Pioneer One","tvdbId":170551}"""), 9, null, "/media/Shows", "latest").getJSONObject("addOptions")
        assertEquals("lastSeason", s.getString("monitor"))
        assertTrue(s.getBoolean("searchForMissingEpisodes"))
        assertFalse(MediaCore.order(Kind.SHOW, JSONObject(), 9, null, "/media/Shows", "new").getJSONObject("addOptions").getBoolean("searchForMissingEpisodes"))
    }

    /** Lidarr sets an artist's albums itself after adding it; without the id it would switch this very album off again. */
    @Test fun ordersOneAlbumAndNotTheArtistsOthers() {
        val o = MediaCore.order(Kind.MUSIC, album, 9, 2, "/media/Music", "latest")
        val artist = o.getJSONObject("artist")
        assertEquals("none", artist.getJSONObject("addOptions").getString("monitor"))
        assertEquals(album.getString("foreignAlbumId"), artist.getJSONObject("addOptions").getJSONArray("albumsToMonitor").getString(0))
        assertEquals("none", artist.getString("monitorNewItems"))
        assertEquals(2, artist.getInt("metadataProfileId"))
        assertTrue(o.getJSONObject("addOptions").getBoolean("searchForNewAlbum"))
        val known = MediaCore.order(Kind.MUSIC, JSONObject(album.toString()).apply { getJSONObject("artist").put("id", 3).put("qualityProfileId", 1) }, 9, 2, "/media/Music", "latest")
        assertEquals("an artist that is there keeps its settings", 1, known.getJSONObject("artist").getInt("qualityProfileId"))
    }

    // --- talking to the apps ---

    @Test fun readsWhereAnAppAnswers() {
        assertEquals("http://127.0.0.1:7878" to "0123456789abcdef0123456789abcdef",
            MediaCore.address("<Config>\n  <Port>7878</Port>\n  <UrlBase></UrlBase>\n  <ApiKey>0123456789abcdef0123456789abcdef</ApiKey>\n</Config>", 1))
        assertEquals("http://127.0.0.1:7979/films", MediaCore.address("<Port>7979</Port><UrlBase>/films/</UrlBase><ApiKey>0123456789abcdef0123456789abcdef</ApiKey>", 7878)!!.first)
        assertEquals("http://127.0.0.1:7878", MediaCore.address("<Port>x</Port><UrlBase>@evil.example/</UrlBase><ApiKey>0123456789abcdef0123456789abcdef</ApiKey>", 7878)!!.first)
        assertNull(MediaCore.address("<Port>7878</Port><ApiKey></ApiKey>", 7878))
        assertNull("a key can't bring a second header along", MediaCore.address("<ApiKey>0123456789abcdef\nX: 1</ApiKey>", 7878))
    }

    @Test fun passesOnWhatAnAppComplainsAbout() {
        assertEquals("This movie has already been added", MediaCore.complaint("""[{"propertyName":"TmdbId","errorMessage":"This movie has already been added"}]""", 400))
        assertEquals("Search for 'x' failed.", MediaCore.complaint("""{"message":"Search for 'x' failed.\n at line 3"}""", 503))
        assertEquals("answered 500", MediaCore.complaint("<html>", 500))
    }

    @Test fun knowsWhetherRadarrTookTheFreeFilm() {
        assertNull(MediaCore.refused(JSONArray("""[{"approved":true,"rejections":[]}]""")))
        assertEquals("Quality is not wanted", MediaCore.refused(JSONArray("""[{"approved":false,"rejections":["Quality is not wanted"]}]""")))
        assertEquals("no answer", MediaCore.refused(JSONArray()))
        val r = MediaCore.demoRelease(8800, "2026-12-29T00:00:00Z")
        assertEquals("http://127.0.0.1:8800/demo/big-buck-bunny.torrent", r.getString("downloadUrl"))
    }

    /** The torrent of the free film names no tracker and no other machines, only our release page and the Internet Archive. */
    @Test fun theFreeFilmComesFromTwoPlacesWeKnow() {
        val t = java.io.File("src/main/assets/${MediaCore.DEMO_FILE}").readBytes().toString(Charsets.ISO_8859_1)
        assertEquals(listOf("https://github.com/guffisk7/super-homedroid/releases/download/", "https://archive.org/download/BigBuckBunny_124/"),
            Regex("https?://").findAll(t).map { m -> listOf("https://github.com/guffisk7/super-homedroid/releases/download/", "https://archive.org/download/BigBuckBunny_124/").firstOrNull { t.startsWith(it, m.range.first) } }.toList())
        assertFalse("announce" in t)
        assertFalse("nodes" in t)
        assertTrue("7:privatei1e" in t)
    }
}
