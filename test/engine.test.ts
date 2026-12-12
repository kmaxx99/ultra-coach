import { describe, expect, it } from "vitest";
import { empfehle, type Eingabe } from "../src/engine/decide";
import { planeWocheUm, einheitAm } from "../src/engine/replan";
import { STANDARD_KONFIG } from "../src/engine/config";
import { acwr, baseline, last } from "../src/engine/metrics";
import { plusTage, wochenStart } from "../src/engine/datum";
import type { Aktivitaet, CheckIn, Einheit, Tageswerte } from "../src/engine/types";
import { MAKROPLAN, RENNTAG, gesamtPlan, wochenEinheiten, wocheZu } from "../src/plan/macroplan";

// ---------- Synthetische Daten ----------
const SCHWANKUNG = [-3, -1, 0, 2, 3, 1, -2];

/** 28 Tage ruhige, gleichmäßige Werte vor `datum`: HRV um 60 ms, Ruhepuls um 50, Schlaf 7,5 h. */
function tageswerte(datum: string, tage = 28): Tageswerte[] {
  return Array.from({ length: tage }, (_, i) => {
    const d = plusTage(datum, -(i + 1));
    const s = SCHWANKUNG[i % 7]!;
    return { datum: d, hrv: 60 + s, ruhepuls: 50 + Math.sign(s), schlafS: 7.5 * 3600 };
  });
}

/** 4 identische Trainingswochen vor `datum` (Wochenmuster), damit das Belastungsverhältnis bei 1,0 liegt. */
function aktivitaeten(datum: string): Aktivitaet[] {
  const out: Aktivitaet[] = [];
  for (let i = 1; i <= 28; i++) {
    const d = plusTage(datum, -i);
    switch (i % 7) {
      case 1: out.push({ datum: d, sport: "rad", dauerMin: 70, rpe: 4 }); break;
      case 2: out.push({ datum: d, sport: "laufband_steigung", dauerMin: 60, distanzKm: 8, hmAuf: 300, rpe: 5 }); break;
      case 3: out.push({ datum: d, sport: "stepper", dauerMin: 60, rpe: 5 }); break;
      case 5: out.push({ datum: d, sport: "trail", dauerMin: 60, distanzKm: 9, hmAuf: 150, hmAb: 150, rpe: 3 }); break;
      case 6: out.push({ datum: d, sport: "trail", dauerMin: 135, distanzKm: 14, hmAuf: 350, hmAb: 350, rpe: 4 }); break;
    }
  }
  return out;
}

const gutesCheckin = (datum: string, extra: Partial<CheckIn> = {}): CheckIn => ({
  datum, schmerz: false, krankheit: "keins", beine: 4, motivation: 4, gefuehl: 70, ...extra,
});

const planAm = (datum: string): Einheit => {
  const e = gesamtPlan().find((x) => x.datum === datum);
  if (!e) throw new Error(`kein Plan für ${datum}`);
  return e;
};

function eingabe(datum: string, extra: Partial<Eingabe> = {}, heute: Partial<Tageswerte> = {}): Eingabe {
  return {
    datum,
    geplant: planAm(datum),
    checkin: gutesCheckin(datum),
    checkinsVorher: [],
    tageswerte: [...tageswerte(datum), { datum, hrv: 61, ruhepuls: 50, schlafS: 7.5 * 3600, ...heute }],
    aktivitaeten: aktivitaeten(datum),
    ...extra,
  };
}

const LAUF = ["lauf", "trail", "laufband_steigung"];
const regeln = (e: ReturnType<typeof empfehle>) => e.regeln.map((r) => r.regel);

// Woche 6 (Grundlage, 2 Schlüsseleinheiten): Mi 20.01. Bergintervalle, So 24.01. langer Lauf.
const MI = "2027-01-20";
const SA = "2027-01-23";
const SO = "2027-01-24";

// ---------- Die 6 Szenarien aus dem Auftrag ----------
describe("Szenario 1: alles grün, Schlüsseleinheit fällig", () => {
  const r = empfehle(eingabe(MI));
  it("gibt die geplante Schlüsseleinheit unverändert aus", () => {
    expect(r.einheit).toEqual(planAm(MI));
    expect(r.einheit.istSchluessel).toBe(true);
    expect(regeln(r)).toEqual(["schluessel_faellig"]);
    expect(r.datenlage).toBe("gruen");
    expect(r.arztHinweis).toBe(false);
  });
});

