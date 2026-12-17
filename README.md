# Schultage Countdown

<p align="center">
  <a href="https://jsee3.github.io/schultage-countdown-public/">
    <img src="assets/install-button.svg" alt="Installieren" width="220" height="56">
  </a>
</p>

Schultage Countdown ist eine kleine, installierbare Web-App (PWA) für Schülerinnen und Schüler in Deutschland. Sie zählt die realen Schultage bis zum selbst gewählten letzten Schultag herunter. Wochenenden, Ferien und gesetzliche Feiertage werden für das gewählte Bundesland automatisch ausgelassen.

Unter der großen Tageszahl erscheint außerdem ein Fun-Fact mit einem lockeren Spruch, zum Beispiel: „In dieser Zeit könntest du 252× eine IKEA-MALM-Kommode mit 4 Schubladen allein aufbauen.“ Die 150 Fakten werden zufällig ausgewählt und bei jedem Tageswechsel oder über den Refresh-Button neu berechnet.

## Installation

- **Computer:** Website im Browser öffnen; keine Installation nötig.
- **iPhone:** Website in Safari öffnen → **Installieren** → **Teilen** → **Zum Home-Bildschirm** → **Hinzufügen**.
- **Android:** Website öffnen → **Installieren** → **App installieren** oder **Zum Startbildschirm hinzufügen**.

## Funktionen

- Bundesland und letzten Schultag im Setup wählen; die Auswahl wird im Cookie gespeichert.
- Ferien und Feiertage live über die API von schulferiendaten.de laden: alle 16 Bundesländer, aktuell 2025–2030. Neue Jahre erscheinen automatisch, sobald die Quelle sie veröffentlicht.
- Tageszahl, Fun-Facts und Tageswechsel in `Europe/Berlin`.
- PWA-Manifest, Safe-Area-Unterstützung und lokale Fonts.
- Keine Hardcodierung von Ferien, Feiertagen oder der Tageszahl.

## Hosting

Die Website läuft über GitHub Pages: [Website öffnen](https://jsee3.github.io/schultage-countdown-public/). Die App ist eine statische Website ohne Build-Schritt; GitHub Pages veröffentlicht direkt aus dem Branch `main` und dem Ordner `/`.

## Datenquelle

Ferien- und Feiertagsdaten: [schulferiendaten.de](https://schulferiendaten.de/). Die Quellenangabe in Setup und Info-Sheet sollte sichtbar bleiben. Die Daten werden live geladen und nicht im Repository gespeichert.

## Schrift

Instrument Sans unter SIL Open Font License. Die Lizenz liegt unter `assets/fonts/OFL-InstrumentSans.txt`.
