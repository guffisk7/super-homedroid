package dev.homedroid

import java.io.BufferedInputStream
import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.net.InetSocketAddress
import java.net.ServerSocket
import java.net.Socket
import java.net.SocketTimeoutException
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.SynchronousQueue
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicLong
import javax.net.ssl.SSLContext

/**
 * What a [SecureDoor] changes on the way to the app, one request after another on the same
 * connection. Free of Android and sockets, for tests.
 *
 * The app itself speaks plain HTTP and, unless it is [Rules.aware], believes the browser does too:
 * many compare the page's address with their own and would refuse "https" ("CSRF check failed").
 */
object DoorCore {
    /** A door's port is the app's plus this: 8096 is served securely on 28096. */
    const val OFFSET = 20_000
    private const val MAX_HEAD = 64 * 1024

    fun port(app: Int): Int? = (app + OFFSET).takeIf { app in 1..65535 && it <= 65535 }

    class Rules(
        /** The app is told that the browser uses HTTPS and who it is, instead of being left out of it. */
        val aware: Boolean = false,
        /** Cookies that belong to the dashboard: no app gets to see them. */
        val hidden: Set<String> = emptySet(),
    )

    class BadRequest(message: String) : IOException(message)

    /** The next request's head without the final empty line, or null at the end of the connection. */
    fun readHead(input: InputStream): List<String>? {
        val sb = StringBuilder()
        while (true) {
            val c = input.read()
            if (c < 0) { if (sb.isEmpty()) return null else throw BadRequest("truncated") }
            // Empty lines before a request are allowed, and skipped.
            if (sb.isEmpty() && (c == '\r'.code || c == '\n'.code)) continue
            sb.append(c.toChar())
            if (c == '\n'.code && (sb.endsWith("\r\n\r\n") || sb.endsWith("\n\n"))) break
            if (sb.length > MAX_HEAD) throw BadRequest("too long")
        }
        val head = sb.toString().trimEnd().lines()
        // Programs read these differently, so what is checked here might not be what the app sees.
        if (head.drop(1).any { line -> line.substringBefore(':', "").let { it.isEmpty() || it.any { c -> c <= ' ' } } }) throw BadRequest("bad header")
        for (name in listOf("host", "content-length", "transfer-encoding")) {
            if (head.drop(1).count { it.substringBefore(':').equals(name, ignoreCase = true) } > 1) throw BadRequest("$name given twice")
        }
        return head
    }

    fun header(head: List<String>, name: String): String? = head.drop(1)
        .firstOrNull { it.substringBefore(':').equals(name, ignoreCase = true) }?.substringAfter(':')?.trim()

    /** The head to send to the app for [head], which [remote] sent. Ends with the empty line. */
    fun rewrite(head: List<String>, remote: String, rules: Rules): String {
        val host = header(head, "host").orEmpty()
        val out = StringBuilder(head[0]).append("\r\n")
        for (line in head.drop(1)) {
            val name = line.substringBefore(':').lowercase()
            val value = line.substringAfter(':', "").trim()
            when {
                // The app sees the phone connect, so it might believe what these say.
                GateCore.forwardingHeader(name) -> continue
                name == "cookie" -> {
                    val kept = rules.hidden.fold(value as String?) { v, c -> GateCore.stripCookie(v, c) }
                    if (kept != null) out.append("Cookie: ").append(kept).append("\r\n")
                }
                (name == "origin" || name == "referer") && !rules.aware && host.isNotEmpty() &&
                    (value.equals("https://$host", ignoreCase = true) || value.startsWith("https://$host/", ignoreCase = true)) ->
                    out.append(line.substringBefore(':')).append(": http://").append(value.substring("https://".length)).append("\r\n")
                else -> out.append(line).append("\r\n")
            }
        }
        if (rules.aware) {
            val client = remote.substringBefore('%')
            out.append("X-Forwarded-Proto: https\r\nX-Forwarded-For: ").append(client).append("\r\nX-Real-IP: ").append(client).append("\r\n")
        }
        return out.append("\r\n").toString()
    }

