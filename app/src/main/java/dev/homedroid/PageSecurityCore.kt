package dev.homedroid

import java.security.MessageDigest
import java.util.Base64

/** What the dashboard's page tells the browser to refuse, on top of what [Http] sends with every answer. */
object PageSecurityCore {
    /** The scripts inside [html]. Plain searching: a regular expression over a page this long runs out of stack on Android. */
    fun scripts(html: String): List<String> = buildList {
        var at = html.indexOf("<script")
        while (at >= 0) {
            val start = html.indexOf('>', at) + 1
            val end = html.indexOf("</script>", start)
            if (start == 0 || end < 0) break
            add(html.substring(start, end))
            at = html.indexOf("<script", end)
        }
    }

    /** The hash a browser compares an inline script with; it sees every line break as "\n". */
    fun hash(script: String): String = "'sha256-" + Base64.getEncoder().encodeToString(
        MessageDigest.getInstance("SHA-256").digest(script.replace("\r\n", "\n").toByteArray(Charsets.UTF_8)),
    ) + "'"

    /**
     * Only the scripts that [html] itself came with may run: text that slips into the page as HTML, from a file name or an
     * app's log for example, can't bring a script or an on… attribute along.
     */
    fun headers(html: String): Map<String, String> {
        val scripts = scripts(html).joinToString(" ", transform = ::hash)
        return mapOf(
            "Content-Security-Policy" to "default-src 'self'; img-src 'self' blob:; style-src 'self' 'unsafe-inline'; " +
                "script-src 'self' $scripts; object-src 'none'; frame-src http: https:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
            "X-Frame-Options" to "DENY",
            "Referrer-Policy" to "no-referrer",
            // A page that opens the dashboard, or that it opens, gets no hold of its window.
            "Cross-Origin-Opener-Policy" to "same-origin",
            "Permissions-Policy" to "camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=(), midi=(), display-capture=()",
        )
    }
}
