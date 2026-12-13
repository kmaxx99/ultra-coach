// Oberfläche: Heute, Check-in, Woche, Fortschritt, Mehr. Reines DOM, kein Framework.
import type { Aktivitaet, CheckIn, Einheit, Empfehlung, Krankheit, Status } from "../engine/types";
import { STANDARD_KONFIG, type RegelKonfig } from "../engine/config";
import { acwr, baseline, last, laufMech } from "../engine/metrics";
import { plusTage, tageZwischen, wochenStart } from "../engine/datum";
import { MAKROPLAN, RENNTAG, wocheZu } from "../plan/macroplan";
import { exportiere, hole, importiere, loescheAlles, speichere } from "./db";
import { berechneEmpfehlung, geplantAm, heute, ladeDaten, setzeStatus, speichereAktivitaet, uebernehmeGarmin, type Daten } from "./state";
import { beschreibeForm, leseHash, werteGarminAus } from "./garmin";

const VERSION = "M6 · 6";
type Ansicht = "heute" | "checkin" | "woche" | "fortschritt" | "profil" | "mehr";

let daten: Daten;
let ansicht: Ansicht = "heute";
let wocheVersatz = 0;
let meldung = "";
let rueckmeldung: { status: Status; dauer: number; rpe: number } | null = null;
let loeschenBestaetigen = false;
let entwurf: CheckIn;
let balkenInfo = "";

const app = document.getElementById("app")!;
const nav = document.getElementById("nav")!;

// ---------- Hilfen ----------
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const zahl = (n: number, st = 1) => n.toLocaleString("de-DE", { maximumFractionDigits: st });
const WT = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];
const MON = ["Jan.", "Feb.", "März", "Apr.", "Mai", "Juni", "Juli", "Aug.", "Sep.", "Okt.", "Nov.", "Dez."];
function datumKurz(d: string) {
  const x = new Date(d + "T00:00:00Z");
  return `${WT[x.getUTCDay()]}, ${x.getUTCDate()}. ${MON[x.getUTCMonth()]}`;
}
function dauerText(min: number) {
  if (min <= 0) return "";
  if (min < 90) return `${min} min`;
  return `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")} h`;
}
const SPORT: Record<string, string> = { sonstiges: "Sonstiges", lauf: "Laufen", trail: "Trail", rad: "Rad", stepper: "Stepper", laufband_steigung: "Laufband", kraft: "Kraft", ruhe: "Ruhe" };
const STATUS: Record<Status, string> = { geplant: "geplant", erledigt: "erledigt", geaendert: "angepasst", ausgelassen: "ausgelassen", abgebrochen: "abgebrochen", verschoben: "ausgelassen, verschoben", gestrichen: "entfällt" };
const ORTE: [string, string][] = [["knie", "Knie"], ["achillessehne", "Achillessehne"], ["wade", "Wade"], ["schienbein", "Schienbein"], ["fuss", "Fuß"], ["huefte", "Hüfte"], ["ruecken", "Rücken"], ["andere", "Andere"]];
const ortName = (o?: string) => ORTE.find(([k]) => k === o)?.[1] ?? o ?? "";

function zoneText(e: Einheit) {
  if (e.zone === "-") return "";
  return e.zone === "Z1-Z2" ? "Zone 1–2" : `Zone ${e.zone.slice(1)}`;
}

