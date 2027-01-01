# Filme, Serien und Musik

Wünsch dir einen Film, eine Serie oder ein Album: Das Handy sucht es, lädt es herunter und legt es ab, bereit zum
Abspielen.

1. Du gibst auf der Seite **Medien** einen Titel ein.
2. **Radarr** (Filme), **Sonarr** (Serien) oder **Lidarr** (Musik) durchsucht die Seiten, die **Prowlarr** kennt, und
   wählt die Veröffentlichung, die am besten zu deiner Qualität passt.
3. **qBittorrent** lädt sie herunter.
4. Die App benennt sie um und legt sie in `Movies`, `Shows` oder `Music` ab. **Jellyfin** spielt sie ab, Musik auch
   **Navidrome**.

Sonarr sucht weiterhin nach neuen Folgen der Serien, denen du folgst, und Radarr nach Filmen, die zum Zeitpunkt deiner
Anfrage noch nicht erschienen waren.

## Der schnelle Weg: die Seite Medien

1. Öffne **Medien**, in der Handy-App unter den Schnellaktionen oder im Menü des Dashboards.
2. Wähle Filme, Serien, Musik oder alles. Die Seite sagt, wie viel Speicherplatz und Arbeitsspeicher die Apps brauchen,
   und warnt, wenn das für dein Handy viel ist.
3. Drücke **Alles einrichten**. Die Seite installiert die Apps nacheinander und verbindet sie. Das dauert ein paar
   Minuten; die Seite kannst du solange schließen.
4. Drücke **Film holen**, um es in Aktion zu sehen: Big Buck Bunny, ein Kurzfilm, der frei geteilt werden darf (62 MB,
   © 2008 Blender Foundation, CC BY 3.0), geht jeden Schritt.
5. Öffne **Jellyfin** und **Navidrome** einmal und lege dort deine Logins an. Die Bibliotheken sind schon da.
6. Füge in **Prowlarr** die Suchseiten hinzu, die du nutzen darfst (Indexers → Add Indexer). Super Homedroid bringt keine
   mit.

Ab dann genügt das Suchfeld. Bei jedem Titel steht, ob er gesucht, geladen, einsortiert oder bereit ist, und beim
Laden auch, wie schnell es geht und wie lange es noch dauert. Bei einer Serie wählst du die neueste Staffel, alle Folgen oder ab jetzt nur neue.

Die **Qualität** hat drei Stufen, die für Filme, Serien und Musik gelten:

| | Filme und Serien | Musik |
| --- | --- | --- |
| Platz sparen | Bis 720p | MP3 und Ähnliches |
| Gut | Bis 1080p | MP3 und Ähnliches, davon das beste |
| Beste | Bis 4K | Ohne Verluste (FLAC), wo es das gibt |

Eine bessere Datei ersetzt eine schlechtere, bis diese Qualität erreicht ist, danach nicht mehr. Aufnahmen aus dem Kino und
ganze Discs werden nie genommen, und von zwei gleichen Dateien gewinnt die in H.264, weil fast jedes Gerät sie ohne
Umwandeln abspielt. Die Wahl steht als Qualitätsprofil „Super Homedroid“ in Radarr, Sonarr und Lidarr. Deine eigenen
Profile bleiben, wie sie sind.

## Die Apps einzeln

Du kannst sie auch selbst installieren. Öffne in der Handy-App oder im Dashboard **Apps** und installiere in beliebiger
Reihenfolge:

| App | Was sie tut | Port |
| --- | --- | --- |
| Jellyfin | Gibt Inhalte aus der Bibliothek wieder | 8096 |
| qBittorrent | Lädt herunter | 8081 |
| Prowlarr | Deine Indexer (Torrent-Seiten) an einem Ort | 9696 |
| Radarr | Filme | 7878 |
| Sonarr | Serien | 8989 |
| Lidarr | Musik | 8686 |
| Navidrome | Spielt die Musik ab, auch in Subsonic-Apps | 4533 |
| Jellyseerr (Seerr) | Such- und Anfrageseite für dich und deine Familie | 5055 |

Du brauchst nicht alle. Radarr oder Sonarr mit qBittorrent reicht, um Downloads zu automatisieren;
Prowlarr erspart dir, jeden Indexer doppelt hinzuzufügen; Seerr ist eine Seite, auf der sich Familie und Freunde etwas
wünschen können.

Sonarr, Seerr und Jellyfin brauchen ein 64-Bit-Handy (ARM64). Prowlarr, Radarr und Lidarr laufen auch auf 32-Bit-ARM.

Super Homedroid installiert **Sonarr 5**, das sich noch in der Testphase befindet. Sonarr 4 läuft unter Android nicht: Es basiert auf .NET 6, das innerhalb der Android-App-Sandbox nicht gestartet werden kann. Sonarr 5 verwendet eine neuere .NET-Version und bietet für alle hier beschriebenen Funktionen denselben Funktionsumfang. Super Homedroid wechselt auf das
stabile Sonarr 5, sobald es erscheint; deine Serien und Einstellungen bleiben erhalten.
Prowlarr, Radarr, Sonarr und Lidarr brauchen im Betrieb jeweils etwa 150 bis 300 MB Arbeitsspeicher, Seerr
etwa 200 MB. Ein Handy mit 4 GB kommt mit Filmen oder Serien gut zurecht; für alles zusammen sind 6 GB angenehm.

