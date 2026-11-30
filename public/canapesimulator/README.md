# Canapé-Simulator

Ein Kochsimulator im Browser: Unterlage wählen, Aufstrich mit dem Messer verstreichen, Zutaten aufs Canapé ziehen, Getränke drüberleeren, flambieren, mit dem Hammer draufhauen und das Ergebnis in einem Setting fotografieren. Die Beläge haben echte Physik, sie rutschen, kippen und fallen von zu hohen Türmen. Mit dem Spiessli lässt sich ein Turm fixieren.

Die Seite liegt unter `public/canapesimulator/`. Vite kopiert den Ordner unverändert nach `dist`, auf wobillig.ch ist sie unter `/canapesimulator/` erreichbar. Es gibt keinen eigenen Build-Schritt. `<base href="/canapesimulator/">` in `index.html` sorgt dafür, dass die relativen Pfade auch ohne Schrägstrich am Ende stimmen (`trailingSlash: false` in `vercel.json`).

## Funktionen

- **Unterlagen:** Toast-Dreieck (Standard), Baguette, Blini, Cracker, Canapébrot, Pumpernickel, Gurkenscheibe.
- **Platten:** Holzbrett (Standard), Marmorplatte, Teller (mit Rand, an dem Beläge liegen bleiben), Schieferplatte. Die Platte steht auf einem gedeckten Tisch in einem Raum mit Fenster, Lampe, Geschirr, Weinflasche, Gläsern, Olivenschale und Kerze.
- **Aufstriche:** elf Sorten inklusive Meerrettichcreme, mit dem Messer gestrichen. Jeder Strich trägt mehr auf, bis zu gut einem Zentimeter; Beläge liegen auf dem Hügel.
- **Gelee:** gedrückt halten giesst Aspik über Brot, Aufstrich und alles, was auf dem Canapé liegt. Eine durchsichtige, glänzende Bernstein-Schicht umhüllt danach Brot und Beläge.
- **Beläge:** 31 Zutaten von Rauchlachs bis Blattgold, dazu Essiggurke, Rote Zwiebel, geriebener Meerrettich und das Spiessli. Lachs, Schinken und Salami sind dünne, biegsame Tranchen in verschiedenen Grössen; sie schmiegen sich an die Unterlage, sobald sie ruhen, und hängen über Kanten.
- **Drüberleeren** (am Ende der Leiste): Orangenlimo, Cola, Eistee, Rotwein, Prosecco, Milch, Kafi, Himbeersirup. Das Brot saugt sich voll, verfärbt sich, sackt ein und wird rutschig. Was nicht mehr reingeht, wird zur Pfütze.
- **Hammer:** drückt Beläge platt, schleudert die Umgebung weg, drückt eine Delle ins Brot und den Aufstrich und lässt Krümel fliegen (nur als Effekt, ohne Physik).
- **Brenner:** bräunt und verkohlt, Käse schmilzt.
- **Ansicht:** Ziehen auf der Platte, rechte Maustaste oder Shift+Ziehen, zwei Finger, oder die vier Knöpfe oben rechts. Funktioniert mit jedem Werkzeug, auch mit dem Messer.
- **Fotomodus:** der rote Knopf öffnet die Settings Apéro, Spital, Hochzeit, Sterneküche, Kantine und Hundenapf. Das Foto landet mit Nummer, Zeit und einem Kellner-Urteil in der Sammlung.
- **Neu:** ein Klick räumt alles ab, der Rückgängig-Pfeil holt es zurück.
- **Zurück-Geste:** schliesst offene Fenster und den Fotomodus, statt die Seite zu verlassen.
- **Rückgängig:** über gespeicherte Zwischenstände, auch für Hammer, Brenner, Gelee und Getränke.
- **Darstellung:** three.js mit Ambient Occlusion (GTAO), physikalischen Materialien mit Klarlack für feuchte und glasierte Oberflächen, prozeduralen Texturen mit Relief.

## Teilen und Sammlung