function einheitKarte(e: Einheit, gross = false) {
  const details = [SPORT[e.sport], dauerText(e.dauerMin), zoneText(e), e.distanzKm ? `${zahl(e.distanzKm)} km` : "", e.hmAuf ? `${e.hmAuf} Hm` : ""].filter(Boolean).join(" · ");
  return `<div class="einheit ${gross ? "gross" : ""}">
    <div class="titel">${esc(e.titel)}${e.istSchluessel ? ' <span class="badge schluessel">Schlüsseleinheit</span>' : ""}</div>
    ${e.sport !== "ruhe" ? `<div class="meta">${esc(details)}</div>` : ""}
    ${e.struktur?.length ? `<ul class="struktur">${e.struktur.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>` : ""}
    ${e.ziel ? `<div class="ziel">${esc(e.ziel)}</div>` : ""}
    ${deepPlan(e)}
  </div>`;
}

// ---------- Deep Dives ----------
type ZonenStand = Daten["hfZonenVerlauf"][number];
function zonenFuer(sport: string): ZonenStand | undefined {
  const v = daten.hfZonenVerlauf;
  const wunsch = ["lauf", "trail", "laufband_steigung"].includes(sport) ? "RUNNING" : sport === "rad" ? "CYCLING" : "DEFAULT";
  const letzter = (sp: string) => [...v].reverse().find((z) => z.sport === sp);
  return letzter(wunsch) ?? letzter("DEFAULT") ?? v[v.length - 1];
}
function pulsBereich(e: Einheit): string {
  const z = zonenFuer(e.sport);
  if (!z || e.zone === "-") return "";
  const u = z.untergrenzen;
  const ober = (zone: number) => (zone < 5 ? u[zone]! - 1 : z.max ?? u[4]! + 15);
  const [von, bis] = e.zone === "Z1-Z2" ? [1, 2] : [Number(e.zone.slice(1)), Number(e.zone.slice(1))];
  return `${u[von - 1]}–${ober(bis!)} Schläge/min`;
}
function zweck(e: Einheit): string {
  const t = e.titel.toLowerCase();
  if (e.sport === "ruhe") return "Erholung. Die Anpassung an das Training passiert in den Pausen, nicht im Training selbst.";
  if (t.includes("ftp")) return "Bestimmt deine Leistung an der Schwelle auf dem Rad. Damit werden später die Wattbereiche für deine Radeinheiten festgelegt.";
  if (t.includes("schwellentest")) return "Bestimmt deinen Puls an der Laktatschwelle beim Laufen. Damit werden deine Pulszonen genauer.";
  if (t.includes("rennen")) return "Dein Rennen. Ruhig angehen, ab der ersten Stunde regelmäßig essen und trinken, bergab Kräfte sparen.";
  if (t.includes("bergintervalle")) return "Bergauf-Kraft und Tempo an der Schwelle, ohne Stoßbelastung bergab. Das macht dich an den langen Anstiegen schneller.";
  if (e.sport === "rad") return "Aerobe Grundlage ohne Stoßbelastung für Knie und Sehnen. Baut Ausdauer auf, ohne die Beine für die Läufe zu ermüden.";
  if (e.sport === "stepper") return "Höhenmeter-Training unter der Woche. Kräftigt Oberschenkel und Waden für die Anstiege im Rennen.";
  if (e.sport === "laufband_steigung") return "Lockere Laufkilometer mit Steigung. Gewöhnt Sehnen und Gelenke an das Laufen, bei wenig Belastung bergab.";
  if (t.includes("lang")) return "Der wichtigste Lauf der Woche: Ausdauer, Fettstoffwechsel, Gelände und Verpflegung üben. Bergab gewöhnt er die Beine an die Belastung des Rennens.";
  return "Lockere Kilometer im Gelände. Verbessert die Laufökonomie und gewöhnt die Beine ans Bergablaufen.";
}
function gefuehl(e: Einheit): string {
  if (e.zone === "Z4" || e.zone === "Z5") return "In den harten Teilen Anstrengung 7–8 von 10: nur noch einzelne Wörter möglich. Dazwischen wirklich locker.";
  if (e.zone === "Z3") return "Anstrengung 5–6 von 10: kurze Sätze möglich.";
  if (e.zone === "Z1") return "Anstrengung 2–3 von 10: Du könntest dich die ganze Zeit unterhalten.";
  return "Anstrengung 3–4 von 10: Unterhalten geht noch in ganzen Sätzen. Bergauf gehen ist erlaubt, wenn der Puls sonst über die Zone steigt.";
}
function praxis(e: Einheit): string[] {
  const p: string[] = [];
  if (e.sport === "laufband_steigung") p.push("Laufband: Steigung 5–12 %. Wähle das Tempo so, dass der Puls im Bereich bleibt, nicht umgekehrt.");
  if (e.sport === "stepper") p.push("Stepper: gleichmäßiges Tempo, aufrecht stehen, nicht auf die Griffe stützen.");
  if (e.sport === "rad") p.push("Rad: hohe Trittfrequenz (85–95 pro Minute), wenig Druck.");
  if (e.sport === "trail" || e.sport === "lauf") p.push("Bergab kurze, schnelle Schritte und das Knie nicht durchstrecken. Steile Stücke darfst du gehen.");
  if (e.struktur?.some((x) => x.toLowerCase().includes("kraft"))) {
    p.push("Kraft 20 min, 2–3 Runden: 10 Ausfallschritte je Bein, 10 langsame Step-downs von einer Stufe je Bein, 15 Wadenheben, 15 Glute Bridges, 40 s Unterarmstütz, je 30 s Seitstütz. Langsam und kontrolliert, nur schmerzfrei.");
  }
  if (e.dauerMin >= 150) p.push("Verpflegung: ab der ersten Stunde 60–90 g Kohlenhydrate pro Stunde, dazu 400–700 ml Flüssigkeit. Das ist Training für den Renntag.");
  else if (e.dauerMin >= 90) p.push("Verpflegung: ab 60 Minuten etwa 30–60 g Kohlenhydrate pro Stunde und genug trinken.");
  return p;
}
function deepPlan(e: Einheit): string {
  if (e.sport === "ruhe") return `<details class="deep"><summary>Details</summary><p>${esc(zweck(e))}</p></details>`;
  const puls = pulsBereich(e);
  const teile = [
    `<div class="dd"><b>Wozu</b><p>${esc(zweck(e))}</p></div>`,
    `<div class="dd"><b>Intensität</b><p>${esc(zoneText(e))}${puls ? `: ${esc(puls)}` : " (die Pulswerte erscheinen, sobald der Kurzbefehl deine Pulszonen mitschickt)"}. ${esc(gefuehl(e))}</p></div>`,
    e.struktur?.length ? `<div class="dd"><b>Ablauf</b><ul>${e.struktur.map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "",
    praxis(e).length ? `<div class="dd"><b>Praxis</b><ul>${praxis(e).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "",
    `<div class="dd"><b>Abbrechen, wenn</b><p>Schmerz ab 4 von 10, jeder Schmerz am Knie, Schwindel, Brustschmerz. Trag die Einheit dann als „Abgebrochen“ ein.</p></div>`,
  ];
  return `<details class="deep"><summary>Details</summary>${teile.join("")}</details>`;
}

const ZONENFARBE = ["#a9d0ff", "#6fb0f7", "#338ced", "#1f6cc4", "#164f91"];
function deepIst(a: Aktivitaet): string {
  const teile: string[] = [];
  const z = a.zonenSekunden;
  if (z) {
    const summe = z.reduce((s, x) => s + x, 0) || 1;
    teile.push(`<div class="dd"><b>Zeit in den Pulszonen</b>
      <div class="stapel" role="img" aria-label="Zonenverteilung">${z.map((x, i) => (x > 0 ? `<i style="flex:${x};background:${ZONENFARBE[i]}" title="Zone ${i + 1}"></i>` : "")).join("")}</div>
      <table>${z.map((x, i) => `<tr><td><span class="punkt" style="background:${ZONENFARBE[i]}"></span>Zone ${i + 1}</td><td>${Math.round(x / 60)} min</td><td>${Math.round((x / summe) * 100)} %</td></tr>`).join("")}</table></div>`);
  }
  const l = last(a, daten.konfig);
  const methode = { trimp: "aus der Zeit in den Pulszonen", rpe: "aus Dauer und Anstrengung", annahme: "geschätzt, ohne Pulsdaten" }[l.methode];
  const werte: string[] = [`Belastung: ${Math.round(l.wert)} Punkte (${methode})`];
  if (a.effektAerob != null) werte.push(`Garmin-Trainingseffekt: aerob ${zahl(a.effektAerob)}, anaerob ${zahl(a.effektAnaerob ?? 0)} von 5`);
  if (a.distanzKm && ["lauf", "trail", "laufband_steigung"].includes(a.sport)) {
    const pace = a.dauerMin / a.distanzKm;
    werte.push(`Tempo: ${Math.floor(pace)}:${String(Math.round((pace % 1) * 60)).padStart(2, "0")} min/km`);
    werte.push(`Effort-Tempo: ${zahl((a.distanzKm + (a.hmAuf ?? 0) / 100) / (a.dauerMin / 60))} Effort-km/h (Rennen braucht 8,9)`);
  }
  if (a.hmAuf || a.hmAb) werte.push(`Höhenmeter: +${a.hmAuf ?? 0} / −${a.hmAb ?? 0}`);
  const plan = daten.plan.find((e) => e.datum === a.datum && e.sport !== "ruhe" && e.status !== "gestrichen");
  if (plan) werte.push(`Plan an dem Tag: ${plan.titel}, ${dauerText(plan.dauerMin)} (${STATUS[plan.status]})`);
  teile.push(`<div class="dd"><b>Kennzahlen</b><ul>${werte.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>`);
  if (a.rpe) teile.push(`<div class="dd"><b>Deine Angabe</b><p>Anstrengung ${a.rpe} von 10</p></div>`);
  return `<details class="deep"><summary>Details</summary>${teile.join("")}</details>`;
}

const AMPEL = { gruen: ["●", "Datenlage gut"], gelb: ["▲", "Datenlage eingeschränkt"], rot: ["■", "Datenlage schlecht"] } as const;

function neuerEntwurf(datum: string): CheckIn {
  const alt = daten.checkins.find((c) => c.datum === datum);
  return alt ? { ...alt } : { datum, schmerz: false, krankheit: "keins", fieber: false, warnzeichen: false, beine: 3, motivation: 3, gefuehl: 50 };
}

// ---------- Ansichten ----------
function kopf(datum: string) {
  const w = wocheZu(datum);
  const tage = tageZwischen(datum, RENNTAG);
  const teil = w ? `Woche ${w.nr} von 20 · ${esc(w.phase)}` : datum < MAKROPLAN[0]!.start ? `Plan startet am ${datumKurz(MAKROPLAN[0]!.start)}` : "";
  return `<header class="kopf"><div class="datum">${datumKurz(datum)}</div><div class="unter">${teil}${tage >= 0 ? ` · noch ${tage} Tage bis zum Rennen` : ""}</div></header>`;
}

const EFFEKT: Record<string, string> = {
  RECOVERY: "Erholung", AEROBIC_BASE: "Grundlage", TEMPO: "Tempo", LACTATE_THRESHOLD: "Schwelle", THRESHOLD: "Schwelle",
  VO2MAX: "VO2max", ANAEROBIC_CAPACITY: "Anaerobe Kapazität", SPEED: "Schnelligkeit", NO_BENEFIT: "kein Trainingseffekt",
};

/** Trainingsziel einer Einheit: Garmins eigenes Label, sonst abgeleitet aus der Zeit in den Pulszonen. */
function trainingsziel(a: Aktivitaet): { text: string; quelle: string } {
  if (a.effektLabel) return { text: EFFEKT[a.effektLabel] ?? a.effektLabel.replace(/_/g, " ").toLowerCase(), quelle: "Garmin" };
  if (a.sport === "kraft") return { text: "Kraft", quelle: "Sportart" };
  const z = a.zonenSekunden;
  if (z) {
    const summe = z.reduce((s, x) => s + x, 0) || 1;
    const anteil = (i: number) => z[i]! / summe;
    if (anteil(4) >= 0.05) return { text: "VO2max", quelle: "Pulszonen" };
    if (anteil(3) >= 0.1) return { text: "Schwelle", quelle: "Pulszonen" };
    if (anteil(2) >= 0.2) return { text: "Tempo", quelle: "Pulszonen" };
    if (anteil(0) >= 0.6 && a.dauerMin <= 45) return { text: "Erholung", quelle: "Pulszonen" };
    return { text: a.dauerMin >= 120 ? "Grundlage, lang" : "Grundlage", quelle: "Pulszonen" };
  }
  return { text: "unbekannt", quelle: "keine Pulsdaten" };
}

function letzteSiebenTage(d: string) {
  const akts = daten.aktivitaeten.filter((a) => a.datum >= plusTage(d, -7) && a.datum <= d).sort((a, b) => b.datum.localeCompare(a.datum));
  let html = `<section class="karte"><div class="label">Letzte 7 Tage</div>`;
  if (!akts.length) return html + `<p class="leise">Keine Einheiten. Sie kommen mit dem Kurzbefehl von Garmin.</p></section>`;
  html += `<div class="liste">`;
  for (const a of akts) {
    const ziel = trainingsziel(a);
    const meta = [dauerText(a.dauerMin), a.distanzKm ? `${zahl(a.distanzKm)} km` : "", a.hmAuf ? `${a.hmAuf} Hm` : ""].filter(Boolean).join(" · ");
    const effekt = a.effektAerob != null ? `Effekt aerob ${zahl(a.effektAerob)} · anaerob ${zahl(a.effektAnaerob ?? 0)}` : "";
    html += `<div class="eintrag"><div class="wt">${datumKurz(a.datum).split(",")[0]}<small>${a.datum.slice(8)}.${a.datum.slice(5, 7)}.</small></div>
      <div class="inhalt"><div class="titel">${esc(a.name ?? SPORT[a.sport])} <span class="badge ziel">${esc(ziel.text)}</span></div>
      <div class="meta">${esc(meta)}</div>
      <div class="meta klein">${esc([effekt, `Ziel laut ${ziel.quelle}`].filter(Boolean).join(" · "))}</div>${deepIst(a)}</div></div>`;
  }
  return html + `</div></section>`;
}

function naechsteDreiTage(d: string) {
  let html = `<section class="karte"><div class="label">Nächste 3 Tage</div><div class="liste">`;
  for (let i = 1; i <= 3; i++) {
    const tag = plusTage(d, i);
    const e = geplantAm(daten, tag);
    const meta = e && e.sport !== "ruhe" ? [dauerText(e.dauerMin), zoneText(e)].filter(Boolean).join(" · ") : "";
    html += `<div class="eintrag"><div class="wt">${datumKurz(tag).split(",")[0]}<small>${tag.slice(8)}.${tag.slice(5, 7)}.</small></div>
      <div class="inhalt"><div class="titel">${esc(e?.titel ?? "Kein Training geplant")}${e?.istSchluessel ? ' <span class="badge schluessel">Schlüssel</span>' : ""}</div>
      ${meta ? `<div class="meta">${esc(meta)}</div>` : ""}${e ? deepPlan(e) : ""}</div></div>`;
  }
  return html + `</div><p class="leise klein">Laut Plan. Am jeweiligen Morgen passt die App die Einheit nach deinen Werten an.</p></section>`;
}

function ansichtHeute() {
  const d = heute();
  const emp = daten.empfehlungen.find((e) => e.datum === d);
  const geplant = geplantAm(daten, d) ?? daten.plan.find((e) => e.datum === d && e.status === "verschoben");
  let html = kopf(d);
  if (meldung) html += `<div class="meldung">${esc(meldung)}</div>`;

  const tw = daten.tageswerte.find((t) => t.datum === d);
  const garmin = tw
    ? [tw.hrv != null ? `HRV ${tw.hrv} ms` : "", tw.ruhepuls != null ? `Ruhepuls ${tw.ruhepuls}` : "", tw.schlafS != null ? `Schlaf ${dauerText(Math.round(tw.schlafS / 60))}` : ""].filter(Boolean).join(" · ")
    : "";
  html += `<div class="garmin leise">${garmin ? `Garmin heute: ${esc(garmin)}` : "Noch keine Garmin-Werte für heute. Starte den Kurzbefehl „Ultra Coach“."}</div>`;
  if (!emp) {
    html += `<section class="karte">
      <div class="label">Geplant</div>
      ${geplant ? einheitKarte(geplant) : '<div class="einheit"><div class="titel">Kein Training geplant</div></div>'}
      <p class="leise">Die Empfehlung für heute kommt nach deinem Check-in.</p>
      <button class="primaer gross" data-aktion="checkin">Check-in starten</button>
    </section>`;
    return html + naechsteDreiTage(d) + letzteSiebenTage(d);
  }
  html += empfehlungHtml(emp, geplant);
  return html + naechsteDreiTage(d) + letzteSiebenTage(d);
}

function empfehlungHtml(emp: Empfehlung, geplant?: Einheit) {
  const [sym, text] = AMPEL[emp.datenlage];
  const status = geplant?.status;
  const fertig = status === "erledigt" || status === "ausgelassen" || status === "abgebrochen" || status === "verschoben";
  let html = "";
  if (emp.arztHinweis) html += `<div class="arzt" role="alert"><strong>Bitte ärztlich abklären lassen.</strong> Heute kein Training.</div>`;
  html += `<section class="karte">
    <div class="zeile"><div class="label">Heute</div><div class="ampel ${emp.datenlage}"><span aria-hidden="true">${sym}</span> ${text}</div></div>
    ${einheitKarte(emp.einheit, true)}
    ${emp.geplant && emp.einheit.herkunft === "tagessteuerung" ? `<div class="geplant-war">Geplant war: ${esc(emp.geplant.titel)}${emp.geplant.dauerMin ? `, ${dauerText(emp.geplant.dauerMin)}` : ""}</div>` : ""}
    ${emp.hinweise.map((h) => `<div class="hinweis">${esc(h)}</div>`).join("")}
  </section>
  <section class="karte">
    <div class="label">Warum?</div>
    <ol class="regeln">${emp.regeln.map((r) => `<li><div>${esc(r.beschreibung)}</div><div class="wirkung">→ ${esc(r.wirkung)}</div></li>`).join("")}</ol>
  </section>`;

  if (geplant && emp.einheit.sport !== "ruhe") {
    if (fertig) {
      html += status === "verschoben"
        ? `<section class="karte"><div class="erledigt">Eingetragen: ausgelassen</div><div class="leise">Die Schlüsseleinheit ist auf einen späteren Tag verschoben. Siehe Woche.</div></section>`
        : `<section class="karte"><div class="erledigt">Eingetragen: ${STATUS[status!]}</div><button class="leise-knopf" data-aktion="status-zurueck">Ändern</button></section>`;
    } else if (rueckmeldung) {
      html += `<section class="karte">
        <div class="label">${rueckmeldung.status === "erledigt" ? "Erledigt" : "Abgebrochen"}</div>
        <label class="feld">Dauer in Minuten <input type="number" inputmode="numeric" id="rm-dauer" value="${rueckmeldung.dauer}" min="1" max="900"></label>
        <label class="feld">Anstrengung <span id="rm-rpe-wert">${rueckmeldung.rpe}</span> von 10
          <input type="range" id="rm-rpe" min="1" max="10" value="${rueckmeldung.rpe}"></label>
        <div class="knoepfe"><button class="primaer" data-aktion="rm-speichern">Speichern</button><button data-aktion="rm-abbrechen">Abbrechen</button></div>
      </section>`;
    } else {
      html += `<section class="karte"><div class="label">Wie lief es?</div><div class="knoepfe drei">
        <button class="primaer" data-aktion="rm" data-status="erledigt">Erledigt</button>
        <button data-aktion="rm" data-status="abgebrochen">Abgebrochen</button>
        <button data-aktion="ausgelassen">Ausgelassen</button></div></section>`;
    }
  }
  html += `<button class="leise-knopf" data-aktion="checkin">Check-in ändern</button>`;
  return html;
}

function segment(feld: string, werte: [string | number, string][], aktiv: unknown) {
  return `<div class="segment" role="group">${werte.map(([w, t]) => `<button type="button" data-aktion="setze" data-feld="${feld}" data-wert="${w}" aria-pressed="${String(w) === String(aktiv)}">${t}</button>`).join("")}</div>`;
}

function ansichtCheckin() {
  const c = entwurf;
  const stufen = (n: number) => Array.from({ length: n }, (_, i) => [i + 1, String(i + 1)] as [number, string]);
  return `${kopf(c.datum)}
  <section class="karte checkin">
    <div class="frage">Schmerzen?</div>${segment("schmerz", [["nein", "Nein"], ["ja", "Ja"]], c.schmerz ? "ja" : "nein")}
    ${c.schmerz ? `<div class="frage">Wo?</div>${segment("schmerzOrt", ORTE, c.schmerzOrt)}
      <div class="frage">Wie stark? <b id="st-wert">${c.schmerzStaerke ?? 3}</b> von 10</div>
      <input type="range" min="0" max="10" value="${c.schmerzStaerke ?? 3}" data-feld="schmerzStaerke">` : ""}
    <div class="frage">Krank?</div>${segment("krankheit", [["keins", "Nein"], ["leicht", "Leicht"], ["deutlich", "Deutlich"]], c.krankheit)}
    ${c.krankheit !== "keins" ? `<label class="haken"><input type="checkbox" data-feld="fieber" ${c.fieber ? "checked" : ""}> Fieber</label>` : ""}
    <label class="haken"><input type="checkbox" data-feld="warnzeichen" ${c.warnzeichen ? "checked" : ""}> Brustschmerz oder Herzrasen in Ruhe</label>
    <div class="frage">Beine <span class="leise">1 schwer · 5 frisch</span></div>${segment("beine", stufen(5), c.beine)}
    <div class="frage">Motivation <span class="leise">1 keine · 5 hoch</span></div>${segment("motivation", stufen(5), c.motivation)}
    <div class="frage">Körpergefühl <b id="gf-wert">${c.gefuehl ?? 50}</b></div>
    <input type="range" min="0" max="100" value="${c.gefuehl ?? 50}" data-feld="gefuehl" aria-label="Körpergefühl 0 schlecht bis 100 super">
    <div class="skala"><span>schlecht</span><span>super</span></div>
    <div class="frage">Zeit heute <span class="leise">optional</span></div>
    ${segment("zeitbudgetMin", [["", "offen"], [30, "30"], [45, "45"], [60, "60"], [90, "90"], [120, "120"]], c.zeitbudgetMin ?? "")}
  </section>
  <button class="primaer gross" data-aktion="empfehlung">Empfehlung anzeigen</button>
  <button class="leise-knopf" data-aktion="zurueck">Abbrechen</button>`;
}

function ansichtWoche() {
  const h = heute();
  const montag = plusTage(wochenStart(h), 7 * wocheVersatz);
  const w = wocheZu(montag);
  const tage = daten.plan.filter((e) => e.datum >= montag && e.datum <= plusTage(montag, 6));
  const ist = daten.aktivitaeten.filter((a) => a.datum >= montag && a.datum <= plusTage(montag, 6));
  const istStd = ist.reduce((s, a) => s + a.dauerMin, 0) / 60;
  let html = `<header class="kopf zeile"><button class="pfeil" data-aktion="woche" data-wert="-1" aria-label="Vorige Woche">‹</button>
    <div><div class="datum">${w ? `Woche ${w.nr} · ${esc(w.phase)}` : "Außerhalb des Plans"}</div><div class="unter">${datumKurz(montag)} bis ${datumKurz(plusTage(montag, 6))}</div></div>
    <button class="pfeil" data-aktion="woche" data-wert="1" aria-label="Nächste Woche">›</button></header>`;
  if (meldung) html += `<div class="meldung">${esc(meldung)}</div>`;
  if (w) {
    html += `<section class="kacheln">
      <div class="kachel"><div class="wert">${zahl(istStd)} / ${zahl(w.stunden)}</div><div class="was">Stunden ist / Plan</div></div>
      <div class="kachel"><div class="wert">${w.laufKm}</div><div class="was">Lauf-km</div></div>
      <div class="kachel"><div class="wert">${w.hmAuf}</div><div class="was">Hm bergauf</div></div>
      <div class="kachel"><div class="wert">${w.stepperHm}</div><div class="was">Stepper-Hm</div></div>
    </section>`;
  }
  html += `<section class="karte tage">`;
  if (!tage.length) html += `<p class="leise">Für diese Woche gibt es keinen Plan.</p>`;
  for (const e of tage) {
    const weg = e.status === "gestrichen" || e.status === "verschoben";
    const offen = e.datum < h && (e.status === "geplant") && e.sport !== "ruhe";
    html += `<div class="tag ${e.datum === h ? "heute" : ""} ${weg ? "weg" : ""}">
      <div class="wt">${datumKurz(e.datum).split(",")[0]}<small>${e.datum.slice(8)}.${e.datum.slice(5, 7)}.</small></div>
      <div class="inhalt"><div class="titel">${esc(e.titel)}${e.istSchluessel ? ' <span class="badge schluessel">Schlüssel</span>' : ""}</div>
        <div class="meta">${[dauerText(e.dauerMin), zoneText(e), e.status !== "geplant" ? STATUS[e.status] : ""].filter(Boolean).join(" · ")}</div>
        ${weg ? "" : deepPlan(e)}
        ${offen ? `<div class="knoepfe klein"><button data-aktion="tag-erledigt" data-id="${esc(e.id)}">Erledigt</button><button data-aktion="tag-ausgelassen" data-id="${esc(e.id)}">Ausgelassen</button></div>` : ""}
      </div></div>`;
  }
  html += `</section>`;
  return html;
}

function ansichtFortschritt() {
  const h = heute();
  const k = daten.konfig;
  const g = acwr(daten.aktivitaeten, h, (a) => last(a, k).wert).verhaeltnis;
  const l = acwr(daten.aktivitaeten, h, laufMech).verhaeltnis;
  const tw = daten.tageswerte.find((t) => t.datum === h);
  const b = baseline(daten.tageswerte, h, "hrv");
  const w = wocheZu(h);
  let html = `<header class="kopf"><div class="datum">Fortschritt</div><div class="unter">noch ${Math.max(0, tageZwischen(h, RENNTAG))} Tage bis zum Rennen</div></header>
  <section class="kacheln">
    <div class="kachel"><div class="wert">${w ? w.nr : "–"}<small> / 20</small></div><div class="was">Trainingswoche</div></div>
    <div class="kachel"><div class="wert">${g == null ? "–" : zahl(g, 2)}</div><div class="was">Belastung 7 T. zu 4 Wo.<br>(Grenze ${zahl(k.acwrGrenze)})</div></div>
    <div class="kachel"><div class="wert">${l == null ? "–" : zahl(l, 2)}</div><div class="was">Laufbelastung 7 T. zu 4 Wo.</div></div>
    <div class="kachel"><div class="wert">${tw?.hrv ?? "–"}<small> ms</small></div><div class="was">HRV heute${b ? ` (Schnitt ${zahl(b.mittel, 0)})` : ""}</div></div>
  </section>`;

  // Wochenstunden: Plan (Umriss) gegen Ist (gefüllt)
  const wochen = MAKROPLAN.map((p) => ({ nr: p.nr, plan: p.stunden, ist: daten.aktivitaeten.filter((a) => wochenStart(a.datum) === p.start).reduce((s, a) => s + a.dauerMin, 0) / 60, start: p.start }));
  const maxH = 11, B = 340, H = 150, links = 22, unten = 18, oben = 6;
  const sx = (B - links) / wochen.length, sy = (v: number) => H - unten - (v / maxH) * (H - unten - oben);
  let svg = `<svg viewBox="0 0 ${B} ${H}" class="chart" role="img" aria-label="Stunden pro Woche, Plan und Ist">`;
  for (const v of [0, 5, 10]) svg += `<line x1="${links}" x2="${B}" y1="${sy(v)}" y2="${sy(v)}" class="gitter"/><text x="${links - 4}" y="${sy(v) + 3}" class="achse" text-anchor="end">${v}</text>`;
  wochen.forEach((x, i) => {
    const x0 = links + i * sx + 1.5, bw = sx - 3;
    const aktuell = x.start === wochenStart(h);
    svg += `<g data-aktion="balken" data-info="Woche ${x.nr}: Plan ${zahl(x.plan)} h, Ist ${zahl(x.ist)} h" class="balken">
      <rect x="${links + i * sx}" y="0" width="${sx}" height="${H}" fill="transparent"/>
      <rect x="${x0}" y="${sy(x.plan)}" width="${bw}" height="${sy(0) - sy(x.plan)}" class="plan" rx="2"/>
      ${x.ist > 0 ? `<rect x="${x0 + 2}" y="${sy(Math.min(x.ist, maxH))}" width="${bw - 4}" height="${sy(0) - sy(Math.min(x.ist, maxH))}" class="ist" rx="2"/>` : ""}
      ${x.nr % 4 === 1 || aktuell ? `<text x="${x0 + bw / 2}" y="${H - 5}" class="achse ${aktuell ? "jetzt" : ""}" text-anchor="middle">${x.nr}</text>` : ""}</g>`;
  });
  svg += `</svg>`;
  html += `<section class="karte"><div class="label">Stunden pro Woche</div>
    <div class="legende"><span><i class="l-plan"></i>Plan</span><span><i class="l-ist"></i>Ist</span></div>
    ${svg}<div class="balken-info" aria-live="polite">${esc(balkenInfo || "Tippe auf eine Woche für die Werte.")}</div>
    <details><summary>Als Tabelle</summary><table><tr><th>Woche</th><th>Plan h</th><th>Ist h</th></tr>
    ${wochen.map((x) => `<tr><td>${x.nr}</td><td>${zahl(x.plan)}</td><td>${zahl(x.ist)}</td></tr>`).join("")}</table></details></section>`;

  // HRV der letzten 28 Tage
  const von = plusTage(h, -27);
  const punkte = daten.tageswerte.filter((t) => t.datum >= von && t.datum <= h && t.hrv != null).sort((a, b) => a.datum.localeCompare(b.datum));
  html += `<section class="karte"><div class="label">HRV, letzte 4 Wochen</div>`;
  if (punkte.length < 2) {
    html += `<p class="leise">Noch keine HRV-Werte. Sie kommen mit dem Garmin-Abruf (Meilenstein 6).</p>`;
  } else {
    const werte = punkte.map((p) => p.hrv!);
    const lo = Math.min(...werte) - 5, hi = Math.max(...werte) + 5;
    const px = (d: string) => links + (tageZwischen(von, d) / 27) * (B - links - 4);
    const py = (v: number) => H - unten - ((v - lo) / (hi - lo)) * (H - unten - oben);
    let s = `<svg viewBox="0 0 ${B} ${H}" class="chart" role="img" aria-label="HRV-Verlauf">`;
    for (const v of [Math.ceil(lo / 10) * 10, Math.floor(hi / 10) * 10]) s += `<line x1="${links}" x2="${B}" y1="${py(v)}" y2="${py(v)}" class="gitter"/><text x="${links - 4}" y="${py(v) + 3}" class="achse" text-anchor="end">${v}</text>`;
    if (b) s += `<line x1="${links}" x2="${B}" y1="${py(b.mittel)}" y2="${py(b.mittel)}" class="schnitt"/>`;
    s += `<polyline points="${punkte.map((p) => `${px(p.datum)},${py(p.hrv!)}`).join(" ")}" class="linie"/>`;
    const letzter = punkte[punkte.length - 1]!;
    s += `<circle cx="${px(letzter.datum)}" cy="${py(letzter.hrv!)}" r="4" class="punkt"/></svg>`;
    html += `${s}<div class="leise">Gestrichelt: Schnitt der 28 Tage davor${b ? ` (${zahl(b.mittel, 0)} ms)` : ""}. Letzter Wert ${letzter.hrv} ms am ${datumKurz(letzter.datum)}.</div>`;
  }
  html += `</section>`;
  return html;
}

const KONFIG_TEXT: [keyof RegelKonfig, string][] = [
  ["schmerzKeinLaufenAb", "Schmerz ab dieser Stärke: kein Laufen"],
  ["schmerzRuheAb", "Schmerz ab dieser Stärke: Ruhetag"],
  ["schmerzTageBisAbklaerung", "Gleicher Schmerzort so viele Tage: Arzt"],
  ["leichtKrankMaxMin", "Leicht krank: höchstens Minuten"],
  ["hrvSdFaktor", "HRV auffällig unter Schnitt minus x Standardabw."],
  ["ruhepulsPlus", "Ruhepuls auffällig über Schnitt plus"],
  ["einSignalUmfangFaktor", "Ein Warnsignal: Umfang mal"],
  ["acwrGrenze", "Belastungsverhältnis Grenze"],
  ["acwrUmfangFaktor", "Belastung zu hoch: Umfang mal"],
  ["schlafMinH", "Schlaf unter Stunden ..."],
  ["schlafNaechte", "... so viele Nächte: keine Schlüsseleinheit"],
  ["beineSchwerBis", "Beine bis zu diesem Wert: kein Laufen"],
  ["gefuehlNiedrigBis", "Körpergefühl bis zu diesem Wert: locker"],
  ["baselineMinTage", "Nötige Tage Vergleichswerte"],
  ["regenerationMaxMin", "Regeneration: höchstens Minuten"],
  ["schluesselErsatzMaxMin", "Ersatz für Schlüsseleinheit: höchstens Minuten"],
];

function ansichtMehr() {
  const k = daten.konfig;
  const anzahl = `${daten.checkins.length} Check-ins, ${daten.aktivitaeten.length} Einheiten, ${daten.tageswerte.length} Tage Garmin-Werte`;
  return `<header class="kopf"><div class="datum">Einstellungen</div><div class="unter">Version ${VERSION}</div></header>
  ${meldung ? `<div class="meldung">${esc(meldung)}</div>` : ""}
  <section class="karte">
    <div class="label">Deine Daten</div>
    <p>Alles liegt nur auf diesem iPhone. Gespeichert: ${anzahl}.</p>
    <p class="leise" id="speicher">Dauerhafter Speicher: wird geprüft …</p>
    <div class="knoepfe"><button class="primaer" data-aktion="export">Daten exportieren</button>
    <label class="knopf">Export einlesen<input type="file" accept="application/json,.json" id="import" hidden></label></div>
    <p class="leise">Tipp: Exportiere einmal pro Woche und lege die Datei in „Dateien“ ab. Safari kann Daten löschen, wenn du die Seite lange nicht öffnest.</p>
  </section>
  <section class="karte">
    <div class="label">Letzte Garmin-Übergabe</div>
    <div id="diagnose" class="leise klein-text">Keine Übergabe gespeichert.</div>
  </section>
  <section class="karte">
    <div class="label">Regel-Schwellen</div>
    <p class="leise">Diese Werte steuern die Empfehlung. Erklärung siehe <a href="https://github.com/kmaxx99/ultra-coach/blob/main/docs/regeln.md">Regeln</a>.</p>
    <form id="konfig">
      ${KONFIG_TEXT.map(([key, text]) => `<label class="feld zeile"><span>${text}</span><input type="text" inputmode="decimal" name="${key}" value="${String(k[key]).replace(".", ",")}"></label>`).join("")}
      <label class="feld"><span>Bekannte Schwachstellen</span>${segment("schwachstelle", ORTE.filter(([o]) => o !== "andere"), "")}</label>
      <div class="knoepfe"><button class="primaer" type="submit">Speichern</button><button type="button" data-aktion="standard">Standardwerte</button></div>
    </form>
  </section>
  <section class="karte">
    <div class="label">Alles löschen</div>
    <p class="leise">Löscht alle Check-ins, Einheiten, Garmin-Werte und Einstellungen auf diesem iPhone. Exportiere vorher, wenn du sie behalten willst.</p>
    ${loeschenBestaetigen
      ? `<div class="knoepfe"><button class="gefahr" data-aktion="loeschen-ja">Ja, endgültig löschen</button><button data-aktion="loeschen-nein">Abbrechen</button></div>`
      : `<button class="gefahr" data-aktion="loeschen">Alle Daten löschen</button>`}
  </section>`;
}


// ---------- Profil ----------
/** Halbkreis-Tacho: Wert auf einer Skala, grüner Bogen = Zielbereich. */
function tacho(titel: string, wert: number | null, min: number, max: number, ziel: [number, number], format: (v: number) => string, unter: string) {
  const W = 150, H = 92, cx = 75, cy = 78, r = 60;
  const winkel = (v: number) => Math.PI * (1 - (Math.min(max, Math.max(min, v)) - min) / (max - min));
  const punkt = (v: number, rr = r) => [cx + rr * Math.cos(winkel(v)), cy - rr * Math.sin(winkel(v))] as const;
  const bogen = (a: number, b: number) => {
    const [x1, y1] = punkt(a), [x2, y2] = punkt(b);
    return `M${x1.toFixed(1)},${y1.toFixed(1)} A${r},${r} 0 0 1 ${x2.toFixed(1)},${y2.toFixed(1)}`;
  };
  const imZiel = wert != null && wert >= ziel[0] && wert <= ziel[1];
  let svg = `<svg viewBox="0 0 ${W} ${H}" class="tacho" role="img" aria-label="${esc(titel)}: ${wert == null ? "keine Daten" : format(wert)}, Zielbereich ${format(ziel[0])} bis ${format(ziel[1])}">
    <path d="${bogen(min, max)}" class="spur"/><path d="${bogen(ziel[0], ziel[1])}" class="zielbogen"/>`;
  if (wert != null) {
    const [nx, ny] = punkt(wert, r - 8);
    svg += `<line x1="${cx}" y1="${cy}" x2="${nx.toFixed(1)}" y2="${ny.toFixed(1)}" class="nadel"/><circle cx="${cx}" cy="${cy}" r="4" class="nabe"/>`;
  }
  svg += `</svg>`;
  return `<div class="kachel tacho-kachel"><div class="was">${esc(titel)}</div>${svg}
    <div class="wert">${wert == null ? "–" : format(wert)}</div>
    <div class="was">${wert == null ? "keine Pulsdaten" : imZiel ? "✓ im Zielbereich" : wert < ziel[0] ? "▼ unter Zielbereich" : "▲ über Zielbereich"}</div>
    <div class="was klein">Ziel ${format(ziel[0])}–${format(ziel[1])}${unter ? ` · ${esc(unter)}` : ""}</div></div>`;
}

function mittel(werte: (number | undefined)[]) {
  const v = werte.filter((x): x is number => x != null);
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null;
}

function ansichtProfil() {
  const h = heute();
  const von28 = plusTage(h, -28);
  const akts28 = daten.aktivitaeten.filter((a) => a.datum >= von28 && a.datum < h);
  const zonen = [0, 0, 0, 0, 0];
  for (const a of akts28) a.zonenSekunden?.forEach((s, i) => (zonen[i]! += s));
  const summe = zonen.reduce((s, x) => s + x, 0);
  const anteil = (...i: number[]) => (summe ? i.reduce((s, x) => s + zonen[x]!, 0) / summe : null);
  const pct = (v: number) => `${Math.round(v * 100)} %`;
  const g = acwr(daten.aktivitaeten, h, (a) => last(a, daten.konfig).wert).verhaeltnis;
  const stdPuls = summe / 3600;

  let html = `<header class="kopf"><div class="datum">Profil</div><div class="unter">Trainingsfokus der letzten 4 Wochen · ${zahl(stdPuls)} h mit Pulsdaten</div></header>
  <section class="kacheln">
    ${tacho("Grundlage (Zone 1–2)", anteil(0, 1), 0, 1, [0.8, 0.95], pct, "")}
    ${tacho("Intensiv (Zone 3–4)", anteil(2, 3), 0, 0.4, [0.05, 0.15], pct, "")}
    ${tacho("Anaerob (Zone 5)", anteil(4), 0, 0.2, [0, 0.03], pct, "")}
    ${tacho("Belastung 7 T. zu 4 Wo.", g, 0, 2, [0.8, daten.konfig.acwrGrenze], (v) => zahl(v, 2), "")}
  </section>
  <p class="leise klein">Zielbereiche aus deinem Plan: Intensität 5–10 % der Zeit, Rest locker. Die Anteile sind die Zeit in deinen Garmin-Pulszonen.</p>`;

  // Trainingseffekte nach Garmin
  const labels = new Map<string, number>();
  for (const a of akts28) { const t = trainingsziel(a).text; labels.set(t, (labels.get(t) ?? 0) + 1); }
  if (labels.size) {
    const maxN = Math.max(...labels.values());
    html += `<section class="karte"><div class="label">Einheiten nach Trainingsziel (4 Wochen)</div>
      ${[...labels.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `<div class="balkenzeile"><span class="name">${esc(t)}</span><span class="spur"><i style="width:${(n / maxN) * 100}%"></i></span><span class="zahl">${n}</span></div>`).join("")}
    </section>`;
  }

  // Pulszonen
  const verlauf = daten.hfZonenVerlauf;
  const sportarten = [...new Set(verlauf.map((z) => z.sport))];
  html += `<section class="karte"><div class="label">Deine Pulszonen</div>`;
  if (!verlauf.length) {
    html += `<p class="leise">Noch keine Pulszonen. Sie kommen mit dem zusätzlichen Abruf im Kurzbefehl (Pulszonen).</p>`;
  } else {
    for (const sp of sportarten) {
      const staende = verlauf.filter((z) => z.sport === sp);
      const z = staende[staende.length - 1]!, erster = staende[0]!;
      const bis = (i: number) => (i < 4 ? z.untergrenzen[i + 1]! - 1 : z.max ?? 0);
      const diff = (i: number) => {
        if (staende.length < 2) return "";
        const d = z.untergrenzen[i]! - erster.untergrenzen[i]!;
        return d ? ` <span class="leise">(${d > 0 ? "+" : ""}${d} seit ${datumKurz(erster.datum)})</span>` : "";
      };
      html += `<div class="unterlabel">${esc(sp === "DEFAULT" ? "Allgemein" : sp.charAt(0) + sp.slice(1).toLowerCase())}${z.methode ? ` · ${esc(z.methode.replace(/_/g, " ").toLowerCase())}` : ""} · Stand ${datumKurz(z.datum)}</div>
      <table><tr><th>Zone</th><th>Puls</th></tr>
      ${z.untergrenzen.map((u, i) => `<tr><td>Zone ${i + 1}</td><td>${u}–${bis(i)}${diff(i)}</td></tr>`).join("")}
      </table>
      <div class="leise klein">Max ${z.max ?? "–"} · Ruhe ${z.ruhe ?? "–"} · Schwelle ${z.schwelle ?? "–"}</div>`;
    }
  }
  html += `</section>`;

  // Kennzahlen
  const tw = daten.tageswerte;
  const zeitraum = (von: string, bis: string) => tw.filter((t) => t.datum >= von && t.datum <= bis);
  const letzte7 = zeitraum(plusTage(h, -6), h), davor = zeitraum(plusTage(h, -34), plusTage(h, -7));
  const zeile = (name: string, jetzt: number | null, vorher: number | null, einheit: string, st = 0, besserHoch = true) => {
    if (jetzt == null) return `<tr><td>${name}</td><td>–</td><td></td></tr>`;
    let trend = "";
    if (vorher != null) {
      const d = jetzt - vorher;
      const pfeil = Math.abs(d) < Math.pow(10, -st) / 2 ? "→" : d > 0 ? "↑" : "↓";
      trend = pfeil === "→" ? "→ gleich" : `${pfeil} ${d > 0 ? "+" : ""}${zahl(d, st)} ${esc(einheit)}${(d > 0) === besserHoch ? " gut" : ""}`;
    }
    return `<tr><td>${name}</td><td>${zahl(jetzt, st)} ${esc(einheit)}</td><td class="leise">${trend}</td></tr>`;
  };
  const vo2Liste = tw.filter((t) => t.vo2max != null).sort((a, b) => a.datum.localeCompare(b.datum));
  const vo2Jetzt = vo2Liste.length ? vo2Liste[vo2Liste.length - 1]!.vo2max! : null;
  const vo2Alt = vo2Liste.find((t) => t.datum >= plusTage(h, -35))?.vo2max ?? null;
  html += `<section class="karte"><div class="label">Körperwerte</div>
    <table><tr><th></th><th>letzte 7 Tage</th><th>gegen 4 Wochen davor</th></tr>
    ${zeile("Ruhepuls", mittel(letzte7.map((t) => t.ruhepuls)), mittel(davor.map((t) => t.ruhepuls)), "", 1, false)}
    ${zeile("HRV", mittel(letzte7.map((t) => t.hrv)), mittel(davor.map((t) => t.hrv)), "ms", 0, true)}
    ${zeile("Schlaf", (mittel(letzte7.map((t) => t.schlafS)) ?? NaN) / 3600 || null, (mittel(davor.map((t) => t.schlafS)) ?? NaN) / 3600 || null, "h", 1, true)}
    ${zeile("VO2max", vo2Jetzt, vo2Jetzt != null && vo2Alt != null && vo2Alt !== vo2Jetzt ? vo2Alt : vo2Jetzt, "", 1, true)}
    </table>
    <p class="leise klein">„gut“ heißt: Der Wert hat sich in die günstige Richtung bewegt. Ruhepuls niedriger, HRV, Schlaf und VO2max höher.</p></section>`;

  // Umfang je Woche
  const wochen = [3, 2, 1, 0].map((n) => {
    const start = plusTage(wochenStart(h), -7 * n);
    const a = daten.aktivitaeten.filter((x) => x.datum >= start && x.datum <= plusTage(start, 6));
    const lauf = a.filter((x) => ["lauf", "trail", "laufband_steigung"].includes(x.sport));
    return { start, std: a.reduce((s, x) => s + x.dauerMin, 0) / 60, km: lauf.reduce((s, x) => s + (x.distanzKm ?? 0), 0), hm: lauf.reduce((s, x) => s + (x.hmAuf ?? 0), 0), n: a.length };
  });
  html += `<section class="karte"><div class="label">Umfang je Woche</div>
    <table><tr><th>Woche ab</th><th>Std</th><th>Lauf-km</th><th>Hm+</th><th>Einh.</th></tr>
    ${wochen.map((w) => `<tr><td>${datumKurz(w.start)}</td><td>${zahl(w.std)}</td><td>${zahl(w.km)}</td><td>${Math.round(w.hm)}</td><td>${w.n}</td></tr>`).join("")}
    </table></section>`;

  // Renn-Check: Effort-km pro Stunde bei Läufen draußen
  const laeufe = akts28.filter((a) => (a.sport === "trail" || a.sport === "lauf") && a.distanzKm && a.dauerMin >= 45);
  const laengster = [...laeufe].sort((a, b) => b.dauerMin - a.dauerMin)[0];
  const ekmh = (a: Aktivitaet) => (a.distanzKm! + (a.hmAuf ?? 0) / 100) / (a.dauerMin / 60);
  const schnitt = laeufe.length ? laeufe.reduce((s, a) => s + ekmh(a), 0) / laeufe.length : null;
  html += `<section class="karte"><div class="label">Renn-Check: 100 km unter 16 h</div>
    <table>
      <tr><td>Nötiges Tempo im Rennen</td><td>8,9 Effort-km/h</td></tr>
      <tr><td>Dein Schnitt (Läufe ab 45 min, 4 Wochen)</td><td>${schnitt == null ? "–" : `${zahl(schnitt)} Effort-km/h`}</td></tr>
      <tr><td>Längster Lauf (4 Wochen)</td><td>${laengster ? `${dauerText(laengster.dauerMin)} · ${zahl(laengster.distanzKm!)} km · ${laengster.hmAuf ?? 0} Hm` : "–"}</td></tr>
    </table>
    <p class="leise klein">Effort-km = km + Höhenmeter bergauf ÷ 100. Das Rennen hat etwa 142 Effort-km. Im Training läufst du kürzer und frischer, dein Schnitt sollte deshalb deutlich über 8,9 liegen. Pausen an Verpflegungsstellen kommen im Rennen noch dazu.</p></section>`;
  return html;
}

// ---------- Rendern ----------
function render() {
  const f: Record<Ansicht, () => string> = { heute: ansichtHeute, checkin: ansichtCheckin, woche: ansichtWoche, fortschritt: ansichtFortschritt, profil: ansichtProfil, mehr: ansichtMehr };
  app.innerHTML = f[ansicht]();
  nav.querySelectorAll("button").forEach((b) => b.setAttribute("aria-current", String(b.dataset.ziel === ansicht || (ansicht === "checkin" && b.dataset.ziel === "heute"))));
  if (ansicht === "mehr") nachRenderMehr();
}

function nachRenderMehr() {
  const sp = document.getElementById("speicher")!;
  if (navigator.storage?.persisted) {
    navigator.storage.persisted().then((p) => { sp.innerHTML = p ? "Dauerhafter Speicher: ja" : 'Dauerhafter Speicher: nein. <button class="leise-knopf inline" data-aktion="persist">Anfordern</button>'; });
  } else sp.textContent = "Dauerhafter Speicher: unbekannt";
  hole<{ key: string; wert: { zeit: string; laenge: number; teile: number; form: string[] } }>("einstellung", "diagnose").then((d) => {
    if (!d) return;
    const w = d.wert;
    document.getElementById("diagnose")!.innerHTML = `${esc(w.zeit.slice(0, 16).replace("T", " "))} · ${w.laenge} Zeichen · ${w.teile} Teile<ol>${w.form.map((f) => `<li>${esc(f.replace(/^\d+\. /, ""))}</li>`).join("")}</ol>`;
  });
  // Schwachstellen-Knöpfe markieren
  app.querySelectorAll<HTMLButtonElement>('[data-feld="schwachstelle"]').forEach((b) => b.setAttribute("aria-pressed", String(daten.konfig.schwachstellen.includes(b.dataset.wert!))));
  document.getElementById("konfig")!.addEventListener("submit", async (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target as HTMLFormElement);
    const neu: RegelKonfig = { ...daten.konfig };
    for (const [key] of KONFIG_TEXT) {
      const v = Number(String(fd.get(key)).replace(",", "."));
      if (Number.isFinite(v)) (neu as unknown as Record<string, number>)[key] = v;
    }
    neu.schwachstellen = [...app.querySelectorAll<HTMLButtonElement>('[data-feld="schwachstelle"][aria-pressed="true"]')].map((b) => b.dataset.wert!);
    await speichere("einstellung", { key: "konfig", wert: neu });
    await neuLaden("Schwellen gespeichert. Sie gelten ab dem nächsten Check-in.");
  });
  document.getElementById("import")!.addEventListener("change", async (ev) => {
    const datei = (ev.target as HTMLInputElement).files?.[0];
    if (!datei) return;
    try {
      await importiere(JSON.parse(await datei.text()));
      await neuLaden("Export eingelesen.");
    } catch (e) {
      await neuLaden(`Einlesen fehlgeschlagen: ${(e as Error).message}`);
    }
  });
}

async function neuLaden(text = "") {
  daten = await ladeDaten();
  meldung = text;
  render();
}

function wechsle(a: Ansicht) {
  ansicht = a;
  meldung = "";
  rueckmeldung = null;
  loeschenBestaetigen = false;
  balkenInfo = "";
  if (a === "woche") wocheVersatz = 0;
  render();
  window.scrollTo(0, 0);
}

// ---------- Ereignisse ----------
nav.addEventListener("click", (ev) => {
  const b = (ev.target as HTMLElement).closest("button");
  if (b?.dataset.ziel) wechsle(b.dataset.ziel as Ansicht);
});

app.addEventListener("input", (ev) => {
  const el = ev.target as HTMLInputElement;
  if (ansicht === "checkin" && el.dataset.feld) {
    const f = el.dataset.feld;
    if (f === "schmerzStaerke") { entwurf.schmerzStaerke = Number(el.value); document.getElementById("st-wert")!.textContent = el.value; }
    if (f === "gefuehl") { entwurf.gefuehl = Number(el.value); document.getElementById("gf-wert")!.textContent = el.value; }
    if (f === "fieber") entwurf.fieber = el.checked;
    if (f === "warnzeichen") entwurf.warnzeichen = el.checked;
  }
  if (el.id === "rm-rpe" && rueckmeldung) { rueckmeldung.rpe = Number(el.value); document.getElementById("rm-rpe-wert")!.textContent = el.value; }
  if (el.id === "rm-dauer" && rueckmeldung) rueckmeldung.dauer = Number(el.value);
});

app.addEventListener("click", async (ev) => {
  const el = (ev.target as Element).closest<HTMLElement | SVGElement>("[data-aktion]");
  if (!el) return;
  const a = el.dataset.aktion!;
  const h = heute();

  if (a === "checkin") { entwurf = neuerEntwurf(h); wechsle("checkin"); return; }
  if (a === "zurueck") { wechsle("heute"); return; }
  if (a === "setze") {
    const feld = el.dataset.feld!, wert = el.dataset.wert!;
    if (feld === "schwachstelle") { el.setAttribute("aria-pressed", String(el.getAttribute("aria-pressed") !== "true")); return; }
    if (feld === "schmerz") { entwurf.schmerz = wert === "ja"; if (entwurf.schmerz) entwurf.schmerzStaerke ??= 3; else { delete entwurf.schmerzOrt; delete entwurf.schmerzStaerke; } }
    if (feld === "schmerzOrt") entwurf.schmerzOrt = wert;
    if (feld === "krankheit") { entwurf.krankheit = wert as Krankheit; if (wert === "keins") entwurf.fieber = false; }
    if (feld === "beine") entwurf.beine = Number(wert);
    if (feld === "motivation") entwurf.motivation = Number(wert);
    if (feld === "zeitbudgetMin") { if (wert) entwurf.zeitbudgetMin = Number(wert); else delete entwurf.zeitbudgetMin; }
    const y = window.scrollY; render(); window.scrollTo(0, y);
    return;
  }
  if (a === "empfehlung") {
    if (entwurf.schmerz && !entwurf.schmerzOrt) { alertInline("Bitte wähle, wo es schmerzt."); return; }
    await berechneEmpfehlung(daten, entwurf);
    daten = await ladeDaten();
    wechsle("heute");
    return;
  }
  if (a === "rm") {
    const emp = daten.empfehlungen.find((e) => e.datum === h);
    rueckmeldung = { status: el.dataset.status as Status, dauer: emp?.einheit.dauerMin ?? 60, rpe: 4 };
    render(); return;
  }
  if (a === "rm-abbrechen") { rueckmeldung = null; render(); return; }
  if (a === "rm-speichern" && rueckmeldung) {
    const emp = daten.empfehlungen.find((e) => e.datum === h)!;
    const g = geplantAm(daten, h)!;
    const akt: Aktivitaet = { id: `m-${h}`, quelle: "manuell", datum: h, sport: emp.einheit.sport, dauerMin: rueckmeldung.dauer, rpe: rueckmeldung.rpe,
      distanzKm: emp.einheit.distanzKm, hmAuf: emp.einheit.hmAuf, hmAb: emp.einheit.hmAuf };
    await speichereAktivitaet(akt);
    const msg = await setzeStatus(g, rueckmeldung.status, h);
    rueckmeldung = null;
    await neuLaden(msg.join(" "));
    return;
  }
  if (a === "ausgelassen") {
    const g = geplantAm(daten, h)!;
    const msg = await setzeStatus(g, "ausgelassen", h);
    await neuLaden(msg.join(" "));
    return;
  }
  if (a === "status-zurueck") {
    const g = geplantAm(daten, h)!;
    await setzeStatus(g, "geplant", h);
    await neuLaden();
    return;
  }
  if (a === "woche") { wocheVersatz += Number(el.dataset.wert); meldung = ""; render(); return; }
  if (a === "tag-erledigt" || a === "tag-ausgelassen") {
    const e = daten.plan.find((x) => x.id === el.dataset.id)!;
    if (a === "tag-erledigt") await speichereAktivitaet({ id: `m-${e.datum}`, quelle: "manuell", datum: e.datum, sport: e.sport, dauerMin: e.dauerMin, distanzKm: e.distanzKm, hmAuf: e.hmAuf, hmAb: e.hmAuf });
    const msg = await setzeStatus(e, a === "tag-erledigt" ? "erledigt" : "ausgelassen", h);
    await neuLaden(msg.join(" "));
    return;
  }
  if (a === "balken") { balkenInfo = el.dataset.info ?? ""; const y = window.scrollY; render(); window.scrollTo(0, y); return; }
  if (a === "export") { await exportDatei(); return; }
  if (a === "persist") { await navigator.storage?.persist?.(); render(); return; }
  if (a === "standard") { await speichere("einstellung", { key: "konfig", wert: STANDARD_KONFIG }); await neuLaden("Standardwerte wiederhergestellt."); return; }
  if (a === "loeschen") { loeschenBestaetigen = true; render(); return; }
  if (a === "loeschen-nein") { loeschenBestaetigen = false; render(); return; }
  if (a === "loeschen-ja") {
    await loescheAlles();
    loeschenBestaetigen = false;
    await neuLaden("Alle Daten auf diesem iPhone sind gelöscht.");
    return;
  }
});

function alertInline(text: string) {
  meldung = text;
  const box = document.createElement("div");
  box.className = "meldung";
  box.textContent = text;
  app.querySelector(".checkin")?.prepend(box);
}

async function exportDatei() {
  const json = JSON.stringify(await exportiere(), null, 1);
  const name = `ultra-coach-export-${heute()}.json`;
  const datei = new File([json], name, { type: "application/json" });
  if (navigator.canShare?.({ files: [datei] })) {
    try { await navigator.share({ files: [datei], title: name }); return; } catch { /* abgebrochen: Download versuchen */ }
  }
  const url = URL.createObjectURL(datei);
  const link = document.createElement("a");
  link.href = url; link.download = name; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

// ---------- Garmin-Übergabe aus der Adresse ----------
async function pruefeUebergabe(): Promise<string> {
  if (!/^#(j|z)=/.test(location.hash)) return "";
  const hash = location.hash;
  // Daten sofort aus der Adresse entfernen, damit sie nicht im Verlauf stehen bleiben.
  history.replaceState(null, "", location.pathname + location.search);
  try {
    const werte = await leseHash(hash);
    if (!werte) return "";
    await speichere("einstellung", { key: "diagnose", wert: { zeit: new Date().toISOString(), laenge: hash.length, teile: werte.length, form: beschreibeForm(werte) } });
    const g = werteGarminAus(werte);
    if (!g.tageswerte.length && !g.aktivitaeten.length) return "Garmin-Übergabe angekommen, aber keine bekannten Werte gefunden.";
    return await uebernehmeGarmin(g, heute());
  } catch (e) {
    return `Garmin-Übergabe fehlgeschlagen: ${(e as Error).message} (Länge ${hash.length} Zeichen)`;
  }
}

window.addEventListener("hashchange", async () => {
  const text = await pruefeUebergabe();
  if (text) { ansicht = "heute"; await neuLaden(text); }
});

// ---------- Start ----------
pruefeUebergabe()
  .then((text) => neuLaden(text))
  .catch((e) => { app.innerHTML = `<div class="arzt">Speicher konnte nicht geöffnet werden: ${esc((e as Error).message)}</div>`; });
