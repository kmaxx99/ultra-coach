// Daten laden, Plan zusammensetzen, Empfehlung berechnen. Kein DOM hier.
import type { Aktivitaet, CheckIn, Einheit, Empfehlung, Status, Tageswerte } from "../engine/types";
import { STANDARD_KONFIG, type RegelKonfig } from "../engine/config";
import { empfehle } from "../engine/decide";
import { einheitAm, planeWocheUm } from "../engine/replan";
import { plusTage } from "../engine/datum";
import { gesamtPlan } from "../plan/macroplan";
import { alle, hole, speichere } from "./db";

export interface Daten {
  checkins: CheckIn[];
  tageswerte: Tageswerte[];
  aktivitaeten: Aktivitaet[];
  plan: Einheit[];
  empfehlungen: Empfehlung[];
  konfig: RegelKonfig;
}

/** Heutiges Datum in Ortszeit. Für Tests: ?datum=YYYY-MM-DD in der Adresse. */
export function heute(): string {
  const p = new URLSearchParams(location.search).get("datum");
  if (p && /^\d{4}-\d{2}-\d{2}$/.test(p)) return p;
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Makroplan plus gespeicherte Änderungen (Status, verschobene Einheiten). */
export function mischePlan(basis: Einheit[], aenderungen: Einheit[]): Einheit[] {
  const nachId = new Map(basis.map((e) => [e.id, e]));
  for (const a of aenderungen) nachId.set(a.id, a);
  return [...nachId.values()].sort((a, b) => a.datum.localeCompare(b.datum) || a.id.localeCompare(b.id));
}

export async function ladeDaten(): Promise<Daten> {
  const [checkins, tageswerte, aktivitaeten, aenderungen, empfehlungen, k] = await Promise.all([
    alle<CheckIn>("checkin"), alle<Tageswerte>("tageswerte"), alle<Aktivitaet>("aktivitaet"),
    alle<Einheit>("plan"), alle<Empfehlung>("empfehlung"), hole<{ key: string; wert: RegelKonfig }>("einstellung", "konfig"),
  ]);
  return { checkins, tageswerte, aktivitaeten, plan: mischePlan(gesamtPlan(), aenderungen), empfehlungen, konfig: { ...STANDARD_KONFIG, ...(k?.wert ?? {}) } };
}

export const geplantAm = (d: Daten, datum: string) => einheitAm(d.plan, datum);

export async function berechneEmpfehlung(d: Daten, checkin: CheckIn): Promise<Empfehlung> {
  const datum = checkin.datum;
  const emp = empfehle({
    datum,
    geplant: geplantAm(d, datum),
    checkin,
    checkinsVorher: d.checkins.filter((c) => c.datum < datum),
    tageswerte: d.tageswerte,
    aktivitaeten: d.aktivitaeten,
    konfig: d.konfig,
  });
  await speichere("checkin", checkin);
  await speichere("empfehlung", emp);
  return emp;
}

/** Status einer Einheit setzen. Bei verpassten Einheiten wird die laufende Woche neu geordnet. */
export async function setzeStatus(e: Einheit, status: Status, heuteDatum: string): Promise<string[]> {
  await speichere("plan", { ...e, status });
  if (status !== "ausgelassen" && status !== "abgebrochen") return [];
  const frisch = await ladeDaten();
  const stichtag = e.datum >= heuteDatum ? plusTage(e.datum, 1) : heuteDatum;
  const vorher = new Map(frisch.plan.map((x) => [x.id, JSON.stringify(x)]));
  const { plan, aenderungen } = planeWocheUm(frisch.plan, stichtag);
  for (const x of plan) if (vorher.get(x.id) !== JSON.stringify(x)) await speichere("plan", x);
  return aenderungen.filter((t) => t.startsWith(e.datum));
}

export async function speichereAktivitaet(a: Aktivitaet): Promise<void> {
  await speichere("aktivitaet", a);
}
