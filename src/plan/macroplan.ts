// Makroplan aus Meilenstein 3 (freigegeben). Eine Zeile je Woche, Wochen beginnen montags.
// Aus jeder Woche erzeugt `wochenEinheiten` die Tage nach Nunos Verfügbarkeit:
// Mo Ruhe · Di Rad + Kraft · Mi Laufband mit Steigung · Do Stepper + Kraft · Fr Ruhe · Sa locker hügelig · So lang hügelig.
import type { Einheit } from "../engine/types";
import { plusTage } from "../engine/datum";

export interface PlanWoche {
  nr: number;
  start: string;          // Montag
  phase: string;
  stunden: number;
  laufKm: number;
  hmAuf: number;
  hmAb: number;
  stepperHm: number;
  laengsteMin: number;
  schluessel: number;     // Anzahl Schlüsseleinheiten
  test?: "ftp_rad" | "schwelle_lauf";
  rennwoche?: boolean;
}

export const RENNTAG = "2027-05-01";

export const MAKROPLAN: PlanWoche[] = [
  { nr: 1, start: "2026-12-14", phase: "Wiedereinstieg", stunden: 3.5, laufKm: 8, hmAuf: 100, hmAb: 50, stepperHm: 300, laengsteMin: 60, schluessel: 0 },
  { nr: 2, start: "2026-12-21", phase: "Wiedereinstieg", stunden: 4, laufKm: 11, hmAuf: 150, hmAb: 100, stepperHm: 400, laengsteMin: 75, schluessel: 0 },
  { nr: 3, start: "2026-12-28", phase: "Wiedereinstieg", stunden: 4.5, laufKm: 14, hmAuf: 250, hmAb: 150, stepperHm: 500, laengsteMin: 90, schluessel: 1, test: "ftp_rad" },
  { nr: 4, start: "2027-01-04", phase: "Entlastung", stunden: 3.5, laufKm: 10, hmAuf: 150, hmAb: 100, stepperHm: 300, laengsteMin: 60, schluessel: 1, test: "schwelle_lauf" },
  { nr: 5, start: "2027-01-11", phase: "Grundlage", stunden: 5.5, laufKm: 18, hmAuf: 400, hmAb: 250, stepperHm: 600, laengsteMin: 120, schluessel: 1 },
  { nr: 6, start: "2027-01-18", phase: "Grundlage", stunden: 6, laufKm: 22, hmAuf: 550, hmAb: 350, stepperHm: 700, laengsteMin: 135, schluessel: 2 },
  { nr: 7, start: "2027-01-25", phase: "Grundlage", stunden: 6.5, laufKm: 26, hmAuf: 700, hmAb: 450, stepperHm: 800, laengsteMin: 150, schluessel: 2 },
  { nr: 8, start: "2027-02-01", phase: "Entlastung", stunden: 4.5, laufKm: 19, hmAuf: 450, hmAb: 300, stepperHm: 500, laengsteMin: 100, schluessel: 1 },
  { nr: 9, start: "2027-02-08", phase: "Allgemein", stunden: 7.5, laufKm: 30, hmAuf: 900, hmAb: 600, stepperHm: 1000, laengsteMin: 150, schluessel: 2 },
  { nr: 10, start: "2027-02-15", phase: "Allgemein", stunden: 8, laufKm: 34, hmAuf: 1100, hmAb: 800, stepperHm: 1000, laengsteMin: 165, schluessel: 2 },
  { nr: 11, start: "2027-02-22", phase: "Allgemein", stunden: 8.5, laufKm: 38, hmAuf: 1300, hmAb: 1000, stepperHm: 1200, laengsteMin: 180, schluessel: 2 },
  { nr: 12, start: "2027-03-01", phase: "Entlastung + Kontrollpunkt 1", stunden: 6, laufKm: 28, hmAuf: 900, hmAb: 700, stepperHm: 800, laengsteMin: 180, schluessel: 1 },
  { nr: 13, start: "2027-03-08", phase: "Spezifisch", stunden: 9, laufKm: 42, hmAuf: 1500, hmAb: 1200, stepperHm: 1200, laengsteMin: 180, schluessel: 2 },
  { nr: 14, start: "2027-03-15", phase: "Spezifisch", stunden: 9.5, laufKm: 46, hmAuf: 1700, hmAb: 1400, stepperHm: 1400, laengsteMin: 180, schluessel: 2 },
  { nr: 15, start: "2027-03-22", phase: "Kontrollpunkt 2", stunden: 10, laufKm: 50, hmAuf: 1900, hmAb: 1600, stepperHm: 1200, laengsteMin: 360, schluessel: 2 },
  { nr: 16, start: "2027-03-29", phase: "Entlastung (Ostern)", stunden: 6.5, laufKm: 35, hmAuf: 1200, hmAb: 1000, stepperHm: 800, laengsteMin: 180, schluessel: 1 },
  { nr: 17, start: "2027-04-05", phase: "Spitze", stunden: 10, laufKm: 52, hmAuf: 2100, hmAb: 1800, stepperHm: 1000, laengsteMin: 420, schluessel: 2 },
  { nr: 18, start: "2027-04-12", phase: "Taper", stunden: 8, laufKm: 38, hmAuf: 1400, hmAb: 1200, stepperHm: 800, laengsteMin: 180, schluessel: 2 },
  { nr: 19, start: "2027-04-19", phase: "Taper", stunden: 6, laufKm: 26, hmAuf: 800, hmAb: 600, stepperHm: 400, laengsteMin: 120, schluessel: 1 },
  { nr: 20, start: "2027-04-26", phase: "Rennwoche", stunden: 3, laufKm: 12, hmAuf: 200, hmAb: 100, stepperHm: 0, laengsteMin: 0, schluessel: 0, rennwoche: true },
];

