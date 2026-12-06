# Eigener Speicher statt Vercel Blob

Die Community-Daten von wobillig (Preise, Bewertungs-Caches, Kategorien, Canapé-Wettbewerb, Wohnungs-Alarme, Bilder fehlgeschlagener Scans) liegen seit Dezember 2026 auf dem Exoscale-Server statt in Vercel Blob. Auf dem Hobby-Plan erlaubt Vercel Blob nur 10'000 Lese- und 2'000 Schreibzugriffe im Monat, wobillig braucht rund doppelt so viele.

`server.mjs` ist ein kleiner HTTP-Dienst ohne Abhängigkeiten. Er legt die Objekte als Dateien ab, liefert einen starken ETag (SHA-256 des Inhalts) und beachtet `If-Match` und `If-None-Match: *`. Damit erkennen die Lese-Ändern-Schreiben-Schleifen in `server/*.ts` gleichzeitige Änderungen wie bisher. Jede Anfrage braucht den Bearer-Token aus `STORE_TOKEN`.

`server/blob.mjs` in der App bietet denselben Ausschnitt wie `@vercel/blob` (`get`, `put`, `del`, `BlobPreconditionFailedError`). Sind `WOBILLIG_STORE_URL` und `WOBILLIG_STORE_TOKEN` gesetzt, geht alles an den eigenen Speicher, sonst an Vercel Blob. Der Blob-Store bleibt mit dem Vercel-Projekt verbunden, weil `BLOB_READ_WRITE_TOKEN` auch als HMAC-Schlüssel dient (Community-Sicherheit, Wohnungs-Alarme, Kartenwiederherstellung).

## Auf dem Server

Der Dienst läuft in `~/wobillig-store` (diese Dateien plus `.env` mit `STORE_TOKEN=…` und dem Ordner `data/`) auf `127.0.0.1:3200`. Caddy beantwortet `store.wobillig.ch` (`/etc/caddy/wobillig-store.caddy`).

```sh
cd ~/wobillig-store && docker compose up -d
curl -s http://127.0.0.1:3200/health
```

Gesichert wird `data/` vom nächtlichen `~/backup.sh` des Servers zusammen mit der formsly-Datenbank.

## Umgebungsvariablen

| Wo | Variable |
|---|---|
| Vercel, Projekt wobillig (Production, Preview, Development) | `WOBILLIG_STORE_URL=https://store.wobillig.ch`, `WOBILLIG_STORE_TOKEN` |
| GitHub-Secret | `WOBILLIG_STORE_TOKEN` (die URL steht in `community-backup.yml` und `deals.yml`) |
| `.env.local` für Skripte | beide, über `vercel env pull` |

## Umzug

1. Dienst starten, Variablen setzen.
2. `node --env-file=.env.local scripts/store-migrate.mjs` kopiert alle Objekte aus Vercel Blob.
3. Sofort danach neu deployen, damit die Funktionen die neuen Variablen sehen. Was zwischen Schritt 2 und 3 in Vercel Blob geschrieben wird, fehlt im neuen Speicher.