describe("Szenario 2: Tag nach 35 km Trail, Beine 2/5, HRV leicht unten", () => {
  const datum = MI;
  const basis = eingabe(datum, {}, { hrv: 58 });
  const r = empfehle({
    ...basis,
    checkin: gutesCheckin(datum, { beine: 2 }),
    aktivitaeten: [...basis.aktivitaeten, { datum: plusTage(datum, -1), sport: "trail", dauerMin: 330, distanzKm: 35, hmAuf: 1400, hmAb: 1400, rpe: 7 }],
  });
  it("empfiehlt Rad Zone 1 oder Ruhe, keine Schlüsseleinheit", () => {
    expect(["rad", "ruhe"]).toContain(r.einheit.sport);
    expect(["Z1", "-"]).toContain(r.einheit.zone);
    expect(r.einheit.istSchluessel).toBe(false);
    expect(regeln(r)).toContain("beine");
  });
  it("wertet die leicht gesunkene HRV allein nicht als Warnsignal", () => {
    expect(regeln(r)).not.toContain("hrv_und_ruhepuls");
    expect(regeln(r)).not.toContain("ein_signal");
  });
});

describe("Szenario 3: HRV und Ruhepuls deutlich auffällig", () => {
  const r = empfehle(eingabe(MI, {}, { hrv: 45, ruhepuls: 58 }));
  it("empfiehlt Regeneration", () => {
    expect(regeln(r)).toContain("hrv_und_ruhepuls");
    expect(r.einheit.sport).toBe("rad");
    expect(r.einheit.zone).toBe("Z1");
    expect(r.einheit.dauerMin).toBeLessThanOrEqual(STANDARD_KONFIG.regenerationMaxMin);
    expect(r.einheit.istSchluessel).toBe(false);
    expect(r.regeln.find((x) => x.regel === "hrv_und_ruhepuls")!.beschreibung).toMatch(/HRV 45 ms/);
  });
});

describe("Szenario 4: leichte Erkältung", () => {
  const r = empfehle({ ...eingabe(SO), checkin: gutesCheckin(SO, { krankheit: "leicht" }) });
  it("höchstens 45 min locker, keine Intensität", () => {
    expect(planAm(SO).dauerMin).toBeGreaterThan(45);
    expect(r.einheit.dauerMin).toBeLessThanOrEqual(45);
    expect(r.einheit.zone).toBe("Z1");
    expect(r.einheit.istSchluessel).toBe(false);
    expect(regeln(r)).toContain("krank_leicht");
  });
});

describe("Szenario 5: Achillessehne 5/10", () => {
  const r = empfehle({ ...eingabe(SA), checkin: gutesCheckin(SA, { schmerz: true, schmerzOrt: "achillessehne", schmerzStaerke: 5 }) });
  it("kein Laufen, Alternative nur wenn schmerzfrei", () => {
    expect(LAUF).toContain(planAm(SA).sport);
    expect(LAUF).not.toContain(r.einheit.sport);
    expect(regeln(r)).toContain("schmerz");
    expect(r.hinweise.join(" ")).toMatch(/schmerzfrei/);
  });
});

describe("Szenario 6: zwei Einheiten ausgelassen", () => {
  const plan = gesamtPlan();
  const di = "2027-01-19", donnerstag = "2027-01-21";
  const markiert = plan.map((e) => (e.datum === di || e.datum === MI ? { ...e, status: "ausgelassen" as const } : e));
  const { plan: neu, aenderungen } = planeWocheUm(markiert, donnerstag);

  it("verschiebt die verpasste Schlüsseleinheit auf den nächsten passenden Tag der Woche", () => {
    const doNeu = einheitAm(neu, donnerstag)!;
    expect(doNeu.istSchluessel).toBe(true);
    expect(doNeu.titel).toBe(planAm(MI).titel);
    expect(neu.find((e) => e.datum === donnerstag && e.sport === "stepper")!.status).toBe("gestrichen");
    expect(neu.find((e) => e.id === planAm(MI).id)!.status).toBe("verschoben");
  });
  it("holt die verpasste lockere Einheit nicht nach und lässt den Rest der Woche stehen", () => {
    expect(neu.find((e) => e.datum === di)!.status).toBe("ausgelassen");
    expect(einheitAm(neu, SA)).toEqual(planAm(SA));
    expect(einheitAm(neu, SO)).toEqual(planAm(SO));
    expect(aenderungen).toHaveLength(2);
  });
  it("lässt alle anderen Wochen unverändert", () => {
    const ausserhalb = (p: Einheit[]) => p.filter((e) => wochenStart(e.datum) !== wochenStart(donnerstag));
    expect(ausserhalb(neu)).toEqual(ausserhalb(plan));
  });
});

