# Klavier

Private Übungsseite unter `/klavier-k7m3`. Sie ist nirgends verlinkt, steht nicht in der Sitemap und trägt `noindex`. Das Repository ist aber öffentlich: Wer den Code liest, findet die Adresse. Es liegen dort keine persönlichen Daten, der Übungsstand bleibt im Browser (`localStorage`, mit Sicherung als Datei).

## Was sie übt

| Taste | Übung | Fortschritt |
|---|---|---|
| Finger | Jazzige Muster statt Hanon, jede Hand einzeln | 22 Schritte. Das Tempo bleibt im Durchgang gleich und steigt erst nach einem sauberen Durchgang |
| Akkorde | Name erscheint, du greifst | 10 Stufen von Dreiklang bis alteriert, gemessen in Sekunden pro Tonart |
| Loop | Akkordfolgen im Takt verbinden | 9 Folgen in 3 Rhythmen, je 4 Tonarten |
| Echo | Lick hören und nachspielen | 18 Licks, nach Gehör durch die Tonarten |
| Solo | Frei spielen mit einer Aufgabe | 13 Aufgaben, je 3 Tonarten |

Eine Runde mischt kurze Blöcke von etwa 80 Sekunden und endet immer mit einem Solo. Die schwächste Tonart wird zur Tonart des Tages und zählt doppelt.

## Eingänge

- **Audio-Eingang:** Interface oder Mikrofon, mit Wahl von Gerät und Kanal. Die App gibt die gespielten Töne nicht wieder, weil man sich über das Interface schon hört. Ohne Kopfhörer hört sie ihre eigene Begleitung mit.
- **MIDI:** Chrome und Edge. Safari kann kein Web-MIDI.
- **Bildschirm und Computertastatur:** Zum Ausprobieren.

Die Verzögerung des Eingangs lernt die App aus den ersten Durchgängen und rechnet sie heraus.

`detect.js` erklärt das Spektrum als Mischung von Tonvorlagen. Gemessen mit Aufnahmen eines Yamaha-Flügels ([Paket](https://www.npmjs.com/package/@audio-samples/piano-mp3-velocity8), nicht im Repository), je 672 künstlich zusammengesetzte Akkorde: 95% der richtigen Akkorde beim ersten Hinhören erkannt, 3% der Akkorde mit einem falschen Ton durchgelassen, 9% der Akkorde mit einem fehlenden Ton. In zehn einstimmigen Läufen ab C4 mit Tempo 56 bis 120 stimmten alle 160 Töne. Unter C4 wird oft die Oktave verwechselt, deshalb zählt beim Audio-Eingang nur der Tonname. Mit gehaltenem Pedal, verstimmten Klavieren und in halligen Räumen ist nichts gemessen.

## Warum so

- Improvisation greift stark auf geübte Muster zurück. In 48 Soli von Charlie Parker beginnt bei 82.6% der Töne ein wiederkehrendes Muster aus vier Intervallen ([Norgaard 2014](https://scholarworks.gsu.edu/music_facpub/78)). Daher kurze Licks nach Gehör durch alle Tonarten.
- Der Schwierigkeitsgrad zielt grob auf vier von fünf Versuchen, die gelingen. Eine Modellrechnung nennt 85% ([Wilson et al. 2019](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC6831579/)). Sie stammt nicht aus dem Klavierunterricht.
- Gleichmässiges Üben überträgt sich besser auf neue Tempi als schwankendes ([Caramiaux et al. 2018](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC5832267/)). Daher ein festes Tempo pro Durchgang.
- Gemischte Blöcke statt eines langen: Die Belege bei Musikern sind durchzogen ([Carter und Grahn 2016](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC4989027/)). Gewählt vor allem, weil es kurzweiliger ist.
- Akkordtöne und Ziele auf Terz und Septime kommen vor Skalen ([Berklee](https://www.berklee.edu/berklee-today/summer-2000/Chord-Tone)).
- Linkshändige spielen auf dem normalen Klavier nicht schlechter ([Überblick](https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2023.1124508/full)). Die App misst beide Hände getrennt und nimmt jeweils die schwächere dran. Eine Solo-Aufgabe gehört der linken Hand.

Die Folgen und Licks sind eigene, in der Farbe von Dijon, Mk.gee und Nourished by Time: Major 7, Moll 9, Slash-Akkorde, ♭VII und viel Platz. Es sind keine Transkriptionen.

## Aufbau

Reine ES-Module ohne Build-Schritt. `theory.js`, `content.js`, `judge.js`, `progress.js` und `detect.js` kommen ohne DOM aus und sind in `tests/klavier.test.ts` abgedeckt, der Ablauf im Browser in `tests/klavier.browser.ts`. Neue Licks, Loops, Muster und Aufgaben gehören in `content.js`.
