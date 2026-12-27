package dev.homedroid

import org.junit.After
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.InetAddress
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.security.KeyPairGenerator
import java.security.KeyStore
import java.security.MessageDigest
import java.security.spec.ECGenParameterSpec
import java.util.Random
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLSocket
import javax.net.ssl.TrustManagerFactory

/** The phone's certificates, HTTPS beside HTTP on one port, and the doors in front of apps, over real sockets. */
class HttpsTest {
    @get:Rule val tmp = TemporaryFolder()
    private val loopback: InetAddress = InetAddress.getByName("127.0.0.1")
    private var addresses = listOf("192.168.1.23")
    private var now = System.currentTimeMillis()
    private fun identity(dir: File = File(tmp.root, "https")) = HttpsIdentity(dir, "moto g82 5G", { addresses }, { now })
    private val closers = ArrayList<() -> Unit>()
    @After fun close() = closers.forEach { runCatching(it) }

    /** A client that trusts [id]'s authority and nothing else. */
    private fun client(id: HttpsIdentity): SSLContext {
        val store = KeyStore.getInstance(KeyStore.getDefaultType()).apply { load(null); setCertificateEntry("phone", id.authority) }
        val trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm()).apply { init(store) }
        return SSLContext.getInstance("TLS").apply { init(null, trust.trustManagers, null) }
    }

    private fun connect(id: HttpsIdentity, port: Int, protocol: String? = null): SSLSocket =
        (client(id).socketFactory.createSocket(Socket(loopback, port), "127.0.0.1", port, true) as SSLSocket).apply {
            soTimeout = 10_000
            if (protocol != null) enabledProtocols = arrayOf(protocol)
            sslParameters = sslParameters.apply { endpointIdentificationAlgorithm = "HTTPS" } // the name must match, as in a browser
            startHandshake()
        }

    private fun ask(s: Socket, request: String, body: ByteArray = ByteArray(0)): Pair<String, ByteArray> = s.use {
        it.getOutputStream().run { write(request.toByteArray()); write(body); flush() }
        val all = it.getInputStream().readBytes()
        val end = String(all, Charsets.ISO_8859_1).indexOf("\r\n\r\n")
        String(all, 0, end, Charsets.ISO_8859_1) to all.copyOfRange(end + 4, all.size)
    }

    @Test fun theCertificateStaysAndFollowsThePhonesAddresses() {
        val first = identity()
        assertTrue(first.name, Regex("Super Homedroid \\(moto g82 5G\\) [0-9a-f]{4}").matches(first.name))
        assertTrue(CertsCore.addresses(first.certificate).containsAll(listOf("192.168.1.23", "127.0.0.1")))
        val again = identity()
        assertEquals("the authority is kept: people have installed it", first.fingerprint, again.fingerprint)
        assertEquals("so is the certificate, which browsers remember", first.certificate, again.certificate)
        assertFalse(again.refresh())
        addresses = listOf("10.0.0.7")
        assertTrue(again.refresh())
        assertTrue("old addresses stay, so going back changes nothing", CertsCore.addresses(again.certificate).containsAll(listOf("10.0.0.7", "192.168.1.23")))
        assertEquals("the key stays", first.certificate.publicKey, again.certificate.publicKey)
        addresses = listOf("192.168.1.23")
        assertFalse(again.refresh())
        now += 380 * 86_400_000L
        assertTrue("replaced before it ends", again.refresh())
        again.certificate.checkValidity(java.util.Date(now))
        now = 0L // a phone that lost its clock
        again.refresh()
        assertTrue(again.certificate.notAfter.time > 1_760_000_000_000L)
    }

    @Test fun aPublicAddressIsLeftOutInsteadOfSpoilingTheCertificate() {
        addresses = listOf("192.168.1.23", "203.0.113.7", "100.101.102.103", "2001:db8::1")
        val id = identity()
        assertEquals(setOf("127.0.0.1", "0:0:0:0:0:0:0:1", "192.168.1.23", "100.101.102.103"), CertsCore.addresses(id.certificate).toSet())
        assertFalse("and is no reason to make new ones over and over", id.refresh())
        for (a in listOf("10.1.2.3", "172.31.0.1", "192.168.0.1", "100.64.0.1", "169.254.3.3", "fd00::1", "fe80::1", "::1")) assertTrue(a, CertsCore.permitted(a))
        for (a in listOf("8.8.8.8", "172.32.0.1", "100.128.0.1", "192.169.0.1", "2001:db8::1", "example.com", "")) assertFalse(a, CertsCore.permitted(a))
    }

    @Test fun damagedFilesAreMadeAgain() {
        val dir = File(tmp.root, "https")
        val first = identity(dir)
        File(dir, "authority.der").writeBytes(byteArrayOf(1, 2, 3))
        val second = identity(dir)
        assertNotEquals(first.fingerprint, second.fingerprint)
        second.certificate.verify(second.authority.publicKey)
        connectsWith(second)
    }

    private fun connectsWith(id: HttpsIdentity) {
        val http = Http(0, bindAddress = loopback, https = id.context) { Response.ok() }
        http.start(); closers += http::stop
        assertTrue(ask(connect(id, http.localPort), "GET / HTTP/1.1\r\nHost: x\r\n\r\n").first.startsWith("HTTP/1.1 200"))
    }

    private fun openssl(vararg args: String): Pair<Int, String> {
        val p = ProcessBuilder("openssl", *args).directory(tmp.root).redirectErrorStream(true).start()
        val out = p.inputStream.bufferedReader().readText()
        return p.waitFor() to out
    }

    private fun pem(name: String, der: ByteArray) = File(tmp.root, name)
        .writeText("-----BEGIN CERTIFICATE-----\n" + java.util.Base64.getMimeEncoder(64, "\n".toByteArray()).encodeToString(der) + "\n-----END CERTIFICATE-----\n")

    /** What makes installing the authority safe: whoever gets its key still can't imitate a site on the internet. */
    @Test fun theAuthorityCannotVouchForTheInternet() {
        assumeTrue(runCatching { openssl("version").first == 0 }.getOrDefault(false))
        fun pair() = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
        val ca = pair(); val server = pair()
        val authority = CertsCore.authority("Test", ca.public, ca.private)
        pem("ca.pem", authority)
        val good = CertsCore.leaf("Test", ca.public, ca.private, server.public, listOf("192.168.1.2"), now)
        pem("good.pem", good)
        assertEquals("good.pem: OK", openssl("verify", "-x509_strict", "-CAfile", "ca.pem", "-verify_ip", "192.168.1.2", "good.pem").second.trim())
        // The same certificate with another name or address in it, signed by the same key.
        fun forge(from: ByteArray, to: ByteArray): ByteArray {
            val tbs = ClusterIdentity.parse(good).tbsCertificate
            val at = (0..tbs.size - from.size).first { i -> from.indices.all { tbs[i + it] == from[it] } }
            to.copyInto(tbs, at)
            val signature = java.security.Signature.getInstance("SHA256withECDSA").run { initSign(ca.private); update(tbs); sign() }
            return Der.seq(tbs, Der.seq(Der.oid(1, 2, 840, 10045, 4, 3, 2)), Der.tlv(0x03, byteArrayOf(0) + signature))
        }
        pem("ip.pem", forge(byteArrayOf(0x87.toByte(), 4, 192.toByte(), 168.toByte(), 1, 2), byteArrayOf(0x87.toByte(), 4, 8, 8, 8, 8)))
        pem("name.pem", forge("super-homedroid.lan".toByteArray(), "accounts.google.com".toByteArray()))
        for (f in listOf("ip.pem", "name.pem")) {
            val (status, out) = openssl("verify", "-CAfile", "ca.pem", f)
            assertTrue("$f: $out", status != 0 && out.contains("permitted subtree violation"))
        }
    }

    @Test fun onePortSpeaksHttpAndHttps() {
        val id = identity()
        val http = Http(0, bindAddress = loopback, https = id.context) { r ->
            val sum = MessageDigest.getInstance("SHA-256").run { val o = ByteArrayOutputStream(); r.bodyTo(o); digest(o.toByteArray()) }
            if (r.path == "/big") Response(200, ByteArray(0), stream = { it.write(BIG) }, length = BIG.size.toLong())
            else Response.json(org.json.JSONObject().put("tls", r.tls).put("sum", sum.joinToString("") { "%02x".format(it) }))
        }
        http.start(); closers += http::stop
        val upload = "POST /x HTTP/1.1\r\nHost: x\r\nContent-Length: ${BIG.size}\r\n\r\n"
        for (protocol in listOf("TLSv1.2", "TLSv1.3")) {
            val o = org.json.JSONObject(String(ask(connect(id, http.localPort, protocol), upload, BIG).second))
            assertTrue(o.getBoolean("tls")); assertEquals(sha256(BIG), o.getString("sum"))
            assertArrayEquals(BIG, ask(connect(id, http.localPort, protocol), "GET /big HTTP/1.1\r\nHost: x\r\n\r\n").second)
        }
        val plain = org.json.JSONObject(String(ask(Socket(loopback, http.localPort), upload, BIG).second))
        assertFalse(plain.getBoolean("tls")); assertEquals(sha256(BIG), plain.getString("sum"))
        val pool = Executors.newFixedThreadPool(12)
        pool.invokeAll(List(24) { Callable { ask(connect(id, http.localPort), "GET /big HTTP/1.1\r\nHost: x\r\n\r\n").second } })
            .forEach { assertArrayEquals(BIG, it.get()) }
        pool.shutdown()
        // Noise that starts like TLS, or nothing at all, costs only its own connection.
        Socket(loopback, http.localPort).use { it.getOutputStream().write(byteArrayOf(0x16, 3, 1, 0, 5, 1, 2, 3, 4, 5)); it.getOutputStream().flush(); it.soTimeout = 9000; runCatching { it.getInputStream().readBytes() } }
        Socket(loopback, http.localPort).close()
        assertTrue(ask(connect(id, http.localPort), "GET / HTTP/1.1\r\nHost: x\r\n\r\n").first.startsWith("HTTP/1.1 200"))
    }

    /** An app: answers every request on a connection with what it got, or echoes a WebSocket. */
    private fun app(): ServerSocket {
        val server = ServerSocket(0, 50, loopback)
        closers += server::close
        Thread {
            while (!server.isClosed) {
                val s = try { server.accept() } catch (_: Exception) { break }
                Thread {
                    runCatching {
                        s.use {
                            val input = s.getInputStream().buffered()
                            while (true) {
                                val head = DoorCore.readHead(input) ?: break
                                val body = ByteArrayOutputStream().also { DoorCore.copyBody(head, input, it) }.toByteArray()
                                val out = s.getOutputStream()
                                if (DoorCore.header(head, "upgrade") != null) {
                                    out.write("HTTP/1.1 101 Switching Protocols\r\n\r\n".toByteArray()); out.flush()
                                    while (true) { val b = input.read(); if (b < 0) break; out.write(b + 1); out.flush() }
                                    break
                                }
                                val answer = (head.joinToString("\n") + "\nbody=" + sha256(body)).toByteArray()
                                out.write("HTTP/1.1 200 OK\r\nContent-Length: ${answer.size}\r\n\r\n".toByteArray() + answer); out.flush()
                            }
                        }
                    }
                }.apply { isDaemon = true }.start()
            }
        }.apply { isDaemon = true }.start()
        return server
    }

    private fun door(id: HttpsIdentity, port: Int, aware: Boolean = false) =
        SecureDoor("Notes", 0, id.context, DoorCore.Rules(aware, SessionCookie.HIDDEN)) { InetSocketAddress(it.localAddress, port) }.apply { start(); closers += ::stop }

    private fun readAnswer(s: Socket): String {
        val input = s.getInputStream()
        val head = DoorCore.readHead(input)!!
        val n = DoorCore.header(head, "content-length")!!.toInt()
        return String(ByteArray(n) { input.read().toByte() })
    }

    @Test fun aDoorServesAPlainAppOverHttpsOnOneOpenConnection() {
        val id = identity(); val door = door(id, app().localPort)
        connect(id, door.localPort).use { s ->
            val out = s.getOutputStream()
            out.write(("POST /login HTTP/1.1\r\nHost: 192.168.1.23:28096\r\nOrigin: https://192.168.1.23:28096\r\nReferer: https://192.168.1.23:28096/a?b=https://c\r\n" +
                "Cookie: homedroid_session=s; theirs=1; homedroid_session_https=t\r\nX-Forwarded-For: 1.2.3.4\r\nContent-Length: ${BIG.size}\r\n\r\n").toByteArray())
            out.write(BIG); out.flush()
            val first = readAnswer(s)
            assertTrue(first, first.contains("Origin: http://192.168.1.23:28096\n") && first.contains("Referer: http://192.168.1.23:28096/a?b=https://c\n"))
            assertTrue(first, first.contains("Cookie: theirs=1\n") && !first.contains("homedroid") && !first.contains("1.2.3.4") && !first.contains("X-Forwarded"))
            assertTrue(first.endsWith("body=" + sha256(BIG)))
            out.write("POST /git HTTP/1.1\r\nHost: h\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n1;x=y\r\n!\r\n0\r\n\r\nGET /next HTTP/1.1\r\nHost: h\r\n\r\n".toByteArray()); out.flush()
            assertTrue(readAnswer(s).startsWith("POST /git"))
            assertTrue("and the request sent right behind it", readAnswer(s).startsWith("GET /next"))
        }
    }

    /** Over the machine's own network address, since loopback has no limit. */
    @Test(timeout = 30_000) fun oneDeviceCantTakeEveryPlaceOfADoor() {
        val lan = java.net.NetworkInterface.getNetworkInterfaces().asSequence().filter { it.isUp && !it.isLoopback }
            .flatMap { it.inetAddresses.asSequence() }.firstOrNull { it is java.net.Inet4Address }
        assumeTrue("needs a network address", lan != null)
        val id = identity(); val door = door(id, app().localPort)
        val slow = ArrayList<Socket>()
        try {
            repeat(140) { slow += Socket(lan, door.localPort) } // more than the door has places
            connect(id, door.localPort).use { s ->
                s.getOutputStream().write("GET /still-here HTTP/1.1\r\nHost: h\r\n\r\n".toByteArray()); s.getOutputStream().flush()
                assertTrue(readAnswer(s).startsWith("GET /still-here"))
            }
        } finally { slow.forEach { it.close() } }
    }

    @Test(timeout = 20_000) fun aHandshakeThatDripsInRunsOutOfTime() {
        ServerSocket(0, 5, loopback).use { server ->
            val client = Socket(loopback, server.localPort)
            val raw = server.accept().apply { soTimeout = 5_000 }
            // The start of a large TLS record, and then one byte at a time.
            val drip = Thread {
                try {
                    val out = client.getOutputStream()
                    out.write(byteArrayOf(0x16, 3, 1, 0x40, 0)); out.flush()
                    while (true) { out.write(1); out.flush(); Thread.sleep(50) }
                } catch (_: Exception) {}
            }.apply { isDaemon = true; start() }
            val began = System.nanoTime()
            try { TlsSocket(raw, raw.getInputStream(), identity().context).handshake(1_000); fail("it finished") } catch (_: java.io.IOException) {}
            assertTrue("gave up in time", System.nanoTime() - began < 5_000_000_000L)
            client.close(); raw.close(); drip.join(2_000)
        }
    }

    @Test fun anAppThatKnowsAboutHttpsIsToldTheTruth() {
        val id = identity(); val door = door(id, app().localPort, aware = true)
        val text = connect(id, door.localPort).use { s ->
            s.getOutputStream().write("GET / HTTP/1.1\r\nHost: h:1\r\nOrigin: https://h:1\r\nX-Real-IP: 9.9.9.9\r\n\r\n".toByteArray()); s.getOutputStream().flush(); readAnswer(s)
        }
        assertTrue(text, text.contains("Origin: https://h:1\n") && text.contains("X-Forwarded-Proto: https\n") && text.contains("X-Real-IP: 127.0.0.1\n") && !text.contains("9.9.9.9"))
    }

    @Test fun aDoorPassesWebSocketsAndSendsPlainHttpToTheSecureAddress() {
        val id = identity(); val door = door(id, app().localPort)
        connect(id, door.localPort).use { s ->
            s.getOutputStream().write("GET /ws HTTP/1.1\r\nHost: h\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n".toByteArray()); s.getOutputStream().flush()
            assertEquals("HTTP/1.1 101 Switching Protocols", DoorCore.readHead(s.getInputStream())!![0])
            for (b in listOf(1, 41, 99)) { s.getOutputStream().write(b); s.getOutputStream().flush(); assertEquals(b + 1, s.getInputStream().read()) }
        }
        val plain = ask(Socket(loopback, door.localPort), "GET /a?b=c HTTP/1.1\r\nHost: 192.168.1.23:28096\r\n\r\n").first
        assertTrue(plain, plain.startsWith("HTTP/1.1 302") && plain.contains("Location: https://192.168.1.23:28096/a?b=c"))
        assertTrue(ask(Socket(loopback, door.localPort), "POST /a HTTP/1.1\r\nHost: h\r\nContent-Length: 0\r\n\r\n").first.startsWith("HTTP/1.1 400"))
    }

    @Test fun aDoorToAnAppThatIsOffSaysSo() {
        val id = identity()
        val closed = ServerSocket(0, 1, loopback).use { it.localPort }
        val (head, body) = ask(connect(id, door(id, closed).localPort), "GET / HTTP/1.1\r\nHost: h\r\n\r\n")
        assertTrue(head.startsWith("HTTP/1.1 502")); assertTrue(String(body).contains("Notes isn't running"))
    }

    @Test fun doorPortsAndRedirects() {
        assertEquals(28096, DoorCore.port(8096)); assertEquals(null, DoorCore.port(50_000)); assertEquals(null, DoorCore.port(0))
        assertEquals("https://[fd00::1]:8800/x", DoorCore.redirect("GET", "/x", "[fd00::1]:8800"))
        for (bad in listOf(Triple("POST", "/", "h"), Triple("GET", "//evil\r\nX: y", "h"), Triple("GET", "/", "a b"), Triple("GET", "/", "h/x@evil"), Triple("GET", "http://x/", "h"), Triple("GET", "/", null)))
            assertEquals(bad.toString(), null, DoorCore.redirect(bad.first, bad.second, bad.third))
    }

    @Test fun unclearRequestsAreRefusedInsteadOfGuessed() {
        fun body(head: String, rest: String) = DoorCore.copyBody(head.split("\n"), ByteArrayInputStream(rest.toByteArray()), ByteArrayOutputStream())
        for ((head, rest) in listOf(
            "POST / HTTP/1.1\nContent-Length: 3\nTransfer-Encoding: chunked" to "0\r\n\r\n", "POST / HTTP/1.1\nTransfer-Encoding: gzip, chunked" to "0\r\n\r\n",
            "POST / HTTP/1.1\nContent-Length: -1" to "", "POST / HTTP/1.1\nContent-Length: 5" to "abc", "POST / HTTP/1.1\nTransfer-Encoding: chunked" to "zz\r\n",
            "POST / HTTP/1.1\nTransfer-Encoding: chunked" to "3\r\nabcdef\r\n0\r\n\r\n")) {
            try { body(head, rest); fail("$head was accepted") } catch (_: DoorCore.BadRequest) {}
        }
    }

    @Test fun aGateAlsoSpeaksHttpsAsksForTheCodeAndInsistsWhenTold() {
        val id = identity()
        var insist = false
        val gate = AppGate("Sync", 0, 1, cookieName = SessionCookie.NAME, session = { r -> "good" in SessionCookie.tokens(r) },
            login = { r, pw, code -> if (pw == "right" && code == "123456") Result.success(SessionCookie.set(r, "good")) else Result.failure(Exception("That code is wrong or was already used")) },
            bindAddress = loopback, https = id.context, insist = { insist && !it.tls }, needsCode = { true })
        gate.start(); closers += gate::stop
        fun login(form: String) = ask(connect(id, gate.localPort), "POST ${GateCore.LOGIN} HTTP/1.1\r\nHost: h\r\nContent-Length: ${form.length}\r\n\r\n$form")
        val page = ask(connect(id, gate.localPort), "GET ${GateCore.LOGIN} HTTP/1.1\r\nHost: h\r\nAccept-Language: de\r\n\r\n").second
        assertTrue(String(page).contains("name=\"code\"") && String(page).contains("Code aus deiner Authenticator-App"))
        assertTrue(login("password=right&code=1").first.startsWith("HTTP/1.1 401"))
        val ok = login("password=right&code=123456").first
        assertTrue(ok, ok.startsWith("HTTP/1.1 303") && ok.contains("Set-Cookie: homedroid_session_https=good;") && ok.contains("; Secure"))
        insist = true
        val moved = ask(Socket(loopback, gate.localPort), "GET /x HTTP/1.1\r\nHost: h:8384\r\n\r\n").first
        assertTrue(moved, moved.contains("Location: https://h:8384/x"))
    }

    @Test fun sessionsAreKeptApartByScheme() {
        fun request(tls: Boolean, cookie: String) = Request("GET", "/", emptyMap(), mapOf("cookie" to cookie), ByteArrayInputStream(ByteArray(0)), 0, "192.168.1.5", tls = tls)
        val both = "homedroid_session=plain; homedroid_session_https=safe"
        assertEquals(listOf("safe", "plain"), SessionCookie.tokens(request(true, both)))
        assertEquals("a Secure cookie never counts over plain HTTP", listOf("plain"), SessionCookie.tokens(request(false, both)))
        assertTrue(SessionCookie.set(request(true, ""), "t").startsWith("homedroid_session_https=t;"))
        assertFalse(SessionCookie.set(request(false, ""), "t").contains("Secure"))
        assertTrue(SessionCookie.clear(request(true, "")).contains("Max-Age=0"))
    }

    private companion object { val BIG = ByteArray(700_001).also { Random(7).nextBytes(it) } }

    @Test fun `a door refuses headers that programs read differently`() {
        fun head(vararg lines: String) = DoorCore.readHead(("GET / HTTP/1.1\r\nHost: phone:28096\r\n" + lines.joinToString("") { "$it\r\n" } + "\r\n").byteInputStream())
        for (bad in listOf(listOf("X-Forwarded-For : 1.2.3.4"), listOf("X-A: b", " folded"), listOf("no colon"), listOf(": empty"),
            listOf("Content-Length: 1", "content-length: 2"), listOf("Host: other"), listOf("Transfer-Encoding: chunked", "Transfer-Encoding: chunked"))) {
            org.junit.Assert.assertThrows(bad.toString(), DoorCore.BadRequest::class.java) { head(*bad.toTypedArray()) }
        }
        org.junit.Assert.assertEquals(4, head("Accept: a", "Accept: b")!!.size)
    }
}
