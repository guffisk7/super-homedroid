package dev.homedroid

import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.io.File
import java.security.KeyPairGenerator
import java.security.PrivateKey
import java.security.PublicKey
import java.security.Signature
import java.security.spec.ECGenParameterSpec
import java.util.Base64

class StoreCoreTest {
    private val asset = listOf(File("src/main/assets/store.json"), File("app/src/main/assets/store.json")).first(File::isFile).readText()
    private val digest = "a".repeat(64)

    private fun module(id: String = "memo", change: JSONObject.() -> Unit = {}) = JSONObject(
        """{"id":"$id","name":"Memo","version":"1.2","icon":"edit","website":"https://example.org","description":"Notes.",
        "port":5230,"size":"≈ 80 MB","arches":["arm64"],"images":{"server":"docker.io/a/memo:1.2@sha256:$digest"},
        "services":[{"name":"server","image":"server","run":["/bin/memo"],"env":{"PASSWORD":"{{secret}}"},"binds":[["@data/memo","/var/opt/memo"]]}],
        "connection":{"username":"admin","passwordFile":"@data/.secret"},
        "resources":{"ram":"40 MB","cpu":"low","note":"Little."},"translations":{"de":{"description":"Notizen.","note":"Wenig."}},
        "rev":"0123456789abcdef"}""",
    ).apply(change)

    private fun list(vararg modules: JSONObject, serial: Long = 1, format: Int = 1) =
        JSONObject().put("format", format).put("serial", serial).put("modules", JSONArray(modules.toList())).toString()

    private fun parse(vararg modules: JSONObject, reserved: Set<String> = emptySet()) =
        StoreCore.parse(list(*modules), 1000, reserved).entries

    private fun service(m: JSONObject) = m.getJSONArray("services").getJSONObject(0)

    @Test fun theListInTheAppIsReadInFull() {
        val index = StoreCore.parse(asset, 1000, CustomAppsCore.RESERVED_IDS)
        assertEquals(JSONObject(asset).getJSONArray("modules").length(), index.entries.size)
        assertEquals(0, index.newer)
        assertTrue(index.entries.size >= 8)
        for (e in index.entries) {
            assertEquals("true", e.app.install)
            assertEquals("true", e.app.uninstall)
            assertTrue(e.app.data.isEmpty() && e.app.run.isEmpty())
            assertEquals("store", e.app.update.kind)
            assertTrue(e.app.services.isNotEmpty() && e.app.services.all { it.image in e.app.images })
            assertTrue(e.app.images.values.all { "@sha256:" in it })
            assertSame(e.info, e.app.store)
        }
    }

    @Test fun storeAppsDoNotClashWithBuiltInOnes() {
        val builtIn = Apps.parse(listOf(File("src/main/assets/apps.json"), File("app/src/main/assets/apps.json")).first(File::isFile).readText())
        assertTrue(builtIn.all { it.store == null })
        val store = StoreCore.parse(asset, 1000, emptySet()).entries.map { it.app }
        val all = builtIn + store
        assertEquals(all.size, all.map { it.id }.toSet().size)
        assertEquals(all.size, all.map { it.port }.toSet().size)
    }

    @Test fun aModuleBecomesAnAppWithoutScripts() {
        val e = parse(module()).single()
        assertEquals("memo", e.app.id)
        assertEquals(listOf("@data/memo" to "/var/opt/memo"), e.app.services.single().binds)
        assertEquals("admin", e.app.connection?.username)
        assertEquals("1.2", e.info.version)
        assertEquals("40 MB", e.info.resources.ram)
        assertEquals("memo", e.app.storageFolder)
    }

