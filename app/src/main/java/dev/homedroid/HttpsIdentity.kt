package dev.homedroid

import java.io.File
import java.math.BigInteger
import java.net.InetAddress
import java.net.Socket
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.MessageDigest
import java.security.Principal
import java.security.PrivateKey
import java.security.PublicKey
import java.security.SecureRandom
import java.security.Signature
import java.security.cert.X509Certificate
import java.security.spec.ECGenParameterSpec
import java.security.spec.PKCS8EncodedKeySpec
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLEngine
import javax.net.ssl.X509ExtendedKeyManager

/**
 * The phone's own certificate authority and the certificates it issues for the dashboard and the
 * apps, so browsers on the home network can use HTTPS. Free of Android, for tests.
 *
 * Someone who installs the authority on a computer trusts whoever holds its key. It is therefore
 * limited, inside the certificate, to addresses that only exist on private networks: even a stolen
 * key can't be used to imitate a site on the internet.
 */
object CertsCore {
    private const val DAY = 86_400_000L
    /** Browsers refuse longer ones: Apple's limit for a server certificate is 825 days, 398 for public ones. */
    const val LEAF_DAYS = 397L
    private const val RENEW_DAYS = 30L
    /** Fixed, not "now": a phone whose clock is wrong would make an authority nobody accepts yet. */
    private const val AUTHORITY_FROM = 1735689600000L // 2025-01-01
    private const val AUTHORITY_TO = AUTHORITY_FROM + 20 * 365 * DAY

    /** Private, link-local, tailnet (carrier-grade NAT) and loopback addresses. */
    val NETWORKS = listOf("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "169.254.0.0/16", "100.64.0.0/10", "127.0.0.0/8",
        "fc00::/7", "fe80::/10", "::1/128")
    /** Names, with everything below them, that never exist on the internet. */
    val DOMAINS = listOf("localhost", "local", "lan", "home.arpa", "internal", "super-homedroid")
    /** The names in every certificate; the addresses are the phone's. */
    val HOST_NAMES = listOf("localhost", "super-homedroid", "super-homedroid.local", "super-homedroid.lan", "super-homedroid.home.arpa")

    private val ALGORITHM = Der.seq(Der.oid(1, 2, 840, 10045, 4, 3, 2)) // ecdsa-with-SHA256

