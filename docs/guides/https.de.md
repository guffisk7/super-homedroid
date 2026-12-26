# HTTPS und Anmeldung in zwei Schritten

Ohne HTTPS kann jeder im selben WLAN mitlesen, was dein Browser an das Handy schickt, auch das Dashboard-Passwort.
Super Homedroid antwortet ohne Einrichtung am Handy auch über HTTPS. Jedes Gerät, mit dem du es nutzt, braucht einmalig
einen Schritt.

## Einschalten

1. Öffne im Dashboard **Einstellungen → Sichere Verbindung** und lade das Zertifikat herunter.
2. Installiere es auf diesem Gerät. Die Schritte für Android, iPhone, Windows, Mac und Linux stehen unter dem Knopf.
3. Öffne die sichere Adresse: dieselbe mit `https://`, zum Beispiel `https://192.168.1.23:8800`.
4. Von dort aus kannst du **Nur HTTPS** einschalten. Die alte Adresse führt dann zur sicheren, und alle
   anderen Browser müssen sich neu anmelden.

Ob es das richtige Zertifikat ist, siehst du am Fingerabdruck: Vergleiche ihn mit dem in der Handy-App in den
Einstellungen unter „HTTPS-Zertifikat“.

Du kannst das Zertifikat auch weglassen: Dann warnt dich der Browser, und du kannst trotzdem fortfahren. Das schützt vor
Mitlesen, aber nicht vor jemandem, der sich als dein Handy ausgibt.

## Apps

Jede laufende App mit einer Webseite antwortet auch über HTTPS, auf ihrem Port plus 20000: Jellyfin auf 8096 ist
`https://<phone-ip>:28096`. Apps hinter einer Anmeldung von Super Homedroid (etwa Syncthing) nutzen für beides ihren
eigenen Port. Ein über HTTPS geöffnetes Dashboard verlinkt von selbst auf diese Adressen.

Actual Budget und Vaultwarden funktionieren nur über HTTPS; ihre Karten öffnen immer die sichere Adresse.

## Ist das Zertifikat sicher?

Das Handy erstellt eine eigene Zertifizierungsstelle, deren Schlüssel es nie verlässt. Sie ist auf private Adressen
(etwa `192.168.x.x`, `10.x.x.x` und die von Tailscale) und Heimnamen wie `.local` und `.lan` beschränkt. Browser lehnen
sie für jede Website ab, sie kann sich also nicht als deine Bank ausgeben.

Beim Deinstallieren von Super Homedroid wird sie gelöscht. Entferne nach einer Neuinstallation das alte Zertifikat von
deinen Geräten und installiere das neue.

## Anmeldung in zwei Schritten

In den Einstellungen des Dashboards kannst du festlegen, dass nach dem Passwort ein Code aus einer Authenticator-App
verlangt wird.

- Richte sie von der sicheren Adresse aus ein (siehe oben), damit niemand im Netzwerk den Schlüssel hinter dem QR-Code sieht.
- Du bekommst zehn Wiederherstellungscodes. Jeder gilt einmal. Bewahre sie nicht nur auf dem Handy auf.
- Auf der Anmeldeseite kannst du einen Browser für 30 Tage davon ausnehmen.
- Beim Einschalten werden alle anderen Browser abgemeldet. Skripte können das Passwort nicht mehr verwenden: Erstelle
  dafür ein API-Token.
- Betrachter werden nicht nach einem Code gefragt; sie können nichts ändern.
- Alles verloren? Schalte sie in den Einstellungen der Handy-App aus.

Sie gilt für das Dashboard und für die Anmeldungen, die Super Homedroid vor Apps setzt. Für SSH und für Apps mit eigener
Anmeldung gilt sie nicht.