// ---------- Weitere Regeln ----------
describe("Medizinische Regeln", () => {
  it("Fieber: Ruhetag und Arzthinweis", () => {
    const r = empfehle({ ...eingabe(MI), checkin: gutesCheckin(MI, { fieber: true, krankheit: "deutlich" }) });
    expect(r.einheit.sport).toBe("ruhe");
    expect(r.arztHinweis).toBe(true);
  });
  it("Brustschmerz oder Herzrasen: kein Training und Arzthinweis", () => {
    const r = empfehle({ ...eingabe(MI), checkin: gutesCheckin(MI, { warnzeichen: true }) });
    expect(r.einheit.sport).toBe("ruhe");
    expect(r.arztHinweis).toBe(true);
  });
  it("gleicher Schmerzort 3 Tage in Folge: Laufpause und Abklärung", () => {
    const schmerz = { schmerz: true, schmerzOrt: "huefte", schmerzStaerke: 2 };
    const r = empfehle({
      ...eingabe(SA),
      checkin: gutesCheckin(SA, schmerz),
      checkinsVorher: [gutesCheckin(plusTage(SA, -1), schmerz), gutesCheckin(plusTage(SA, -2), schmerz)],
    });
    expect(regeln(r)).toContain("schmerz_anhaltend");
    expect(r.arztHinweis).toBe(true);
    expect(LAUF).not.toContain(r.einheit.sport);
  });
  it("Schmerz 2/10 an Schwachstelle Knie: kein Laufen", () => {
    const r = empfehle({ ...eingabe(SA), checkin: gutesCheckin(SA, { schmerz: true, schmerzOrt: "knie", schmerzStaerke: 2 }) });
    expect(LAUF).not.toContain(r.einheit.sport);
  });
  it("Schmerz 2/10 an anderer Stelle, nur ein Tag: Einheit bleibt", () => {
    const r = empfehle({ ...eingabe(SA), checkin: gutesCheckin(SA, { schmerz: true, schmerzOrt: "wade", schmerzStaerke: 2 }) });
    expect(r.einheit).toEqual(planAm(SA));
  });
  it("Schmerz 8/10: Ruhetag", () => {
    const r = empfehle({ ...eingabe(SA), checkin: gutesCheckin(SA, { schmerz: true, schmerzOrt: "wade", schmerzStaerke: 8 }) });
    expect(r.einheit.sport).toBe("ruhe");
  });
});