const auf5 = (n: number) => Math.max(0, Math.round(n / 5) * 5);

function einheit(datum: string, teil: Omit<Einheit, "id" | "datum" | "status" | "herkunft">): Einheit {
  return { id: `${datum}-${teil.sport}`, datum, status: "geplant", herkunft: "makroplan", ...teil };
}

function intervalle(w: PlanWoche): string[] {
  if (w.phase.startsWith("Grundlage") || w.phase.startsWith("Entlastung")) return ["15 min Einlaufen Z1-Z2", "5 x 4 min Z3 bei 8-10 % Steigung, 2 min locker", "10 min Auslaufen"];
  if (w.phase.startsWith("Taper")) return ["15 min Einlaufen", "4 x 4 min Z4 bei 10 % Steigung, 3 min locker", "10 min Auslaufen"];
  return ["15 min Einlaufen Z1-Z2", "5 x 6 min Z4 bei 10-12 % Steigung, 3 min locker", "10 min Auslaufen"];
}

/** Erzeugt die 7 Tage einer Planwoche. Deterministisch: gleiche Woche, gleiche Einheiten. */
export function wochenEinheiten(w: PlanWoche): Einheit[] {
  const tag = (i: number) => plusTage(w.start, i);
  const ruhe = (i: number) => einheit(tag(i), { sport: "ruhe", titel: "Ruhetag", dauerMin: 0, zone: "-", istSchluessel: false });

  if (w.rennwoche) {
    return [
      ruhe(0),
      einheit(tag(1), { sport: "rad", titel: "Rad locker", dauerMin: 45, zone: "Z1-Z2", istSchluessel: false }),
      einheit(tag(2), { sport: "laufband_steigung", titel: "Laufband locker mit 4 kurzen Steigerungen", dauerMin: 30, zone: "Z1-Z2", istSchluessel: false, distanzKm: 5 }),
      einheit(tag(3), { sport: "lauf", titel: "Locker 20 min", dauerMin: 20, zone: "Z1", istSchluessel: false, distanzKm: 3.5 }),
      ruhe(4),
      einheit(tag(5), { sport: "trail", titel: "Rennen: Oh Meu Deus 100K", dauerMin: 960, zone: "Z1-Z2", istSchluessel: true, distanzKm: 100, ziel: "Finish unter 16 h" }),
      ruhe(6),
    ];
  }

  const gesamt = w.stunden * 60;
  const so = w.laengsteMin;
  const sa = w.nr <= 4 ? 40 : 60;
  const mitte = auf5(Math.max(30, (gesamt - so - sa) / 3));
  const zweiSchluessel = w.schluessel >= 2;
  const soSchluessel = w.schluessel >= 1 && w.test !== "ftp_rad" && w.test !== "schwelle_lauf";

  const di = w.test === "ftp_rad"
    ? einheit(tag(1), { sport: "rad", titel: "Rad: FTP-Test (20 min)", dauerMin: Math.max(mitte, 60), zone: "Z4", istSchluessel: true, struktur: ["20 min Einfahren mit 3 kurzen Steigerungen", "5 min hart, 5 min locker", "20 min so gleichmäßig hart wie möglich", "10 min Ausfahren"], ziel: "FTP bestimmen" })
    : einheit(tag(1), { sport: "rad", titel: "Rad locker + Kraft", dauerMin: mitte, zone: "Z1-Z2", istSchluessel: false, struktur: ["Rad Z1-Z2", "Kraft 20 min (Beine, Rumpf)"] });

  const mi = w.test === "schwelle_lauf"
    ? einheit(tag(2), { sport: "laufband_steigung", titel: "Laufband: Schwellentest 30 min", dauerMin: Math.max(mitte, 50), zone: "Z4", istSchluessel: true, struktur: ["15 min Einlaufen", "30 min gleichmäßig hart bei 1 % Steigung", "5 min Auslaufen"], ziel: "Schwellenpuls bestimmen" })
    : zweiSchluessel
      ? einheit(tag(2), { sport: "laufband_steigung", titel: "Laufband: Bergintervalle", dauerMin: mitte, zone: /^(Grundlage|Entlastung)/.test(w.phase) ? "Z3" : "Z4", istSchluessel: true, struktur: intervalle(w), distanzKm: Math.round(w.laufKm * 0.2) })
      : einheit(tag(2), { sport: "laufband_steigung", titel: "Laufband locker mit Steigung", dauerMin: mitte, zone: "Z1-Z2", istSchluessel: false, distanzKm: Math.round(w.laufKm * 0.2) });

  const doEinheit = einheit(tag(3), { sport: "stepper", titel: "Stepper + Kraft", dauerMin: mitte, zone: "Z1-Z2", istSchluessel: false, hmAuf: w.stepperHm, struktur: [`Stepper Z1-Z2, ca. ${w.stepperHm} Hm`, "Kraft 20 min (Beine, Rumpf)"] });
  const saEinheit = einheit(tag(5), { sport: "trail", titel: "Locker hügelig", dauerMin: sa, zone: "Z1-Z2", istSchluessel: false, distanzKm: Math.round(w.laufKm * 0.25), hmAuf: auf5(w.hmAuf * 0.3) });
  const soEinheit = einheit(tag(6), {
    sport: "trail", titel: soSchluessel ? "Langer Lauf hügelig" : "Längerer Lauf hügelig", dauerMin: so, zone: "Z1-Z2", istSchluessel: soSchluessel,
    distanzKm: Math.round(w.laufKm * 0.55), hmAuf: auf5(w.hmAuf * 0.6),
    ziel: so >= 150 ? "60-90 g Kohlenhydrate pro Stunde üben" : undefined,
  });

  return [ruhe(0), di, mi, doEinheit, ruhe(4), saEinheit, soEinheit];
}

export function wocheZu(datum: string): PlanWoche | undefined {
  return MAKROPLAN.find((w) => datum >= w.start && datum < plusTage(w.start, 7));
}

export function gesamtPlan(): Einheit[] {
  return MAKROPLAN.flatMap(wochenEinheiten);
}
