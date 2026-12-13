// Tagesentscheidung. Deterministisch: gleiche Eingaben ergeben immer dieselbe Empfehlung.
// Jede Regel, die greift, hinterlässt einen RegelTreffer mit den konkreten Werten.
import type { Aktivitaet, Ampel, CheckIn, Einheit, Empfehlung, RegelTreffer, Tageswerte } from "./types";
import type { RegelKonfig } from "./config";
import { STANDARD_KONFIG } from "./config";
import { acwr, baseline, istLauf, last, laufMech } from "./metrics";
import { plusTage } from "./datum";

export interface Eingabe {
  datum: string;
  geplant?: Einheit;
  checkin?: CheckIn;
  checkinsVorher?: CheckIn[];
  tageswerte: Tageswerte[];
  aktivitaeten: Aktivitaet[];
  konfig?: RegelKonfig;
}

interface Zustand {
  ruhe: boolean;
  regeneration: boolean;
  keinLaufen: boolean;
  keineIntensitaet: boolean;
  keinSchluessel: boolean;
  nurZ1: boolean;
  maxMin?: number;
  umfang: number;
  arzt: boolean;
  regeln: RegelTreffer[];
  hinweise: string[];
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const auf5 = (n: number) => Math.round(n / 5) * 5;

export function empfehle(e: Eingabe): Empfehlung {
  const k = e.konfig ?? STANDARD_KONFIG;
  const z: Zustand = { ruhe: false, regeneration: false, keinLaufen: false, keineIntensitaet: false, keinSchluessel: false, nurZ1: false, umfang: 1, arzt: false, regeln: [], hinweise: [] };
  const treffer = (regel: string, beschreibung: string, wirkung: string) => z.regeln.push({ regel, beschreibung, wirkung });
  const c = e.checkin;
  const heute = e.tageswerte.find((t) => t.datum === e.datum);

  // 1. Medizinische Warnzeichen, Fieber, deutliche Krankheit
  if (c?.warnzeichen) {
    z.ruhe = true; z.arzt = true;
    treffer("warnzeichen", "Brustschmerz oder Herzrasen in Ruhe angegeben.", "Kein Training. Bitte ärztlich abklären lassen.");
  }
  if (c?.fieber) {
    z.ruhe = true; z.arzt = true;
    treffer("fieber", "Fieber angegeben.", "Kein Training. Bei anhaltendem Fieber ärztlich abklären lassen.");
  }
  if (c?.krankheit === "deutlich") {
    z.ruhe = true;
    treffer("krank_deutlich", "Deutliche Krankheitszeichen angegeben.", "Ruhetag.");
  }

  // 2. Gleicher Schmerzort mehrere Tage in Folge
  if (c?.schmerz && c.schmerzOrt) {
    let tage = 1;
    for (let i = 1; i < k.schmerzTageBisAbklaerung; i++) {
      const vorher = e.checkinsVorher?.find((x) => x.datum === plusTage(e.datum, -i));
      if (vorher?.schmerz && vorher.schmerzOrt === c.schmerzOrt) tage++; else break;
    }
    if (tage >= k.schmerzTageBisAbklaerung) {
      z.keinLaufen = true; z.keineIntensitaet = true; z.keinSchluessel = true; z.arzt = true;
      treffer("schmerz_anhaltend", `Schmerz am Ort „${c.schmerzOrt}“ an ${tage} Tagen in Folge.`, "Laufpause. Bitte medizinisch abklären lassen.");
    }
  }

  // 3. Leichte Krankheit
  if (c?.krankheit === "leicht") {
    z.nurZ1 = true; z.keineIntensitaet = true; z.keinSchluessel = true;
    z.maxMin = Math.min(z.maxMin ?? Infinity, k.leichtKrankMaxMin);
    treffer("krank_leicht", "Leichte Erkältung angegeben.", `Höchstens ${k.leichtKrankMaxMin} min locker in Zone 1, keine Intensität.`);
  }

  // 4. Schmerz
  if (c?.schmerz) {
    const staerke = c.schmerzStaerke ?? 0;
    const ort = c.schmerzOrt ?? "unbekannt";
    const schwachstelle = k.schwachstellen.includes(ort);
    if (staerke >= k.schmerzRuheAb) {
      z.ruhe = true;
      treffer("schmerz_stark", `Schmerz ${staerke}/10 (${ort}), Grenze ${k.schmerzRuheAb}.`, "Ruhetag.");
    } else if (staerke >= k.schmerzKeinLaufenAb || schwachstelle) {
      z.keinLaufen = true; z.keineIntensitaet = true; z.keinSchluessel = true;
      const grund = staerke >= k.schmerzKeinLaufenAb ? `Schmerz ${staerke}/10 (${ort}), Grenze ${k.schmerzKeinLaufenAb}` : `Schmerz ${staerke}/10 an bekannter Schwachstelle (${ort})`;
      treffer("schmerz", `${grund}.`, "Kein Laufen. Rad oder Stepper nur, wenn es dabei schmerzfrei ist, sonst Ruhetag.");
      z.hinweise.push("Nur trainieren, wenn die Bewegung komplett schmerzfrei ist. Sonst heute Ruhetag.");
    }
  }

  // 5. HRV und Ruhepuls gegen die eigene Baseline
  const bHrv = baseline(e.tageswerte, e.datum, "hrv");
  const bRhf = baseline(e.tageswerte, e.datum, "ruhepuls");
  const baselineTage = Math.min(bHrv?.n ?? 0, bRhf?.n ?? 0);
  const baselineOk = baselineTage >= k.baselineMinTage;
  if (baselineOk && bHrv && bRhf && heute?.hrv != null && heute.ruhepuls != null) {
    const hrvGrenze = bHrv.mittel - k.hrvSdFaktor * bHrv.sd;
    const rhfGrenze = bRhf.mittel + k.ruhepulsPlus;
    const hrvAuffaellig = heute.hrv < hrvGrenze;
    const rhfAuffaellig = heute.ruhepuls > rhfGrenze;
    const werte = `HRV ${heute.hrv} ms (Grenze ${r1(hrvGrenze)}), Ruhepuls ${heute.ruhepuls} (Grenze ${r1(rhfGrenze)})`;
    if (hrvAuffaellig && rhfAuffaellig) {
      z.regeneration = true; z.keinSchluessel = true; z.keineIntensitaet = true;
      treffer("hrv_und_ruhepuls", `Beide auffällig: ${werte}.`, `Regeneration: höchstens ${k.regenerationMaxMin} min Rad in Zone 1 oder Ruhetag.`);
    } else if (hrvAuffaellig || rhfAuffaellig) {
      z.keineIntensitaet = true; z.keinSchluessel = true; z.umfang *= k.einSignalUmfangFaktor;
      treffer("ein_signal", `Ein Signal auffällig: ${werte}.`, `Keine Intensität, Umfang ${Math.round((1 - k.einSignalUmfangFaktor) * 100)} % weniger.`);
    }
  }

  // 6./7. Belastungsverhältnis akut zu chronisch
  const fruehestes = [...e.tageswerte, ...e.aktivitaeten].reduce((m, x) => (x.datum < m ? x.datum : m), e.datum);
  const historieOk = fruehestes <= plusTage(e.datum, -28);
  const gesamt = acwr(e.aktivitaeten, e.datum, (a) => last(a, k).wert);
  const lauf = acwr(e.aktivitaeten, e.datum, laufMech);
  if (!historieOk) {
    z.hinweise.push(`Belastungsverhältnis noch nicht geprüft: Daten erst seit ${fruehestes}, nötig sind 28 Tage.`);
  } else if (gesamt.verhaeltnis != null && gesamt.verhaeltnis > k.acwrGrenze) {
    z.umfang *= k.acwrUmfangFaktor;
    treffer("acwr_gesamt", `Belastung der letzten 7 Tage ist ${r1(gesamt.verhaeltnis)} x so hoch wie im 4-Wochen-Schnitt (Grenze ${k.acwrGrenze}).`, `Umfang ${Math.round((1 - k.acwrUmfangFaktor) * 100)} % weniger.`);
  } else if (lauf.verhaeltnis != null && lauf.verhaeltnis > k.acwrGrenze) {
    z.keinLaufen = true;
    treffer("acwr_lauf", `Laufbelastung (km + Hm bergab / 100) der letzten 7 Tage ist ${r1(lauf.verhaeltnis)} x so hoch wie im 4-Wochen-Schnitt (Grenze ${k.acwrGrenze}), Gesamtbelastung ist in Ordnung.`, "Heute Rad oder Stepper statt Laufen.");
  }

  // 8. Schlaf
  const naechte = Array.from({ length: k.schlafNaechte }, (_, i) => e.tageswerte.find((t) => t.datum === plusTage(e.datum, -i)));
  if (naechte.every((t) => t?.schlafS != null && t.schlafS < k.schlafMinH * 3600)) {
    z.keinSchluessel = true;
    const h = naechte.map((t) => r1((t!.schlafS as number) / 3600)).join(" h und ");
    treffer("schlaf", `Schlaf ${h} h, unter ${k.schlafMinH} h in ${k.schlafNaechte} Nächten in Folge.`, "Keine Schlüsseleinheit.");
  }

  // 9. Körpergefühl aus dem Check-in
  if (c && c.beine <= k.beineSchwerBis) {
    z.keinLaufen = true; z.keineIntensitaet = true; z.keinSchluessel = true; z.nurZ1 = true;
    treffer("beine", `Beine ${c.beine}/5 (Grenze ${k.beineSchwerBis}).`, "Kein Laufen, nur Zone 1 auf dem Rad oder Ruhetag.");
  }
  const motivationTief = c != null && c.motivation <= 2;
  const gefuehlTief = c?.gefuehl != null && c.gefuehl <= k.gefuehlNiedrigBis;
  if (motivationTief || gefuehlTief) {
    z.keineIntensitaet = true; z.keinSchluessel = true; z.umfang *= k.einSignalUmfangFaktor;
    const teile = [motivationTief ? `Motivation ${c!.motivation}/5` : "", gefuehlTief ? `Gefühl ${c!.gefuehl}/100` : ""].filter(Boolean).join(", ");
    treffer("gefuehl", `${teile}.`, `Keine Intensität, Umfang ${Math.round((1 - k.einSignalUmfangFaktor) * 100)} % weniger.`);
  }

  // 10. Datenlage
  let datenlage: Ampel = "gruen";
  if (!c) {
    datenlage = heute ? "gelb" : "rot";
    z.keinSchluessel = true; z.keineIntensitaet = true;
    treffer("kein_checkin", "Kein Check-in für heute.", "Vorsichtige Empfehlung ohne Schlüsseleinheit.");
    z.hinweise.push("Eingeschränkte Datenlage: ohne Check-in ist die Empfehlung vorsichtig.");
  }
  if (!baselineOk) {
    if (datenlage === "gruen") datenlage = "gelb";
    z.keinSchluessel = true; z.keineIntensitaet = true;
    treffer("baseline_kurz", `Erst ${baselineTage} ${baselineTage === 1 ? "Tag" : "Tage"} mit HRV und Ruhepuls, nötig sind ${k.baselineMinTage}.`, "Vorsichtige Empfehlung ohne Schlüsseleinheit.");
    z.hinweise.push(`Eingeschränkte Datenlage: erst ${baselineTage} von ${k.baselineMinTage} Tagen Vergleichswerte.`);
  } else if (!heute || heute.hrv == null || heute.ruhepuls == null) {
    if (datenlage === "gruen") datenlage = "gelb";
    z.hinweise.push("Heute fehlen HRV oder Ruhepuls von Garmin. Diese Regeln wurden nicht geprüft.");
  }

  // Einheit bauen
  const geplant = e.geplant;
  const basis: Einheit = geplant ?? { id: `${e.datum}-ruhe`, datum: e.datum, sport: "ruhe", titel: "Ruhetag", dauerMin: 0, zone: "-", istSchluessel: false, status: "geplant", herkunft: "makroplan" };
  if (c?.zeitbudgetMin && basis.sport !== "ruhe" && !z.ruhe && basis.dauerMin > c.zeitbudgetMin) {
    treffer("zeitbudget", `Zeitbudget heute ${c.zeitbudgetMin} min, geplant waren ${basis.dauerMin} min.`, `Einheit auf ${c.zeitbudgetMin} min gekürzt.`);
  }
  const einheit = baue(basis, z, k, c?.zeitbudgetMin);
  const geaendert = JSON.stringify(einheit) !== JSON.stringify(basis);
  if (geaendert) { einheit.herkunft = "tagessteuerung"; einheit.status = "geaendert"; }

  if (!geaendert && basis.istSchluessel) {
    treffer("schluessel_faellig", "Alle Signale im grünen Bereich und eine Schlüsseleinheit ist geplant.", "Schlüsseleinheit wie geplant.");
  } else if (!geaendert && z.regeln.length === 0) {
    treffer("wie_geplant", "Keine Regel verlangt eine Änderung.", "Einheit wie geplant.");
  }

  return { datum: e.datum, einheit, geplant, regeln: z.regeln, datenlage, hinweise: z.hinweise, arztHinweis: z.arzt };
}

function baue(basis: Einheit, z: Zustand, k: RegelKonfig, zeitbudget?: number): Einheit {
  const ruhetag = (titel = "Ruhetag"): Einheit => ({ ...basis, sport: "ruhe", titel, dauerMin: 0, zone: "-", istSchluessel: false, struktur: undefined, distanzKm: undefined, hmAuf: undefined, ziel: undefined });

  if (z.ruhe || basis.sport === "ruhe") return z.ruhe && basis.sport !== "ruhe" ? ruhetag() : { ...basis };

  if (z.regeneration) {
    return { ...basis, sport: "rad", titel: "Regeneration: Rad ganz locker", dauerMin: Math.min(k.regenerationMaxMin, basis.dauerMin || k.regenerationMaxMin), zone: "Z1", istSchluessel: false, struktur: ["Zone 1, Trittfrequenz hoch, kein Druck"], distanzKm: undefined, hmAuf: undefined, ziel: undefined };
  }

  const e: Einheit = { ...basis };
  if (e.istSchluessel && (z.keinSchluessel || z.keineIntensitaet)) {
    e.istSchluessel = false;
    e.titel = `${e.titel.split(":")[0]} locker (statt Schlüsseleinheit)`;
    e.zone = "Z1-Z2";
    e.struktur = undefined;
    e.dauerMin = Math.min(e.dauerMin, k.schluesselErsatzMaxMin);
  }
  if (z.keineIntensitaet && (e.zone === "Z3" || e.zone === "Z4" || e.zone === "Z5")) e.zone = "Z1-Z2";
  if (z.keinLaufen && istLauf(e.sport)) {
    e.sport = "rad"; e.titel = "Rad locker (statt Lauf)"; e.distanzKm = undefined; e.hmAuf = undefined; e.struktur = undefined; e.ziel = undefined;
  }
  if (z.nurZ1) e.zone = "Z1";

  const faktor = Math.max(k.umfangMinFaktor, z.umfang);
  let dauer = faktor < 1 ? auf5(e.dauerMin * faktor) : e.dauerMin;
  if (z.maxMin != null) dauer = Math.min(dauer, z.maxMin);
  if (zeitbudget != null && zeitbudget > 0) dauer = Math.min(dauer, zeitbudget);
  if (dauer !== e.dauerMin) {
    const anteil = dauer / Math.max(1, e.dauerMin);
    if (e.distanzKm != null) e.distanzKm = Math.round(e.distanzKm * anteil * 10) / 10;
    if (e.hmAuf != null) e.hmAuf = auf5(e.hmAuf * anteil);
    e.dauerMin = dauer;
  }
  return e;
}
