# Regeln der Tagessteuerung

Die Engine (`src/engine/decide.ts`) prüft jeden Morgen die Regeln in dieser Reihenfolge.
Jede Regel, die greift, steht mit ihren konkreten Werten in der Empfehlung.
Alle Schwellen stehen in `src/engine/config.ts` und werden später in den Einstellungen änderbar.

| # | Regel | Schwelle (Standard) | Wirkung | Begründung |
|---|---|---|---|---|
| 1 | Brustschmerz oder Herzrasen in Ruhe | angegeben | kein Training, Arzthinweis | Warnzeichen, keine Trainingsfrage |
| 1 | Fieber | angegeben | Ruhetag, Arzthinweis | Training mit Fieber belastet das Herz |
| 1 | Krankheit deutlich | angegeben | Ruhetag | Auftrag 4.3 |
| 2 | gleicher Schmerzort an Tagen in Folge | 3 Tage | Laufpause, Arzthinweis | Auftrag, medizinische Regeln |
| 3 | Krankheit leicht | – | höchstens 45 min Zone 1, keine Intensität | Auftrag 4.3 |
| 4 | Schmerzstärke | ab 7/10 | Ruhetag | Bei starkem Schmerz ist auch Ausweichsport unsicher |
| 4 | Schmerzstärke oder Schwachstelle | ab 4/10, oder jeder Schmerz am Knie | kein Laufen; Rad oder Stepper nur schmerzfrei | Auftrag 4.3, Knie ist bekannte Schwachstelle |
| 5 | HRV unter Mittel − 1 SD **und** Ruhepuls über Mittel + 5 | Vergleich mit den 28 Tagen davor | Regeneration: höchstens 45 min Rad Zone 1 oder Ruhetag | Auftrag 4.3 |
| 5 | nur eines der beiden Signale | wie oben | keine Intensität, Umfang −30 % | Auftrag 4.3 |
| 6 | Gesamtbelastung 7 Tage / (28 Tage ÷ 4) | über 1,3 | Umfang −25 % | Auftrag 4.3, übliche ACWR-Grenze |
| 7 | Laufbelastung (km + Hm bergab ÷ 100), Gesamt in Ordnung | über 1,3 | Rad oder Stepper statt Laufen | Auftrag 4.3; Bergab-Meter belasten Knie und Sehnen am stärksten |
| 8 | Schlaf | unter 6 h in 2 Nächten in Folge | keine Schlüsseleinheit | Auftrag 4.3 |
| 9 | Beine | 2/5 oder schlechter | kein Laufen, nur Zone 1 | Auftrag, Szenario 2 |
| 9 | Motivation oder Gefühl-Regler | Motivation 1–2/5, Regler 25 oder tiefer | keine Intensität, Umfang −30 % | wie ein einzelnes Warnsignal behandelt |
| 10 | Zeitbudget | angegeben | Einheit auf das Budget gekürzt | Auftrag, Check-in |
| 11 | Datenlage | kein Check-in oder weniger als 14 Tage Vergleichswerte | vorsichtig, keine Schlüsseleinheit, sichtbarer Hinweis | Auftrag 4.3 |
| 12 | alles grün und Schlüsseleinheit fällig | – | Schlüsseleinheit wie geplant | Auftrag 4.3 |

## Wie die Wirkungen zusammenspielen

- Ruhetag schlägt alles.
- Regeneration ersetzt die geplante Einheit durch Rad Zone 1, höchstens 45 min.
- Fällt eine Schlüsseleinheit weg, wird sie zu einer lockeren Einheit von höchstens 90 min.
- „Kein Laufen“ macht aus einem Lauf eine lockere Radeinheit gleicher Dauer.
- Umfangskürzungen multiplizieren sich, aber nie unter 50 % der geplanten Dauer.
- Geplante Ruhetage bleiben Ruhetage.

## Belastung

- Last einer Einheit: Edwards-TRIMP aus der Zeit in den Garmin-Pulszonen (Minuten × Zonennummer).
- Ohne Pulszonen gilt RPE × Minuten × 0,5, ohne RPE die Annahme Zone 2 (Minuten × 2).
- Der heutige Tag zählt nie mit.

## Umplanung der Woche (`src/engine/replan.ts`)

- Nur die laufende Woche wird verändert, alle anderen Wochen bleiben wie im Makroplan.
- Verpasste lockere Einheiten werden nicht nachgeholt.
- Eine verpasste Schlüsseleinheit rutscht auf den nächsten lockeren Trainingstag der Woche, wenn daneben keine andere Schlüsseleinheit liegt. Die lockere Einheit dort entfällt.
- Gibt es keinen solchen Tag, entfällt die Schlüsseleinheit. Nichts wird verdichtet.

## Tests

`npm test` prüft die 6 Szenarien aus dem Auftrag und 29 weitere Fälle (`test/engine.test.ts`).