describe("Belastung, Schlaf, Gefühl", () => {
  it("nur ein Signal auffällig: keine Intensität, Umfang 30 % weniger", () => {
    const r = empfehle(eingabe(MI, {}, { hrv: 50 }));
    expect(regeln(r)).toContain("ein_signal");
    expect(r.einheit.istSchluessel).toBe(false);
    expect(r.einheit.dauerMin).toBe(Math.round((planAm(MI).dauerMin * 0.7) / 5) * 5);
  });
  it("Gesamtbelastung zu hoch: Umfang 25 % weniger", () => {
    const basis = eingabe(SO);
    const extra: Aktivitaet[] = [1, 2, 3].map((i) => ({ datum: plusTage(SO, -i), sport: "rad", dauerMin: 120, rpe: 7 }));
    const r = empfehle({ ...basis, aktivitaeten: [...basis.aktivitaeten, ...extra] });
    expect(regeln(r)).toContain("acwr_gesamt");
    expect(r.einheit.dauerMin).toBeLessThan(planAm(SO).dauerMin);
  });
  it("nur Laufbelastung zu hoch: Rad statt Laufen", () => {
    const basis = eingabe(SA);
    // Lauf-km der Woche ersetzen ohne die Gesamtlast stark zu erhöhen: kurze, flache Läufe durch bergab-lastige Läufe tauschen
    const akts = basis.aktivitaeten.map((a) =>
      a.datum >= plusTage(SA, -7) && a.sport === "trail" ? { ...a, hmAb: a.hmAb! + 900, distanzKm: a.distanzKm! + 2 } : a);
    const r = empfehle({ ...basis, aktivitaeten: akts });
    expect(regeln(r)).toContain("acwr_lauf");
    expect(regeln(r)).not.toContain("acwr_gesamt");
    expect(r.einheit.sport).toBe("rad");
  });
  it("zwei Nächte unter 6 h: keine Schlüsseleinheit", () => {
    const basis = eingabe(MI, {}, { schlafS: 5 * 3600 });
    const tw = basis.tageswerte.map((t) => (t.datum === plusTage(MI, -1) ? { ...t, schlafS: 5.5 * 3600 } : t));
    const r = empfehle({ ...basis, tageswerte: tw });
    expect(regeln(r)).toContain("schlaf");
    expect(r.einheit.istSchluessel).toBe(false);
  });
  it("eine kurze Nacht allein ändert nichts", () => {
    const r = empfehle(eingabe(MI, {}, { schlafS: 5 * 3600 }));
    expect(r.einheit.istSchluessel).toBe(true);
  });
  it("Gefühl-Regler sehr tief: keine Intensität", () => {
    const r = empfehle({ ...eingabe(MI), checkin: gutesCheckin(MI, { gefuehl: 15 }) });
    expect(regeln(r)).toContain("gefuehl");
    expect(r.einheit.istSchluessel).toBe(false);
  });
  it("Zeitbudget kürzt die Einheit", () => {
    const r = empfehle({ ...eingabe(SO), checkin: gutesCheckin(SO, { zeitbudgetMin: 60 }) });
    expect(r.einheit.dauerMin).toBe(60);
    expect(regeln(r)).toContain("zeitbudget");
  });
});

describe("Datenlage", () => {
  it("weniger als 14 Tage Vergleichswerte: gelb, vorsichtig, sichtbarer Hinweis", () => {
    const basis = eingabe(MI);
    const r = empfehle({ ...basis, tageswerte: basis.tageswerte.filter((t) => t.datum >= plusTage(MI, -10)) });
    expect(r.datenlage).toBe("gelb");
    expect(r.einheit.istSchluessel).toBe(false);
    expect(r.hinweise.join(" ")).toMatch(/Eingeschränkte Datenlage/);
  });
  it("kein Check-in: vorsichtig, mit Hinweis", () => {
    const r = empfehle({ ...eingabe(MI), checkin: undefined });
    expect(r.datenlage).toBe("gelb");
    expect(r.einheit.istSchluessel).toBe(false);
    expect(r.hinweise.join(" ")).toMatch(/Check-in/);
  });
  it("Ruhetag bleibt Ruhetag", () => {
    const r = empfehle(eingabe("2027-01-18"));
    expect(r.einheit.sport).toBe("ruhe");
  });
  it("ist deterministisch", () => {
    expect(empfehle(eingabe(MI, {}, { hrv: 50 }))).toEqual(empfehle(eingabe(MI, {}, { hrv: 50 })));
  });
});

describe("Umplanung, Sonderfälle", () => {
  it("kein passender Tag frei: Schlüsseleinheit entfällt, nichts wird verdichtet", () => {
    const plan = gesamtPlan().map((e) => (e.datum === MI ? { ...e, status: "ausgelassen" as const } : e));
    const { plan: neu, aenderungen } = planeWocheUm(plan, SA); // Sa liegt neben dem Schlüssel-Sonntag
    expect(neu.filter((e) => e.datum >= SA && e.datum <= SO)).toEqual(plan.filter((e) => e.datum >= SA && e.datum <= SO));
    expect(aenderungen[0]).toMatch(/entfällt/);
  });
});