    private fun concat(items: List<ByteArray>) = items.fold(ByteArray(0), ByteArray::plus)
    private fun name(cn: String) = Der.seq(Der.set(Der.seq(Der.oid(2, 5, 4, 3), Der.utf8(cn))))
    /** Good until 2049, which is all that is needed here. */
    private fun time(ms: Long) = Der.tlv(0x17, SimpleDateFormat("yyMMddHHmmss'Z'", Locale.ROOT)
        .apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date(ms)).toByteArray())
    private fun extension(critical: Boolean, oid: ByteArray, value: ByteArray) =
        if (critical) Der.seq(oid, Der.tlv(0x01, byteArrayOf(-1)), Der.tlv(0x04, value)) else Der.seq(oid, Der.tlv(0x04, value))

    /** Identifies a key inside certificates. */
    private fun keyId(key: PublicKey) = MessageDigest.getInstance("SHA-256").digest(key.encoded).copyOf(20)

    private fun certificate(issuer: String, subject: String, from: Long, to: Long, key: PublicKey, signer: PrivateKey, extensions: List<ByteArray>): ByteArray {
        val serial = BigInteger(1, ByteArray(16).also(SecureRandom()::nextBytes))
        val tbs = Der.seq(
            Der.tlv(0xa0, Der.tlv(0x02, byteArrayOf(2))), // version 3
            Der.tlv(0x02, serial.toByteArray()), ALGORITHM, name(issuer), Der.seq(time(from), time(to)), name(subject),
            key.encoded, Der.tlv(0xa3, Der.tlv(0x30, concat(extensions))),
        )
        val signature = Signature.getInstance("SHA256withECDSA").run { initSign(signer); update(tbs); sign() }
        return Der.seq(tbs, ALGORITHM, Der.tlv(0x03, byteArrayOf(0) + signature))
    }

    private fun mask(bits: Int, size: Int) = ByteArray(size).also { m ->
        for (i in 0 until bits) m[i / 8] = (m[i / 8].toInt() or (0x80 shr (i % 8))).toByte()
    }

    private fun constraints(): ByteArray {
        val names = DOMAINS.map { Der.seq(Der.tlv(0x82, it.toByteArray())) }
        val networks = NETWORKS.map { n ->
            val address = InetAddress.getByName(n.substringBefore('/')).address
            Der.seq(Der.tlv(0x87, address + mask(n.substringAfter('/').toInt(), address.size)))
        }
        return Der.seq(Der.tlv(0xa0, concat(names + networks)))
    }

    fun authority(name: String, public: PublicKey, private: PrivateKey): ByteArray =
        certificate(name, name, AUTHORITY_FROM, AUTHORITY_TO, public, private, listOf(
            extension(true, Der.oid(2, 5, 29, 19), Der.seq(Der.tlv(0x01, byteArrayOf(-1)), Der.tlv(0x02, byteArrayOf(0)))), // an authority, for servers only
            extension(true, Der.oid(2, 5, 29, 15), Der.tlv(0x03, byteArrayOf(1, 6))), // signs certificates and revocation lists
            extension(false, Der.oid(2, 5, 29, 14), Der.tlv(0x04, keyId(public))),
            extension(true, Der.oid(2, 5, 29, 30), constraints()),
        ))

    /** A server certificate for [addresses] (those the authority may vouch for) and [HOST_NAMES]. */
    fun leaf(authorityName: String, authority: PublicKey, signer: PrivateKey, key: PublicKey, addresses: List<String>, now: Long): ByteArray {
        val names = HOST_NAMES.map { Der.tlv(0x82, it.toByteArray()) } +
            (listOf("127.0.0.1", "::1") + addresses.filter(::permitted)).distinct().map { Der.tlv(0x87, InetAddress.getByName(it).address) }
        return certificate(authorityName, "Super Homedroid server", maxOf(AUTHORITY_FROM, now - DAY), maxOf(AUTHORITY_FROM, now) + LEAF_DAYS * DAY, key, signer, listOf(
            extension(true, Der.oid(2, 5, 29, 19), Der.seq(ByteArray(0))),
            extension(true, Der.oid(2, 5, 29, 15), Der.tlv(0x03, byteArrayOf(7, 0x80.toByte()))), // signs handshakes
            extension(false, Der.oid(2, 5, 29, 37), Der.seq(Der.oid(1, 3, 6, 1, 5, 5, 7, 3, 1))), // a server
            extension(false, Der.oid(2, 5, 29, 17), Der.tlv(0x30, concat(names))),
            extension(false, Der.oid(2, 5, 29, 35), Der.seq(Der.tlv(0x80, keyId(authority)))),
        ))
    }

    /** Whether the authority may vouch for [address]. One address outside its networks would spoil the whole certificate. */
    fun permitted(address: String): Boolean {
        val ip = FirewallCore.parseIp(address) ?: return false
        return NETWORKS.any { n -> FirewallCore.parseCidr(n)?.contains(ip) == true }
    }

    /** The addresses in [cert], as text. */
    fun addresses(cert: X509Certificate): List<String> =
        cert.subjectAlternativeNames.orEmpty().filter { it[0] == 7 }.map { it[1].toString() }

    /** Whether [cert] should be replaced: about to end, not valid yet, or without one of the phone's [addresses]. */
    fun stale(cert: X509Certificate, addresses: List<String>, now: Long): Boolean =
        now < cert.notBefore.time || now > cert.notAfter.time - RENEW_DAYS * DAY || !addresses(cert).containsAll(addresses.filter(::permitted))

    /** "AB:CD:…", as browsers and Android's settings show it. */
    fun fingerprint(cert: X509Certificate) = sha256(cert.encoded).uppercase().chunked(2).joinToString(":")
}

/**
 * Keeps the authority and the server certificate in [dir] and gives out the TLS context. The
 * certificate follows the phone's [addresses]: call [refresh] now and then. Its key stays the
 * same, and so do the addresses it already had, so moving between two networks changes nothing.
 */
