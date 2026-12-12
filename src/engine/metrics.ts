import type { Aktivitaet, Tageswerte } from "./types";
import type { RegelKonfig } from "./config";
import { plusTage } from "./datum";

const LAUFSPORT = new Set(["lauf", "trail", "laufband_steigung"]);
export const istLauf = (sport: string) => LAUFSPORT.has(sport);

/** Last einer Einheit: Edwards-TRIMP aus Zeit in HF-Zonen, sonst RPE x Minuten, sonst Annahme Zone 2. */
export function last(a: Aktivitaet, k: RegelKonfig): { wert: number; methode: "trimp" | "rpe" | "annahme" } {
  if (a.zonenSekunden && a.zonenSekunden.some((s) => s > 0)) {
    const wert = a.zonenSekunden.reduce((sum, s, i) => sum + (s / 60) * (i + 1), 0);
    return { wert, methode: "trimp" };
  }
  if (a.rpe) return { wert: a.rpe * a.dauerMin * k.srpeFaktor, methode: "rpe" };
  return { wert: a.dauerMin * 2, methode: "annahme" };
}

/** Mechanische Laufbelastung: km + Hm bergab / 100. Rad und Stepper zählen nicht. */
export function laufMech(a: Aktivitaet): number {
  if (!istLauf(a.sport)) return 0;
  return (a.distanzKm ?? 0) + (a.hmAb ?? 0) / 100;
}

export interface Acwr { akut: number; chronisch: number; verhaeltnis: number | null }

/** Akut = Summe der 7 Tage vor `datum`, chronisch = Summe der 28 Tage vor `datum` / 4. */
export function acwr(akts: Aktivitaet[], datum: string, wert: (a: Aktivitaet) => number): Acwr {
  const von7 = plusTage(datum, -7), von28 = plusTage(datum, -28);
  let akut = 0, summe28 = 0;
  for (const a of akts) {
    if (a.datum >= datum || a.datum < von28) continue;
    const w = wert(a);
    summe28 += w;
    if (a.datum >= von7) akut += w;
  }
  const chronisch = summe28 / 4;
  return { akut, chronisch, verhaeltnis: chronisch > 0 ? akut / chronisch : null };
}

export interface Baseline { mittel: number; sd: number; n: number }

/** Mittelwert und Standardabweichung der 28 Tage vor `datum` (heute nicht enthalten). */
export function baseline(tw: Tageswerte[], datum: string, feld: "hrv" | "ruhepuls" | "schlafS"): Baseline | null {
  const von = plusTage(datum, -28);
  const werte = tw.filter((t) => t.datum < datum && t.datum >= von && t[feld] != null).map((t) => t[feld] as number);
  if (werte.length === 0) return null;
  const mittel = werte.reduce((s, v) => s + v, 0) / werte.length;
  const sd = Math.sqrt(werte.reduce((s, v) => s + (v - mittel) ** 2, 0) / Math.max(1, werte.length - 1));
  return { mittel, sd, n: werte.length };
}
