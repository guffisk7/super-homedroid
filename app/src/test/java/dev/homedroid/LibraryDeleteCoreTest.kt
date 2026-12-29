package dev.homedroid

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class LibraryDeleteCoreTest {
    @Test fun acceptsTheWordIgnoringCaseAndSpaces() {
        assertTrue(LibraryDeleteCore.confirmed("delete"))
        assertTrue(LibraryDeleteCore.confirmed("  DELETE "))
        assertTrue(LibraryDeleteCore.confirmed("Delete"))
    }

    @Test fun rejectsAnythingElse() {
        assertFalse(LibraryDeleteCore.confirmed(null))
        assertFalse(LibraryDeleteCore.confirmed(""))
        assertFalse(LibraryDeleteCore.confirmed("   "))
        assertFalse(LibraryDeleteCore.confirmed("yes"))
        assertFalse(LibraryDeleteCore.confirmed("delet"))
        assertFalse(LibraryDeleteCore.confirmed("delete everything"))
        assertFalse(LibraryDeleteCore.confirmed("true"))
    }

    private val volumes = listOf("/storage/emulated/0", "/storage/1A2B-3C4D")

    @Test fun allowsAnAppsOwnLibraryFolder() {
        assertNull(LibraryDeleteCore.refuseWipe("/storage/emulated/0/SuperHomedroid/Media", volumes))
        assertNull(LibraryDeleteCore.refuseWipe("/storage/1A2B-3C4D/Media", volumes))
        assertNull(LibraryDeleteCore.refuseWipe("/data/user/0/dev.homedroid/files/appdata/immich/storage", volumes))
        assertNull(LibraryDeleteCore.refuseWipe("/storage/emulated/0/Photos", volumes))
    }

    @Test fun refusesWholeVolumesAndTheirParents() {
        for (p in listOf("/", "/storage", "/storage/emulated", "/storage/emulated/0", "/storage/emulated/0/", "/sdcard", "/storage/1A2B-3C4D", "/mnt/media_rw", "/data"))
            assertNotNull(p, LibraryDeleteCore.refuseWipe(p, volumes))
    }

    @Test fun refusesSharedTopLevelFolders() {
        for (p in listOf("/storage/emulated/0/DCIM", "/storage/emulated/0/Download", "/storage/1A2B-3C4D/Movies", "/sdcard/Music"))
            assertNotNull(p, LibraryDeleteCore.refuseWipe(p, volumes))
        assertNull(LibraryDeleteCore.refuseWipe("/storage/emulated/0/Movies/SuperHomedroid", volumes))
    }

    @Test fun normalisesBeforeComparing() {
        assertNotNull(LibraryDeleteCore.refuseWipe("/storage/emulated/0/SuperHomedroid/..", volumes))
        assertNotNull(LibraryDeleteCore.refuseWipe("//storage//emulated/./0", volumes))
        assertNotNull(LibraryDeleteCore.refuseWipe("relative/Media", volumes))
        assertNotNull(LibraryDeleteCore.refuseWipe("/storage/emulated/0/SuperHomedroid/Media/../../DCIM", volumes))
    }

    @Test fun refusesAnUnknownVolumeRootPassedIn() {
        assertNotNull(LibraryDeleteCore.refuseWipe("/mnt/usb", listOf("/mnt/usb")))
        assertNotNull(LibraryDeleteCore.refuseWipe("/mnt", listOf("/mnt/usb")))
    }

    /** Navidrome plays the Music folder inside the media library, so deleting either has to name the other. */
    @Test fun noticesLibrariesThatShareFiles() {
        assertTrue(LibraryDeleteCore.overlaps("/files/alpine/media", "/files/alpine/media/Music"))
        assertTrue(LibraryDeleteCore.overlaps("/files/alpine/media/Music", "/files/alpine/media/"))
        assertTrue(LibraryDeleteCore.overlaps("/storage/1A2B-3C4D/Media", "/storage/1A2B-3C4D/x/../Media"))
        assertFalse(LibraryDeleteCore.overlaps("/files/alpine/media", "/files/alpine/media-old"))
        assertFalse(LibraryDeleteCore.overlaps("/files/appdata/navidrome/storage", "/files/appdata/immich/storage"))
        assertFalse(LibraryDeleteCore.overlaps("media", "/media"))
    }
}
