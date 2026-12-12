// Alle Schwellenwerte der Regeln (Auftrag Abschnitt 4.3). Werden in den Einstellungen editierbar.
// Begründungen stehen in docs/regeln.md.

export interface RegelKonfig {
  schmerzKeinLaufenAb: number;        // Schmerz >= Wert: kein Laufen
  schmerzRuheAb: number;              // Schmerz >= Wert: Ruhetag
  schwachstellen: string[];           // Schmerz hier: kein Laufen, egal wie stark
  schmerzTageBisAbklaerung: number;   // gleicher Ort an n Tagen in Folge: Abklärung
  leichtKrankMaxMin: number;          // leichte Erkältung: max. Dauer Zone 1
  hrvSdFaktor: number;                // HRV < Baseline - Faktor * SD
  ruhepulsPlus: number;               // Ruhepuls > Baseline + Wert
  einSignalUmfangFaktor: number;      // nur ein Signal: Umfang * Faktor
  acwrGrenze: number;                 // Akut/Chronisch-Grenze
  acwrUmfangFaktor: number;           // ACWR gesamt zu hoch: Umfang * Faktor
  schlafMinH: number;                 // Schlaf unter x h ...
  schlafNaechte: number;              // ... in n Nächten in Folge: keine Schlüsseleinheit
  beineSchwerBis: number;             // Beine <= Wert: kein Laufen, keine Intensität
  gefuehlNiedrigBis: number;          // Regler <= Wert zählt wie ein Warnsignal
  baselineMinTage: number;            // weniger Tage: konservativ
  regenerationMaxMin: number;         // Regenerations-Einheit
  srpeFaktor: number;                 // RPE x Minuten x Faktor ~ TRIMP
  schluesselErsatzMaxMin: number;     // Schlüsseleinheit gestrichen: Ersatz höchstens so lang
  umfangMinFaktor: number;            // Umfang wird nie stärker gekürzt als auf diesen Anteil
}

export const STANDARD_KONFIG: RegelKonfig = {
  schmerzKeinLaufenAb: 4,
  schmerzRuheAb: 7,
  schwachstellen: ["knie"],
  schmerzTageBisAbklaerung: 3,
  leichtKrankMaxMin: 45,
  hrvSdFaktor: 1,
  ruhepulsPlus: 5,
  einSignalUmfangFaktor: 0.7,
  acwrGrenze: 1.3,
  acwrUmfangFaktor: 0.75,
  schlafMinH: 6,
  schlafNaechte: 2,
  beineSchwerBis: 2,
  gefuehlNiedrigBis: 25,
  baselineMinTage: 14,
  regenerationMaxMin: 45,
  srpeFaktor: 0.5,
  schluesselErsatzMaxMin: 90,
  umfangMinFaktor: 0.5,
};
