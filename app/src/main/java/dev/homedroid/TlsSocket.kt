package dev.homedroid

import java.io.IOException
import java.io.InputStream
import java.io.OutputStream
import java.io.PushbackInputStream
import java.net.InetAddress
import java.net.Socket
import java.net.SocketAddress
import java.nio.Buffer
import java.nio.ByteBuffer
import java.util.concurrent.TimeUnit
import java.util.concurrent.locks.ReentrantLock
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLEngineResult
import javax.net.ssl.SSLEngineResult.HandshakeStatus
import kotlin.concurrent.withLock

/**
 * The server side of TLS on a connection some bytes were already read from ([rawInput] still has
 * them). Android's own TLS sockets can't do that: they read the connection's file descriptor
 * themselves. With this one port speaks both HTTP and HTTPS; see [accept].
 *
 * One thread may read while another writes, as with any socket.
 */
class TlsSocket(private val raw: Socket, private val rawInput: InputStream, context: SSLContext) : Socket() {
    private val rawOutput = raw.getOutputStream()
    private val engine = context.createSSLEngine().apply {
        useClientMode = false
        enabledProtocols = PROTOCOLS.filter { it in supportedProtocols }.toTypedArray()
    }
    private val reading = ReentrantLock()
    private val writing = ReentrantLock()
    /** Encrypted bytes from the client, ready to be read from (as is [plain], what they held). */
    private var arrived = empty(engine.session.packetBufferSize)
    private var plain = empty(engine.session.applicationBufferSize)
    private var sending = ByteBuffer.allocate(engine.session.packetBufferSize)
    private var ended = false
    /** When the handshake has to be done ([System.nanoTime]); null once it is. */
    private var handshakeBy: Long? = null

    /** Throws if the client doesn't complete it within [millis]. */
    fun handshake(millis: Long = 8_000) {
        val deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(millis)
        handshakeBy = deadline
        engine.beginHandshake()
        var status = engine.handshakeStatus
        while (status != HandshakeStatus.FINISHED && status != HandshakeStatus.NOT_HANDSHAKING) {
            if (System.nanoTime() > deadline) throw IOException("the TLS handshake timed out")
            status = when (status) {
                HandshakeStatus.NEED_TASK -> { runTasks(); engine.handshakeStatus }
                HandshakeStatus.NEED_WRAP -> wrap(NOTHING)
                else -> reading.withLock { unwrap() }.also { if (ended) throw IOException("the client left during the TLS handshake") }
            }
        }
        handshakeBy = null
    }

    private fun runTasks() { while (true) (engine.delegatedTask ?: return).run() }

    private fun after(result: SSLEngineResult): HandshakeStatus {
        if (result.handshakeStatus != HandshakeStatus.NEED_TASK) return result.handshakeStatus
        runTasks()
        return engine.handshakeStatus
    }

    /** Encrypts and sends all of [source], or whatever the handshake has to say when it is empty. */
    private fun wrap(source: ByteBuffer): HandshakeStatus {
        writing.lock()
        try {
            while (true) {
                clear(sending)
                val result = engine.wrap(source, sending)
                if (result.status == SSLEngineResult.Status.BUFFER_OVERFLOW) {
                    sending = ByteBuffer.allocate(maxOf(sending.capacity() * 2, engine.session.packetBufferSize))
                    continue
                }
                rawOutput.write(sending.array(), 0, sending.position())
                rawOutput.flush()
                if (result.status == SSLEngineResult.Status.CLOSED && source.hasRemaining()) throw IOException("the connection is closed")
                val status = after(result)
                if (!source.hasRemaining()) return status
            }
        } finally { writing.unlock() }
    }

    /** Decrypts one record into [plain], waiting for more bytes as needed. Buffers stay readable if that times out. */
    private fun unwrap(): HandshakeStatus {
        while (true) {
            plain.compact()
            val result = try { engine.unwrap(arrived, plain) } finally { flip(plain) }
            when (result.status) {
                SSLEngineResult.Status.OK -> return after(result)
                SSLEngineResult.Status.CLOSED -> { ended = true; return result.handshakeStatus }
                SSLEngineResult.Status.BUFFER_OVERFLOW ->
                    plain = grown(plain, engine.session.applicationBufferSize)
                else -> {
                    if (arrived.remaining() == arrived.capacity())
                        arrived = grown(arrived, engine.session.packetBufferSize)
                    arrived.compact()
                    var n = 0
                    try {
                        // Here too: a client that sends a byte now and then would otherwise never run out of time.
                        handshakeBy?.let { if (System.nanoTime() - it > 0) throw IOException("the TLS handshake timed out") }
                        n = rawInput.read(arrived.array(), arrived.position(), arrived.remaining())
                        if (n > 0) advance(arrived, n)
                    } finally { flip(arrived) }
                    if (n < 0) { ended = true; return engine.handshakeStatus }
                }
            }
        }
    }

