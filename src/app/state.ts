// Daten laden, Plan zusammensetzen, Empfehlung berechnen. Kein DOM hier.
import type { Aktivitaet, CheckIn, Einheit, Empfehlung, Status, Tageswerte } from "../engine/types";
import { STANDARD_KONFIG, type RegelKonfig } from "../engine/config";
import { empfehle } from "../engine/decide";
import { einheitAm, planeWocheUm } from "../engine/replan";
import { plusTage } from "../engine/datum";
import { gesamtPlan } from "../plan/macroplan";
import { alle, entferne, hole, speichere } from "./db";
import type { GarminDaten, HfZonen } from "./garmin";

export interface Daten {
  checkins: CheckIn[];
  tageswerte: Tageswerte[];
  aktivitaeten: Aktivitaet[];
  plan: Einheit[];
  empfehlungen: Empfehlung[];
  konfig: RegelKonfig;
  hfZonenVerlauf: (HfZonen & { datum: string })[];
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
  const [checkins, tageswerte, aktivitaeten, aenderungen, empfehlungen, k, z] = await Promise.all([
    alle<CheckIn>("checkin"), alle<Tageswerte>("tageswerte"), alle<Aktivitaet>("aktivitaet"),
    alle<Einheit>("plan"), alle<Empfehlung>("empfehlung"), hole<{ key: string; wert: RegelKonfig }>("einstellung", "konfig"),
    hole<{ key: string; wert: (HfZonen & { datum: string })[] }>("einstellung", "hfzonen"),
  ]);
  return { checkins, tageswerte, aktivitaeten, plan: mischePlan(gesamtPlan(), aenderungen), empfehlungen, konfig: { ...STANDARD_KONFIG, ...(k?.wert ?? {}) }, hfZonenVerlauf: z?.wert ?? [] };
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

/** Garmin-Daten übernehmen: Tageswerte zusammenführen, Einheiten speichern, Plan als erledigt markieren. */
export async function uebernehmeGarmin(g: GarminDaten, heuteDatum: string): Promise<string> {
  const d = await ladeDaten();
  const alt = new Map(d.tageswerte.map((t) => [t.datum, t]));
  for (const t of g.tageswerte) {
    const neu = { ...(alt.get(t.datum) ?? {}), ...Object.fromEntries(Object.entries(t).filter(([, v]) => v != null)) } as Tageswerte;
    await speichere("tageswerte", neu);
  }
  // Pulszonen: neuen Stand nur speichern, wenn er sich vom letzten Stand derselben Sportart unterscheidet.
  if (g.hfZonen.length) {
    const verlauf = [...d.hfZonenVerlauf];
    for (const z of g.hfZonen) {
      const letzter = [...verlauf].reverse().find((x) => x.sport === z.sport);
      const gleich = letzter && JSON.stringify({ ...letzter, datum: "" }) === JSON.stringify({ ...z, datum: "" });
      if (!gleich) verlauf.push({ ...z, datum: heuteDatum });
    }
    await speichere("einstellung", { key: "hfzonen", wert: verlauf });
  }
  const garminTage = new Set(g.aktivitaeten.map((a) => a.datum));
  for (const a of d.aktivitaeten) if (a.quelle === "manuell" && garminTage.has(a.datum)) await entferne("aktivitaet", a.id!);
  for (const a of g.aktivitaeten) await speichere("aktivitaet", a);
  let erledigt = 0;
  for (const e of d.plan) {
    if (garminTage.has(e.datum) && e.datum <= heuteDatum && e.sport !== "ruhe" && (e.status === "geplant" || e.status === "geaendert")) {
      await speichere("plan", { ...e, status: "erledigt" });
      erledigt++;
    }
  }
  // Gibt es heute schon einen Check-in, wird die Empfehlung mit den neuen Werten neu berechnet.
  const checkin = d.checkins.find((c) => c.datum === heuteDatum);
  if (checkin) await berechneEmpfehlung(await ladeDaten(), checkin);
  const n = (f: "schlafS" | "hrv" | "ruhepuls") => g.tageswerte.filter((t) => t[f] != null).length;
  const teile = [`Schlaf ${n("schlafS")} Tage`, `HRV ${n("hrv")} Tage`, `Ruhepuls ${n("ruhepuls")} Tage`, `${g.aktivitaeten.length} ${g.aktivitaeten.length === 1 ? "Einheit" : "Einheiten"}`];
  const erster = [...g.tageswerte, ...g.aktivitaeten].reduce((m, x) => (x.datum < m ? x.datum : m), heuteDatum);
  teile.push(`ab ${erster}`);
  if (erledigt) teile.push(`${erledigt} geplante Einheit${erledigt > 1 ? "en" : ""} als erledigt markiert`);
  return `Garmin-Daten übernommen: ${teile.join(", ")}.`;
}