// ---------- Kennzahlen und Makroplan ----------
describe("Kennzahlen", () => {
  it("TRIMP aus Zonenzeit, sonst RPE, sonst Annahme", () => {
    expect(last({ datum: MI, sport: "rad", dauerMin: 60, zonenSekunden: [600, 1200, 600, 600, 600] }, STANDARD_KONFIG)).toEqual({ wert: 10 + 40 + 30 + 40 + 50, methode: "trimp" });
    expect(last({ datum: MI, sport: "rad", dauerMin: 60, rpe: 5 }, STANDARD_KONFIG).methode).toBe("rpe");
    expect(last({ datum: MI, sport: "rad", dauerMin: 60 }, STANDARD_KONFIG).wert).toBe(120);
  });
  it("gleichmäßige Wochen ergeben ACWR 1,0, heute zählt nicht mit", () => {
    const a = acwr([...aktivitaeten(MI), { datum: MI, sport: "rad", dauerMin: 500 }], MI, (x) => last(x, STANDARD_KONFIG).wert);
    expect(a.verhaeltnis).toBeCloseTo(1, 5);
  });
  it("Baseline über 28 Tage", () => {
    const b = baseline(tageswerte(MI), MI, "hrv")!;
    expect(b.n).toBe(28);
    expect(b.mittel).toBeCloseTo(60, 0);
  });
});

describe("Makroplan", () => {
  it("20 Wochen, lückenlos, Rennen am Samstag 1. Mai 2027", () => {
    expect(MAKROPLAN).toHaveLength(20);
    MAKROPLAN.forEach((w, i) => i > 0 && expect(w.start).toBe(plusTage(MAKROPLAN[i - 1]!.start, 7)));
    const rennen = gesamtPlan().find((e) => e.titel.startsWith("Rennen"))!;
    expect(rennen.datum).toBe(RENNTAG);
    expect(new Date(RENNTAG + "T00:00:00Z").getUTCDay()).toBe(6);
  });
  it("Montag und Freitag immer Ruhetag", () => {
    for (const w of MAKROPLAN) {
      const t = wochenEinheiten(w);
      expect(t[0]!.sport).toBe("ruhe");
      expect(t[4]!.sport).toBe("ruhe");
    }
  });
  it("Anzahl Schlüsseleinheiten je Woche wie im Plan", () => {
    for (const w of MAKROPLAN.filter((x) => !x.rennwoche)) {
      expect(wochenEinheiten(w).filter((e) => e.istSchluessel)).toHaveLength(w.schluessel);
    }
  });
  it("Steigerung höchstens +10 % oder +4 km und +10 % oder +200 Hm gegenüber der letzten Belastungswoche", () => {
    const belastung = MAKROPLAN.filter((w) => !/Entlastung|Taper|Rennwoche/.test(w.phase));
    for (let i = 1; i < belastung.length; i++) {
      const a = belastung[i - 1]!, b = belastung[i]!;
      expect(b.laufKm - a.laufKm).toBeLessThanOrEqual(Math.max(a.laufKm * 0.1, 4));
      expect(b.hmAuf - a.hmAuf).toBeLessThanOrEqual(Math.max(a.hmAuf * 0.1, 200));
    }
  });
  it("findet die Woche zu einem Datum", () => {
    expect(wocheZu(MI)!.nr).toBe(6);
    expect(wocheZu("2026-12-12")).toBeUndefined();
  });
});

describe("Kurze Datenhistorie", () => {
  it("prüft das Belastungsverhältnis erst ab 28 Tagen Daten und sagt das", () => {
    const basis = eingabe(SO);
    const kurz = basis.aktivitaeten.filter((a) => a.datum >= plusTage(SO, -10));
    const r = empfehle({ ...basis, tageswerte: basis.tageswerte.filter((t) => t.datum >= plusTage(SO, -10)), aktivitaeten: [...kurz, { datum: plusTage(SO, -1), sport: "rad", dauerMin: 240, rpe: 8 }] });
    expect(regeln(r)).not.toContain("acwr_gesamt");
    expect(r.hinweise.join(" ")).toMatch(/Belastungsverhältnis noch nicht geprüft/);
  });
});
