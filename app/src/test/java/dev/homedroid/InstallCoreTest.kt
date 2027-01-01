package dev.homedroid

import org.junit.Assert.*
import org.junit.Test

class InstallCoreTest {
    @Test fun triesAgainWhenTheNetworkLetItDown() {
        for (said in listOf(
            "Download failed: https://github.com/Prowlarr/Prowlarr/releases/download/v1/a.tar.gz", "wget: bad address 'github.com'", "wget: can't connect to remote host (140.82.121.3): Connection refused",
            "wget: download timed out", "wget: error getting response: Connection reset by peer", "ERROR: fetching https://dl-cdn.alpinelinux.org/alpine/v3.25/main: temporary error (try again later)",
            "WARNING: updating https://dl-cdn.alpinelinux.org/alpine/v3.25/main: DNS: transient error (try again later)", "network error (check Internet connection and firewall)",
            "curl: (6) Could not resolve host: github.com", "Checksum mismatch for https://github.com/a.tar.gz",
        )) assertTrue(said, InstallCore.passing(listOf("media-stack: downloading Prowlarr…", said)))
    }

    @Test fun doesNotTryAgainWhatWouldFailAgain() {
        for (said in listOf("ERROR: unable to select packages:", "Prowlarr has no build for this phone's CPU", "Unpacking Sonarr failed (is the phone out of space?)", ""))
            assertFalse(said, InstallCore.passing(listOf(said)))
        assertFalse("a full phone stays full", InstallCore.passing(listOf("wget: write error: No space left on device", "Download failed: https://github.com/a.tar.gz")))
        assertFalse("a file that is gone stays gone", InstallCore.passing(listOf("wget: server returned error: HTTP/1.1 404 Not Found", "Download failed: https://github.com/a.tar.gz")))
        assertFalse(InstallCore.passing(emptyList()))
    }

    @Test fun waitsLongerEachTime() = assertEquals(listOf(5_000L, 20_000L), (1 until InstallCore.TRIES).map(InstallCore::waitMs))

    @Test fun saysWhatTheScriptSaid() {
        assertEquals("Download failed: https://github.com/a.tar.gz", InstallCore.reason(listOf("(1/3) Installing icu-libs", "wget: bad address 'github.com'", "Download failed: https://github.com/a.tar.gz")))
        assertEquals("Unpacking Sonarr failed (is the phone out of space?)", InstallCore.reason(listOf("Unpacking Sonarr failed (is the phone out of space?)  ", "OK: 212 MiB in 61 packages")))
        assertNull(InstallCore.reason(listOf("OK: 212 MiB in 61 packages")))
        assertEquals(240, InstallCore.reason(listOf("Download failed: " + "x".repeat(900)))!!.length)
    }
}