class HttpsIdentity(
    private val dir: File,
    phone: String,
    private val addresses: () -> List<String>,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    val authority: X509Certificate
    private val authorityKey: PrivateKey
    private val key: PrivateKey
    @Volatile private var leaf: X509Certificate

    init {
        dir.mkdirs()
        val (caKey, caCert) = load("authority") { pair ->
            // Names differ between phones, so a computer can tell two of them apart.
            val clean = phone.filter { it.isLetterOrDigit() || it in " -_." }.trim().take(40).ifEmpty { "phone" }
            CertsCore.authority("Super Homedroid ($clean) ${sha256(pair.public.encoded).take(4)}", pair.public, pair.private)
        }
        authority = caCert
        authorityKey = caKey
        val (serverKey, serverCert) = load("server") { pair -> issue(pair.public, addresses()) }
        key = serverKey
        leaf = serverCert
        // Restored files, or an authority that was made again: the certificate must be its own.
        if (runCatching { leaf.verify(authority.publicKey) }.isFailure) replace(addresses())
        refresh()
    }

    val name: String get() = authority.subjectX500Principal.name.removePrefix("CN=")
    val fingerprint: String = CertsCore.fingerprint(authority)
    val certificate: X509Certificate get() = leaf

    private fun load(name: String, make: (java.security.KeyPair) -> ByteArray): Pair<PrivateKey, X509Certificate> {
        val keyFile = File(dir, "$name.pk8")
        val certFile = File(dir, "$name.der")
        val saved = runCatching {
            KeyFactory.getInstance("EC").generatePrivate(PKCS8EncodedKeySpec(keyFile.readBytes())) to ClusterIdentity.parse(certFile.readBytes())
        }.getOrNull()
        if (saved != null) return saved
        val pair = KeyPairGenerator.getInstance("EC").apply { initialize(ECGenParameterSpec("secp256r1")) }.generateKeyPair()
        val der = make(pair)
        // The certificate first, so a crash never leaves a key without one.
        writeDurably(certFile, der)
        writeDurably(keyFile, pair.private.encoded)
        return pair.private to ClusterIdentity.parse(der)
    }

    private fun issue(public: PublicKey, ips: List<String>) = CertsCore.leaf(name, authority.publicKey, authorityKey, public, ips, clock())

    private fun replace(ips: List<String>) {
        val der = issue(leaf.publicKey, ips)
        writeDurably(File(dir, "server.der"), der)
        leaf = ClusterIdentity.parse(der)
    }

    /** Replaces the certificate if it has to be; true if it did. */
    @Synchronized fun refresh(): Boolean {
        val now = addresses().filter(CertsCore::permitted)
        if (!CertsCore.stale(leaf, now, clock())) return false
        // Newest first, a handful: an address from last year helps nobody.
        replace((now + CertsCore.addresses(leaf).filterNot(LoopbackTrustCore::isLoopback)).distinct().take(12))
        return true
    }

    /** Always answers with the current certificate, so a new one needs no restart. */
    private inner class Keys : X509ExtendedKeyManager() {
        private fun ec(type: String?) = if (type == null || type.startsWith("EC")) ALIAS else null
        override fun getClientAliases(keyType: String?, issuers: Array<out Principal>?): Array<String>? = null
        override fun chooseClientAlias(keyType: Array<out String>?, issuers: Array<out Principal>?, socket: Socket?): String? = null
        override fun getServerAliases(keyType: String?, issuers: Array<out Principal>?) = ec(keyType)?.let { arrayOf(it) }
        override fun chooseServerAlias(keyType: String?, issuers: Array<out Principal>?, socket: Socket?) = ec(keyType)
        override fun chooseEngineServerAlias(keyType: String?, issuers: Array<out Principal>?, engine: SSLEngine?) = ec(keyType)
        override fun getCertificateChain(alias: String?) = arrayOf(leaf, authority)
        override fun getPrivateKey(alias: String?) = key
    }

    val context: SSLContext by lazy { SSLContext.getInstance("TLS").apply { init(arrayOf(Keys()), null, SecureRandom()) } }

    private companion object { const val ALIAS = "server" }
}
