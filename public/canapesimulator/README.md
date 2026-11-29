# Canapé-Simulator

Ein Kochsimulator im Browser: Unterlage wählen, Aufstrich mit dem Messer verstreichen, Zutaten aufs Canapé ziehen, Getränke drüberleeren, flambieren, mit dem Hammer draufhauen und das Ergebnis in einem Setting fotografieren. Die Beläge haben echte Physik, sie rutschen, kippen und fallen von zu hohen Türmen. Mit dem Spiessli lässt sich ein Turm fixieren.

Die Seite liegt unter `public/canapesimulator/`. Vite kopiert den Ordner unverändert nach `dist`, auf wobillig.ch ist sie unter `/canapesimulator/` erreichbar. Es gibt keinen eigenen Build-Schritt. `<base href="/canapesimulator/">` in `index.html` sorgt dafür, dass die relativen Pfade auch ohne Schrägstrich am Ende stimmen (`trailingSlash: false` in `vercel.json`).

## Funktionen

- **Unterlagen:** Baguette, Toast-Dreieck, Blini, Cracker, Pumpernickel, Gurkenscheibe.
- **Aufstriche:** zehn Sorten, mit dem Messer gestrichen. Mehrere Striche decken besser.
- **Beläge:** 28 Zutaten von Rauchlachs bis Blattgold, dazu das Spiessli.
- **Drüberleeren:** Orangenlimo, Cola, Eistee, Rotwein, Prosecco, Milch, Kafi, Himbeersirup. Das Brot saugt sich voll, verfärbt sich, sackt ein und wird rutschig. Was nicht mehr reingeht, wird zur Pfütze.
- **Hammer:** drückt Beläge platt, schleudert die Umgebung weg, macht Risse ins Brot und Krümel.
- **Brenner:** bräunt und verkohlt, Käse schmilzt.
- **Fotomodus:** der rote Knopf öffnet die Settings Marmor, Spital, Hochzeit, Sterneküche, Kantine und Hundenapf. Das Foto landet mit Nummer, Zeit und einem Kellner-Urteil in der Sammlung.
- **Rückgängig:** über gespeicherte Zwischenstände, auch für Hammer, Brenner und Getränke.

## Teilen und Sammlung

«Link kopieren» packt das ganze Canapé (Unterlage, Striche, Flecken, Pfützen, Lage, Form und Zustand jeder Zutat, Spiessli, Kamerawinkel) komprimiert in den `#`-Teil der Adresse. Wer den Link öffnet, sieht genau dieses Canapé und kann weiter belegen. Die Sammlung liegt im `localStorage` des Browsers.

## Wettbewerb

Alle drei Tage startet eine Runde (Start: 28. November 2026, 00:00 Uhr Zürich). Jede Person reicht ein Canapé ein, die anderen wischen nach rechts (lecker) oder links (nein). Punkte = lecker minus nein. Nach Ablauf schreibt die erste Person, die vorbeischaut, den Sieger in die Ruhmeshalle.

Der Wettbewerb braucht einen gemeinsamen Speicher und eine Kennung pro Person. `js/contest.js` nutzt dafür die Laufzeit von Claude-Artefakten (`window.claude.use('db')` und `use('user')`). Auf wobillig.ch gibt es diese Laufzeit nicht, dort zeigt der Wettbewerb einen Hinweis statt der Runde. Für einen Wettbewerb direkt auf wobillig.ch müsste `Contest` an einen eigenen Speicher angeschlossen werden, zum Beispiel an den bestehenden Vercel-Blob-Store über eine API-Route.

## Aufbau

| Datei | Inhalt |
| --- | --- |
| `index.html` | Seite, Dialoge, Import-Map für three.js und cannon-es (jsDelivr, feste Versionen) |
| `style.css` | Gestaltung |
| `js/main.js` | Szene, Physik, Werkzeuge, Rückgängig, Fotomodus, Sammlung |
| `js/items.js` | Unterlagen, Beläge, Spiessli und Messer als 3D-Objekte mit Physikformen |
| `js/tools.js` | Getränke, Hammer, Brenner, Partikel |
| `js/settings.js` | Kulissen fürs Präsentationsfoto |
| `js/contest.js` | Runden, Einreichen, Wischen, Rangliste |
| `js/textures.js` | Alle Texturen, prozedural im Canvas gemalt (keine Bilddateien) |
| `js/share.js` | Zustand als Link codieren, lokale Sammlung |
| `js/sound.js` | Synthetische Geräusche |

Bibliotheken: [three.js](https://threejs.org) 0.170 für die Darstellung, [cannon-es](https://github.com/pmndrs/cannon-es) 0.20 für die Physik.