## Was Super Homedroid automatisch miteinander verbindet

Wenn die Apps starten, verbindet Super Homedroid sie und prüft alle paar Minuten, ob du inzwischen weitere Apps
installiert hast. Jede Verbindung wird nur einmal hergestellt: Was du danach in den Apps
änderst, bleibt erhalten, und eine gelöschte Verbindung bleibt gelöscht, bis du sie selbst
wieder hinzufügst.

- **Radarr** bekommt qBittorrent als Download-Client (Kategorie `radarr`) und `/media/Movies`
  als Stammordner.
- **Sonarr** bekommt qBittorrent (Kategorie `tv-sonarr`) und `/media/Shows`.
- **Lidarr** bekommt qBittorrent (Kategorie `lidarr`) und `/media/Music`.
- **Prowlarr** bekommt Radarr, Sonarr und Lidarr als Apps (vollständige Synchronisierung, sodass jeder Indexer, den du in Prowlarr hinzufügst,
  in allen erscheint) und qBittorrent für Downloads, die du in Prowlarr selbst auslöst.
- **aria2**, der schlankere Torrent-Client, wird auf dieselbe Weise zu allen vieren hinzugefügt,
  wenn er installiert ist, anstelle von qBittorrent oder zusätzlich dazu. Er hat keine Kategorien, daher landet alles, was er
  lädt, in `/media/Downloads`, wo die anderen es abholen.
- **Prowlarr** bekommt außerdem **FlareSolverr** als Indexer-Proxy, falls du es installiert hast (siehe
  unten).
- **Jellyfin** erhält für diese Ordner jeweils eine Bibliothek: **Movies**, **Shows** und **Music**. Jellyfin liest sie beim
  nächsten Start ein; ein solcher Start erfolgt, wenn eine App installiert wird.
- **Navidrome** spielt den Ordner `Music`, wenn die Seite Medien es installiert. Hast du es selbst installiert, wähle diesen
  Ordner in der Handy-App als seinen Speicherort.
- **Seerr** bekommt Radarr und Sonarr mit dem Profil `HD-1080p`, sobald du den
  Einrichtungsassistenten abgeschlossen hast (siehe unten).
- **Radarr, Sonarr und Lidarr** geben den Dateien beim Einsortieren klare Namen und jedem Album einen eigenen Ordner.

Alles liegt im gemeinsamen Ordner **Media**. Wenn du die Medienbibliothek auf eine microSD-
Karte oder ein USB-Laufwerk verschoben hast, landen Downloads und Bibliothek ebenfalls dort.

## Erste Schritte

1. **Logins finden.** Prowlarr, Radarr, Sonarr und Lidarr starten mit einem Login, der für dich angelegt wurde. Er steht auf
   ihren Karten unter **Apps** bei den Verbindungsdaten.
2. **Indexer in Prowlarr hinzufügen.** Indexers → Add Indexer. Nach dem Speichern erscheinen sie innerhalb einer Minute in
   Radarr, Sonarr und Lidarr (Settings → Indexers).
3. **Seerr einrichten.** Öffne es und wähle **Jellyfin**. Melde dich mit deinem Jellyfin-Konto an und
   gib `127.0.0.1` als Adresse und `8096` als Port ein. Wähle die zu synchronisierenden Bibliotheken und
   schließe den Assistenten ab; den Schritt für Radarr und Sonarr kannst du überspringen, Super Homedroid fügt sie
   wenige Sekunden nach dem Ende des Assistenten für dich hinzu.
4. **Etwas wünschen.** Suche in Seerr und drücke Request. Beobachte, wie es in der Warteschlange von Radarr oder
   Sonarr, in qBittorrent und dann in Jellyfin erscheint.

## Cloudflare-Solver: Indexer hinter einer Cloudflare-Prüfung

Manche Indexer liegen hinter einer Cloudflare-Seite „Browser wird überprüft“, und Prowlarr meldet sie
als blockiert. Prowlarr kann solche Anfragen an einen FlareSolverr-ähnlichen Dienst übergeben. Super Homedroid bringt einen eigenen mit: das Modul **Cloudflare-Solver** (Module, einschalten). Es öffnet die Seite in der WebView des Handys, wartet, bis die Prüfung erfolgreich abgeschlossen ist, und gibt Prowlarr die Cookies und den User-Agent,
die es benötigt. Es wird nichts heruntergeladen, und in Alpine läuft kein zweiter Browser.

1. Schalte **Cloudflare-Solver** unter Apps ein.
2. Innerhalb weniger Minuten bekommt Prowlarr einen **FlareSolverr**-Proxy (Host `http://127.0.0.1:8191/`)
   und einen Tag namens `flaresolverr` (Settings → Indexers).