    /** Sends the body that follows [head], if any, as it comes. */
    fun copyBody(head: List<String>, input: InputStream, out: OutputStream) {
        val chunked = header(head, "transfer-encoding")
        val length = header(head, "content-length")
        if (chunked != null) {
            // Two lengths for one body: programs disagree about which one counts.
            if (length != null || !chunked.equals("chunked", ignoreCase = true)) throw BadRequest("unclear length")
            while (true) {
                val line = readLine(input)
                val size = line.substringBefore(';').trim().toLongOrNull(16)?.takeIf { it >= 0 } ?: throw BadRequest("bad chunk")
                out.write("$line\r\n".toByteArray(Charsets.ISO_8859_1))
                if (size == 0L) break
                copy(input, out, size)
                if (readLine(input).isNotEmpty()) throw BadRequest("bad chunk")
                out.write("\r\n".toByteArray())
                if (input.available() == 0) out.flush()
            }
            while (true) { // trailers
                val line = readLine(input)
                out.write("$line\r\n".toByteArray(Charsets.ISO_8859_1))
                if (line.isEmpty()) break
            }
        } else if (length != null) copy(input, out, length.toLongOrNull()?.takeIf { it >= 0 } ?: throw BadRequest("bad length"))
        out.flush()
    }

    private fun readLine(input: InputStream): String {
        val sb = StringBuilder()
        while (true) {
            val c = input.read()
            if (c < 0) throw BadRequest("truncated")
            if (c == '\n'.code) return sb.toString().trimEnd('\r')
            if (sb.length > 8192) throw BadRequest("line too long")
            sb.append(c.toChar())
        }
    }

    private fun copy(input: InputStream, out: OutputStream, size: Long) {
        val buf = ByteArray(1 shl 16)
        var left = size
        while (left > 0) {
            val n = input.read(buf, 0, minOf(buf.size.toLong(), left).toInt())
            if (n < 0) throw BadRequest("truncated")
            out.write(buf, 0, n)
            left -= n
            if (input.available() == 0) out.flush()
        }
    }

    /** Where plain HTTP to a secure port is sent instead; null if the request can't be sent on. */
    fun redirect(method: String, target: String, host: String?): String? =
        if (method in setOf("GET", "HEAD") && target.startsWith("/") && target.none { it <= ' ' || it.code >= 127 } &&
            host != null && Regex("[A-Za-z0-9.-]{1,253}(:[0-9]{1,5})?|\\[[0-9A-Fa-f:.]{2,45}](:[0-9]{1,5})?").matches(host)) "https://$host$target" else null
}

/**
 * HTTPS in front of an app that only speaks HTTP: listens on [port] and passes everything on to
 * [target]. Who can reach an app doesn't change: the connection goes to the same address of the
 * phone that the browser used, where the app would have answered (or not) without this.
 */