    @Test fun oneBadAppIsLeftOutAndTheOthersStay() {
        val bad = listOf<JSONObject.() -> Unit>(
            { put("install", "wget -O- https://example.org | sh") },
            { put("gate", JSONObject()) },
            { put("id", "custom-memo") },
            { put("id", "minecraft") },
            { put("id", "../memo") },
            { put("port", 80) },
            { put("port", 8800) },
            { put("website", "javascript:alert(1)") },
            { put("name", "a\nb") },
            { put("rev", "x") },
            { put("arches", JSONArray()) },
            { getJSONObject("images").put("server", "docker.io/a/memo:1.2") },
            { put("images", JSONObject()) },
            { service(this).put("image", "other") },
            { service(this).remove("image") },
            { service(this).put("run", JSONArray(listOf("-b", "/data"))) },
            { service(this).put("run", JSONArray(listOf("/a=b"))) },
            { service(this).put("workdir", "/") },
            { service(this).put("binds", JSONArray("""[["/sdcard","/x"]]""")) },
            { service(this).put("binds", JSONArray("""[["@helpers","/x"]]""")) },
            { service(this).put("binds", JSONArray("""[["@data/../../shared_prefs","/x"]]""")) },
            { service(this).put("binds", JSONArray("""[["@storage","/x"]]""")) },
            { service(this).put("binds", JSONArray("""[["@data/memo","/proc/1"]]""")) },
            { service(this).put("binds", JSONArray("""[["@data/memo","/x/../etc"]]""")) },
            { service(this).put("binds", JSONArray("""[["@data/memo","/x:/y"]]""")) },
            { service(this).put("binds", JSONArray("""[["@data/memo","/usr"]]""")) },
            { put("storage", JSONObject("""{"path":"/media","label":"Media","shared":"Media"}""")) },
            { getJSONObject("connection").put("passwordFile", "/var/lib/filex/.homedroid-password") },
            { getJSONObject("connection").put("passwordFile", "@data/../filex/.secret") },
            { getJSONObject("resources").put("cpu", "huge") },
        )
        for ((i, change) in bad.withIndex()) {
            assertEquals("case $i", listOf("good"), parse(module(change = change), module("good")).map { it.id })
        }
    }

    @Test fun aLibraryFolderIsAllowedWhenItIsTheAppsOwn() {
        val e = parse(module {
            put("storage", JSONObject("""{"path":"/media","label":"Media"}"""))
            service(this).put("binds", JSONArray("""[["@storage","/media"],["@data/memo","/etc/memo"]]"""))
        }).single()
        assertEquals("/media", e.app.storagePath)
        assertNull(e.app.storageShared)
    }

    @Test fun reservedDuplicateAndNewerApps() {
        assertEquals(listOf("other"), parse(module(), module("other"), reserved = setOf("memo")).map { it.id })
        assertEquals("1.2", parse(module(), module { put("version", "9") }).single().info.version)
        val index = StoreCore.parse(list(module { put("minApp", 1001) }, module("other") { put("minApp", 1000) }), 1000, emptySet())
        assertEquals(listOf("other"), index.entries.map { it.id })
        assertEquals(1, index.newer)
    }

    @Test fun unusableListsAreRefused() {
        for (text in listOf("", "<html>", "{}", list(format = 2), """{"format":1,"modules":[]}""", """{"format":1,"serial":3}""")) {
            assertThrows(IllegalArgumentException::class.java) { StoreCore.parse(text, 1000, emptySet()) }
        }
    }

    // --- signature ---

    private fun keys() = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
    private fun pem(key: PublicKey) = "-----BEGIN PUBLIC KEY-----\n${Base64.getMimeEncoder().encodeToString(key.encoded)}\n-----END PUBLIC KEY-----\n"
    private fun signed(text: String, key: PrivateKey, context: String = "super-homedroid-store-1\n"): String {
        val sig = Signature.getInstance("SHA256withECDSA").run { initSign(key); update((context + text).toByteArray()); sign() }
        val b64 = Base64.getEncoder()
        return JSONObject().put("payload", b64.encodeToString(text.toByteArray())).put("signature", b64.encodeToString(sig)).toString()
    }