    private val input = object : InputStream() {
        override fun read(): Int { val b = ByteArray(1); return if (read(b, 0, 1) < 0) -1 else b[0].toInt() and 0xff }
        override fun read(b: ByteArray, off: Int, len: Int): Int {
            if (len == 0) return 0
            reading.withLock {
                while (!plain.hasRemaining()) {
                    if (ended) return -1
                    if (unwrap() == HandshakeStatus.NEED_WRAP) wrap(NOTHING) // a key update to answer
                }
                val n = minOf(len, plain.remaining())
                plain.get(b, off, n)
                return n
            }
        }
        override fun available() = plain.remaining()
        override fun close() = this@TlsSocket.close()
    }

    private val output = object : OutputStream() {
        override fun write(b: Int) = write(byteArrayOf(b.toByte()), 0, 1)
        override fun write(b: ByteArray, off: Int, len: Int) { if (len > 0) wrap(ByteBuffer.wrap(b, off, len)) }
        override fun close() = this@TlsSocket.close()
    }

    override fun getInputStream(): InputStream = input
    override fun getOutputStream(): OutputStream = output

    /** Says goodbye if nobody is writing, and never waits for a client that has stopped reading. */
    override fun close() {
        if (!raw.isClosed && writing.tryLock()) try {
            engine.closeOutbound()
            clear(sending)
            engine.wrap(NOTHING, sending)
            // A small record fits the socket's buffer unless that is full of data nobody takes.
            if (!raw.isOutputShutdown) rawOutput.write(sending.array(), 0, sending.position())
        } catch (_: Exception) {
        } finally { writing.unlock() }
        raw.close()
    }

    override fun setSoTimeout(timeout: Int) { raw.soTimeout = timeout }
    override fun getSoTimeout(): Int = raw.soTimeout
    override fun setKeepAlive(on: Boolean) { raw.keepAlive = on }
    override fun setTcpNoDelay(on: Boolean) { raw.tcpNoDelay = on }
    override fun getInetAddress(): InetAddress? = raw.inetAddress
    override fun getLocalAddress(): InetAddress? = raw.localAddress
    override fun getRemoteSocketAddress(): SocketAddress? = raw.remoteSocketAddress
    override fun getPort(): Int = raw.port
    override fun getLocalPort(): Int = raw.localPort
    override fun isClosed(): Boolean = raw.isClosed
    override fun isConnected(): Boolean = raw.isConnected

    companion object {
        private val PROTOCOLS = listOf("TLSv1.3", "TLSv1.2")
        private val NOTHING: ByteBuffer get() = ByteBuffer.allocate(0)

        // Through Buffer: ByteBuffer's own versions of these don't exist on older Android.
        private fun flip(b: Buffer) { b.flip() }
        private fun clear(b: Buffer) { b.clear() }
        private fun advance(b: Buffer, n: Int) { b.position(b.position() + n) }
        private fun empty(size: Int): ByteBuffer = ByteBuffer.allocate(size).also { flip(it) }
        /** A larger buffer with what [from] still holds, ready to be read. */
        private fun grown(from: ByteBuffer, atLeast: Int): ByteBuffer =
            ByteBuffer.allocate(maxOf(from.capacity() * 2, atLeast)).also { it.put(from); flip(it) }

        /** The first byte of a TLS handshake; no HTTP request starts with it. */
        private const val HANDSHAKE = 0x16

        /** What a client that just connected speaks: the connection to use, and its input. Null if it left without a word. */
        fun accept(raw: Socket, context: SSLContext): Accepted? {
            val input = PushbackInputStream(raw.getInputStream(), 1)
            val first = input.read()
            if (first < 0) return null
            input.unread(first)
            if (first != HANDSHAKE) return Accepted(raw, input, false)
            val tls = TlsSocket(raw, input, context)
            tls.handshake()
            return Accepted(tls, tls.getInputStream(), true)
        }
    }

    class Accepted(val socket: Socket, val input: InputStream, val tls: Boolean)
}