«Link kopieren» packt das ganze Canapé (Unterlage, Striche, Flecken, Pfützen, Lage, Form und Zustand jeder Zutat, Spiessli, Kamerawinkel) komprimiert in den `#`-Teil der Adresse. Wer den Link öffnet, sieht genau dieses Canapé und kann weiter belegen. Die Sammlung liegt im `localStorage` des Browsers.

## Wettbewerb

Alle drei Tage startet eine Runde (Start: 28. November 2026, 00:00 Uhr Zürich). Jede Person reicht ein Canapé ein, die anderen wischen nach rechts (lecker) oder links (nein). Punkte = lecker minus nein. Nach Ablauf schreibt die erste Anfrage, die vorbeikommt, den Sieger in die Ruhmeshalle.

Auf wobillig.ch läuft der Wettbewerb über `api/canape.ts` und `server/canape-contest.ts`:

- Speicher: der private Vercel-Blob-Store (`BLOB_READ_WRITE_TOKEN`). Pro Runde eine Datei `canape/<production|development>/runde-<n>.json`, dazu `ruhmeshalle.json` und die Fotos unter `fotos/`. Schreiben mit ETag, wie bei der Sternebewertung.
- Person: das signierte Cookie `wobillig-browser` (`server/browser-identity.ts`). Eine Einreichung pro Person und Runde, eine Stimme pro Person und Canapé. Höchstens drei Einreichungen pro Anschluss und Runde, IP-Adressen nur als HMAC.
- Fotos: nur JPEG mit 420 × 420 Pixeln, wie sie der Simulator macht, höchstens 160 kB. Ausgeliefert über `/api/canape?photo=<runde>-<id>`.
- Moderation: `DELETE /api/canape?round=<n>&entry=<id>` mit Basic Auth `admin:<MAP_REVIEW_PASSWORD>` blendet eine Einreichung aus.
- `COMMUNITY_WRITES_PAUSED=true` pausiert auch den Wettbewerb.

Im Claude-Artefakt nutzt `js/contest.js` stattdessen den Speicher der Artefakt-Laufzeit (`window.claude.use('db')`). Die Rundenlänge und der Start stehen an beiden Orten und müssen gleich bleiben.

## Bilder und Texturen

Die Vorschaubilder der Leiste (`thumbs/`) und die grossen Texturen für Holz, Marmor, Schiefer, Wand und Boden (`tex/`) liegen als Dateien bei, damit die Seite schnell startet. Erzeugt werden sie mit:

```sh
node scripts/canape-assets.mjs
```

Nach jeder neuen Zutat, Unterlage, Platte oder jedem neuen Getränk erneut ausführen. Passt `thumbs/index.json` nicht mehr zur Zutatenliste, rendert die Seite die Vorschaubilder selbst; fehlt eine Textur, berechnet sie diese selbst. Beides funktioniert, startet aber langsamer.

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `index.html` | Seite, Dialoge, Import-Map für three.js und cannon-es (jsDelivr, feste Versionen) |
| `style.css` | Gestaltung |
| `js/main.js` | Szene, Physik, Werkzeuge, Rückgängig, Fotomodus, Sammlung. Drehen: Ziehen auf der Platte, rechte Maustaste oder Shift, zwei Finger |
| `js/items.js` | Unterlagen, Beläge, Spiessli und Messer als 3D-Objekte mit Physikformen |
| `js/tools.js` | Getränke, Gelee, Hammer, Brenner, Partikel |
| `js/room.js` | Raum, gedeckter Tisch und die wählbaren Platten |
| `js/settings.js` | Kulissen fürs Präsentationsfoto |
| `js/contest.js` | Runden, Einreichen, Wischen, Rangliste |
| `js/textures.js` | Alle Texturen, prozedural im Canvas gemalt (keine Bilddateien) |
| `js/share.js` | Zustand als Link codieren, lokale Sammlung |
| `js/sound.js` | Synthetische Geräusche |

Bibliotheken: [three.js](https://threejs.org) 0.170 für die Darstellung, [cannon-es](https://github.com/pmndrs/cannon-es) 0.20 für die Physik.