3. Super Homedroid weist jedem Indexer in Prowlarr diesen Tag einmalig zu, denn Prowlarr schickt einen
   Indexer nur dann über einen Proxy, wenn beide denselben Tag haben. Du musst nichts taggen. Ein
   Indexer, den du später hinzufügst, bekommt den Tag nach etwa 15 Sekunden, du kannst also das Tags-Feld des
   Formulars „Add Indexer“ leer lassen.
   Der Proxy wird nur genutzt, wenn eine Seite tatsächlich mit einer Cloudflare-Prüfung antwortet, Indexer
   ohne Cloudflare-Prüfung verhalten sich weiterhin wie bisher, und der Tag hindert einen Indexer nicht daran, mit Radarr
   und Sonarr zu synchronisieren (die Apps, die Super Homedroid einrichtet, haben keine Tags).

Wenn ein Indexer den Solver nie nutzen soll, entferne seinen Tag `flaresolverr`: Super Homedroid
merkt sich, dass es diesen Indexer getaggt hat, und setzt den Tag nicht wieder.

> [!IMPORTANT]
> **Einen neuen Indexer hinter einer Cloudflare-Prüfung hinzufügen?** Prowlarr testet ihn beim Hinzufügen,
> bevor Super Homedroid ihn taggen kann (der Indexer existiert noch nicht), daher wird das erste **Save** mit
> „blocked by CloudFlare Protection“ abgelehnt. Entweder:
> 1. Klicke ein zweites Mal auf **Save**, ohne etwas zu ändern: Prowlarr speichert ihn dann trotzdem. Warte etwa
>    15 Sekunden, bis der Tag zugewiesen wurde, und klicke beim Indexer auf **Test**; oder
> 2. gib vor dem ersten Speichern `flaresolverr` in das Feld **Tags** des Formulars ein, dann besteht der erste Test.

Der Dienst lauscht nur auf diesem Handy (Loopback-Adresse) und akzeptiert ausschließlich öffentliche Webadressen, sodass
nichts in deinem Netzwerk ihn nutzen kann. Er kontaktiert eine Seite nur, wenn Prowlarr ihn darum bittet, und der
Button **Logs** auf der Karte des Moduls zeigt jede Anfrage und ob die Prüfung erfolgreich war. Er funktioniert bei Cloudflare-Prüfungen, die sich automatisch bestehen lassen.
Prüfungen, bei denen ein Mensch eingreifen muss, sowie Seiten, die Anfragen vollständig blockieren, schlagen weiterhin fehl – wie
bei FlareSolverr. Cloudflare ändert diese Prüfungen häufig. Benötigt wird die WebView des Handys (Android System WebView oder Chrome), die auf jedem aktuellen Handy vorhanden ist.
Es wird jeweils nur eine Prüfung gleichzeitig ausgeführt.

## Gut zu wissen

- **Speicherplatz.** Im eigenen Speicher der App braucht ein einsortierter Film keinen zusätzlichen Platz: Download und
  Bibliothek teilen sich eine Datei. Auf einer microSD-Karte oder einem USB-Laufwerk geht das nicht, dort belegt ein Film
  doppelt so viel Platz, solange qBittorrent ihn teilt. qBittorrent hört damit auf, sobald es so viel gegeben wie genommen
  hat, spätestens nach drei Tagen; danach wird der fertige Download entfernt. Hast du qBittorrent vor 0.2.0 installiert, stelle
  das selbst ein (Options → BitTorrent → Seeding Limits). Verlangt eine Seite, dass du länger teilst, erhöhe es dort.
- **API-Schlüssel.** Der Schlüssel jeder App steht unter Settings → General. Tippe im Terminal `alpine` und dann
  `/usr/local/lib/homedroid/media-stack keys`, um alle zu sehen.
- **Updates.** Diese Apps aktualisieren sich nicht selbst; ihr integrierter Updater ist deaktiviert. Nutze
  **Aktualisieren** bei der App in Super Homedroid, wenn ein neues Super-Homedroid-Release neuere Versionen mitbringt.
- **qBittorrent-Login.** Seine Web-Oberfläche verlangt bei jeder Verbindung ein Passwort, auch vom
  Handy selbst. Super Homedroid erzeugt eines (Benutzer `admin`), zeigt es auf der qBittorrent-Karte an und nutzt
  es für Radarr, Sonarr, Lidarr, Prowlarr und den Befehl `torrent`. Wenn du es in qBittorrent änderst, trage das
  neue in `/var/lib/qbittorrent/.homedroid-webui` und in den Download-Client-Einstellungen dieser Apps ein.
- **Neu verbinden.** Damit Super Homedroid eine Verbindung erneut herstellt, lösche im Terminal die Verbindungsmarkierung
  und warte ein paar Minuten, zum Beispiel
  `rm /var/lib/radarr/.homedroid-linked-qbittorrent` für Radarrs qBittorrent-Verbindung.
- **Von außerhalb deines Zuhauses.** Über Tailscale funktionieren die Apps wie zu Hause. Stelle
  Prowlarr, Radarr, Sonarr oder Lidarr nicht über einen Cloudflare-Tunnel im Internet bereit; Seerr ist die App, die
  für andere zugänglich gemacht werden soll.

Nutze diese Apps nur für Inhalte, die du herunterladen darfst.