class SecureDoor(
    private val name: String,
    private val port: Int,
    private val context: SSLContext,
    private val rules: DoorCore.Rules,
    private val target: (Socket) -> InetSocketAddress,
) {
    // Browsers open six connections each; idle ones cost nothing after 30 seconds.
    private val pool = ThreadPoolExecutor(0, MAX_CONNECTIONS, 30, TimeUnit.SECONDS, SynchronousQueue()) { Thread(it, "door-$port").apply { isDaemon = true } }
    private val open = ConcurrentHashMap.newKeySet<Socket>()
    /** One device can't take every place by opening many connections and saying nothing. */
    private val perAddress = ConnectionLimit(PER_ADDRESS)
    private var server: ServerSocket? = null

    val localPort get() = server?.localPort ?: port

    fun start() {
        val s = ServerSocket().apply { reuseAddress = true; bind(InetSocketAddress(port)) }
        server = s
        Thread({
            while (!s.isClosed) {
                val client = try { s.accept() } catch (_: IOException) { break }
                val slot = perAddress.enter(client.inetAddress)
                if (slot == null) { runCatching { client.close() }; continue }
                open.add(client)
                try {
                    pool.execute {
                        // Nothing thrown on this thread may take the app down with it.
                        try { client.use(::serve) } catch (e: OutOfMemoryError) { throw e } catch (_: Throwable) {} finally { slot.leave(); open.remove(client) }
                    }
                } catch (_: RejectedExecutionException) { slot.leave(); open.remove(client); client.close() }
            }
        }, "door-$port").apply { isDaemon = true; start() }
    }

    fun stop() {
        server?.close()
        open.forEach { runCatching { it.close() } }
        pool.shutdownNow()
    }

    private fun serve(raw: Socket) {
        raw.soTimeout = 10_000
        val client = TlsSocket.accept(raw, context) ?: return
        client.socket.use { socket ->
            val input = BufferedInputStream(client.input, 1 shl 14)
            val out = socket.getOutputStream()
            if (!client.tls) return sendToHttps(input, out)
            Socket().use { app ->
                try {
                    app.connect(target(raw), 5_000)
                } catch (_: IOException) {
                    DoorCore.readHead(input) ?: return
                    return answer(out, "502 Bad Gateway", "$name isn't running. Start it from the Super Homedroid dashboard (Apps).")
                }
                relay(raw, socket, input, out, app)
            }
        }
    }

    private fun relay(raw: Socket, client: Socket, input: InputStream, out: OutputStream, app: Socket) {
        val lastAnswer = AtomicLong(System.nanoTime())
        val answers = Thread({
            try {
                val from = app.getInputStream()
                val buf = ByteArray(1 shl 16)
                while (true) {
                    val n = from.read(buf)
                    if (n < 0) break
                    out.write(buf, 0, n)
                    lastAnswer.set(System.nanoTime())
                }
            } catch (_: Throwable) {
            } finally { runCatching { client.close() }; runCatching { app.close() } }
        }, "door-$port-answers").apply { isDaemon = true; start() }
        try {
            val toApp = app.getOutputStream().buffered(1 shl 14)
            val remote = raw.inetAddress?.hostAddress.orEmpty()
            raw.soTimeout = 60_000
            while (awaitRequest(input, lastAnswer)) {
                val head = DoorCore.readHead(input) ?: break
                toApp.write(DoorCore.rewrite(head, remote, rules).toByteArray(Charsets.ISO_8859_1))
                toApp.flush()
                DoorCore.copyBody(head, input, toApp)
                if (DoorCore.header(head, "upgrade") != null) {
                    // A WebSocket from here on: bytes, for as long as both sides like.
                    raw.soTimeout = 0
                    raw.keepAlive = true
                    val buf = ByteArray(1 shl 14)
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        toApp.write(buf, 0, n)
                        toApp.flush()
                    }
                    break
                }
            }
            // The browser has said all it wanted, but may still be waiting for the last answer.
            app.shutdownOutput()
            answers.join(TimeUnit.MINUTES.toMillis(5))
        } catch (_: IOException) {
            // Either side went away.
        }
    }

    /** Waits for the next request on an open connection; false when it ended or was idle for long. */
    private fun awaitRequest(input: InputStream, lastAnswer: AtomicLong): Boolean {
        while (true) {
            input.mark(1)
            try {
                if (input.read() < 0) return false
                input.reset()
                return true
            } catch (_: SocketTimeoutException) {
                // A long download keeps the connection alive without another request.
                if (System.nanoTime() - lastAnswer.get() > TimeUnit.MINUTES.toNanos(10)) return false
            }
        }
    }

    /** Someone typed http://, or the app sent its own plain address: the same page, encrypted. */
    private fun sendToHttps(input: InputStream, out: OutputStream) {
        val head = DoorCore.readHead(input) ?: return
        val parts = head[0].split(' ')
        val to = if (parts.size == 3) DoorCore.redirect(parts[0], parts[1], DoorCore.header(head, "host")) else null
        if (to == null) return answer(out, "400 Bad Request", "Use https:// for this address.")
        out.write("HTTP/1.1 302 Found\r\nLocation: $to\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".toByteArray(Charsets.ISO_8859_1))
        out.flush()
    }

    private fun answer(out: OutputStream, status: String, text: String) {
        val body = text.toByteArray()
        out.write("HTTP/1.1 $status\r\nContent-Type: text/plain; charset=utf-8\r\nContent-Length: ${body.size}\r\nConnection: close\r\n\r\n".toByteArray() + body)
        out.flush()
    }

    private companion object { const val MAX_CONNECTIONS = 128; const val PER_ADDRESS = 32 }
}