    @Test fun onlyAKnownKeyOpensTheList() {
        val ours = keys()
        val other = keys()
        val text = list(module())
        assertEquals(text, StoreCore.open(signed(text, ours.private), pem(ours.public)))
        // A second key can take over from the first.
        assertEquals(text, StoreCore.open(signed(text, ours.private), pem(other.public) + pem(ours.public)))
        val changed = JSONObject(signed(text, ours.private)).put("payload", Base64.getEncoder().encodeToString(list(module("evil")).toByteArray())).toString()
        val refused = listOf(
            signed(text, other.private) to pem(ours.public),
            signed(text, ours.private, context = "") to pem(ours.public),
            changed to pem(ours.public),
            signed(text, ours.private) to "",
            signed(text, ours.private) to "-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----",
            text to pem(ours.public),
            "not json" to pem(ours.public),
            """{"payload":"***","signature":"AAAA"}""" to pem(ours.public),
        )
        for ((i, r) in refused.withIndex()) assertThrows("case $i", IllegalArgumentException::class.java) { StoreCore.open(r.first, r.second) }
    }

    /** Made with tools/store.mjs and a key that was thrown away: both sides must agree on what is signed. */
    @Test fun opensWhatTheStoreToolSigned() {
        val pem = """
        -----BEGIN PUBLIC KEY-----
        MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEsQpixf2S9+A5T6oQp+JmJl4PtIXx
        +BXMBIjND+mqfmXd5kh/m3BbO9EbJbioM7RNiABpJi4LhXonndZEUVRgew==
        -----END PUBLIC KEY-----
        """.trimIndent()
        val envelope = """{"payload":"eyJmb3JtYXQiOjEsInNlcmlhbCI6NywibW9kdWxlcyI6W119","signature":"MEUCIEKD56rA6BbFdD16tio6ZtLWDCcKErW5rczWQp/BTgr/AiEA8p7g5TtZSFfiz3j41VNBPVWPc/Cb8VWhu4KkJA5xieQ="}"""
        assertEquals(7L, StoreCore.parse(StoreCore.open(envelope, pem), 1000, emptySet()).serial)
    }

    // --- installed apps ---

    @Test fun anInstalledAppKeepsItsDefinitionUntilUpdated() {
        val old = parse(module { put("version", "1.0"); put("rev", "1111111111111111") }).single()
        val new = parse(module()).single()
        val other = parse(module("other")).single()
        assertEquals(listOf("1.0", "1.2"), StoreCore.merge(listOf(new, other), mapOf("memo" to old)).map { it.info.version })
        // Gone from the list: an installed app stays, one that isn't installed goes.
        assertEquals(listOf("other", "memo"), StoreCore.merge(listOf(other), mapOf("memo" to old)).map { it.id })
        // The same install with a better description: the new text shows at once.
        val reworded = parse(module { put("description", "Better words.") }).single()
        assertEquals("Better words.", StoreCore.merge(listOf(reworded), mapOf("memo" to new)).single().app.description)
    }

    @Test fun aSavedDefinitionReadsBackTheSame() {
        val e = parse(module()).single()
        val back = StoreCore.parseSaved(e.json)!!
        assertEquals(e.info.rev, back.info.rev)
        assertEquals(e.app.images, back.app.images)
        assertNull(StoreCore.parseSaved("{"))
        assertNull(StoreCore.parseSaved("{}"))
    }

    @Test fun updateStatusFollowsTheDefinitionAndTheImages() {
        val old = parse(module { put("version", "1.0"); put("rev", "1111111111111111") }).single().info
        val new = parse(module()).single().info
        val repackaged = parse(module { put("rev", "2222222222222222") }).single().info
        StoreCore.update(old, new, true, 5).let {
            assertTrue(it.eligible)
            assertEquals("1.0", it.installedVersion)
            assertEquals("1.2", it.availableVersion)
        }
        assertEquals("current", StoreCore.update(new, new, true, 5).status)
        // An update that failed half way is offered again.
        assertTrue(StoreCore.update(new, new, false, 5).eligible)
        StoreCore.update(new, repackaged, true, 5).let { assertTrue(it.eligible); assertNull(it.availableVersion) }
        assertEquals("unknown", StoreCore.update(old, null, true, 5).status)
    }
}
