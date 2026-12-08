import { api } from './api.js?v=20';
import { DEMO } from './demo.js?v=7';

// ── Formatierung ────────────────────────────────────────────────────────────

const fmt = {
  // Zeigt Cent nur, wenn welche vorhanden sind ("43,49 €", aber "18.138 €" bleibt
  // glatt) — rundet also nie echte Cent-Beträge unsichtbar weg. Zeigt bei Cent
  // immer beide Nachkommastellen ("89,90 €", nie "89,9 €"). Für Tabellen,
  // Summenzeilen und alles, wo ein Betrag exakt stimmen muss.
  eur: (v) => {
    const hatCent = Math.round((v ?? 0) * 100) % 100 !== 0;
    return new Intl.NumberFormat('de-DE', {
      style: 'currency', currency: 'EUR',
      minimumFractionDigits: hatCent ? 2 : 0, maximumFractionDigits: 2
    }).format(v ?? 0);
  },

  // Rundet immer auf ganze Euro — bewusst ungenau, nur für die großen
  // Dashboard-Kacheln, wo es um die Größenordnung geht, nicht um den Cent.
  eurKurz: (v) => new Intl.NumberFormat('de-DE', {
    style: 'currency', currency: 'EUR', minimumFractionDigits: 0, maximumFractionDigits: 0
  }).format(v ?? 0),

  pct: (v) => new Intl.NumberFormat('de-DE', {
    style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2
  }).format((v ?? 0) / 100),

  date: (v) => v ? new Date(v).toLocaleDateString('de-DE') : '—',

  dateISO: (v) => {
    if (!v) return '';
    return v.substring(0, 10);
  },
};

// ── Konto-Typ Labels ─────────────────────────────────────────────────────────

const KONTO_TYP_LABEL = {
  giro:       'Girokonto',
  tagesgeld:  'Tagesgeldkonto',
  festgeld:   'Festgeld',
  sparkonto:  'Sparkonto',
  bargeld:    'Bargeld / Safe',
  sonstige:   'Sonstige',
};

// ── Anhang-Helper ─────────────────────────────────────────────────────────────

const ANHANG_ICON_PDF = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="14" height="14"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M9 15h6M9 11h3"/></svg>`;
const ANHANG_ICON_IMG = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" width="14" height="14"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>`;

async function loadAnhaenge(entityTyp, entityId) {
  const container = document.getElementById(`anhang-container-${entityTyp}-${entityId}`);
  if (!container) return;

  let anhaenge = [];
  try { anhaenge = await api.anhaenge.list(entityTyp, entityId); } catch {}

  const listHtml = anhaenge.length
    ? anhaenge.map(a => {
        const icon = (a.mime_type || '').includes('pdf') ? ANHANG_ICON_PDF : ANHANG_ICON_IMG;
        return `<div class="anhang-item">
          ${icon}
          <a href="/api/v1/anhaenge/datei/${a.id}" target="_blank" rel="noopener">${escapeHtml(a.original_name)}</a>
          <button class="btn-icon danger" onclick="deleteAnhang(${a.id},'${entityTyp}',${entityId})" title="Löschen">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>`;
      }).join('')
    : '<p class="form-hint" style="margin:0">Keine Anhänge vorhanden.</p>';

  container.innerHTML = `
    <div class="anhang-list">${listHtml}</div>
    <div class="anhang-upload">
      <label class="btn-anhang-upload">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
        Anhang hinzufügen
        <input type="file" accept=".pdf,.jpg,.jpeg,.png" style="display:none"
          onchange="uploadAnhang('${entityTyp}',${entityId},this)">
      </label>
      <span class="form-hint" style="margin:0">PDF, JPG, PNG — max. 20 MB</span>
    </div>`;
}

window.deleteAnhang = async function(anhangId, entityTyp, entityId) {
  if (!confirm('Anhang wirklich löschen?')) return;
  try {
    await api.anhaenge.delete(anhangId);
    toast('Anhang gelöscht.');
    await loadAnhaenge(entityTyp, entityId);
  } catch (e) { toast(e.message); }
};

window.uploadAnhang = async function(entityTyp, entityId, input) {
  const file = input.files?.[0];
  if (!file) return;
  try {
    await api.anhaenge.upload(entityTyp, entityId, file);
    toast('Anhang hochgeladen.');
    await loadAnhaenge(entityTyp, entityId);
  } catch (e) { toast(e.message); }
};

function anhangPlaceholderHtml(entityTyp, entityId) {
  if (!entityId) {
    return `<p class="form-hint">Anhänge können nach dem ersten Speichern hinzugefügt werden.</p>`;
  }
  return `<div id="anhang-container-${entityTyp}-${entityId}"><p class="form-hint">Lädt…</p></div>`;
}

// ── Chart-Helfer ─────────────────────────────────────────────────────────────

// Liest eine CSS-Variable aus dem Theme
function cssVar(name, fallback) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

// Setzt den Füllstand eines Reglers als CSS-Variable, damit die Strecke links
// vom Griff im Akzentton liegt (nativ wäre sie browserblau). Muss auch nach
// einer Änderung von min/max erneut laufen.
function syncRangeFill(el) {
  if (!el) return;
  const min = Number(el.min) || 0;
  const max = Number(el.max);
  const span = max - min;
  const pct = span > 0 ? ((Number(el.value) - min) / span) * 100 : 0;
  el.style.setProperty('--range-pct', `${Math.max(0, Math.min(100, pct))}%`);
}

document.addEventListener('input', (e) => {
  if (e.target.classList?.contains('range-slider')) syncRangeFill(e.target);
});

// Rechner starten meist heute (Startjahr optional überschreibbar, z. B. beim
// Darlehensrechner), Planjahr 1 endet also im Jahr danach. Echte Jahreszahlen
// sind über 25–30 Jahre hinweg deutlich greifbarer als "J. 1" — man sieht
// sofort, wann man wo steht.
function planKalenderjahr(jahr, startJahr = new Date().getFullYear()) {
  return startJahr + jahr;
}

// Achsenkonfiguration für die Jahres-Achse der Rechner-Charts: vierstellige
// Jahreszahlen brauchen mehr Platz als "J. 1", darum nicht kippen, sondern
// ausdünnen.
// Legendentext der Rechner-Charts: war mit 10px in Wash-Grau auf dem dunklen
// Kartenhintergrund kaum lesbar. Etwas größer, heller und mit dickerem
// Linien-Swatch, damit Farbe und Beschriftung beide auf den ersten Blick
// zuzuordnen sind.
function legendLabels(theme) {
  return {
    font: { family: "'JetBrains Mono', monospace", size: 11, weight: '500' },
    color: theme.text,
    usePointStyle: true,
    pointStyle: 'line',
    boxWidth: 20,
    boxHeight: 3,
    padding: 16,
  };
}

function jahresAchse(theme) {
  return {
    ticks: {
      font: { family: "'JetBrains Mono', monospace", size: 10 },
      color: theme.grey,
      maxTicksLimit: 10,
      maxRotation: 0,
      autoSkip: true,
    },
    grid: { display: false },
  };
}

function chartTheme() {
  return {
    accent:  cssVar('--seal-red', '#C9A84C'),
    grey:    cssVar('--wash-grey', '#888888'),
    text:    cssVar('--ink-black', '#F0F0EE'),
    grid:    'rgba(255,255,255,0.06)',
    font:    cssVar('--font-serif', 'sans-serif'),
  };
}

// Farbpalette für Donut-/Schulden-Charts — hellere, gesättigte Varianten,
// abgestimmt auf den dunklen Kartenhintergrund (#242424).
// Hue-divers statt monochrom — klare Unterscheidbarkeit.
const PALETTE = {
  donut:    ['#4DA8E0', '#6DC44E', '#F0A030'],
  schulden: ['#E04848', '#4DA8E0', '#6DC44E', '#F0A030', '#A880D8', '#C09060'],
};
// Trenn-Farbe zwischen Segmenten (= Hintergrundsfarbe der Chart-Karte)
function segmentBorder() {
  return cssVar('--surface', '#242424');
}

// Blendet eine Leer-Meldung ein/aus, OHNE das Canvas zu zerstören.
// Gibt true zurück, wenn Daten vorhanden sind (Chart soll gezeichnet werden).
function chartEmptyState(canvasId, isEmpty, message) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return false;
  const wrap = canvas.parentElement;
  let overlay = wrap.querySelector('.chart-empty');
  if (isEmpty) {
    canvas.style.display = 'none';
    if (!overlay) {
      overlay = document.createElement('div');
      overlay.className = 'chart-empty';
      wrap.appendChild(overlay);
    }
    overlay.textContent = message;
    overlay.style.display = '';
    return false;
  }
  canvas.style.display = '';
  if (overlay) overlay.remove();
  return true;
}

// ── Finanzmathematik ─────────────────────────────────────────────────────────

// Annuitäts-Restlaufzeit in Monaten.
// zinssatz als Dezimalwert (0.035 = 3,5 %). Gibt {monate} oder {fehler} zurück.
function restlaufzeitMonate(restschuld, zinssatz, rate) {
  if (!restschuld || !rate) return { fehler: 'unvollstaendig' };
  const r = zinssatz / 12;
  if (r <= 0) return { monate: Math.ceil(restschuld / rate) };
  const zinsAnteil = restschuld * r;
  if (rate <= zinsAnteil) return { fehler: 'rate_zu_niedrig' };
  return { monate: Math.ceil(Math.log(rate / (rate - zinsAnteil)) / Math.log(1 + r)) };
}

function formatRestlaufzeit(monate) {
  const jahre  = Math.floor(monate / 12);
  const monRest = monate % 12;
  return jahre > 0
    ? `${jahre} Jahr${jahre !== 1 ? 'e' : ''} ${monRest > 0 ? monRest + ' Monat' + (monRest !== 1 ? 'e' : '') : ''}`.trim()
    : `${monate} Monat${monate !== 1 ? 'e' : ''}`;
}

// ── State ───────────────────────────────────────────────────────────────────

const state = {
  view: 'dashboard',
  demoMode: sessionStorage.getItem('mfb-demo') === '1',
  konten: [],
  darlehen: [],
  depots: [],
  sachwerte: [],
  versicherungen: [],
  vertraege: [],
  kontakte: [],
  notfall: [],
  todos: [],
  sparziele: [],
  hausverbrauch: [],
  rente: { einstellungen: null, bausteine: [] },
  steuerbescheide: [],
  networth: null,
  charts: {},
  editingId: null,
};

// Chart.js berechnet die Canvas-Größe aus der Container-Höhe zum Zeitpunkt
// der letzten Änderung — die Druck-CSS macht den Container flacher, aber
// ohne expliziten resize() bleibt die Zeichenfläche auf dem Bildschirmmaß
// stehen (abgeschnitten statt neu skaliert). Die Achsenbeschriftungen sind
// für den Bildschirm klein und grau (--wash-grey) — auf Papier zu klein und
// zu kontrastarm, darum kurz vor dem Druck größer und schwarz, danach beides
// zurück auf die Bildschirmwerte.
function withChartTicks(fn) {
  Object.values(state.charts).forEach(chart => {
    ['x', 'y'].forEach(axis => {
      const ticks = chart?.options?.scales?.[axis]?.ticks;
      if (ticks) fn(ticks);
    });
  });
}

// update() ohne 'none' animiert den Redraw über requestAnimationFrame — beim
// echten Drucken (PDF-Export direkt nach beforeprint) ist der Frame oft noch
// nicht gezeichnet, wenn der Druck-Snapshot entsteht, darum bleiben Größe
// und Ticks dann auf dem alten Bildschirmstand hängen. 'none' erzwingt einen
// sofortigen, synchronen Redraw.
window.addEventListener('beforeprint', () => {
  withChartTicks(ticks => {
    ticks._screenFontSize = ticks.font?.size;
    ticks._screenColor = ticks.color;
    ticks.font = { ...ticks.font, size: 16, weight: '600' };
    ticks.color = '#000';
  });
  Object.values(state.charts).forEach(c => { c?.resize(); c?.update('none'); });
});
window.addEventListener('afterprint', () => {
  withChartTicks(ticks => {
    if (ticks._screenFontSize !== undefined) ticks.font = { ...ticks.font, size: ticks._screenFontSize };
    if (ticks._screenColor !== undefined) ticks.color = ticks._screenColor;
  });
  Object.values(state.charts).forEach(c => { c?.resize(); c?.update('none'); });
});

// ── Toast ───────────────────────────────────────────────────────────────────

function toast(msg) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  document.getElementById('toast-container').appendChild(el);
  setTimeout(() => el.remove(), 3000);
}

// ── Navigation ──────────────────────────────────────────────────────────────

function navigate(view) {
  state.view = view;
  document.querySelectorAll('.nav-item').forEach(el => {
    const dv = el.dataset.view;
    el.classList.toggle('active', dv === view || (dv === 'rechner' && view.startsWith('rechner-')));
  });
  document.querySelectorAll('.view').forEach(el => {
    el.classList.toggle('active', el.id === `view-${view}`);
  });
  renderCurrentView();
}

// ── Daten laden ─────────────────────────────────────────────────────────────

async function loadAll() {
  if (state.demoMode) {
    state.konten         = DEMO.konten;
    state.darlehen       = DEMO.darlehen;
    state.depots         = DEMO.depots;
    state.sachwerte      = DEMO.sachwerte;
    state.versicherungen = DEMO.versicherungen;
    state.vertraege      = DEMO.vertraege;
    state.kontakte       = DEMO.kontakte;
    state.notfall        = DEMO.notfall;
    state.networth       = DEMO.networth;
    state.todos          = DEMO.todos;
    state.steuerbescheide = DEMO.steuerbescheide;
    state.sparziele      = DEMO.sparziele;
    state.hausverbrauch  = DEMO.hausverbrauch ?? [];
    state.rente          = structuredClone(DEMO.rente);
    return;
  }
  const [konten, darlehen, depots, sachwerte, versicherungen, vertraege, kontakte, notfall, networth, todos, steuerbescheide, sparziele, hausverbrauch, renteEinst, renteBausteine] = await Promise.all([
    api.konten.list(),
    api.darlehen.list(),
    api.depots.list(),
    api.sachvermoegen.list(),
    api.versicherungen.list(),
    api.vertraege.list(),
    api.kontakte.list(),
    api.notfall.list(),
    api.networth.get(),
    api.todos.list(),
    api.steuerbescheide.list(),
    api.sparziele.list(),
    api.hausverbrauch.list(),
    api.rente.einstellungen(),
    api.rente.list(),
  ]);
  state.konten         = konten;
  state.darlehen       = darlehen;
  state.depots         = depots;
  state.sachwerte      = sachwerte;
  state.versicherungen = versicherungen;
  state.vertraege      = vertraege;
  state.kontakte       = kontakte;
  state.notfall        = notfall;
  state.networth       = networth;
  state.todos          = todos;
  state.steuerbescheide = steuerbescheide;
  state.sparziele      = sparziele;
  state.hausverbrauch  = hausverbrauch;
  state.rente          = { einstellungen: renteEinst, bausteine: renteBausteine };
}

function renderCurrentView() {
  if (state.view === 'dashboard') renderDashboard();
  if (state.view === 'konten')    renderKonten();
  if (state.view === 'darlehen')  renderDarlehen();
  if (state.view === 'depots')    renderDepots();
  if (state.view === 'sachwerte')      renderSachwerte();
  if (state.view === 'spending')       renderSpending();
  if (state.view === 'sparziele')      renderSparziele();
  if (state.view === 'versicherungen') renderVersicherungen();
  if (state.view === 'vertraege')      renderVertraege();
  if (state.view === 'steuern')        renderSteuern();
  if (state.view === 'rechner-zinseszins')     renderRechnerZinseszins();
  if (state.view === 'rechner-darlehen')       renderRechnerDarlehen();
  if (state.view === 'rechner-kapitalentnahme') renderRechnerKapitalentnahme();
  if (state.view === 'rechner-immobilie')      renderRechnerImmobilie();
  if (state.view === 'notfall')        renderNotfall();
  if (state.view === 'todos')          renderTodos();
  if (state.view === 'hausverbrauch')  renderHausverbrauch();
  if (state.view === 'rente')          renderRente();
}

// ── Dashboard ───────────────────────────────────────────────────────────────

function renderDashboard() {
  const nw = state.networth?.aktuell ?? {};
  const netto = nw.netto ?? 0;

  // Hero
  document.getElementById('nw-netto').textContent          = fmt.eurKurz(netto);
  document.getElementById('nw-konten').textContent         = fmt.eurKurz(nw.summe_konten ?? 0);
  document.getElementById('nw-depots').textContent         = fmt.eurKurz(nw.summe_depots ?? 0);
  document.getElementById('nw-sachvermoegen').textContent  = fmt.eurKurz(nw.summe_sachvermoegen ?? 0);
  document.getElementById('nw-schulden').textContent       = fmt.eurKurz(nw.summe_schulden ?? 0);

  // Netto-Klasse
  const heroEl = document.getElementById('nw-netto');
  heroEl.className = 'card-value hero mono ' + (netto >= 0 ? '' : 'negative');

  // Fristen & Warnungen
  renderDashboardWarnings();

  // Charts zeichnen
  renderDonutChart();
  renderSchuldenChart();
  renderVerlaufChart();

  // Quick-Listen
  renderDashboardKonten();
  renderDashboardDarlehen();
}

// ── Fristen & Warnungen ───────────────────────────────────────────────────────

function daysUntil(dateStr) {
  if (!dateStr) return null;
  const d = new Date(dateStr); d.setHours(0, 0, 0, 0);
  const t = new Date(); t.setHours(0, 0, 0, 0);
  return Math.floor((d - t) / 86400000);
}

function kuendigungDeadline(item) {
  if (!item.laufzeit_bis || !item.kuendigungsfrist_tage) return null;
  const d = new Date(item.laufzeit_bis);
  d.setDate(d.getDate() - item.kuendigungsfrist_tage);
  return d;
}

// Icons (Lucide, inline)
const WARN_ICONS = {
  car:    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 002 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>',
  file:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
  percent:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><line x1="19" y1="5" x2="5" y2="19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/></svg>',
  bell:   '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M18 8A6 6 0 006 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.7 21a2 2 0 01-3.4 0"/></svg>',
  clock:  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
};

// ── Aktualität ──────────────────────────────────────────────────────────────
// Das Leitprinzip der App ist "einmal im Monat pflegen" — ohne einen Hinweis
// sieht ein acht Monate alter Depotwert genauso aktuell aus wie einer von
// gestern. STALE_TAGE ist bewusst etwas über einem Monat, damit ein normaler
// Pflege-Rhythmus nicht ständig als "veraltet" markiert wird.
const STALE_TAGE = 45;

function istVeraltet(dateStr) {
  const days = daysUntil(dateStr);
  return days !== null && days < -STALE_TAGE;
}

// Datum unter einem Wert (Konten-/Depot-Tabelle) — färbt sich, wenn der Wert
// länger als STALE_TAGE nicht aktualisiert wurde.
function aktualisiertHtml(dateStr) {
  const veraltet = istVeraltet(dateStr);
  const style = veraltet
    ? `color:#F87171;font-weight:500`
    : `color:var(--wash-grey);font-weight:400`;
  const titel = veraltet ? ' title="Seit über 45 Tagen nicht aktualisiert"' : '';
  return `<br><span class="mono" style="font-size:0.72rem;${style}"${titel}>${fmt.date(dateStr)}</span>`;
}

function collectStaleWarnings() {
  const out = [];
  for (const k of state.konten ?? []) {
    if (!istVeraltet(k.aktualisiert_am)) continue;
    out.push({ typ: 'Wert veraltet', icon: WARN_ICONS.clock, name: k.name, days: daysUntil(k.aktualisiert_am), datum: k.aktualisiert_am, view: 'konten' });
  }
  for (const d of state.depots ?? []) {
    if (!istVeraltet(d.aktualisiert_am)) continue;
    out.push({ typ: 'Wert veraltet', icon: WARN_ICONS.clock, name: d.name, days: daysUntil(d.aktualisiert_am), datum: d.aktualisiert_am, view: 'depots' });
  }
  return out;
}

// Glocken-Toggle für Kündigungsfrist-Erinnerung im Formular
function fristBellHtml(active) {
  const on = active === true;
  return `<button type="button" id="f-frist-bell" class="frist-bell${on ? ' active' : ''}"
    data-active="${on}" onclick="toggleFristBell(this)"
    title="Erinnerung an Kündigungsfrist im Dashboard anzeigen">${WARN_ICONS.bell}</button>`;
}

window.toggleFristBell = function(btn) {
  const next = btn.dataset.active !== 'true';
  btn.dataset.active = next;
  btn.classList.toggle('active', next);
};

function collectWarnings() {
  const out = [];

  // TÜV (nur Fahrzeuge) — bis 60 Tage vorher; überfällig immer zeigen (Pflicht)
  for (const s of state.sachwerte ?? []) {
    if (s.kategorie !== 'fahrzeug' || !s.naechster_tuev) continue;
    const days = daysUntil(s.naechster_tuev);
    if (days === null || days > 60) continue;
    out.push({ typ: 'TÜV fällig', icon: WARN_ICONS.car, name: s.bezeichnung, days, datum: s.naechster_tuev, view: 'sachwerte' });
  }

  // Kündigungsfristen Versicherungen — nur mit aktivierter Glocke; Fenster -30…60 Tage
  for (const v of state.versicherungen ?? []) {
    if (!v.frist_erinnerung) continue;
    const days = vsDaysTillKuendigung(v);
    if (days === null || days > 60 || days < -30) continue;
    out.push({ typ: 'Kündigungsfrist', icon: WARN_ICONS.shield, name: v.bezeichnung, days, datum: kuendigungDeadline(v), view: 'versicherungen' });
  }

  // Kündigungsfristen Verträge — nur mit aktivierter Glocke
  for (const v of state.vertraege ?? []) {
    if (!v.frist_erinnerung) continue;
    const days = vsDaysTillKuendigung(v);
    if (days === null || days > 60 || days < -30) continue;
    out.push({ typ: 'Kündigungsfrist', icon: WARN_ICONS.file, name: v.bezeichnung, days, datum: kuendigungDeadline(v), view: 'vertraege' });
  }

  // Zinsbindung Darlehen — bis 90 Tage vorher, nicht länger als 30 Tage überfällig
  for (const d of state.darlehen ?? []) {
    const days = daysUntil(d.zinsbindung_bis);
    if (days === null || days > 90 || days < -30) continue;
    out.push({ typ: 'Zinsbindung endet', icon: WARN_ICONS.percent, name: d.bezeichnung, days, datum: d.zinsbindung_bis, view: 'darlehen' });
  }

  // Veraltete Konten-/Depotwerte
  out.push(...collectStaleWarnings());

  return out.sort((a, b) => a.days - b.days);
}

function renderDashboardWarnings() {
  const host = document.getElementById('dash-warnings');
  if (!host) return;
  const warnings = collectWarnings();
  if (!warnings.length) { host.innerHTML = ''; return; }

  const rows = warnings.map(w => {
    const sev = (w.days <= 30 || w.days < 0) ? 'urgent' : 'soon';
    const daysTxt =
      w.days < 0  ? `überfällig seit ${Math.abs(w.days)} ${Math.abs(w.days) === 1 ? 'Tag' : 'Tagen'}` :
      w.days === 0 ? 'heute fällig' :
                     `noch ${w.days} ${w.days === 1 ? 'Tag' : 'Tage'}`;
    return `
      <button class="alert-item ${sev}" onclick="navigate('${w.view}')">
        <span class="alert-icon">${w.icon}</span>
        <span class="alert-text"><strong>${escapeHtml(w.typ)}</strong> · ${escapeHtml(w.name)}</span>
        <span class="alert-days mono">${daysTxt} · ${fmt.date(w.datum)}</span>
      </button>`;
  }).join('');

  host.innerHTML = `
    <div class="alert-banner">
      <div class="alert-banner-head">
        <span class="alert-seal">${WARN_ICONS.bell}</span>
        <span>Anstehende Fristen</span>
        <span class="alert-count">${warnings.length}</span>
      </div>
      <div class="alert-list">${rows}</div>
    </div>`;
}

function renderDonutChart() {
  const nw = state.networth?.aktuell ?? {};
  const data = [
    nw.summe_konten ?? 0,
    nw.summe_depots ?? 0,
    nw.summe_sachvermoegen ?? 0,
  ];

  const hatDaten = data.some(v => Number(v) > 0);
  if (!chartEmptyState('chart-donut', !hatDaten, 'Noch kein Vermögen erfasst')) {
    if (state.charts.donut) { state.charts.donut.destroy(); state.charts.donut = null; }
    return;
  }
  const ctx = document.getElementById('chart-donut').getContext('2d');
  const theme = chartTheme();

  if (state.charts.donut) state.charts.donut.destroy();

  state.charts.donut = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels: ['Konten', 'Depots', 'Sachwerte'],
      datasets: [{
        data,
        backgroundColor: PALETTE.donut,
        borderColor: segmentBorder(),
        borderWidth: 2,
        hoverOffset: 6,
      }],
    },
    options: {
      cutout: '68%',
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            font: { family: theme.font, size: 12, weight: '400' },
            color: theme.text,
            padding: 16,
            boxWidth: 10,
            boxHeight: 10,
            borderRadius: 5,
            generateLabels: legendLabelsWithPercent,
          },
        },
        tooltip: {
          callbacks: {
            label: (ctx) => ` ${fmt.eur(ctx.raw)}`,
          },
          bodyFont: { family: "'JetBrains Mono', monospace" },
        },
      },
    },
  });
}

// Legend labels with percentage suffix (for doughnut charts)
function legendLabelsWithPercent(chart) {
  const ds = chart.data.datasets[0];
  const total = ds.data.reduce((sum, v) => sum + Number(v ?? 0), 0);
  return chart.data.labels.map((label, i) => {
    const value = Number(ds.data[i] ?? 0);
    const pct = total > 0 ? Math.round((value / total) * 100) : 0;
    return {
      text: `${label}  ${pct} %`,
      fillStyle: ds.backgroundColor[i],
      strokeStyle: ds.backgroundColor[i],
      lineWidth: 0,
      borderRadius: 5,
      fontColor: chartTheme().text,
      index: i,
    };
  });
}

function renderSchuldenChart() {
  const darlehen = state.darlehen ?? [];

  if (!chartEmptyState('chart-schulden', !darlehen.length, 'Keine Darlehen erfasst')) {
    if (state.charts.schulden) { state.charts.schulden.destroy(); state.charts.schulden = null; }
    return;
  }
  const ctx = document.getElementById('chart-schulden').getContext('2d');
  const theme = chartTheme();

  if (state.charts.schulden) state.charts.schulden.destroy();

  const SCHULDEN_COLORS = PALETTE.schulden;
  const labels = darlehen.map(d => d.bezeichnung);
  // nur Eigenanteil berücksichtigen (z. B. 50 % bei GbR-Hälfte)
  const data   = darlehen.map(d => Number(d.restschuld ?? 0) * (Number(d.anteil_pct ?? 100) / 100));
  const colors = darlehen.map((_, i) => SCHULDEN_COLORS[i % SCHULDEN_COLORS.length]);

  state.charts.schulden = new Chart(ctx, {
    type: 'doughnut',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: colors,
        borderColor: segmentBorder(),
        borderWidth: 2,
        hoverOffset: 6,
      }],
    },
    options: {
      cutout: '68%',
      plugins: {
        legend: {
          position: 'bottom',
          labels: {
            font: { family: theme.font, size: 12, weight: '400' },
            color: theme.text,
            padding: 12,
            boxWidth: 10,
            boxHeight: 10,
            borderRadius: 5,
            generateLabels: legendLabelsWithPercent,
          },
        },
        tooltip: {
          callbacks: {
            label: (ctx) => ` ${fmt.eur(ctx.raw)}`,
          },
          bodyFont: { family: "'JetBrains Mono', monospace" },
        },
      },
    },
  });
}

// ── Snapshot Popup ──────────────────────────────────────────────────────────

function closeSnapshotPopup() {
  document.getElementById('snapshot-popup')?.remove();
}

function showSnapshotPopup(snapshot, nativeEvent) {
  closeSnapshotPopup();
  const popup = document.createElement('div');
  popup.id = 'snapshot-popup';
  popup.className = 'snapshot-popup';
  const datum = new Date(snapshot.datum).toLocaleDateString('de-DE', { day: '2-digit', month: 'long', year: 'numeric' });
  popup.innerHTML = `
    <div class="snapshot-popup-header">
      <span class="snapshot-popup-date">${datum}</span>
      <button class="snapshot-popup-close" onclick="closeSnapshotPopup()">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="12" height="12"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
    </div>
    <div class="snapshot-popup-val mono">${fmt.eur(snapshot.netto)}</div>
    <button class="snapshot-popup-del" onclick="deleteSnapshot(${snapshot.id})">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/></svg>
      Löschen
    </button>`;

  // Popup an Klickposition setzen, innerhalb des Viewports halten
  document.body.appendChild(popup);
  const pw = popup.offsetWidth || 160;
  const ph = popup.offsetHeight || 90;
  let x = nativeEvent.clientX + 12;
  let y = nativeEvent.clientY - ph / 2;
  if (x + pw > window.innerWidth  - 8) x = nativeEvent.clientX - pw - 12;
  if (y < 8)                           y = 8;
  if (y + ph > window.innerHeight - 8) y = window.innerHeight - ph - 8;
  popup.style.left = x + 'px';
  popup.style.top  = y + 'px';
}

window.deleteSnapshot = async function(id) {
  closeSnapshotPopup();
  try {
    await api.networth.deleteSnapshot(id);
    toast('Snapshot gelöscht.');
    await refresh();
  } catch (e) { toast(e.message); }
};

function renderVerlaufChart() {
  const verlauf = state.networth?.verlauf ?? [];

  if (!chartEmptyState('chart-verlauf', verlauf.length === 0, 'Noch keine Verlaufsdaten. Erstelle den ersten Snapshot.')) {
    if (state.charts.verlauf) { state.charts.verlauf.destroy(); state.charts.verlauf = null; }
    return;
  }
  const ctx = document.getElementById('chart-verlauf').getContext('2d');
  const theme = chartTheme();

  if (state.charts.verlauf) state.charts.verlauf.destroy();

  state.charts.verlauf = new Chart(ctx, {
    type: 'line',
    data: {
      labels: verlauf.map(s => new Date(s.datum).toLocaleDateString('de-DE', { month: 'short', year: '2-digit' })),
      datasets: [{
        label: 'Nettovermögen',
        data: verlauf.map(s => s.netto),
        borderColor: theme.accent,
        backgroundColor: 'rgba(201,168,76,0.08)',
        borderWidth: 2,
        fill: true,
        tension: 0.4,
        pointRadius: 5,
        pointHoverRadius: 8,
        pointBackgroundColor: theme.accent,
        pointHoverBackgroundColor: theme.accent,
      }],
    },
    options: {
      cursor: 'pointer',
      onClick: (event, elements) => {
        if (!elements.length) { closeSnapshotPopup(); return; }
        showSnapshotPopup(verlauf[elements[0].index], event.native);
      },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: { label: (ctx) => ` ${fmt.eur(ctx.raw)}` },
          bodyFont: { family: "'JetBrains Mono', monospace" },
        },
      },
      scales: {
        y: {
          ticks: {
            font: { family: "'JetBrains Mono', monospace", size: 10 },
            color: theme.grey,
            callback: (v) => (v === 0 ? '€0' : '€' + (v / 1000).toFixed(0) + 'k'),
          },
          grid: { color: theme.grid },
          border: { dash: [4, 4] },
        },
        x: {
          ticks: {
            font: { family: "'JetBrains Mono', monospace", size: 10 },
            color: theme.grey,
          },
          grid: { display: false },
        },
      },
    },
  });
}

function renderDashboardKonten() {
  const el = document.getElementById('dash-konten-list');
  if (!el) return;
  if (!state.konten.length) {
    el.innerHTML = '<tr><td colspan="3" class="text-muted" style="text-align:center;padding:2rem">Noch keine Konten erfasst</td></tr>';
    return;
  }
  el.innerHTML = state.konten.slice(0, 5).map(k => `
    <tr>
      <td>${k.name}<br><span class="text-muted" style="font-size:0.75rem">${k.bank}</span></td>
      <td><span class="badge badge-${k.typ}">${k.typ}</span></td>
      <td class="right mono">${fmt.eur(k.saldo)}</td>
    </tr>
  `).join('');
}

function renderDashboardDarlehen() {
  const el = document.getElementById('dash-darlehen-list');
  if (!el) return;
  if (!state.darlehen.length) {
    el.innerHTML = '<tr><td colspan="3" class="text-muted" style="text-align:center;padding:2rem">Noch keine Darlehen erfasst</td></tr>';
    return;
  }
  el.innerHTML = state.darlehen.slice(0, 5).map(d => {
    const anteil = d.anteil_pct != null ? Number(d.anteil_pct) : 100;
    const restschuld = Number(d.restschuld);
    const schuldenZelle = anteil < 100
      ? `<strong>${fmt.eur(restschuld * anteil / 100)}</strong><br>
         <span class="text-muted" style="font-size:0.7rem">Gesamt: ${fmt.eur(restschuld)}</span>`
      : fmt.eur(restschuld);
    return `
    <tr>
      <td>${d.bezeichnung}<br><span class="text-muted" style="font-size:0.75rem">${d.glaeubiger}</span></td>
      <td class="mono">${fmt.pct(d.zinssatz * 100)}</td>
      <td class="right mono text-red">${schuldenZelle}</td>
    </tr>`;
  }).join('');
}

// ── Konten View ─────────────────────────────────────────────────────────────

function renderKonten() {
  const sumKt = state.konten.reduce((s, k) => s + (Number(k.saldo) || 0), 0);
  const elSum = document.getElementById('kt-sum-konten');
  if (elSum) elSum.textContent = fmt.eur(sumKt);

  const tbody = document.getElementById('konten-tbody');
  if (!tbody) return;

  if (!state.konten.length) {
    tbody.innerHTML = `<tr><td colspan="5">
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>
        </svg>
        <p>Noch keine Konten erfasst.</p>
        <button class="btn btn-primary btn-sm" onclick="openKontoForm()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
          Erstes Konto hinzufügen
        </button>
      </div>
    </td></tr>`;
    return;
  }

  tbody.innerHTML = state.konten.map(k => `
    <tr>
      <td>
        <strong>${escapeHtml(k.name)}</strong>
        ${k.kontoinhaber ? `<br><span class="text-muted" style="font-size:0.75rem">${escapeHtml(k.kontoinhaber)}</span>` : ''}
        ${k.bitwarden_name ? `<br><a href="https://vault.bitwarden.com" target="_blank" rel="noopener" class="bw-link" title="In Bitwarden öffnen: ${escapeHtml(k.bitwarden_name)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="10" height="10"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg> ${escapeHtml(k.bitwarden_name)}</a>` : ''}
      </td>
      <td><span class="badge badge-${k.typ}">${KONTO_TYP_LABEL[k.typ] ?? k.typ}</span></td>
      <td class="mono">
        ${k.iban ? maskIBAN(k.iban) : '—'}
        ${k.bic ? `<br><span class="text-muted" style="font-size:0.72rem">${escapeHtml(k.bic)}</span>` : ''}
      </td>
      <td class="right mono ${k.saldo >= 0 ? '' : 'text-red'}">
        ${fmt.eur(k.saldo)}
        ${aktualisiertHtml(k.aktualisiert_am)}
      </td>
      <td class="right"><div class="action-cell">
        <button class="btn-icon" onclick="openKontoForm(${k.id})" title="Bearbeiten">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        </button>
        <button class="btn-icon danger" onclick="deleteKonto(${k.id})" title="Löschen">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
        </button>
      </div></td>
    </tr>
  `).join('');
}

function maskIBAN(iban) {
  if (!iban || iban.length < 8) return iban;
  return iban.substring(0, 4) + ' ···· ···· ' + iban.substring(iban.length - 4);
}

window.openKontoForm = function(id = null) {
  state.editingId = id;
  const konto = id ? state.konten.find(k => k.id === id) : null;
  const title = id ? 'Konto bearbeiten' : 'Konto hinzufügen';

  document.getElementById('modal-title').textContent = title;
  document.getElementById('modal-body').innerHTML = `
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Name <span class="required">*</span></label>
        <input id="f-name" class="form-input" value="${escapeHtml(konto?.name ?? '')}" required>
      </div>
      <div class="form-group">
        <label class="form-label">Kontotyp <span class="required">*</span></label>
        <select id="f-typ" class="form-select">
          ${Object.entries(KONTO_TYP_LABEL).map(([val, label]) =>
            `<option value="${val}" ${konto?.typ === val ? 'selected' : ''}>${label}</option>`
          ).join('')}
        </select>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">IBAN</label>
        <input id="f-iban" class="form-input mono" value="${escapeHtml(konto?.iban ?? '')}">
        <p class="form-hint">Wird maskiert angezeigt (nur zur Identifikation)</p>
      </div>
      <div class="form-group">
        <label class="form-label">BIC</label>
        <input id="f-bic" class="form-input mono" value="${escapeHtml(konto?.bic ?? '')}">
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Saldo (€) <span class="required">*</span></label>
      <input id="f-saldo" class="form-input" type="number" step="0.01" value="${konto?.saldo ?? 0}">
    </div>
    <div class="form-group">
      <label class="form-label">Kontoinhaber</label>
      <input id="f-kontoinhaber" class="form-input" value="${escapeHtml(konto?.kontoinhaber ?? '')}">
    </div>
    <div class="form-group">
      <label class="form-label">Passwortsafe-Eintrag</label>
      <input id="f-bitwarden" class="form-input" value="${escapeHtml(konto?.bitwarden_name ?? '')}">
      <p class="form-hint">Klick in der Tabelle öffnet vault.bitwarden.com</p>
    </div>
    <div class="form-group">
      <label class="form-label">Notiz</label>
      <textarea id="f-notiz" class="form-input" rows="3">${escapeHtml(konto?.notiz ?? '')}</textarea>
    </div>
    <div class="form-section-head">Anhänge</div>
    ${anhangPlaceholderHtml('konto', id)}
  `;
  document.getElementById('modal-submit').onclick = submitKontoForm;
  openModal();
  if (id) loadAnhaenge('konto', id);
};

async function submitKontoForm() {
  const data = {
    name:           document.getElementById('f-name').value.trim(),
    typ:            document.getElementById('f-typ').value,
    iban:           document.getElementById('f-iban').value.trim() || null,
    bic:            document.getElementById('f-bic').value.trim() || null,
    saldo:          parseFloat(document.getElementById('f-saldo').value) || 0,
    waehrung:       'EUR',
    kontoinhaber:   document.getElementById('f-kontoinhaber').value.trim() || null,
    bitwarden_name: document.getElementById('f-bitwarden').value.trim() || null,
    notiz:          document.getElementById('f-notiz').value.trim() || null,
  };
  if (!data.name) return toast('Bitte einen Namen eingeben.');
  try {
    if (state.editingId) {
      await api.konten.update(state.editingId, data);
      toast('Konto aktualisiert.');
    } else {
      await api.konten.create(data);
      toast('Konto gespeichert.');
    }
    closeModal();
    await refresh();
  } catch (e) { toast(e.message); }
}

window.deleteKonto = async function(id) {
  const name = state.konten.find(x => x.id === id)?.name ?? '';
  if (!confirm(`Konto „${name}" wirklich löschen?`)) return;
  try {
    await api.konten.delete(id);
    toast('Konto gelöscht.');
    await refresh();
  } catch (e) { toast(e.message); }
};

// ── Darlehen View ────────────────────────────────────────────────────────────

function renderDarlehen() {
  const sumDl = state.darlehen.reduce((s, d) => s + (Number(d.restschuld) || 0) * (Number(d.anteil_pct ?? 100) / 100), 0);
  const elSum = document.getElementById('dl-sum-darlehen');
  if (elSum) elSum.textContent = fmt.eur(sumDl);

  const tbody = document.getElementById('darlehen-tbody');
  if (!tbody) return;

  if (!state.darlehen.length) {
    tbody.innerHTML = `<tr><td colspan="6">
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2z"/>
          <path d="M12 6v6l4 2"/>
        </svg>
        <p>Noch keine Darlehen erfasst.</p>
        <button class="btn btn-primary btn-sm" onclick="openDarlehenForm()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
          Erstes Darlehen hinzufügen
        </button>
      </div>
    </td></tr>`;
    return;
  }

  tbody.innerHTML = state.darlehen.map(d => {
    const zinsbindungWarning = zinsbindungBald(d.zinsbindung_bis);
    const isTilg = d.darlehen_typ === 'tilgungsdarlehen';

    // Aktuelle Monatsrate berechnen
    const restschuld        = Number(d.restschuld);
    const zinssatz          = Number(d.zinssatz);
    const tilgungsrate      = Number(d.tilgungsrate_monatlich ?? 0);
    const rateNetto         = Number(d.rate_monatlich);   // bei Annuität: Tilgung+Zinsen netto
    const zinsenAktuell     = restschuld * zinssatz / 12;
    const ustAufZinsen      = d.hat_ust_auf_zinsen ? zinsenAktuell * 0.19 : 0;
    const rateAktuell       = isTilg
      ? tilgungsrate + zinsenAktuell + ustAufZinsen
      : rateNetto + ustAufZinsen;

    // Restlaufzeit — immer auf Basis der Nettorate (ohne USt, die den Schuldenabbau nicht beeinflusst)
    let rlText;
    if (isTilg) {
      const monate = tilgungsrate > 0 ? Math.ceil(restschuld / tilgungsrate) : null;
      rlText = monate ? `noch ${formatRestlaufzeit(monate)}` : '—';
    } else {
      const rl = restlaufzeitMonate(restschuld, zinssatz, rateNetto);
      rlText = rl.monate ? `noch ${formatRestlaufzeit(rl.monate)}`
             : rl.fehler === 'rate_zu_niedrig' ? 'Rate deckt Zinsen nicht' : '—';
    }

    // Rate-Aufschlüsselung
    let rateDetails;
    if (isTilg) {
      rateDetails = `Tilgung ${fmt.eur(tilgungsrate)} + Zinsen ${fmt.eur(zinsenAktuell)}`;
      if (ustAufZinsen > 0) rateDetails += ` + USt ${fmt.eur(ustAufZinsen)}`;
    } else if (ustAufZinsen > 0) {
      const tilgungAkt = rateNetto - zinsenAktuell;
      rateDetails = `Tilgung ${fmt.eur(tilgungAkt)} + Zinsen ${fmt.eur(zinsenAktuell)} + USt ${fmt.eur(ustAufZinsen)}`;
    }
    const rateHtml = (isTilg || ustAufZinsen > 0)
      ? `${fmt.eur(rateAktuell)} / Mon.
         <br><span class="text-muted" style="font-size:0.7rem">${rateDetails}</span>
         <br><span class="text-muted" style="font-size:0.7rem">${rlText}</span>`
      : `${fmt.eur(rateAktuell)} / Mon.
         <br><span class="text-muted" style="font-size:0.7rem">${rlText}</span>`;

    return `
    <tr>
      <td>
        <strong>${d.bezeichnung}</strong><br>
        <span class="text-muted" style="font-size:0.75rem">${d.glaeubiger}</span>
      </td>
      <td class="mono text-red">
        ${(d.anteil_pct != null && Number(d.anteil_pct) < 100)
          ? `<strong>${fmt.eur(d.restschuld * Number(d.anteil_pct) / 100)}</strong>
             <br><span class="text-muted" style="font-size:0.7rem">Gesamt: ${fmt.eur(d.restschuld)}</span>`
          : fmt.eur(d.restschuld)}
      </td>
      <td class="mono">${fmt.pct(d.zinssatz * 100)}</td>
      <td class="mono">${rateHtml}</td>
      <td>
        <span class="mono" style="font-size:0.75rem ${zinsbindungWarning ? ';color:#F87171' : ''}">
          ${d.zinsbindung_bis ? fmt.date(d.zinsbindung_bis) : '—'}
          ${zinsbindungWarning ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="11" height="11" style="vertical-align:-1px;margin-left:2px"><line x1="19" y1="5" x2="5" y2="19"/><circle cx="6.5" cy="6.5" r="2.5"/><circle cx="17.5" cy="17.5" r="2.5"/></svg>' : ''}
        </span>
      </td>
      <td class="right"><div class="action-cell">
        <button class="btn-icon" onclick="openDarlehenTilgungsplan(${d.id})" title="Tilgungsplan">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M3 3v18h18"/><path d="M18.7 8l-5.1 5.2-4-4L3 15.5"/></svg>
        </button>
        <button class="btn-icon" onclick="openDarlehenForm(${d.id})" title="Bearbeiten">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        </button>
        <button class="btn-icon danger" onclick="deleteDarlehen(${d.id})" title="Löschen">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
        </button>
      </div></td>
    </tr>
  `}).join('');
}

function zinsbindungBald(bis) {
  if (!bis) return false;
  const diff = (new Date(bis) - new Date()) / (1000 * 60 * 60 * 24 * 30);
  return diff < 12; // weniger als 12 Monate
}

// ── Tilgungsplan & Sondertilgungs-Szenario ────────────────────────────────
// Rechnet in backend/services/tilgung.py (kanonische Quelle, getestet) —
// das Frontend fragt bei jeder Slider-Bewegung neu ab statt lokal
// nachzurechnen. Lokaler Server, daher spürt man die Latenz beim Ziehen
// praktisch nicht; ein leichtes Debounce genügt.

const tpTimers = {};

window.openDarlehenTilgungsplan = async function(id) {
  const d = state.darlehen.find(x => x.id === id);
  if (!d) return;

  document.getElementById('modal-title').textContent = `Tilgungsplan · ${d.bezeichnung}`;

  const hatSonder = !!d.sondertilgung_moeglich;
  const restschuld = Number(d.restschuld) || 0;
  const maxSonder = Math.max(1000, Math.min(Number(d.sondertilgung_betrag) || restschuld, restschuld));

  document.getElementById('modal-body').innerHTML = `
    ${hatSonder ? `
      <div class="form-group">
        <label class="form-label">Jährliche Sondertilgung</label>
        <input id="tp-slider" type="range" min="0" max="${Math.round(maxSonder)}" step="250" value="0"
          oninput="tpQueueUpdate(${id}, this.value)" style="width:100%">
        <div style="display:flex;justify-content:space-between;font-size:0.75rem;color:var(--wash-grey);margin-top:0.2rem">
          <span>0 €</span>
          <span id="tp-slider-val" class="mono" style="font-weight:600;color:var(--ink-black)">0 €</span>
          <span>${fmt.eur(maxSonder)}</span>
        </div>
        ${d.sondertilgung_betrag ? `<p class="form-hint">Vertraglich max. ${fmt.eur(d.sondertilgung_betrag)} / Jahr erlaubt.</p>` : ''}
      </div>
      <div class="stat-grid" style="grid-template-columns:1fr 1fr;margin-bottom:1rem">
        <div class="stat-card">
          <div class="label">Laufzeitverkürzung</div>
          <div class="value mono" id="tp-monate-diff">—</div>
        </div>
        <div class="stat-card">
          <div class="label">Zinsersparnis</div>
          <div class="value mono" id="tp-zinsen-diff">—</div>
        </div>
      </div>
    ` : `<p class="form-hint">Laut Vertrag ist für dieses Darlehen keine Sondertilgung vorgesehen.</p>`}
    <div id="tp-tabelle-container"><p class="form-hint">Lädt…</p></div>
  `;

  openModal();
  document.getElementById('modal-submit').style.display = 'none';

  await tpLadeUndRender(id, 0);
};

window.tpQueueUpdate = function(id, wert) {
  const el = document.getElementById('tp-slider-val');
  if (el) el.textContent = fmt.eur(wert);
  clearTimeout(tpTimers.slider);
  tpTimers.slider = setTimeout(() => tpLadeUndRender(id, wert), 200);
};

async function tpLadeUndRender(id, sondertilgungJahr) {
  const container = document.getElementById('tp-tabelle-container');
  if (!container) return;
  try {
    const plan = await api.darlehen.tilgungsplan(id, sondertilgungJahr);

    const diffEl = document.getElementById('tp-monate-diff');
    const zinsDiffEl = document.getElementById('tp-zinsen-diff');
    if (diffEl && zinsDiffEl) {
      const { monate_gesamt: monateMit, monate_ohne_sondertilgung: monateOhne,
              zinsen_gesamt: zinsenMit, zinsen_ohne_sondertilgung: zinsenOhne } = plan;
      const monateDiff = (monateOhne != null && monateMit != null) ? monateOhne - monateMit : 0;
      diffEl.textContent = monateDiff > 0 ? formatRestlaufzeit(monateDiff) : '—';
      zinsDiffEl.textContent = fmt.eur(Math.max(0, zinsenOhne - zinsenMit));
    }

    if (!plan.jahre.length) {
      container.innerHTML = '<p class="form-hint">Keine gültige Tilgungsrechnung möglich — die Rate deckt vermutlich nicht einmal die Zinsen.</p>';
      return;
    }

    const zeigtSonder = Number(sondertilgungJahr) > 0;
    container.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>Jahr</th><th class="right">Zinsen</th><th class="right">Tilgung</th>
            ${zeigtSonder ? '<th class="right">Sondertilgung</th>' : ''}
            <th class="right">Restschuld z. Jahresende</th>
          </tr>
        </thead>
        <tbody>
          ${plan.jahre.map(j => `
            <tr>
              <td>${j.jahr}</td>
              <td class="right mono">${fmt.eur(j.zins)}</td>
              <td class="right mono">${fmt.eur(j.tilgung)}</td>
              ${zeigtSonder ? `<td class="right mono">${j.sondertilgung > 0 ? fmt.eur(j.sondertilgung) : '—'}</td>` : ''}
              <td class="right mono">${fmt.eur(j.restschuld_ende)}</td>
            </tr>`).join('')}
        </tbody>
      </table>
      <p class="form-hint" style="margin-top:0.6rem">
        Gesamtlaufzeit: ${plan.monate_gesamt != null ? formatRestlaufzeit(plan.monate_gesamt) : 'läuft über 60 Jahre hinaus'}
        &middot; Gesamtzinsen: ${fmt.eur(plan.zinsen_gesamt)}
      </p>`;
  } catch (e) {
    container.innerHTML = `<p class="form-hint">Fehler beim Laden: ${escapeHtml(e.message)}</p>`;
  }
}

// ── Darlehensrechner ───────────────────────────────────────────────────────
// Freier Szenario-Rechner: unabhängig von gespeicherten Darlehen, alle Werte
// frei editierbar. Rate und Laufzeit sind verkoppelt — welches Feld gerade
// "abgeleitet" wird (statt vom Nutzer eingegeben), merkt sich drAnchor.
// Annuität: gibt der Nutzer die Rate ein, wird die Laufzeit draus berechnet
// (und umgekehrt, klassische Annuitätenformel). Tilgungsdarlehen: linear,
// daher reicht Dreisatz in beide Richtungen.
// Tilgungsfreie Monate: Die Laufzeit-Felder meinen die Gesamtlaufzeit. In der
// Anlaufphase bleibt die Restschuld stehen, also wird Rate ↔ Laufzeit nur
// über die verbleibende Tilgungsphase mit der vollen Summe gerechnet.

let drAnchor = 'rate'; // 'rate' | 'laufzeit' — welches Feld der Nutzer zuletzt bewusst gesetzt hat
const drTimers = {};

// Nötige Monatsrate für eine gewünschte Laufzeit (Umkehrung der Annuitätenformel).
function drRateAusLaufzeit(betrag, zinssatzDezimal, laufzeitJahre, typ) {
  const n = Math.round(laufzeitJahre * 12);
  if (n <= 0 || betrag <= 0) return 0;
  if (typ === 'tilgungsdarlehen') return betrag / n;
  const r = zinssatzDezimal / 12;
  if (r <= 0) return betrag / n;
  return betrag * r / (1 - Math.pow(1 + r, -n));
}

// Laufzeit (Monate) aus Rate — nutzt dieselbe Formel wie die Darlehen-Tabelle.
function drLaufzeitAusRate(betrag, zinssatzDezimal, rate, typ) {
  if (betrag <= 0 || rate <= 0) return null;
  if (typ === 'tilgungsdarlehen') return Math.ceil(betrag / rate);
  const res = restlaufzeitMonate(betrag, zinssatzDezimal, rate);
  return res.monate ?? null;
}

function drLesenFelder() {
  const betrag = parseFloat(document.getElementById('dr-betrag').value) || 0;
  const zinssatzPct = parseFloat(document.getElementById('dr-zinssatz').value) || 0;
  const typ = document.getElementById('dr-typ').value;
  // Zahlenfeld ist die Quelle der Wahrheit, der Regler folgt ihm nur visuell.
  const sondertilgung = Number(document.getElementById('dr-sonder-input').value) || 0;
  const startdatumWert = document.getElementById('dr-startdatum')?.value;
  const startdatum = startdatumWert ? new Date(startdatumWert) : new Date();
  // Erste Abbuchung: fehlt sie oder liegt sie vor dem Beginn, gilt das
  // übliche Raster "ein Monat nach Beginn" (= 30 Zinstage, kein Sondereffekt).
  const beginnISO = fmt.dateISO(startdatum.toISOString());
  const ersteRateWert = document.getElementById('dr-erste-rate')?.value;
  const ersteRateISO = ersteRateWert && ersteRateWert >= beginnISO
    ? ersteRateWert : drIsoPlusMonate(beginnISO, 1);
  const ersteRate = new Date(ersteRateISO);
  const zinstageErsteRate = drZinstage360(beginnISO, ersteRateISO);
  const tilgungsfreieMonate = Math.min(360, Math.max(0,
    Math.floor(Number(document.getElementById('dr-tilgungsfrei')?.value) || 0)));
  return {
    betrag, zinssatzDezimal: zinssatzPct / 100, typ, sondertilgung, startdatum, tilgungsfreieMonate,
    ersteRate, zinstageErsteRate,
  };
}

// Datums-Helfer auf 'YYYY-MM-DD'-Strings (zeitzonenfrei): k Monate weiter,
// Tag bleibt erhalten und wird am Monatsende gekappt (30.1. → 28.2.).
function drIsoPlusMonate(iso, k) {
  const [y, m, d] = iso.split('-').map(Number);
  const ziel = new Date(Date.UTC(y, m - 1 + k, 1));
  const letzterTag = new Date(Date.UTC(ziel.getUTCFullYear(), ziel.getUTCMonth() + 1, 0)).getUTCDate();
  ziel.setUTCDate(Math.min(d, letzterTag));
  return ziel.toISOString().slice(0, 10);
}

// Zinstage nach deutscher Methode 30/360 (30E/360): jeder Monat 30 Tage —
// so rechnen Banken bei Baufinanzierungen die Teilperiode bis zur ersten Rate.
function drZinstage360(vonIso, bisIso) {
  const [y1, m1, d1] = vonIso.split('-').map(Number);
  const [y2, m2, d2] = bisIso.split('-').map(Number);
  return (y2 - y1) * 360 + (m2 - m1) * 30 + (Math.min(d2, 30) - Math.min(d1, 30));
}

// Solange der Nutzer die erste Rate nicht selbst gesetzt hat, wandert sie mit
// dem Darlehensbeginn mit (Standard: ein Monat später).
let drErsteRateManuell = false;

window.drBeginnChanged = function() {
  const beginn = document.getElementById('dr-startdatum').value;
  const ersteRateInput = document.getElementById('dr-erste-rate');
  if (beginn && (!drErsteRateManuell || !ersteRateInput.value || ersteRateInput.value < beginn)) {
    ersteRateInput.value = drIsoPlusMonate(beginn, 1);
    drErsteRateManuell = false;
  }
  drRecalc();
};

window.drErsteRateChanged = function() {
  drErsteRateManuell = true;
  drRecalc();
};

// Bei tilgungsfreier Anlaufphase gilt die eingegebene Rate erst danach —
// das Label sagt es, damit sie nicht als Startrate missverstanden wird.
function drRateLabelAktualisieren(typ, tilgungsfreieMonate) {
  document.getElementById('dr-rate-label').textContent =
    typ === 'tilgungsdarlehen' ? 'Monatliche Tilgung (€)'
    : tilgungsfreieMonate > 0 ? 'Rate ab Tilgung (€)' : 'Monatliche Rate (€)';
}

window.drTypChanged = function() {
  drRecalc();
};

window.drAnchorChanged = function(feld) {
  drAnchor = feld;
  drRecalc();
};

window.drSliderInput = function(wert) {
  document.getElementById('dr-sonder-input').value = wert;
  clearTimeout(drTimers.slider);
  drTimers.slider = setTimeout(() => drRecalc(true), 200);
};

window.drSonderInputChanged = function(wert) {
  const slider = document.getElementById('dr-slider');
  const v = Math.max(0, Number(wert) || 0);
  // Regler bei Bedarf erweitern, statt einen getippten Wert stillschweigend zu kappen.
  if (v > Number(slider.max)) slider.max = v;
  slider.value = v;
  syncRangeFill(slider);
  clearTimeout(drTimers.slider);
  drTimers.slider = setTimeout(() => drRecalc(true), 300);
};

// Berechnet sofort (clientseitig) das jeweils abgeleitete Feld (Rate ↔ Laufzeit),
// damit die Eingabe nicht auf den Server wartet — und holt danach (debounced)
// den vollständigen Tilgungsplan vom Server.
window.drRecalc = function(nurTabelle = false) {
  const { betrag, zinssatzDezimal, typ, sondertilgung, tilgungsfreieMonate } = drLesenFelder();
  drRateLabelAktualisieren(typ, tilgungsfreieMonate);

  // Sondertilgungs-Slider-Obergrenze an die Darlehenssumme anpassen — aber
  // einen bewusst höher getippten Wert im Zahlenfeld nicht stillschweigend
  // kappen, nur die Regler-Obergrenze bei Bedarf mit hochziehen.
  const sliderMax = Math.max(1000, Math.min(betrag, 100000), sondertilgung);
  const slider = document.getElementById('dr-slider');
  slider.max = Math.round(sliderMax);
  syncRangeFill(slider);
  document.getElementById('dr-slider-max').textContent = fmt.eur(sliderMax);

  const rateInput = document.getElementById('dr-rate');
  const laufzeitJahreInput = document.getElementById('dr-laufzeit-jahre');
  const laufzeitMonateInput = document.getElementById('dr-laufzeit-monate');

  if (drAnchor === 'laufzeit') {
    const laufzeitJahre = (parseFloat(laufzeitJahreInput.value) || 0)
      + (parseFloat(laufzeitMonateInput.value) || 0) / 12;
    const rate = drRateAusLaufzeit(betrag, zinssatzDezimal, laufzeitJahre - tilgungsfreieMonate / 12, typ);
    if (rate > 0) rateInput.value = rate.toFixed(0);
  } else {
    const rate = parseFloat(rateInput.value) || 0;
    const tilgungsMonate = drLaufzeitAusRate(betrag, zinssatzDezimal, rate, typ);
    const monate = tilgungsMonate ? tilgungsMonate + tilgungsfreieMonate : null;
    if (monate) {
      laufzeitJahreInput.value = Math.floor(monate / 12);
      laufzeitMonateInput.value = monate % 12;
    }
  }

  clearTimeout(drTimers.recalc);
  drTimers.recalc = setTimeout(() => drLadeUndRender(), nurTabelle ? 0 : 300);
};

// Kennzahl in der Ersparnis-Zeile setzen — ohne Wert bleibt sie grau statt
// ein grünes "—" zu zeigen.
function setKpi(id, hatWert, text) {
  const el = document.getElementById(id);
  if (!el) return;
  el.textContent = text;
  el.classList.toggle('is-empty', !hatWert);
}

// Kompakte Fließtext-Zusammenfassung der Rahmenbedingungen für den Ausdruck —
// ersetzt dort die Eingabekarte (die bleibt nur auf dem Bildschirm sichtbar),
// damit die Kurve mehr Platz bekommt statt zeilenweise abgeschnittener Werte.
function drPrintSummaryAktualisieren({ betrag, zinssatzDezimal, typ, sondertilgung, startdatum, ersteRate, rate, monateDiff, zinsenDiff, tilgungsfreieMonate, zinsrate }) {
  const el = document.getElementById('dr-print-summary');
  if (!el) return;
  const jahre = document.getElementById('dr-laufzeit-jahre').value || 0;
  const monate = document.getElementById('dr-laufzeit-monate').value || 0;
  const typLabel = typ === 'tilgungsdarlehen' ? 'Tilgungsdarlehen' : 'Annuitätendarlehen';

  // Steckbrief-Raster statt einer Fließtext-Zeile mit "·"-Trennern — gleiche
  // Label-über-Wert-Optik wie die Kennzahlen-Kacheln (.stat-card), nur ohne
  // Kasten/Rahmen, damit es auf Papier wie eine zusammenhängende Kopfzeile
  // wirkt statt wie eine lose Aufzählung.
  const felder = [
    ['Darlehenssumme', fmt.eur(betrag)],
    ['Zinssatz', fmt.pct(zinssatzDezimal * 100) + ' p. a.'],
    ['Darlehenstyp', typLabel],
    ['Darlehensbeginn', fmt.date(startdatum.toISOString())],
    ['Erste Rate', fmt.date(ersteRate.toISOString())],
  ];
  if (tilgungsfreieMonate > 0) {
    felder.push(['Tilgungsfreie Zeit', `${tilgungsfreieMonate} ${tilgungsfreieMonate === 1 ? 'Monat' : 'Monate'}`]);
    felder.push(['Rate tilgungsfrei', fmt.eur(zinsrate)]);
    felder.push([typ === 'tilgungsdarlehen' ? 'Tilgung danach' : 'Rate danach', fmt.eur(rate)]);
  } else {
    felder.push(['Monatliche Rate', fmt.eur(rate)]);
  }
  // Die Laufzeit-Felder rechnen ohne Sondertilgung — mit Sondertilgung steht
  // die tatsächliche Laufzeit in der Kennzahl darunter, also hier benennen.
  felder.push([sondertilgung > 0 ? 'Laufzeit ohne Sondertilg.' : 'Laufzeit', `${jahre} Jahre ${monate} Monate`]);
  if (sondertilgung > 0) felder.push(['Sondertilgung', fmt.eur(sondertilgung) + ' / Jahr']);

  let html = '<div class="dr-print-fakten">' + felder.map(([label, wert]) => `
    <div><span class="dr-print-fakten-label">${escapeHtml(label)}</span><span class="dr-print-fakten-value">${escapeHtml(wert)}</span></div>
  `).join('') + '</div>';

  const notizen = [];
  if (sondertilgung > 0 && monateDiff > 0) {
    notizen.push(`Durch die Sondertilgung ${formatRestlaufzeit(monateDiff)} früher abbezahlt, ${fmt.eur(zinsenDiff)} Zinsersparnis.`);
  }
  if (notizen.length) {
    html += `<div class="dr-print-fakten-notiz">${notizen.map(escapeHtml).join('<br>')}</div>`;
  }
  el.innerHTML = html;
}

// "Nice numbers"-Schrittweite für eine Achse von 0 bis max — 1/2/5/10 ×
// Zehnerpotenz, wie es Chart.js intern auch macht. Für die Druck-Achse
// unabhängig von Chart.js' eigener (Pixel-abhängiger) Tick-Wahl.
function niceYTicks(max, count = 5) {
  if (max <= 0) return [0];
  const rawStep = max / count;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const residual = rawStep / magnitude;
  const niceResidual = residual >= 5 ? 10 : residual >= 2 ? 5 : residual >= 1 ? 2 : 1;
  const step = niceResidual * magnitude;
  const ticks = [];
  for (let v = 0; v <= max + step / 2; v += step) ticks.push(Math.round(v));
  return ticks;
}

// Achsenbeschriftung fürs Papier als eigene, per CSS positionierte HTML-Ebene
// (s. .dr-chart-print-achsen im Druck-CSS) statt der von Chart.js aufs
// Canvas gezeichneten Ticks — die sind klein/grau für den dunklen
// Bildschirmhintergrund gedacht, per CSS nicht umfärbbar, und ein Redraw
// kurz vor dem Druck kommt beim echten PDF-Export öfter zu spät. Wird hier
// synchron beim normalen Chart-Rendern befüllt, nicht erst beim Drucken.
function drChartPrintAchsenAktualisieren(wrapId, maxWert, xLabels, legende) {
  const wrap = document.getElementById(wrapId);
  if (!wrap) return;
  const yEl = wrap.querySelector('.dr-print-y');
  const xEl = wrap.querySelector('.dr-print-x');
  const legendEl = wrap.querySelector('.dr-print-legend');
  if (!yEl || !xEl || !legendEl) return;

  const hatLegende = !!legende?.length;
  yEl.classList.toggle('has-legend', hatLegende);
  const yTicks = niceYTicks(maxWert);
  yEl.innerHTML = [...yTicks].reverse()
    .map(v => `<span>${v === 0 ? '€0' : '€' + (v / 1000).toFixed(0) + 'k'}</span>`).join('');

  const maxLabels = 8;
  const step = Math.max(1, Math.ceil(xLabels.length / maxLabels));
  const xSel = xLabels.filter((_, i) => i % step === 0 || i === xLabels.length - 1);
  xEl.innerHTML = xSel.map(l => `<span>${escapeHtml(l)}</span>`).join('');

  legendEl.innerHTML = hatLegende
    ? legende.map(l => `<span><span class="dr-print-legend-swatch${l.dashed ? ' dashed' : ''}" style="border-color:${l.farbe}"></span>${escapeHtml(l.label)}</span>`).join('')
    : '';
}

function renderDrRestschuldChart(jahre, baselineJahre, betrag, startJahr) {
  if (!chartEmptyState('chart-dr-restschuld', !jahre.length, 'Keine gültige Tilgungsrechnung möglich.')) {
    if (state.charts.drRestschuld) { state.charts.drRestschuld.destroy(); state.charts.drRestschuld = null; }
    return;
  }
  const ctx = document.getElementById('chart-dr-restschuld').getContext('2d');
  const theme = chartTheme();

  if (state.charts.drRestschuld) state.charts.drRestschuld.destroy();

  const datasets = [{
    label: 'Restschuld',
    data: [betrag, ...jahre.map(j => j.restschuld_ende)],
    borderColor: theme.accent,
    backgroundColor: 'rgba(201,168,76,0.12)',
    borderWidth: 2,
    fill: true,
    tension: 0.3,
    pointRadius: 0,
    pointHoverRadius: 4,
  }];
  if (baselineJahre?.length) {
    datasets.push({
      label: 'Ohne Sondertilgung',
      data: [betrag, ...baselineJahre.map(j => j.restschuld_ende)],
      borderColor: theme.grey,
      borderDash: [5, 4],
      borderWidth: 2,
      fill: false,
      tension: 0.3,
      pointRadius: 0,
    });
  }

  // Mit Sondertilgung ist das Darlehen früher weg, die Vergleichsreihe läuft
  // also länger. Die Achse muss der längeren Reihe folgen — sonst bricht die
  // gestrichelte Linie mitten in der Luft ab.
  // Startpunkt = Startdatum (volle Darlehenssumme) plus ein Label je Tilgungsjahr.
  const achsenJahre = Math.max(jahre.length, baselineJahre?.length ?? 0);
  const labels = Array.from({ length: achsenJahre + 1 }, (_, i) => String(planKalenderjahr(i, startJahr)));
  const legende = baselineJahre?.length
    ? datasets.map(d => ({ label: d.label, farbe: d.borderColor, dashed: !!d.borderDash }))
    : null;
  drChartPrintAchsenAktualisieren('dr-chart-print-achsen', betrag, labels, legende);

  state.charts.drRestschuld = new Chart(ctx, {
    type: 'line',
    data: { labels, datasets },
    options: {
      // s. Zinseszins-Chart: sonst füllt das Canvas die Karte nicht aus.
      maintainAspectRatio: false,
      layout: { padding: { top: 4 } },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: !!baselineJahre?.length,
          align: 'start',
          labels: legendLabels(theme),
        },
        tooltip: {
          callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${fmt.eur(ctx.raw)}` },
          bodyFont: { family: "'JetBrains Mono', monospace" },
        },
      },
      scales: {
        y: {
          ticks: {
            font: { family: "'JetBrains Mono', monospace", size: 10 },
            color: theme.grey,
            callback: (v) => (v === 0 ? '€0' : '€' + (v / 1000).toFixed(0) + 'k'),
          },
          grid: { color: theme.grid },
        },
        x: jahresAchse(theme),
      },
    },
  });
}

// Aufgeklappte Planjahre der Tabelle — bleiben über Neuberechnungen hinweg
// offen, damit man beim Verstellen von Werten die Monatsansicht behält.
const drOffeneJahre = new Set();

function drJahrSetzen(jahr, offen) {
  if (offen) drOffeneJahre.add(jahr); else drOffeneJahre.delete(jahr);
  const zeile = document.querySelector(`#dr-tabelle-container .dr-jahr-row[data-jahr="${jahr}"]`);
  if (!zeile) return;
  zeile.classList.toggle('is-open', offen);
  zeile.setAttribute('aria-expanded', String(offen));
  document.querySelectorAll(`#dr-tabelle-container .dr-monat-row[data-jahr-von="${jahr}"]`)
    .forEach(tr => { tr.hidden = !offen; });
}

function drPlanJahre() {
  return [...document.querySelectorAll('#dr-tabelle-container .dr-jahr-row')].map(tr => Number(tr.dataset.jahr));
}

// Knopf über der Tabelle: zeigt "Alle Raten anzeigen", solange mindestens
// ein Jahr zu ist — sonst "Raten ausblenden".
function drAlleKnopfAktualisieren() {
  const btn = document.getElementById('dr-alle-btn');
  if (!btn) return;
  const jahre = drPlanJahre();
  const alleOffen = jahre.length > 0 && jahre.every(j => drOffeneJahre.has(j));
  btn.querySelector('span').textContent = alleOffen ? 'Raten ausblenden' : 'Alle Raten anzeigen';
  btn.setAttribute('aria-pressed', String(alleOffen));
  btn.disabled = jahre.length === 0;
}

window.drJahrToggle = function(jahr) {
  drJahrSetzen(jahr, !drOffeneJahre.has(jahr));
  drAlleKnopfAktualisieren();
};

window.drAlleRatenToggle = function() {
  const jahre = drPlanJahre();
  const oeffnen = !jahre.every(j => drOffeneJahre.has(j));
  jahre.forEach(j => drJahrSetzen(j, oeffnen));
  drAlleKnopfAktualisieren();
};

async function drLadeUndRender() {
  const container = document.getElementById('dr-tabelle-container');
  if (!container) return;
  const { betrag, zinssatzDezimal, typ, sondertilgung, startdatum, tilgungsfreieMonate,
          ersteRate, zinstageErsteRate } = drLesenFelder();
  const rate = parseFloat(document.getElementById('dr-rate').value) || 0;
  // Planjahr 1 beginnt mit der ersten Rate, nicht mit der Auszahlung.
  const startJahr = ersteRate.getUTCFullYear();
  const ersteRateISO = ersteRate.toISOString().slice(0, 10);
  // Letzte Abbuchung = erste Rate + (Anzahl Raten − 1) Monate.
  const letzteRate = (monate) => monate != null
    ? fmt.date(drIsoPlusMonate(ersteRateISO, monate - 1)) : '—';

  if (betrag <= 0 || rate <= 0) {
    container.innerHTML = '<p class="form-hint">Bitte Darlehenssumme und Rate eingeben.</p>';
    return;
  }

  const params = {
    betrag, zinssatz: zinssatzDezimal, darlehen_typ: typ, sondertilgung_jahr: sondertilgung,
    tilgungsfreie_monate: tilgungsfreieMonate,
    zinstage_erste_rate: zinstageErsteRate,
    ...(typ === 'tilgungsdarlehen' ? { tilgungsrate_monatlich: rate } : { rate_monatlich: rate }),
  };

  try {
    const plan = await api.darlehen.simulation(params);
    // Vergleichslinie im Chart: derselbe Endpunkt, aber ohne Sondertilgung —
    // nur bei Bedarf ein zweiter Call, kein Backend-Ausbau nötig.
    const baselinePlan = sondertilgung > 0
      ? await api.darlehen.simulation({ ...params, sondertilgung_jahr: 0 })
      : null;

    document.getElementById('dr-out-laufzeit').textContent =
      plan.monate_gesamt != null ? formatRestlaufzeit(plan.monate_gesamt) : '> 60 Jahre';
    document.getElementById('dr-out-enddatum').textContent =
      letzteRate(plan.monate_gesamt);
    document.getElementById('dr-out-enddatum-label').textContent =
      baselinePlan ? 'Abbezahlt am (mit Sondertilgung)' : 'Abbezahlt am';
    const enddatumOhneCard = document.getElementById('dr-out-enddatum-ohne-card');
    enddatumOhneCard.style.display = baselinePlan ? '' : 'none';
    if (baselinePlan) {
      document.getElementById('dr-out-enddatum-ohne').textContent =
        letzteRate(baselinePlan.monate_gesamt);
    }
    document.getElementById('dr-out-zinsen').textContent = fmt.eur(plan.zinsen_gesamt);
    // Gesamtkosten = Darlehenssumme + Zinsen — was am Ende insgesamt an die
    // Bank fließt. Die Sondertilgung ändert daran nichts, sie tilgt nur
    // schneller dieselbe Summe; sie wirkt hier ausschließlich über geringere Zinsen.
    document.getElementById('dr-out-gesamtkosten').textContent = fmt.eur(betrag + plan.zinsen_gesamt);

    // In der tilgungsfreien Zeit sind nur die Zinsen auf die volle Summe fällig.
    const zinsrate = betrag * zinssatzDezimal / 12;
    document.getElementById('dr-out-zinsrate-card').style.display = tilgungsfreieMonate > 0 ? '' : 'none';
    if (tilgungsfreieMonate > 0) document.getElementById('dr-out-zinsrate').textContent = fmt.eur(zinsrate);

    const { monate_gesamt: monateMit, monate_ohne_sondertilgung: monateOhne,
            zinsen_gesamt: zinsenMit, zinsen_ohne_sondertilgung: zinsenOhne } = plan;
    const monateDiff = (sondertilgung > 0 && monateOhne != null && monateMit != null) ? monateOhne - monateMit : 0;
    const zinsenDiff = sondertilgung > 0 ? Math.max(0, zinsenOhne - zinsenMit) : 0;
    setKpi('dr-out-monate-diff', monateDiff > 0, monateDiff > 0 ? formatRestlaufzeit(monateDiff) : '—');
    setKpi('dr-out-zinsen-diff', zinsenDiff > 0, zinsenDiff > 0 ? fmt.eur(zinsenDiff) : '—');

    drPrintSummaryAktualisieren({ betrag, zinssatzDezimal, typ, sondertilgung, startdatum, ersteRate, rate, monateDiff, zinsenDiff, tilgungsfreieMonate, zinsrate });

    // Der Untertitel darf keinen Vergleich versprechen, den es ohne
    // Sondertilgung gar nicht gibt.
    const subtitle = document.getElementById('dr-chart-subtitle');
    if (subtitle) {
      subtitle.textContent = baselinePlan
        ? 'Mit und ohne Sondertilgung im Vergleich'
        : 'Restschuld über die gesamte Laufzeit';
    }

    renderDrRestschuldChart(plan.jahre, baselinePlan?.jahre ?? null, betrag, startJahr);

    if (!plan.jahre.length) {
      container.innerHTML = '<p class="form-hint">Keine gültige Tilgungsrechnung möglich — die Rate deckt vermutlich nicht einmal die Zinsen.</p>';
      return;
    }

    const zeigtSonder = sondertilgung > 0;
    const tilgungZelle = (betrag, istTilgungsfrei) =>
      istTilgungsfrei ? '<span class="jahr-nr">tilgungsfrei</span>' : fmt.eur(betrag);
    const sonderZelle = (betrag) => zeigtSonder
      ? `<td class="right mono dr-col-sonder" style="color:#4ADE80">${betrag > 0 ? fmt.eur(betrag) : '—'}</td>` : '';

    // Pro Planjahr eine klickbare Zeile, darunter die einzelnen Raten als
    // (eingeklappte) Unterzeilen in denselben Spalten.
    const zeilen = plan.jahre.map(j => {
      const offen = drOffeneJahre.has(j.jahr);
      const monate = (j.monate || []).map(m => `
            <tr class="dr-monat-row" data-jahr-von="${j.jahr}"${offen ? '' : ' hidden'}>
              <td class="mono">${fmt.date(drIsoPlusMonate(ersteRateISO, m.monat - 1))}<span class="jahr-nr">Rate ${m.monat}</span></td>
              <td class="right mono">${fmt.eur(m.zins + m.tilgung)}</td>
              <td class="right mono dr-col-zins" style="color:#F0A030">${fmt.eur(m.zins)}</td>
              <td class="right mono">${tilgungZelle(m.tilgung, m.monat <= tilgungsfreieMonate)}</td>
              ${sonderZelle(m.sondertilgung)}
              <td class="right mono">${fmt.eur(m.restschuld_ende)}</td>
            </tr>`).join('');
      return `
            <tr class="dr-jahr-row${offen ? ' is-open' : ''}" data-jahr="${j.jahr}" tabindex="0" role="button"
                aria-expanded="${offen}" onclick="drJahrToggle(${j.jahr})"
                onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); drJahrToggle(${j.jahr}); }">
              <td class="mono"><svg class="dr-jahr-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="9 6 15 12 9 18"/></svg>${planKalenderjahr(j.jahr - 1, startJahr)}<span class="jahr-nr">J. ${j.jahr}</span></td>
              <td class="right mono">${fmt.eur(j.zins + j.tilgung)}</td>
              <td class="right mono dr-col-zins" style="color:#F0A030">${fmt.eur(j.zins)}</td>
              <td class="right mono">${tilgungZelle(j.tilgung, j.jahr * 12 <= tilgungsfreieMonate)}</td>
              ${sonderZelle(j.sondertilgung)}
              <td class="right mono">${fmt.eur(j.restschuld_ende)}</td>
            </tr>${monate}`;
    }).join('');

    container.innerHTML = `
      <table class="data-table dr-plan-table">
        <thead>
          <tr>
            <th>Jahr / Abbuchung</th>
            <th class="right">Rate</th>
            <th class="right">Zinsen</th>
            <th class="right">Tilgung</th>
            ${zeigtSonder ? '<th class="right">Sondertilgung</th>' : ''}
            <th class="right">Restschuld</th>
          </tr>
        </thead>
        <tbody>${zeilen}
        </tbody>
      </table>`;
    drAlleKnopfAktualisieren();
  } catch (e) {
    container.innerHTML = `<p class="form-hint">Fehler beim Laden: ${escapeHtml(e.message)}</p>`;
  }
}

// ── Zinseszins-Simulator ───────────────────────────────────────────────────
// Freier Rechner, unabhängig von gespeicherten Daten — läuft serverseitig in
// backend/services/zinseszins.py (kanonische, getestete Quelle), Debounce
// analog zum Darlehensrechner.

const zzTimers = {};

function zzLesenFelder() {
  return {
    startkapital: parseFloat(document.getElementById('zz-startkapital').value) || 0,
    sparrateMonatlich: parseFloat(document.getElementById('zz-sparrate').value) || 0,
    zinssatzDezimal: (parseFloat(document.getElementById('zz-zinssatz').value) || 0) / 100,
    laufzeitJahre: parseInt(document.getElementById('zz-laufzeit').value) || 0,
    inflationDezimal: (parseFloat(document.getElementById('zz-inflation').value) || 0) / 100,
  };
}

window.zzLaufzeitInputChanged = function(wert) {
  const slider = document.getElementById('zz-laufzeit-slider');
  slider.value = Math.max(1, Math.min(60, Number(wert) || 1));
  syncRangeFill(slider);
  zzRecalc();
};

window.zzLaufzeitSliderInput = function(wert) {
  document.getElementById('zz-laufzeit').value = wert;
  zzRecalc();
};

window.zzRecalc = function() {
  clearTimeout(zzTimers.recalc);
  zzTimers.recalc = setTimeout(() => zzLadeUndRender(), 200);
};

function renderZinseszinsChart(jahre, startkapital) {
  if (!chartEmptyState('chart-zinseszins', !jahre.length, 'Bitte gültige Werte eingeben.')) {
    if (state.charts.zinseszins) { state.charts.zinseszins.destroy(); state.charts.zinseszins = null; }
    return;
  }
  const ctx = document.getElementById('chart-zinseszins').getContext('2d');
  const theme = chartTheme();

  if (state.charts.zinseszins) state.charts.zinseszins.destroy();

  state.charts.zinseszins = new Chart(ctx, {
    type: 'line',
    data: {
      // Die Kurve beginnt heute, nicht erst nach dem ersten Sparjahr — sonst
      // stünde am linken Rand schon ein verzinster Wert und das laufende Jahr
      // käme in der Achse gar nicht vor.
      labels: [String(planKalenderjahr(0)), ...jahre.map(j => String(planKalenderjahr(j.jahr)))],
      datasets: [
        {
          label: 'Gesamtkapital',
          data: [startkapital, ...jahre.map(j => j.gesamtkapital)],
          borderColor: theme.accent,
          backgroundColor: 'rgba(201,168,76,0.12)',
          borderWidth: 2,
          fill: true,
          tension: 0.3,
          pointRadius: 0,
        },
        {
          label: 'Gesamtkapital (real)',
          data: [startkapital, ...jahre.map(j => j.gesamtkapital_real)],
          // Gold vs. Orange waren auf der goldenen Fläche kaum zu unterscheiden.
          // Blau ist der klare Kontrast (s. PALETTE.donut) und bleibt zusätzlich
          // per Strichelung von der durchgezogenen Gesamtkapital-Linie getrennt.
          borderColor: '#4DA8E0',
          borderDash: [5, 4],
          borderWidth: 2,
          fill: false,
          tension: 0.3,
          pointRadius: 0,
        },
        {
          label: 'Eigene Einzahlungen',
          data: [startkapital, ...jahre.map(j => j.einzahlungen_kumuliert)],
          borderColor: theme.grey,
          borderWidth: 2,
          fill: false,
          tension: 0.3,
          pointRadius: 0,
        },
      ],
    },
    options: {
      // Ohne das behält Chart.js das 2:1-Verhältnis bei und lässt rechts in der
      // Karte eine tote Fläche stehen — das Canvas soll den Container füllen.
      maintainAspectRatio: false,
      layout: { padding: { top: 4 } },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: true,
          align: 'start',
          labels: legendLabels(theme),
        },
        tooltip: {
          callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${fmt.eur(ctx.raw)}` },
          bodyFont: { family: "'JetBrains Mono', monospace" },
        },
      },
      scales: {
        y: {
          ticks: {
            font: { family: "'JetBrains Mono', monospace", size: 10 },
            color: theme.grey,
            callback: (v) => (v === 0 ? '€0' : '€' + (v / 1000).toFixed(0) + 'k'),
          },
          grid: { color: theme.grid },
        },
        x: jahresAchse(theme),
      },
    },
  });
}

async function zzLadeUndRender() {
  const container = document.getElementById('zz-tabelle-container');
  if (!container) return;
  const { startkapital, sparrateMonatlich, zinssatzDezimal, laufzeitJahre, inflationDezimal } = zzLesenFelder();

  if (laufzeitJahre <= 0) {
    container.innerHTML = '<p class="form-hint" style="padding:1.5rem">Bitte eine Laufzeit von mindestens einem Jahr angeben.</p>';
    return;
  }

  try {
    const erg = await api.zinseszins.simulation({
      startkapital, sparrate_monatlich: sparrateMonatlich, zinssatz: zinssatzDezimal,
      laufzeit_jahre: laufzeitJahre, inflationsrate: inflationDezimal,
    });

    document.getElementById('zz-out-gesamtkapital').textContent = fmt.eur(erg.gesamtkapital_end);
    document.getElementById('zz-out-einzahlungen').textContent = fmt.eur(erg.einzahlungen_gesamt);
    document.getElementById('zz-out-zinsertrag').textContent = fmt.eur(erg.zinsertrag_gesamt);
    // Das inflationsbereinigte Endkapital steht nur pro Jahr in der Antwort —
    // der Endwert ist also das letzte Jahr. Ohne Inflation ist er identisch
    // mit dem nominalen Endkapital, das ist so gewollt.
    document.getElementById('zz-out-gesamtkapital-real').textContent =
      fmt.eur(erg.jahre.at(-1)?.gesamtkapital_real ?? erg.gesamtkapital_end);

    renderZinseszinsChart(erg.jahre, startkapital);

    if (!erg.jahre.length) {
      container.innerHTML = '<p class="form-hint" style="padding:1.5rem">Keine Berechnung möglich.</p>';
      return;
    }

    container.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>Jahr</th><th class="right">Einzahlungen kumuliert</th><th class="right">Zinsertrag kumuliert</th>
            <th class="right">Gesamtkapital</th><th class="right">Gesamtkapital (real)</th>
          </tr>
        </thead>
        <tbody>
          ${erg.jahre.map(j => `
            <tr>
              <td class="mono">${planKalenderjahr(j.jahr)}<span class="jahr-nr">J. ${j.jahr}</span></td>
              <td class="right mono">${fmt.eur(j.einzahlungen_kumuliert)}</td>
              <td class="right mono" style="color:#F0A030">${fmt.eur(j.zinsertrag_kumuliert)}</td>
              <td class="right mono"><strong>${fmt.eur(j.gesamtkapital)}</strong></td>
              <td class="right mono">${fmt.eur(j.gesamtkapital_real)}</td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  } catch (e) {
    container.innerHTML = `<p class="form-hint" style="padding:1.5rem">Fehler beim Laden: ${escapeHtml(e.message)}</p>`;
  }
}

// ── Kapitalentnahmerechner ───────────────────────────────────────────────────
// Freier Rechner, unabhängig von gespeicherten Daten — läuft serverseitig in
// backend/services/kapitalentnahme.py (kanonische, getestete Quelle). Gleiche
// Anchor-Logik wie der Darlehensrechner (Entnahme ↔ Laufzeit): ein verzinster
// Kapitalstock, der um eine feste Entnahme schrumpft, folgt exakt derselben
// Rekursion wie eine Restschuld, die um eine feste Rate schrumpft.

let keAnchor = 'entnahme'; // 'entnahme' | 'laufzeit' — welches Feld der Nutzer zuletzt bewusst gesetzt hat
const keTimers = {};

// Laufzeit (Monate) aus Entnahme — dieselbe Formel wie restlaufzeitMonate beim
// Darlehen (Kapital ↔ Restschuld, Entnahme ↔ Rate), nur für die Sofort-Anzeige
// im Eingabefeld; der eigentliche Rechenweg für die Tabelle läuft über die API.
function keLaufzeitAusEntnahme(kapital, zinssatzDezimal, entnahme) {
  if (kapital <= 0 || entnahme <= 0) return null;
  return restlaufzeitMonate(kapital, zinssatzDezimal, entnahme).monate ?? null;
}

// Nötige Monatsentnahme für eine gewünschte Laufzeit (Umkehrung der
// Annuitätenformel — analog zu drRateAusLaufzeit ohne Tilgungsdarlehen-Variante).
function keEntnahmeAusLaufzeit(kapital, zinssatzDezimal, laufzeitJahre) {
  const n = Math.round(laufzeitJahre * 12);
  if (n <= 0 || kapital <= 0) return 0;
  const r = zinssatzDezimal / 12;
  if (r <= 0) return kapital / n;
  return kapital * r / (1 - Math.pow(1 + r, -n));
}

function keLesenFelder() {
  return {
    kapital: parseFloat(document.getElementById('ke-kapital').value) || 0,
    zinssatzDezimal: (parseFloat(document.getElementById('ke-zinssatz').value) || 0) / 100,
  };
}

window.keAnchorChanged = function(feld) {
  keAnchor = feld;
  keRecalc();
};

window.keRecalc = function(nurTabelle = false) {
  const { kapital, zinssatzDezimal } = keLesenFelder();
  const entnahmeInput = document.getElementById('ke-entnahme');
  const laufzeitInput = document.getElementById('ke-laufzeit');

  if (keAnchor === 'laufzeit') {
    const laufzeitJahre = parseFloat(laufzeitInput.value) || 0;
    const entnahme = keEntnahmeAusLaufzeit(kapital, zinssatzDezimal, laufzeitJahre);
    if (entnahme > 0) entnahmeInput.value = entnahme.toFixed(0);
  } else {
    const entnahme = parseFloat(entnahmeInput.value) || 0;
    const monate = keLaufzeitAusEntnahme(kapital, zinssatzDezimal, entnahme);
    if (monate) laufzeitInput.value = (monate / 12).toFixed(1);
  }

  clearTimeout(keTimers.recalc);
  keTimers.recalc = setTimeout(() => keLadeUndRender(), nurTabelle ? 0 : 300);
};

function renderKeKapitalChart(jahre, kapital) {
  if (!chartEmptyState('chart-ke-kapital', !jahre.length, 'Keine gültige Entnahmerechnung möglich.')) {
    if (state.charts.keKapital) { state.charts.keKapital.destroy(); state.charts.keKapital = null; }
    return;
  }
  const ctx = document.getElementById('chart-ke-kapital').getContext('2d');
  const theme = chartTheme();

  if (state.charts.keKapital) state.charts.keKapital.destroy();

  // Startpunkt heute (volles Kapital), s. Zinseszins-/Restschuld-Chart.
  const labels = [String(planKalenderjahr(0)), ...jahre.map(j => String(planKalenderjahr(j.jahr)))];
  const daten = [kapital, ...jahre.map(j => j.kapital_ende)];

  state.charts.keKapital = new Chart(ctx, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Kapital',
        data: daten,
        borderColor: theme.accent,
        backgroundColor: 'rgba(201,168,76,0.12)',
        borderWidth: 2,
        fill: true,
        tension: 0.3,
        pointRadius: 0,
        pointHoverRadius: 4,
      }],
    },
    options: {
      maintainAspectRatio: false,
      layout: { padding: { top: 4 } },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: { label: (ctx) => ` ${fmt.eur(ctx.raw)}` },
          bodyFont: { family: "'JetBrains Mono', monospace" },
        },
      },
      scales: {
        y: {
          ticks: {
            font: { family: "'JetBrains Mono', monospace", size: 10 },
            color: theme.grey,
            callback: (v) => (v === 0 ? '€0' : '€' + (v / 1000).toFixed(0) + 'k'),
          },
          grid: { color: theme.grid },
        },
        x: jahresAchse(theme),
      },
    },
  });
}

async function keLadeUndRender() {
  const container = document.getElementById('ke-tabelle-container');
  if (!container) return;
  const { kapital, zinssatzDezimal } = keLesenFelder();
  const entnahmeInput = document.getElementById('ke-entnahme');
  const laufzeitInput = document.getElementById('ke-laufzeit');

  let params;
  if (keAnchor === 'laufzeit') {
    const laufzeitJahre = parseFloat(laufzeitInput.value) || 0;
    if (kapital <= 0 || laufzeitJahre <= 0) {
      container.innerHTML = '<p class="form-hint">Bitte Kapital und Laufzeit eingeben.</p>';
      return;
    }
    params = { kapital, zinssatz: zinssatzDezimal, modus: 'betrag', laufzeit_jahre: laufzeitJahre };
  } else {
    const entnahme = parseFloat(entnahmeInput.value) || 0;
    if (kapital <= 0 || entnahme <= 0) {
      container.innerHTML = '<p class="form-hint">Bitte Kapital und Entnahme eingeben.</p>';
      return;
    }
    params = { kapital, zinssatz: zinssatzDezimal, modus: 'laufzeit', entnahme_monatlich: entnahme };
  }

  try {
    const plan = await api.kapitalentnahme.simulation(params);
    // Bei modus='betrag' liefert das Backend die exakte (nicht auf ganze Euro
    // gerundete) Entnahme zurück — Feld nachziehen, damit Eingabe und
    // simulierter Kapitalverlauf konsistent bleiben (sonst könnte "10 Jahre"
    // eingetippt, aber "9 Jahre 11 Monate" simuliert werden).
    if (keAnchor === 'laufzeit') entnahmeInput.value = plan.monatliche_entnahme.toFixed(0);

    document.getElementById('ke-out-laufzeit').textContent =
      plan.monate_gesamt != null ? formatRestlaufzeit(plan.monate_gesamt) : '> 60 Jahre';
    document.getElementById('ke-out-zinsertrag').textContent = fmt.eur(plan.zinsertrag_gesamt);
    document.getElementById('ke-out-entnahme').textContent = fmt.eur(plan.entnahme_gesamt);
    document.getElementById('ke-out-max-erhalt').textContent = fmt.eur(plan.max_entnahme_kapitalerhalt);

    renderKeKapitalChart(plan.jahre, kapital);

    if (!plan.jahre.length) {
      container.innerHTML = '<p class="form-hint">Keine gültige Entnahmerechnung möglich — die Entnahme deckt vermutlich nicht einmal die Zinsen und das Kapital wird nie verzehrt.</p>';
      return;
    }

    container.innerHTML = `
      <table class="data-table">
        <thead>
          <tr>
            <th>Jahr</th><th class="right">Zinsertrag</th><th class="right">Entnahme</th>
            <th class="right">Kapital z. Jahresende</th>
          </tr>
        </thead>
        <tbody>
          ${plan.jahre.map(j => `
            <tr>
              <td class="mono">${planKalenderjahr(j.jahr)}<span class="jahr-nr">J. ${j.jahr}</span></td>
              <td class="right mono" style="color:#F0A030">${fmt.eur(j.zinsertrag)}</td>
              <td class="right mono">${fmt.eur(j.entnahme)}</td>
              <td class="right mono"><strong>${fmt.eur(j.kapital_ende)}</strong></td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  } catch (e) {
    container.innerHTML = `<p class="form-hint">Fehler beim Laden: ${escapeHtml(e.message)}</p>`;
  }
}

// ── Rechner-Seite (Dispatcher) ────────────────────────────────────────────

function renderRechnerZinseszins() {
  document.querySelectorAll('#view-rechner-zinseszins .range-slider').forEach(syncRangeFill);
  zzLadeUndRender();
}

function renderRechnerDarlehen() {
  document.querySelectorAll('#view-rechner-darlehen .range-slider').forEach(syncRangeFill);
  const startdatumInput = document.getElementById('dr-startdatum');
  if (startdatumInput && !startdatumInput.value) startdatumInput.value = fmt.dateISO(new Date().toISOString());
  const ersteRateInput = document.getElementById('dr-erste-rate');
  if (ersteRateInput && !ersteRateInput.value) ersteRateInput.value = drIsoPlusMonate(startdatumInput.value, 1);
  drRecalc(true);
  drSzenarioListeRendern();
}

// ── Darlehensrechner: gespeicherte Szenarien ─────────────────────────────────
// Ein Szenario ist einfach der aktuelle Stand der freien Eingabefelder, unter
// einem Namen abgelegt — unabhängig von echten Darlehen (Tabelle
// darlehens_szenarien), damit sich Konstellationen ("Eigenheim 20 Jahre",
// "mit Sondertilgung") später wieder exakt so laden lassen.

let drSzenarien = [];

window.drSzenarioSpeichern = async function() {
  const nameInput = document.getElementById('dr-szenario-name');
  const name = nameInput.value.trim();
  if (!name) { nameInput.focus(); return; }

  const { betrag, zinssatzDezimal, typ, sondertilgung, startdatum, tilgungsfreieMonate, ersteRate } = drLesenFelder();
  const rate = parseFloat(document.getElementById('dr-rate').value) || 0;
  if (betrag <= 0 || rate <= 0) return;

  try {
    const s = await api.darlehensSzenarien.create({
      name, betrag, zinssatz: zinssatzDezimal, darlehen_typ: typ,
      rate_monatlich: rate, sondertilgung_jahr: sondertilgung,
      startdatum: fmt.dateISO(startdatum.toISOString()) || null,
      tilgungsfreie_monate: tilgungsfreieMonate,
      erste_rate_datum: ersteRate.toISOString().slice(0, 10),
    });
    nameInput.value = '';
    await drSzenarioListeRendern();
    document.getElementById('dr-szenario-select').value = s.id;
    drSzenarioDropdownChanged(String(s.id));
  } catch (e) {
    alert('Speichern fehlgeschlagen: ' + e.message);
  }
};

function drSzenarioLaden(s) {
  document.getElementById('dr-betrag').value = s.betrag;
  document.getElementById('dr-zinssatz').value = (s.zinssatz * 100).toFixed(2);
  document.getElementById('dr-typ').value = s.darlehen_typ;
  document.getElementById('dr-tilgungsfrei').value = s.tilgungsfreie_monate || 0;
  document.getElementById('dr-startdatum').value = fmt.dateISO(s.startdatum) || fmt.dateISO(new Date().toISOString());
  // Ältere Szenarien ohne eigenes Datum: Standard "ein Monat nach Beginn".
  document.getElementById('dr-erste-rate').value =
    fmt.dateISO(s.erste_rate_datum) || drIsoPlusMonate(document.getElementById('dr-startdatum').value, 1);
  drErsteRateManuell = !!s.erste_rate_datum;
  document.getElementById('dr-rate').value = s.rate_monatlich;
  document.getElementById('dr-sonder-input').value = s.sondertilgung_jahr || 0;
  window.drSonderInputChanged(s.sondertilgung_jahr || 0);
  drAnchor = 'rate';
  drRecalc(true);
  document.getElementById('dr-print-titel').textContent = s.name;
}

// Dropdown-Auswahl: leerer Wert = nichts geladen, Löschen-Button nur bei
// aktiver Auswahl sichtbar (Löschen ohne Auswahl ergibt keinen Sinn). Die
// Druck-Überschrift folgt der Auswahl, damit der Ausdruck den Szenario-Namen
// trägt statt des generischen Seitentitels.
window.drSzenarioDropdownChanged = function(idStr) {
  const deleteBtn = document.getElementById('dr-szenario-delete-btn');
  if (!idStr) {
    deleteBtn.style.display = 'none';
    document.getElementById('dr-print-titel').textContent = 'Darlehensrechner';
    return;
  }
  const s = drSzenarien.find(x => x.id === Number(idStr));
  if (!s) return;
  deleteBtn.style.display = '';
  drSzenarioLaden(s);
};

window.drSzenarioLoeschenAktuell = async function() {
  const select = document.getElementById('dr-szenario-select');
  const id = Number(select.value);
  if (!id || !confirm('Szenario wirklich löschen?')) return;
  try {
    await api.darlehensSzenarien.delete(id);
    await drSzenarioListeRendern();
    document.getElementById('dr-szenario-delete-btn').style.display = 'none';
  } catch (e) {
    alert('Löschen fehlgeschlagen: ' + e.message);
  }
};

async function drSzenarioListeRendern() {
  const select = document.getElementById('dr-szenario-select');
  if (!select) return;
  try { drSzenarien = await api.darlehensSzenarien.list(); } catch { return; }

  select.innerHTML = '<option value="">Szenario wählen…</option>' + drSzenarien.map(s => `
    <option value="${s.id}">${escapeHtml(s.name)} — ${fmt.eur(s.betrag)} · ${fmt.pct(s.zinssatz * 100)}</option>
  `).join('');
}

function renderRechnerKapitalentnahme() {
  keRecalc(true);
}

// ── Immobilienrechner (Kapitalanlage) ────────────────────────────────────────
// Freier Rechner für eine vermietete Immobilie — die gesamte Rechnung
// (Rendite, Tilgung, AfA, Steuereffekt, Prognose, IRR) läuft serverseitig in
// backend/services/immobilie.py (getestete Quelle der Wahrheit). Hier nur
// Eingaben sammeln, Ergebnis darstellen und Objekte speichern/vergleichen.

// Grunderwerbsteuer je Bundesland, Stand 2026 — nur Vorbelegung, das Feld
// bleibt frei überschreibbar.
const IM_GRUNDERWERBSTEUER = [
  ['BW', 'Baden-Württemberg', 5.0], ['BY', 'Bayern', 3.5], ['BE', 'Berlin', 6.0],
  ['BB', 'Brandenburg', 6.5], ['HB', 'Bremen', 5.5], ['HH', 'Hamburg', 5.5],
  ['HE', 'Hessen', 6.0], ['MV', 'Mecklenburg-Vorpommern', 6.0], ['NI', 'Niedersachsen', 5.0],
  ['NW', 'Nordrhein-Westfalen', 6.5], ['RP', 'Rheinland-Pfalz', 5.0], ['SL', 'Saarland', 6.5],
  ['SN', 'Sachsen', 5.5], ['ST', 'Sachsen-Anhalt', 5.0], ['SH', 'Schleswig-Holstein', 6.5],
  ['TH', 'Thüringen', 5.0],
];

// Zahlenfelder: Feld-ID im-<key> entspricht 1:1 dem Schlüssel der API-Eingaben
// (ImmobilieEingabenSchema), so lassen sich Szenarien ohne Mapping laden.
const IM_ZAHLENFELDER = [
  'kaufpreis', 'wohnflaeche', 'grundstuecksanteil_pct', 'grunderwerbsteuer_pct',
  'notar_grundbuch_pct', 'makler_pct', 'renovierung', 'eigenkapital', 'zinssatz_pct',
  'tilgung_pct', 'zinsbindung_jahre', 'anschlusszins_pct', 'sondertilgung_jahr',
  'kaltmiete_monat', 'mietsteigerung_pct', 'mietausfall_pct', 'verwaltung_monat',
  'instandhaltung_monat', 'kostensteigerung_pct', 'zve', 'kirchensteuer_pct',
  'wertsteigerung_pct', 'betrachtung_jahre', 'afa_satz_pct',
];
const IM_GANZZAHLIG = new Set(['zinsbindung_jahre', 'betrachtung_jahre']);
const IM_AFA_STANDARD = ['2', '2.5', '3'];

const imTimers = {};
let imAnfrageNr = 0;
let imSzenarien = [];
let imAktivesSzenarioId = null;

function imFeld(key) { return document.getElementById(`im-${key}`); }

function imLesenEingaben() {
  const e = {};
  IM_ZAHLENFELDER.forEach(key => {
    const v = imFeld(key).value;
    e[key] = IM_GANZZAHLIG.has(key) ? (parseInt(v, 10) || 0) : (parseFloat(v) || 0);
  });
  const afa = document.getElementById('im-afa').value;
  e.afa_modus = afa === 'degressiv' ? 'degressiv' : 'linear';
  if (IM_AFA_STANDARD.includes(afa)) e.afa_satz_pct = parseFloat(afa);
  e.splitting = imFeld('splitting').value === '1';
  e.bundesland = imFeld('bundesland').value || null;
  return e;
}

function imEingabenSetzen(e) {
  IM_ZAHLENFELDER.forEach(key => { if (e[key] != null) imFeld(key).value = e[key]; });
  imMieteQmSync();
  imFeld('splitting').value = e.splitting ? '1' : '0';
  if (e.bundesland) imFeld('bundesland').value = e.bundesland;
  const satz = String(e.afa_satz_pct ?? 2);
  document.getElementById('im-afa').value =
    e.afa_modus === 'degressiv' ? 'degressiv' : (IM_AFA_STANDARD.includes(satz) ? satz : 'individuell');
  imAfaSichtbarkeit();
  const slider = document.getElementById('im-betrachtung-slider');
  slider.value = imFeld('betrachtung_jahre').value;
  syncRangeFill(slider);
}

function imAfaSichtbarkeit() {
  document.getElementById('im-afa-individuell-group').hidden =
    document.getElementById('im-afa').value !== 'individuell';
}

// Kaltmiete €/m² ist nur eine Eingabehilfe: gespeichert und gerechnet wird
// der Monatswert (kaltmiete_monat); der m²-Wert wird daraus abgeleitet.
window.imMieteQmSync = function() {
  const flaeche = parseFloat(imFeld('wohnflaeche').value) || 0;
  const monat = parseFloat(imFeld('kaltmiete_monat').value) || 0;
  imFeld('kaltmiete_qm').value = flaeche > 0 ? Math.round(monat / flaeche * 100) / 100 : '';
};

window.imMieteMonatAusQm = function() {
  const flaeche = parseFloat(imFeld('wohnflaeche').value) || 0;
  const qm = parseFloat(imFeld('kaltmiete_qm').value) || 0;
  imFeld('kaltmiete_monat').value = Math.round(qm * flaeche * 100) / 100;
};

window.imAfaChanged = function() {
  imAfaSichtbarkeit();
  imRecalc();
};

window.imBundeslandChanged = function() {
  const eintrag = IM_GRUNDERWERBSTEUER.find(([code]) => code === imFeld('bundesland').value);
  if (eintrag) imFeld('grunderwerbsteuer_pct').value = eintrag[2];
  imRecalc();
};

window.imHaltedauerChanged = function(wert, quelle) {
  const jahre = Math.max(1, Math.min(40, parseInt(wert, 10) || 1));
  if (quelle === 'slider') imFeld('betrachtung_jahre').value = jahre;
  const slider = document.getElementById('im-betrachtung-slider');
  slider.value = jahre;
  syncRangeFill(slider);
  imRecalc();
};

window.imRecalc = function(sofort = false) {
  clearTimeout(imTimers.recalc);
  imTimers.recalc = setTimeout(() => imLadeUndRender(), sofort ? 0 : 300);
};

const imPct = (dezimal) => dezimal == null ? '—' : fmt.pct(dezimal * 100);
const imZahl1 = (v) => v.toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// Betrag mit Vorzeichenfarbe — für Cashflow und Steuereffekt, wo das
// Vorzeichen die eigentliche Aussage ist.
function imEurVz(v) {
  const cls = v < -0.005 ? 'im-neg' : (v > 0.005 ? 'im-pos' : '');
  return `<span class="${cls}">${fmt.eur(v)}</span>`;
}

function imSetzeText(id, text) {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

async function imLadeUndRender() {
  const container = document.getElementById('im-tabelle-container');
  if (!container) return;
  const e = imLesenEingaben();
  if (e.kaufpreis <= 0) {
    container.innerHTML = '<p class="form-hint" style="padding:1.5rem">Bitte einen Kaufpreis eingeben.</p>';
    return;
  }

  // Bei schnellem Tippen können Antworten überholt eintreffen — nur die
  // jüngste Anfrage darf rendern.
  const nr = ++imAnfrageNr;
  let r;
  try {
    r = await api.immobilie.berechnung(e);
  } catch (err) {
    if (nr !== imAnfrageNr) return;
    container.innerHTML = `<p class="form-hint" style="padding:1.5rem">Bitte Eingaben prüfen — mindestens ein Wert liegt außerhalb des gültigen Bereichs.</p>`;
    return;
  }
  if (nr !== imAnfrageNr) return;

  const n = e.betrachtung_jahre;

  // Eingabekarte: Zwischenergebnisse direkt unter dem jeweiligen Block
  setKpi('im-out-darlehen', r.darlehen > 0, fmt.eur(r.darlehen));
  setKpi('im-out-rate', r.rate_monatlich > 0, fmt.eur(r.rate_monatlich));
  setKpi('im-out-afa', r.jahre[0].afa > 0, fmt.eur(r.jahre[0].afa));
  setKpi('im-out-grenzsteuer', true, imPct(r.grenzsteuersatz));
  // Steuervorteil = Erstattung, weil Zinsen, AfA und Kosten die Miete
  // übersteigen (Verlust aus V+V senkt die Einkommensteuer). Dreht das
  // Ergebnis ins Plus, wird daraus eine Mehrsteuer.
  imSteuerKpi('im-out-steuer-j1', r.jahre[0].steuereffekt, '1. Jahr',
    (v) => `${fmt.eurKurz(v)} (${fmt.eurKurz(v / 12)}/Mon.)`);
  imSteuerKpi('im-out-steuer-gesamt', r.jahre.reduce((sum, j) => sum + j.steuereffekt, 0),
    `${n} ${n === 1 ? 'Jahr' : 'Jahre'}`, (v) => fmt.eurKurz(v));

  // Kennzahlen
  const cfCard = document.getElementById('im-card-cashflow');
  cfCard.classList.toggle('stat-card--gold', r.cashflow_nach_steuern_monat >= 0);
  cfCard.classList.toggle('stat-card--red', r.cashflow_nach_steuern_monat < 0);
  imSetzeText('im-out-cf-nach', fmt.eur(r.cashflow_nach_steuern_monat));
  imSetzeText('im-out-cf-vor', `nach Steuern · vor Steuern ${fmt.eur(r.cashflow_vor_steuern_monat)}`);
  imSetzeText('im-out-brutto', imPct(r.bruttomietrendite));
  imSetzeText('im-out-faktor', r.kaufpreisfaktor != null ? `Kaufpreisfaktor ${imZahl1(r.kaufpreisfaktor)}` : 'ohne Miete kein Faktor');
  imSetzeText('im-out-netto', imPct(r.nettomietrendite));
  imSetzeText('im-out-ekr', r.eigenkapitalrendite != null ? imPct(r.eigenkapitalrendite) : 'ohne EK');
  imSetzeText('im-out-irr', r.irr != null ? imPct(r.irr) : '—');
  imSetzeText('im-out-irr-hint', r.irr != null
    ? `IRR auf dein Eigenkapital über ${n} ${n === 1 ? 'Jahr' : 'Jahre'}, inkl. Verkauf`
    : 'nur mit Eigenkapital berechenbar');
  const zuwachsCard = document.getElementById('im-card-zuwachs');
  zuwachsCard.classList.toggle('stat-card--green', r.vermoegenszuwachs >= 0);
  zuwachsCard.classList.toggle('stat-card--red', r.vermoegenszuwachs < 0);
  imSetzeText('im-out-zuwachs', fmt.eurKurz(r.vermoegenszuwachs));
  imSetzeText('im-out-zuwachs-hint', `nach ${n} ${n === 1 ? 'Jahr' : 'Jahren'}, abzüglich Eigenkapital`);

  imWarnungenRendern(r.warnungen);
  imFaktenRendern(e, r);
  imPrintSummaryAktualisieren(e, r);
  renderImCashflowChart(r.jahre);
  renderImVermoegenChart(r.jahre, e.kaufpreis, r.darlehen);
  imTabelleRendern(container, r.jahre);
}

function imSteuerKpi(id, betrag, zeitraum, format) {
  const vorteil = betrag >= 0;
  document.getElementById(`${id}-label`).textContent = `${vorteil ? 'Steuervorteil' : 'Mehrsteuer'} ${zeitraum}`;
  setKpi(id, Math.abs(betrag) >= 0.5, format(Math.abs(betrag)));
  document.getElementById(id).classList.toggle('im-neg', !vorteil);
}

function imWarnungenRendern(warnungen) {
  const el = document.getElementById('im-warnungen');
  // Reihenfolge nach Dringlichkeit, damit das Wichtigste oben steht
  const rang = { urgent: 0, warn: 1, info: 2 };
  el.innerHTML = [...warnungen].sort((a, b) => rang[a.stufe] - rang[b.stufe]).map(w => `
    <div class="vs-frist-item ${w.stufe}">
      <span class="vs-frist-stamp">${w.stufe === 'info' ? 'i' : '!'}</span>
      <div class="vs-frist-text">${escapeHtml(w.text)}</div>
    </div>`).join('');
}

function imFaktenRendern(e, r) {
  const n = e.betrachtung_jahre;
  const fakten = [
    ['Kaufnebenkosten', fmt.eurKurz(r.kaufnebenkosten)],
    ['Gesamtinvestition', fmt.eurKurz(r.gesamtinvestition)],
    ['Darlehen', fmt.eurKurz(r.darlehen)],
    ['Preis pro m²', r.preis_pro_qm != null ? fmt.eurKurz(r.preis_pro_qm) : '—'],
    ['AfA-Basis (Gebäude)', fmt.eurKurz(r.afa_basis)],
  ];
  if (r.darlehen > 0 && e.zinsbindung_jahre > 0) {
    fakten.push([`Restschuld nach ${e.zinsbindung_jahre} J. Zinsbindung`, fmt.eurKurz(r.restschuld_zinsbindung)]);
  }
  fakten.push([`Marktwert nach ${n} J.`, fmt.eurKurz(r.verkaufspreis)]);
  if (r.spekulationssteuer > 0) fakten.push(['Spekulationssteuer', fmt.eurKurz(r.spekulationssteuer)]);
  fakten.push(['Erlös nach Schuldentilgung', fmt.eurKurz(r.verkaufserloes_netto)]);

  document.getElementById('im-fakten').innerHTML = fakten.map(([label, wert]) => `
    <div><span class="label">${escapeHtml(label)}</span><span class="value">${escapeHtml(wert)}</span></div>`).join('');
}

// Rahmendaten fürs Papier — ersetzt dort die (nicht gedruckte) Eingabekarte,
// gleiche Optik wie beim Darlehensrechner.
function imPrintSummaryAktualisieren(e, r) {
  const el = document.getElementById('im-print-summary');
  if (!el) return;
  const afaText = e.afa_modus === 'degressiv' ? '5 % degressiv' : `${fmt.pct(e.afa_satz_pct)} linear`;
  const felder = [
    ['Kaufpreis', fmt.eur(e.kaufpreis)],
    ['Wohnfläche', e.wohnflaeche > 0 ? `${e.wohnflaeche} m²` : '—'],
    ['Nebenkosten', `${fmt.pct(e.grunderwerbsteuer_pct + e.notar_grundbuch_pct + e.makler_pct)} = ${fmt.eurKurz(r.kaufnebenkosten)}`],
    ['Eigenkapital', fmt.eur(e.eigenkapital)],
    ['Darlehen', fmt.eur(r.darlehen)],
    ['Zins / Tilgung', `${fmt.pct(e.zinssatz_pct)} / ${fmt.pct(e.tilgung_pct)}`],
    ['Zinsbindung', `${e.zinsbindung_jahre} J., danach ${fmt.pct(e.anschlusszins_pct)}`],
    ['Rate / Monat', fmt.eur(r.rate_monatlich)],
    ['Kaltmiete / Monat', fmt.eur(e.kaltmiete_monat)],
    ['Kosten / Monat', fmt.eur(e.verwaltung_monat + e.instandhaltung_monat)],
    ['AfA', afaText],
    ['Grenzsteuersatz', imPct(r.grenzsteuersatz)],
    [r.jahre[0].steuereffekt >= 0 ? 'Steuervorteil 1. Jahr' : 'Mehrsteuer 1. Jahr', fmt.eurKurz(Math.abs(r.jahre[0].steuereffekt))],
    ['Haltedauer', `${e.betrachtung_jahre} Jahre`],
  ];
  let html = '<div class="dr-print-fakten">' + felder.map(([label, wert]) => `
    <div><span class="dr-print-fakten-label">${escapeHtml(label)}</span><span class="dr-print-fakten-value">${escapeHtml(wert)}</span></div>
  `).join('') + '</div>';
  if (r.warnungen.length) {
    html += `<div class="dr-print-fakten-notiz">${r.warnungen.map(w => escapeHtml(w.text)).join('<br>')}</div>`;
  }
  el.innerHTML = html;
}

// Y-Achse in Tausend, mit Vorzeichen — beim Cashflow ist "unter null" die
// eigentliche Aussage.
function imTausenderTick(v) {
  if (v === 0) return '€0';
  return (v < 0 ? '−€' : '€') + (Math.abs(v) / 1000).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + 'k';
}

function renderImCashflowChart(jahre) {
  const canvas = document.getElementById('chart-im-cashflow');
  if (!canvas) return;
  const theme = chartTheme();
  if (state.charts.imCashflow) state.charts.imCashflow.destroy();

  state.charts.imCashflow = new Chart(canvas.getContext('2d'), {
    type: 'bar',
    data: {
      labels: jahre.map(j => String(planKalenderjahr(j.jahr - 1))),
      datasets: [
        {
          label: 'Vor Steuern',
          data: jahre.map(j => j.cashflow_vor_steuern),
          backgroundColor: 'rgba(136,136,136,0.45)',
          borderRadius: 2,
        },
        {
          label: 'Nach Steuern',
          data: jahre.map(j => j.cashflow_nach_steuern),
          backgroundColor: theme.accent,
          borderRadius: 2,
        },
      ],
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top', align: 'end', labels: { ...legendLabels(theme), pointStyle: 'rect', boxHeight: 10, boxWidth: 10 } },
        tooltip: {
          callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${fmt.eur(ctx.raw)}` },
          bodyFont: { family: "'JetBrains Mono', monospace" },
        },
      },
      scales: {
        y: {
          ticks: { font: { family: "'JetBrains Mono', monospace", size: 10 }, color: theme.grey, callback: imTausenderTick },
          grid: { color: (ctx) => ctx.tick.value === 0 ? 'rgba(255,255,255,0.25)' : theme.grid },
        },
        x: jahresAchse(theme),
      },
    },
  });
}

function renderImVermoegenChart(jahre, kaufpreis, darlehen) {
  const canvas = document.getElementById('chart-im-vermoegen');
  if (!canvas) return;
  const theme = chartTheme();
  if (state.charts.imVermoegen) state.charts.imVermoegen.destroy();

  // Startpunkt "Kauf": Marktwert = Kaufpreis, volle Darlehenssumme offen.
  const labels = ['Kauf', ...jahre.map(j => String(planKalenderjahr(j.jahr - 1)))];
  const linie = (label, daten, farbe, extra = {}) => ({
    label, data: daten, borderColor: farbe, borderWidth: 2, tension: 0.25,
    pointRadius: 0, pointHoverRadius: 4, fill: false, ...extra,
  });

  state.charts.imVermoegen = new Chart(canvas.getContext('2d'), {
    type: 'line',
    data: {
      labels,
      datasets: [
        linie('Marktwert', [kaufpreis, ...jahre.map(j => j.marktwert)], '#4DA8E0'),
        linie('Restschuld', [darlehen, ...jahre.map(j => j.restschuld)], '#F87171'),
        linie('Nettovermögen', [kaufpreis - darlehen, ...jahre.map(j => j.nettovermoegen)], theme.accent,
          { fill: 'origin', backgroundColor: 'rgba(201,168,76,0.12)' }),
      ],
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'top', align: 'end', labels: legendLabels(theme) },
        tooltip: {
          callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${fmt.eur(ctx.raw)}` },
          bodyFont: { family: "'JetBrains Mono', monospace" },
        },
      },
      scales: {
        y: {
          ticks: { font: { family: "'JetBrains Mono', monospace", size: 10 }, color: theme.grey, callback: imTausenderTick },
          grid: { color: theme.grid },
        },
        x: jahresAchse(theme),
      },
    },
  });
}

function imTabelleRendern(container, jahre) {
  container.innerHTML = `
    <table class="data-table im-plan-table">
      <thead>
        <tr>
          <th>Jahr</th>
          <th class="right">Miete</th>
          <th class="right">Kosten</th>
          <th class="right">Zinsen</th>
          <th class="right">Tilgung</th>
          <th class="right">AfA</th>
          <th class="right">Ergebnis V+V</th>
          <th class="right">Steuer ±</th>
          <th class="right">CF vor St.</th>
          <th class="right">CF nach St.</th>
          <th class="right">Restschuld</th>
          <th class="right">Nettovermögen</th>
        </tr>
      </thead>
      <tbody>
        ${jahre.map(j => `
          <tr>
            <td class="mono">${planKalenderjahr(j.jahr - 1)}<span class="jahr-nr">J. ${j.jahr}</span></td>
            <td class="right mono">${fmt.eurKurz(j.miete)}</td>
            <td class="right mono">${fmt.eurKurz(j.kosten + j.erhaltungsaufwand)}</td>
            <td class="right mono" style="color:#F0A030">${fmt.eurKurz(j.zins)}</td>
            <td class="right mono">${fmt.eurKurz(j.tilgung)}</td>
            <td class="right mono">${fmt.eurKurz(j.afa)}</td>
            <td class="right mono">${fmt.eurKurz(j.steuerliches_ergebnis)}</td>
            <td class="right mono">${imEurVz(Math.round(j.steuereffekt))}</td>
            <td class="right mono">${imEurVz(Math.round(j.cashflow_vor_steuern))}</td>
            <td class="right mono"><strong>${imEurVz(Math.round(j.cashflow_nach_steuern))}</strong></td>
            <td class="right mono">${fmt.eurKurz(j.restschuld)}</td>
            <td class="right mono">${fmt.eurKurz(j.nettovermoegen)}</td>
          </tr>`).join('')}
      </tbody>
    </table>`;
}

function renderRechnerImmobilie() {
  const bl = imFeld('bundesland');
  if (bl && !bl.options.length) {
    bl.innerHTML = IM_GRUNDERWERBSTEUER.map(([code, name, satz]) =>
      `<option value="${code}">${escapeHtml(name)} — ${fmt.pct(satz)}</option>`).join('');
    bl.value = 'BW';
    imFeld('grunderwerbsteuer_pct').value = 5.0;
  }
  syncRangeFill(document.getElementById('im-betrachtung-slider'));
  imAfaSichtbarkeit();
  imMieteQmSync();
  imRecalc(true);
  imSzenarioListeRendern();
}

// ── Immobilienrechner: gespeicherte Objekte & Vergleich ─────────────────────
// Ein Objekt ist der komplette Stand der Eingabefelder unter einem Namen
// (Tabelle immobilien_szenarien, Eingaben als JSON). Der Vergleich rechnet
// alle gespeicherten Objekte serverseitig frisch durch.

window.imSzenarioSpeichern = async function() {
  const nameInput = document.getElementById('im-szenario-name');
  const name = nameInput.value.trim();
  if (!name) { nameInput.focus(); return; }
  try {
    const s = await api.immobilie.create({ name, eingaben: imLesenEingaben() });
    imAktivesSzenarioId = s.id;
    await imSzenarioListeRendern();
    toast('Objekt gespeichert.');
  } catch (e) {
    alert('Speichern fehlgeschlagen: ' + e.message);
  }
};

window.imSzenarioUeberschreiben = async function() {
  const s = imSzenarien.find(x => x.id === imAktivesSzenarioId);
  if (!s) return;
  const name = document.getElementById('im-szenario-name').value.trim() || s.name;
  try {
    await api.immobilie.update(s.id, { name, eingaben: imLesenEingaben() });
    await imSzenarioListeRendern();
    toast('Änderungen gespeichert.');
  } catch (e) {
    alert('Speichern fehlgeschlagen: ' + e.message);
  }
};

function imSzenarioLaden(s) {
  imAktivesSzenarioId = s.id;
  imEingabenSetzen(s.eingaben);
  document.getElementById('im-szenario-name').value = s.name;
  document.getElementById('im-print-titel').textContent = s.name;
  imAuswahlAnzeigen();
  imRecalc(true);
}

function imAuswahlAnzeigen() {
  const aktiv = imSzenarien.some(x => x.id === imAktivesSzenarioId);
  if (!aktiv) imAktivesSzenarioId = null;
  document.getElementById('im-szenario-select').value = aktiv ? String(imAktivesSzenarioId) : '';
  document.getElementById('im-szenario-delete-btn').style.display = aktiv ? '' : 'none';
  document.getElementById('im-szenario-update-btn').style.display = aktiv ? '' : 'none';
  document.querySelectorAll('#im-vergleich tr[data-id]').forEach(tr =>
    tr.classList.toggle('is-active', Number(tr.dataset.id) === imAktivesSzenarioId));
}

window.imSzenarioDropdownChanged = function(idStr) {
  if (!idStr) {
    imAktivesSzenarioId = null;
    document.getElementById('im-szenario-name').value = '';
    document.getElementById('im-print-titel').textContent = 'Immobilienrechner';
    imAuswahlAnzeigen();
    return;
  }
  const s = imSzenarien.find(x => x.id === Number(idStr));
  if (s) imSzenarioLaden(s);
};

window.imSzenarioLoeschenAktuell = async function() {
  const s = imSzenarien.find(x => x.id === imAktivesSzenarioId);
  if (!s || !confirm(`Objekt „${s.name}“ wirklich löschen?`)) return;
  try {
    await api.immobilie.delete(s.id);
    imAktivesSzenarioId = null;
    document.getElementById('im-szenario-name').value = '';
    document.getElementById('im-print-titel').textContent = 'Immobilienrechner';
    await imSzenarioListeRendern();
  } catch (e) {
    alert('Löschen fehlgeschlagen: ' + e.message);
  }
};

async function imSzenarioListeRendern() {
  const select = document.getElementById('im-szenario-select');
  if (!select) return;
  let vergleich = [];
  try {
    [imSzenarien, vergleich] = await Promise.all([api.immobilie.szenarien(), api.immobilie.vergleich()]);
  } catch { return; }

  select.innerHTML = '<option value="">Objekt wählen…</option>' + imSzenarien.map(s => `
    <option value="${s.id}">${escapeHtml(s.name)} — ${fmt.eurKurz(s.eingaben.kaufpreis)}</option>`).join('');

  const el = document.getElementById('im-vergleich');
  if (vergleich.length < 1) {
    el.innerHTML = '';
  } else {
    el.innerHTML = `
      <div class="chart-title" style="margin-bottom:var(--space-3)">Vergleich</div>
      <table class="data-table">
        <thead>
          <tr>
            <th>Objekt</th>
            <th class="right">Kaufpreis</th>
            <th class="right">Brutto</th>
            <th class="right">Faktor</th>
            <th class="right">CF/Monat n. St.</th>
            <th class="right">EK-Rendite</th>
            <th class="right">IRR</th>
            <th class="right">Zuwachs</th>
          </tr>
        </thead>
        <tbody>
          ${vergleich.map(v => `
            <tr data-id="${v.id}" class="im-vergleich-row" tabindex="0" role="button"
                onclick="imSzenarioDropdownChanged('${v.id}')"
                onkeydown="if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); imSzenarioDropdownChanged('${v.id}'); }">
              <td>${escapeHtml(v.name)}${v.warnungen_kritisch ? `<span class="im-vergleich-stamp" title="${v.warnungen_kritisch} kritische Warnung(en)">!</span>` : ''}</td>
              <td class="right mono">${fmt.eurKurz(v.kaufpreis)}</td>
              <td class="right mono">${imPct(v.bruttomietrendite)}</td>
              <td class="right mono">${v.kaufpreisfaktor != null ? imZahl1(v.kaufpreisfaktor) : '—'}</td>
              <td class="right mono">${imEurVz(Math.round(v.cashflow_nach_steuern_monat))}</td>
              <td class="right mono">${imPct(v.eigenkapitalrendite)}</td>
              <td class="right mono">${imPct(v.irr)}</td>
              <td class="right mono">${fmt.eurKurz(v.vermoegenszuwachs)}<span class="jahr-nr">${v.betrachtung_jahre} J.</span></td>
            </tr>`).join('')}
        </tbody>
      </table>`;
  }
  imAuswahlAnzeigen();
}

// ── Sparziele (Sparschwein) ──────────────────────────────────────────────────
// Fortschritt kommt ausschließlich aus manuellen Fütterungen (nie aus einem
// Kontostand) — s. Nutzerentscheidung im Chat. Die benötigte Sparrate läuft
// serverseitig über services/sparziel.py, dieselbe Annuitäten-Familie wie die
// Rechner-Seite, nur umgekehrt: hier ist das Endkapital vorgegeben.

const SPARZIEL_PIGGY_PATH = 'M11 17h3v2a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1v-3a3.16 3.16 0 0 0 2-2h1a1 1 0 0 0 1-1v-2a1 1 0 0 0-1-1h-1a5 5 0 0 0-2-4V3a4 4 0 0 0-3.2 1.6l-.3.4H11a6 6 0 0 0-6 6v1a5 5 0 0 0 2 4v3a1 1 0 0 0 1 1h2a1 1 0 0 0 1-1z';
// y-Bereich, den der Pfad im 24er viewBox tatsächlich einnimmt (empirisch) —
// der Füllstand soll am Bauch beginnen und an der Oberkante enden, nicht am
// Rand des vollen 0–24-Rahmens.
const SPARZIEL_PIGGY_TOP = 3;
const SPARZIEL_PIGGY_BOTTOM = 20;

function sparzielFuellY(fortschrittPct) {
  const p = Math.max(0, Math.min(100, fortschrittPct)) / 100;
  const spanne = SPARZIEL_PIGGY_BOTTOM - SPARZIEL_PIGGY_TOP;
  return { y: SPARZIEL_PIGGY_BOTTOM - spanne * p, h: spanne * p };
}

function renderSparziele() {
  const container = document.getElementById('sparziele-grid');
  if (!container) return;
  const liste = [...state.sparziele].filter(s => !s.archiviert);

  if (!liste.length) {
    container.innerHTML = `
      <div class="empty-state" style="grid-column:1/-1">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="${SPARZIEL_PIGGY_PATH}"/><path d="M16 10h.01"/><path d="M2 8v1a2 2 0 0 0 2 2h1"/>
        </svg>
        <p>Noch kein Sparziel angelegt — leg dir eins an, z. B. für die nächste große Reise.</p>
        <button class="btn btn-primary btn-sm" onclick="openSparzielForm()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
          Erstes Sparziel hinzufügen
        </button>
      </div>`;
    return;
  }

  container.innerHTML = liste.map(sparzielKarteHtml).join('');
}

function sparzielKarteHtml(s) {
  const fortschrittPct = Math.min(s.fortschritt_pct, 100);
  const { y: fillY, h: fillH } = sparzielFuellY(fortschrittPct);
  const erreicht = s.aktueller_stand >= s.zielbetrag;
  const restTxt = s.monate_bis_ziel > 0 ? `noch ${formatRestlaufzeit(s.monate_bis_ziel)}` : 'Zieldatum erreicht';
  const clipId = `sparziel-clip-${s.id}`;

  return `
    <div class="sparziel-card" data-sparziel-id="${s.id}">
      <div class="sparziel-card-head">
        <div>
          <h3>${escapeHtml(s.name)}</h3>
          <p class="sparziel-sub">Ziel: ${fmt.date(s.zieldatum)} · ${restTxt}</p>
          ${s.aufbewahrungsort ? `<p class="sparziel-ort">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="11" height="11"><path d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"/><circle cx="12" cy="10" r="3"/></svg>
            ${escapeHtml(s.aufbewahrungsort)}
          </p>` : ''}
        </div>
        <div class="sparziel-card-actions">
          <button class="btn-icon" onclick="openSparzielForm(${s.id})" title="Bearbeiten">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="btn-icon danger" onclick="deleteSparziel(${s.id})" title="Löschen">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M18 6L6 18M6 6l12 12"/></svg>
          </button>
        </div>
      </div>

      ${erreicht ? `<div class="sparziel-erreicht-banner">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M20 6L9 17l-5-5"/></svg>
        Ziel erreicht — das Sparschwein ist voll!
      </div>` : ''}

      <div class="sparziel-piggy-wrap" id="sparziel-piggy-wrap-${s.id}">
        <svg class="sparziel-piggy" viewBox="0 0 24 24">
          <defs>
            <clipPath id="${clipId}">
              <rect id="sparziel-rect-${s.id}" class="sparziel-piggy-fill-rect" x="0" y="${fillY}" width="24" height="${fillH}"/>
            </clipPath>
          </defs>
          <path class="sparziel-piggy-fill" clip-path="url(#${clipId})" d="${SPARZIEL_PIGGY_PATH}"/>
          <path class="sparziel-piggy-outline" d="${SPARZIEL_PIGGY_PATH}"/>
          <path class="sparziel-piggy-outline" d="M16 10h.01"/>
          <path class="sparziel-piggy-coin-slot" d="M2 8v1a2 2 0 0 0 2 2h1"/>
        </svg>
      </div>

      <div class="sparziel-progress-numbers">
        <div class="stand mono">${fmt.eur(s.aktueller_stand)}<span class="ziel"> / ${fmt.eur(s.zielbetrag)}</span></div>
        <div class="pct mono" id="sparziel-pct-${s.id}">${fortschrittPct.toFixed(0)} %</div>
      </div>
      <div class="sparziel-milestones">
        ${[0, 25, 50, 75].map(start => {
          const anteil = Math.max(0, Math.min(1, (fortschrittPct - start) / 25));
          return `<div class="ms" style="--ms-fill:${anteil}"></div>`;
        }).join('')}
      </div>

      <div class="sparziel-stats">
        <div><span class="label">Benötigte Rate</span><span class="value">${s.benoetigte_monatsrate > 0 ? fmt.eur(s.benoetigte_monatsrate) + ' /Mon.' : '—'}</span></div>
        <div><span class="label">Restbetrag</span><span class="value">${fmt.eur(s.restbetrag)}</span></div>
      </div>

      <button class="btn btn-primary sparziel-feed-btn" onclick="openFuetternForm(${s.id})">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="15" height="15">
          <path d="M13.744 17.736a 6 6 0 1 1-7.48-7.48"/><path d="M15 6h1v4"/><path d="m6.134 14.768.866-.5 2 3.464"/><circle cx="16" cy="8" r="6"/>
        </svg>
        Füttern
      </button>

      <details class="sparziel-history">
        <summary>Fütterungen (${s.fuetterungen.length})</summary>
        <div class="sparziel-history-list">
          ${s.fuetterungen.length ? s.fuetterungen.map(f => `
            <div class="sparziel-history-row">
              <span class="datum">${fmt.date(f.datum)}</span>
              <span class="notiz">${escapeHtml(f.notiz ?? '')}</span>
              <span class="betrag">+ ${fmt.eur(f.betrag)}</span>
              <button class="btn-icon" onclick="deleteFuetterung(${s.id}, ${f.id})" title="Fütterung löschen">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12"><path d="M18 6L6 18M6 6l12 12"/></svg>
              </button>
            </div>`).join('') : '<p class="form-hint">Noch keine Fütterung erfasst.</p>'}
        </div>
      </details>
    </div>`;
}

window.openSparzielForm = function(id = null) {
  state.editingId = id;
  const s = id ? state.sparziele.find(x => x.id === id) : null;
  document.getElementById('modal-title').textContent = id ? 'Sparziel bearbeiten' : 'Sparziel hinzufügen';
  document.getElementById('modal-body').innerHTML = `
    <div class="form-group">
      <label class="form-label">Name <span class="required">*</span></label>
      <input id="f-sz-name" class="form-input" placeholder="z. B. Weltreise" value="${escapeHtml(s?.name ?? '')}">
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Zielbetrag (€) <span class="required">*</span></label>
        <input id="f-sz-ziel" class="form-input mono" type="number" step="100" min="0" value="${s?.zielbetrag ?? ''}">
      </div>
      <div class="form-group">
        <label class="form-label">Zieldatum <span class="required">*</span></label>
        <input id="f-sz-datum" class="form-input" type="date" value="${fmt.dateISO(s?.zieldatum) || ''}">
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Zinssatz (% p. a.)</label>
      <input id="f-sz-zins" class="form-input mono" type="number" step="0.1" min="0" value="${s ? (s.zinssatz * 100) : 0}">
      <p class="form-hint">Nur relevant, falls das Ersparte z. B. auf einem verzinsten Tagesgeldkonto liegt.</p>
    </div>
    <div class="form-group">
      <label class="form-label">Wo liegt das Geld?</label>
      <input id="f-sz-ort" class="form-input" placeholder="z. B. Tagesgeldkonto ING, Extra-Sparbuch, Bargeld im Safe" value="${escapeHtml(s?.aufbewahrungsort ?? '')}">
      <p class="form-hint">Reiner Hinweistext — keine Kontoverknüpfung, das Sparziel bleibt unabhängig vom tatsächlichen Kontostand.</p>
    </div>
    <div class="form-group">
      <label class="form-label">Notiz</label>
      <textarea id="f-sz-notiz" class="form-input" rows="2" style="resize:vertical">${escapeHtml(s?.notiz ?? '')}</textarea>
    </div>`;
  document.getElementById('modal-submit').onclick = submitSparzielForm;
  openModal();
};

async function submitSparzielForm() {
  const data = {
    name: document.getElementById('f-sz-name').value.trim(),
    zielbetrag: parseFloat(document.getElementById('f-sz-ziel').value) || 0,
    zieldatum: document.getElementById('f-sz-datum').value || null,
    zinssatz: (parseFloat(document.getElementById('f-sz-zins').value) || 0) / 100,
    aufbewahrungsort: document.getElementById('f-sz-ort').value.trim() || null,
    notiz: document.getElementById('f-sz-notiz').value.trim() || null,
  };
  if (!data.name) return toast('Bitte einen Namen fürs Sparziel eingeben.');
  if (data.zielbetrag <= 0) return toast('Bitte einen Zielbetrag über 0 € eingeben.');
  if (!data.zieldatum) return toast('Bitte ein Zieldatum eingeben.');
  try {
    if (state.editingId) {
      const upd = await api.sparziele.update(state.editingId, data);
      state.sparziele = state.sparziele.map(s => s.id === state.editingId ? upd : s);
      toast('Sparziel aktualisiert.');
    } else {
      const neu = await api.sparziele.create(data);
      state.sparziele.push(neu);
      toast('Sparziel angelegt.');
    }
    closeModal();
    renderSparziele();
  } catch (e) { toast(e.message); }
}

window.deleteSparziel = async function(id) {
  const name = state.sparziele.find(x => x.id === id)?.name ?? '';
  if (!confirm(`Sparziel „${name}" wirklich löschen? Alle Fütterungen gehen dabei mit verloren.`)) return;
  try {
    await api.sparziele.delete(id);
    state.sparziele = state.sparziele.filter(x => x.id !== id);
    renderSparziele();
    toast('Sparziel gelöscht.');
  } catch (e) { toast(e.message); }
};

window.openFuetternForm = function(id) {
  const s = state.sparziele.find(x => x.id === id);
  if (!s) return;
  state.editingId = id;
  document.getElementById('modal-title').textContent = `${s.name} füttern`;
  document.getElementById('modal-body').innerHTML = `
    <div class="form-group">
      <label class="form-label">Betrag (€) <span class="required">*</span></label>
      <input id="f-szf-betrag" class="form-input mono" type="number" step="10" min="0" autofocus>
    </div>
    <div class="form-group">
      <label class="form-label">Datum</label>
      <input id="f-szf-datum" class="form-input" type="date" value="${fmt.dateISO(new Date().toISOString())}">
    </div>
    <div class="form-group">
      <label class="form-label">Notiz</label>
      <input id="f-szf-notiz" class="form-input" placeholder="z. B. Geburtstagsgeld">
    </div>`;
  document.getElementById('modal-submit').onclick = () => submitFuetterung(id);
  openModal();
  // openModal() setzt den Button-Text auf den Standard "Speichern" zurück —
  // die eigene Beschriftung muss deshalb NACH dem Öffnen gesetzt werden.
  document.getElementById('modal-submit').textContent = 'Füttern';
};

async function submitFuetterung(sparzielId) {
  const betrag = parseFloat(document.getElementById('f-szf-betrag').value) || 0;
  if (betrag <= 0) return toast('Bitte einen Betrag über 0 € eingeben.');
  const data = {
    betrag,
    datum: document.getElementById('f-szf-datum').value || fmt.dateISO(new Date().toISOString()),
    notiz: document.getElementById('f-szf-notiz').value.trim() || null,
  };
  try {
    const upd = await api.sparziele.fuettern(sparzielId, data);
    closeModal();
    animateFuetterung(sparzielId, upd);
  } catch (e) { toast(e.message); }
}

// Lässt den Füllstand im bereits vorhandenen DOM-Element hochlaufen (CSS
// transition auf y/height greift nur, wenn dasselbe Element bestehen bleibt —
// ein sofortiges volles Re-Render würde ohne Übergang direkt zum Endwert
// springen) und spielt Bounce + Münzwurf ab. Der volle Re-Render danach holt
// Statistiken/Verlauf nach, ohne noch etwas sichtbar zu verändern.
function animateFuetterung(sparzielId, updatedSparziel) {
  state.sparziele = state.sparziele.map(s => s.id === sparzielId ? updatedSparziel : s);

  const rect = document.getElementById(`sparziel-rect-${sparzielId}`);
  const pctEl = document.getElementById(`sparziel-pct-${sparzielId}`);
  const wrap = document.getElementById(`sparziel-piggy-wrap-${sparzielId}`);
  if (!rect || !wrap) { renderSparziele(); return; }

  const { y, h } = sparzielFuellY(Math.min(updatedSparziel.fortschritt_pct, 100));
  rect.setAttribute('y', y);
  rect.setAttribute('height', h);
  if (pctEl) pctEl.textContent = `${Math.min(updatedSparziel.fortschritt_pct, 100).toFixed(0)} %`;

  wrap.classList.add('is-feeding');
  const coin = document.createElement('div');
  coin.className = 'sparziel-coin';
  wrap.appendChild(coin);

  toast('Gefüttert!');
  setTimeout(() => {
    wrap.classList.remove('is-feeding');
    coin.remove();
    renderSparziele();
  }, 700);
}

window.deleteFuetterung = async function(sparzielId, fuetterungId) {
  if (!confirm('Diese Fütterung wirklich löschen?')) return;
  try {
    const upd = await api.sparziele.fuetterungLoeschen(sparzielId, fuetterungId);
    state.sparziele = state.sparziele.map(s => s.id === sparzielId ? upd : s);
    renderSparziele();
    toast('Fütterung gelöscht.');
  } catch (e) { toast(e.message); }
};

window.openDarlehenForm = function(id = null) {
  state.editingId = id;
  const d = id ? state.darlehen.find(x => x.id === id) : null;

  const isTilgung = (d?.darlehen_typ ?? 'annuitaet') === 'tilgungsdarlehen';

  document.getElementById('modal-title').textContent = id ? 'Darlehen bearbeiten' : 'Darlehen hinzufügen';
  document.getElementById('modal-body').innerHTML = `
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Bezeichnung <span class="required">*</span></label>
        <input id="f-bez" class="form-input" value="${escapeHtml(d?.bezeichnung ?? '')}">
      </div>
      <div class="form-group">
        <label class="form-label">Gläubiger <span class="required">*</span></label>
        <input id="f-glaeubiger" class="form-input" value="${escapeHtml(d?.glaeubiger ?? '')}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Ursprungsbetrag (€) <span class="required">*</span></label>
        <input id="f-urspr" class="form-input" type="number" step="0.01" value="${d?.urspr_betrag ?? 0}">
      </div>
      <div class="form-group">
        <label class="form-label">Restschuld (€) — Stand ${new Date().toLocaleDateString('de-DE')} <span class="required">*</span></label>
        <input id="f-restschuld" class="form-input" type="number" step="0.01" value="${d?.restschuld ?? 0}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Zinssatz (%) <span class="required">*</span></label>
        <input id="f-zinssatz" class="form-input" type="number" step="0.001" value="${d ? (d.zinssatz * 100).toFixed(3) : ''}">
        <p class="form-hint">z. B. 3.5 für 3,50 %</p>
      </div>
      <div class="form-group">
        <label class="form-label">Mein Anteil (%)</label>
        <input id="f-anteil" class="form-input mono" type="number" step="0.01" min="0" max="100" value="${d?.anteil_pct ?? 100}">
        <p class="form-hint">z. B. 50 bei GbR-Hälfte</p>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Darlehenstyp <span class="required">*</span></label>
        <select id="f-darlehen-typ" class="form-select"
          onchange="darlehenTypToggle(this.value)">
          <option value="annuitaet" ${!isTilgung ? 'selected' : ''}>Annuitätendarlehen (konstante Rate)</option>
          <option value="tilgungsdarlehen" ${isTilgung ? 'selected' : ''}>Tilgungsdarlehen (sinkende Rate)</option>
        </select>
      </div>
    </div>
    <div id="f-rate-row" class="form-group" style="display:${isTilgung ? 'none' : 'block'}">
      <label class="form-label">Monatliche Rate (€) <span class="required">*</span></label>
      <input id="f-rate" class="form-input" type="number" step="0.01" value="${d?.rate_monatlich ?? 0}">
    </div>
    <div id="f-tilgung-row" class="form-group" style="display:${isTilgung ? 'block' : 'none'}">
      <label class="form-label">Feste monatliche Tilgung (€) <span class="required">*</span></label>
      <input id="f-tilgungsrate" class="form-input" type="number" step="0.01"
        value="${d?.tilgungsrate_monatlich ?? ''}">
      <p class="form-hint">Der Zinsanteil sinkt mit der Restschuld — die Gesamtrate verringert sich monatlich.</p>
    </div>
    <div class="form-group">
      <label class="form-label">Zinsbindung bis</label>
      <input id="f-zinsbindung" class="form-input" type="date" value="${fmt.dateISO(d?.zinsbindung_bis)}">
    </div>
    <div class="form-group">
      <label class="form-label">Restlaufzeit bei aktuellen Konditionen</label>
      <div id="f-restlaufzeit-display" class="form-input" style="background:var(--input-bg,#f8f8f8);color:var(--wash-grey);cursor:default;min-height:42px;display:flex;align-items:center">
        — wird automatisch berechnet
      </div>
    </div>
    <div class="form-group">
      <label style="display:flex;align-items:center;gap:0.5rem;cursor:pointer">
        <input id="f-ust" type="checkbox" ${d?.hat_ust_auf_zinsen ? 'checked' : ''}>
        19 % Umsatzsteuer auf Zinsen (gewerbliches Darlehen)
      </label>
    </div>
    <div class="form-group">
      <label style="display:flex;align-items:center;gap:0.5rem;cursor:pointer">
        <input id="f-sonder" type="checkbox" ${d?.sondertilgung_moeglich ? 'checked' : ''}
          onchange="document.getElementById('f-sonder-betrag-row').style.display=this.checked?'block':'none'">
        Sondertilgung möglich
      </label>
    </div>
    <div id="f-sonder-betrag-row" class="form-group" style="display:${d?.sondertilgung_moeglich ? 'block' : 'none'}">
      <label class="form-label">Max. jährliche Sondertilgung (€)</label>
      <input id="f-sonder-betrag" class="form-input" type="number" step="0.01"
        value="${d?.sondertilgung_betrag ?? ''}">
    </div>
    <div class="form-group">
      <label class="form-label">Notiz</label>
      <textarea id="f-notiz" class="form-input" rows="3">${escapeHtml(d?.notiz ?? '')}</textarea>
    </div>
    <div class="form-section-head">Anhänge</div>
    ${anhangPlaceholderHtml('darlehen', id)}
  `;

  window.darlehenTypToggle = function(typ) {
    const isTilg = typ === 'tilgungsdarlehen';
    document.getElementById('f-rate-row').style.display    = isTilg ? 'none' : 'block';
    document.getElementById('f-tilgung-row').style.display = isTilg ? 'block' : 'none';
    updateRestlaufzeit();
  };

  function updateRestlaufzeit() {
    const restschuld = parseFloat(document.getElementById('f-restschuld').value) || 0;
    const zinssatz   = (parseFloat(document.getElementById('f-zinssatz').value) || 0) / 100;
    const el         = document.getElementById('f-restlaufzeit-display');
    delete el.dataset.monate;
    const typ = document.getElementById('f-darlehen-typ')?.value ?? 'annuitaet';

    let res;
    if (typ === 'tilgungsdarlehen') {
      const tilgung = parseFloat(document.getElementById('f-tilgungsrate')?.value) || 0;
      if (!restschuld || !tilgung) { el.textContent = '— Restschuld und Tilgungsrate eingeben'; return; }
      res = { monate: Math.ceil(restschuld / tilgung) };
    } else {
      const rate = parseFloat(document.getElementById('f-rate').value) || 0;
      res = restlaufzeitMonate(restschuld, zinssatz, rate);
      if (res.fehler === 'unvollstaendig') { el.textContent = '— Restschuld und Rate eingeben'; return; }
      if (res.fehler === 'rate_zu_niedrig') { el.textContent = 'Rate deckt nicht die Zinsen'; return; }
    }

    const endDatum = new Date();
    endDatum.setMonth(endDatum.getMonth() + res.monate);
    const endLabel = endDatum.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
    el.textContent = `${formatRestlaufzeit(res.monate)} (abbezahlt ${endLabel})`;
    el.dataset.monate = res.monate;
  }

  ['f-restschuld','f-zinssatz','f-rate','f-tilgungsrate'].forEach(fid =>
    document.getElementById(fid)?.addEventListener('input', updateRestlaufzeit)
  );
  updateRestlaufzeit();

  document.getElementById('modal-submit').onclick = submitDarlehenForm;
  openModal();
  if (id) loadAnhaenge('darlehen', id);
};

async function submitDarlehenForm() {
  const zinssatzInput = parseFloat(document.getElementById('f-zinssatz').value);
  const typ = document.getElementById('f-darlehen-typ')?.value ?? 'annuitaet';
  const isTilg = typ === 'tilgungsdarlehen';
  const data = {
    bezeichnung:            document.getElementById('f-bez').value.trim(),
    glaeubiger:             document.getElementById('f-glaeubiger').value.trim(),
    urspr_betrag:           parseFloat(document.getElementById('f-urspr').value) || 0,
    restschuld:             parseFloat(document.getElementById('f-restschuld').value) || 0,
    zinssatz:               zinssatzInput / 100,
    anteil_pct:             parseFloat(document.getElementById('f-anteil').value) || 100,
    darlehen_typ:           typ,
    rate_monatlich:         isTilg ? 0 : (parseFloat(document.getElementById('f-rate').value) || 0),
    tilgungsrate_monatlich: isTilg ? (parseFloat(document.getElementById('f-tilgungsrate')?.value) || null) : null,
    zinsbindung_bis:        document.getElementById('f-zinsbindung').value || null,
    restlaufzeit:           parseInt(document.getElementById('f-restlaufzeit-display').dataset.monate) || null,
    sondertilgung_moeglich: document.getElementById('f-sonder').checked,
    sondertilgung_betrag:   parseFloat(document.getElementById('f-sonder-betrag')?.value) || null,
    hat_ust_auf_zinsen:     document.getElementById('f-ust').checked,
    notiz:                  document.getElementById('f-notiz').value.trim() || null,
  };
  if (!data.bezeichnung || !data.glaeubiger) return toast('Bitte Bezeichnung und Gläubiger ausfüllen.');
  try {
    if (state.editingId) {
      await api.darlehen.update(state.editingId, data);
      toast('Darlehen aktualisiert.');
    } else {
      await api.darlehen.create(data);
      toast('Darlehen gespeichert.');
    }
    closeModal();
    await refresh();
  } catch (e) { toast(e.message); }
}

window.deleteDarlehen = async function(id) {
  const name = state.darlehen.find(x => x.id === id)?.bezeichnung ?? '';
  if (!confirm(`Darlehen „${name}" wirklich löschen?`)) return;
  try {
    await api.darlehen.delete(id);
    toast('Darlehen gelöscht.');
    await refresh();
  } catch (e) { toast(e.message); }
};

// ── Depots View ─────────────────────────────────────────────────────────────

function renderDepots() {
  const sumDep = state.depots.reduce((s, d) => s + (Number(d.wert_aktuell) || 0), 0);
  const elSum = document.getElementById('dep-sum-depots');
  if (elSum) elSum.textContent = fmt.eur(sumDep);

  const tbody = document.getElementById('depots-tbody');
  if (!tbody) return;

  if (!state.depots.length) {
    tbody.innerHTML = `<tr><td colspan="5">
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
        </svg>
        <p>Noch keine Depots erfasst.</p>
        <button class="btn btn-primary btn-sm" onclick="openDepotForm()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
          Erstes Depot hinzufügen
        </button>
      </div>
    </td></tr>`;
    return;
  }

  tbody.innerHTML = state.depots.map(dep => `
    <tr>
      <td>
        <strong>${escapeHtml(dep.name)}</strong>
        ${dep.depotinhaber ? `<br><span class="text-muted" style="font-size:0.75rem">${escapeHtml(dep.depotinhaber)}</span>` : ''}
        ${dep.bitwarden_name ? `<br><a href="https://vault.bitwarden.com" target="_blank" rel="noopener" class="bw-link" title="In Bitwarden öffnen: ${escapeHtml(dep.bitwarden_name)}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="10" height="10"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0110 0v4"/></svg> ${escapeHtml(dep.bitwarden_name)}</a>` : ''}
      </td>
      <td class="mono text-muted" style="font-size:0.8rem">${dep.wertpapierdepot_nr ?? '—'}</td>
      <td class="mono text-muted" style="font-size:0.8rem">${dep.verrechnungskonto ?? '—'}</td>
      <td class="right mono">
        ${fmt.eur(dep.wert_aktuell)}
        ${aktualisiertHtml(dep.aktualisiert_am)}
      </td>
      <td class="right"><div class="action-cell">
        <button class="btn-icon" onclick="openDepotForm(${dep.id})" title="Bearbeiten">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        </button>
        <button class="btn-icon danger" onclick="deleteDepot(${dep.id})" title="Löschen">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
        </button>
      </div></td>
    </tr>
  `).join('');
}

window.openDepotForm = function(id = null) {
  state.editingId = id;
  const dep = id ? state.depots.find(x => x.id === id) : null;

  document.getElementById('modal-title').textContent = id ? 'Depot bearbeiten' : 'Depot hinzufügen';
  document.getElementById('modal-body').innerHTML = `
    <div class="form-section-head">Depot</div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Name / Broker <span class="required">*</span></label>
        <input id="f-name" class="form-input" value="${escapeHtml(dep?.name ?? '')}">
      </div>
      <div class="form-group">
        <label class="form-label">Depotinhaber</label>
        <input id="f-depotinhaber" class="form-input" value="${escapeHtml(dep?.depotinhaber ?? '')}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Depotnummer</label>
        <input id="f-depot-nr" class="form-input mono" value="${escapeHtml(dep?.wertpapierdepot_nr ?? '')}">
      </div>
      <div class="form-group">
        <label class="form-label">BIC</label>
        <input id="f-depot-bic" class="form-input mono" value="${escapeHtml(dep?.depot_bic ?? '')}">
      </div>
    </div>

    <div class="form-section-head">Verrechnungskonto</div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">IBAN</label>
        <input id="f-verrechnungskonto" class="form-input mono" value="${escapeHtml(dep?.verrechnungskonto ?? '')}">
      </div>
      <div class="form-group">
        <label class="form-label">BIC</label>
        <input id="f-verrechnungskonto-bic" class="form-input mono" value="${escapeHtml(dep?.verrechnungskonto_bic ?? '')}">
      </div>
    </div>

    <div class="form-section-head">Auszahlungskonto</div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Name des Kontoinhabers</label>
        <input id="f-auszahlungskonto-name" class="form-input" value="${escapeHtml(dep?.auszahlungskonto_name ?? '')}">
      </div>
      <div class="form-group">
        <label class="form-label">Bank</label>
        <input id="f-auszahlungskonto-bank" class="form-input" value="${escapeHtml(dep?.auszahlungskonto_bank ?? '')}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">IBAN</label>
        <input id="f-auszahlungskonto" class="form-input mono" value="${escapeHtml(dep?.auszahlungskonto ?? '')}">
      </div>
      <div class="form-group">
        <label class="form-label">BIC</label>
        <input id="f-auszahlungskonto-bic" class="form-input mono" value="${escapeHtml(dep?.auszahlungskonto_bic ?? '')}">
      </div>
    </div>

    <div class="form-section-head">Bewertung & Sonstiges</div>
    <div class="form-group">
      <label class="form-label">Aktueller Gesamtwert (€) <span class="required">*</span></label>
      <input id="f-wert" class="form-input" type="number" step="0.01" value="${dep?.wert_aktuell ?? 0}">
      <p class="form-hint">Summe aller Positionen zum heutigen Kurs</p>
    </div>
    <div class="form-group">
      <label class="form-label">Passwortsafe-Eintrag</label>
      <input id="f-bitwarden" class="form-input" value="${escapeHtml(dep?.bitwarden_name ?? '')}">
      <p class="form-hint">Klick in der Tabelle öffnet vault.bitwarden.com</p>
    </div>
    <div class="form-group">
      <label class="form-label">Notiz</label>
      <textarea id="f-notiz" class="form-input" rows="3">${escapeHtml(dep?.notiz ?? '')}</textarea>
    </div>
    <div class="form-section-head">Anhänge</div>
    ${anhangPlaceholderHtml('depot', id)}
  `;
  document.getElementById('modal-submit').onclick = submitDepotForm;
  openModal();
  if (id) loadAnhaenge('depot', id);
};

async function submitDepotForm() {
  const data = {
    name:                   document.getElementById('f-name').value.trim(),
    depotinhaber:           document.getElementById('f-depotinhaber').value.trim() || null,
    wertpapierdepot_nr:     document.getElementById('f-depot-nr').value.trim() || null,
    depot_bic:              document.getElementById('f-depot-bic').value.trim() || null,
    verrechnungskonto:      document.getElementById('f-verrechnungskonto').value.trim() || null,
    verrechnungskonto_bic:  document.getElementById('f-verrechnungskonto-bic').value.trim() || null,
    auszahlungskonto:       document.getElementById('f-auszahlungskonto').value.trim() || null,
    auszahlungskonto_name:  document.getElementById('f-auszahlungskonto-name').value.trim() || null,
    auszahlungskonto_bank:  document.getElementById('f-auszahlungskonto-bank').value.trim() || null,
    auszahlungskonto_bic:   document.getElementById('f-auszahlungskonto-bic').value.trim() || null,
    wert_aktuell:           parseFloat(document.getElementById('f-wert').value) || 0,
    bitwarden_name:         document.getElementById('f-bitwarden').value.trim() || null,
    notiz:                  document.getElementById('f-notiz').value.trim() || null,
  };
  if (!data.name) return toast('Bitte einen Namen eingeben.');
  try {
    if (state.editingId) {
      await api.depots.update(state.editingId, data);
      toast('Depot aktualisiert.');
    } else {
      await api.depots.create(data);
      toast('Depot gespeichert.');
    }
    closeModal();
    await refresh();
  } catch (e) { toast(e.message); }
}

window.deleteDepot = async function(id) {
  const name = state.depots.find(x => x.id === id)?.name ?? '';
  if (!confirm(`Depot „${name}" wirklich löschen?`)) return;
  try {
    await api.depots.delete(id);
    toast('Depot gelöscht.');
    await refresh();
  } catch (e) { toast(e.message); }
};

// ── Sachwerte View ──────────────────────────────────────────────────────────

const SACHWERT_KATEGORIEN = [
  { value: 'immobilie', label: 'Immobilie' },
  { value: 'fahrzeug',  label: 'Fahrzeug' },
  { value: 'kunst',     label: 'Kunst / Sammlung' },
  { value: 'schmuck',   label: 'Schmuck / Uhren' },
  { value: 'elektronik',label: 'Elektronik' },
  { value: 'sonstiges', label: 'Sonstiges' },
];

function renderSachwerte() {
  const sumSw = state.sachwerte.reduce((s, w) => s + (Number(w.aktueller_wert) || 0) * (Number(w.anteil_pct ?? 100) / 100), 0);
  const elSum = document.getElementById('sw-sum-sachwerte');
  if (elSum) elSum.textContent = fmt.eur(sumSw);

  const tbody = document.getElementById('sachwerte-tbody');
  if (!tbody) return;

  if (!state.sachwerte.length) {
    tbody.innerHTML = `<tr><td colspan="6">
      <div class="empty-state">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
          <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/>
          <polyline points="9 22 9 12 15 12 15 22"/>
        </svg>
        <p>Noch keine Sachwerte erfasst.</p>
        <button class="btn btn-primary btn-sm" onclick="openSachwertForm()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"/></svg>
          Ersten Sachwert hinzufügen
        </button>
      </div>
    </td></tr>`;
    return;
  }

  tbody.innerHTML = state.sachwerte.map(s => {
    const katLabel = SACHWERT_KATEGORIEN.find(k => k.value === s.kategorie)?.label ?? s.kategorie;
    const wertEntwicklung = s.anschaffungswert
      ? ((s.aktueller_wert - s.anschaffungswert) / s.anschaffungswert * 100).toFixed(1)
      : null;

    // TÜV-Warnung: Tage bis zum TÜV berechnen
    let tuevHtml = '';
    if (s.kategorie === 'fahrzeug' && s.naechster_tuev) {
      const today = new Date(); today.setHours(0,0,0,0);
      const tuev  = new Date(s.naechster_tuev); tuev.setHours(0,0,0,0);
      const tage  = Math.ceil((tuev - today) / 86400000);
      const warn  = tage <= 30;
      const farbe = tage < 0 ? '#F87171' : warn ? '#F87171' : 'var(--wash-grey)';
      const text  = tage < 0  ? `TÜV überfällig (${Math.abs(tage)} Tage)`
                  : tage === 0 ? 'TÜV heute!'
                  : warn       ? `TÜV in ${tage} Tagen`
                  :              `TÜV ${fmt.date(s.naechster_tuev)}`;
      tuevHtml = `<br><span class="mono" style="font-size:0.7rem;color:${farbe}">${text}</span>`;
    }

    return `
    <tr>
      <td><strong>${s.bezeichnung}</strong>${tuevHtml}</td>
      <td><span class="badge badge-${s.kategorie}">${katLabel}</span></td>
      <td class="text-muted" style="font-size:0.8rem">${s.beschreibung ?? '—'}</td>
      <td class="mono" style="font-size:0.8rem">
        ${s.anschaffungsjahr ?? '—'}
        ${s.anschaffungswert ? `<br><span class="text-muted">${fmt.eur(s.anschaffungswert)}</span>` : ''}
        ${wertEntwicklung !== null ? `<br><span class="${parseFloat(wertEntwicklung) >= 0 ? 'text-green' : 'text-red'}" style="font-size:0.7rem">${wertEntwicklung >= 0 ? '+' : ''}${wertEntwicklung} %</span>` : ''}
      </td>
      <td class="right mono">
        ${(s.anteil_pct != null && Number(s.anteil_pct) < 100)
          ? `<strong>${fmt.eur(s.aktueller_wert * Number(s.anteil_pct) / 100)}</strong>
             <br><span class="text-muted" style="font-size:0.7rem">Gesamt: ${fmt.eur(s.aktueller_wert)}</span>`
          : fmt.eur(s.aktueller_wert)}
      </td>
      <td class="right"><div class="action-cell">
        <button class="btn-icon" onclick="openSachwertForm(${s.id})" title="Bearbeiten">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        </button>
        <button class="btn-icon danger" onclick="deleteSachwert(${s.id})" title="Löschen">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
        </button>
      </div></td>
    </tr>
  `}).join('');
}

window.openSachwertForm = function(id = null) {
  state.editingId = id;
  const s = id ? state.sachwerte.find(x => x.id === id) : null;

  document.getElementById('modal-title').textContent = id ? 'Sachwert bearbeiten' : 'Sachwert hinzufügen';
  document.getElementById('modal-body').innerHTML = `
    <div class="form-group">
      <label class="form-label">Bezeichnung <span class="required">*</span></label>
      <input id="f-bez" class="form-input" value="${escapeHtml(s?.bezeichnung ?? '')}">
    </div>
    <div class="form-group">
      <label class="form-label">Kategorie <span class="required">*</span></label>
      <select id="f-kat" class="form-select"
        onchange="document.getElementById('f-tuev-row').style.display=this.value==='fahrzeug'?'block':'none'">
        ${SACHWERT_KATEGORIEN.map(k =>
          `<option value="${k.value}" ${s?.kategorie === k.value ? 'selected' : ''}>${k.label}</option>`
        ).join('')}
      </select>
    </div>
    <div class="form-group">
      <label class="form-label">Beschreibung</label>
      <input id="f-desc" class="form-input" value="${escapeHtml(s?.beschreibung ?? '')}">
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Aktueller Schätzwert (€) <span class="required">*</span></label>
        <input id="f-wert" class="form-input" type="number" step="0.01" value="${s?.aktueller_wert ?? 0}">
        <p class="form-hint">Gesamtwert des Objekts</p>
      </div>
      <div class="form-group">
        <label class="form-label">Mein Anteil (%)</label>
        <input id="f-anteil" class="form-input mono" type="number" step="0.01" min="0" max="100" value="${s?.anteil_pct ?? 100}">
        <p class="form-hint">z. B. 50 bei GbR-Hälfte</p>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Anschaffungswert (€)</label>
        <input id="f-anschaffwert" class="form-input" type="number" step="0.01" value="${s?.anschaffungswert ?? ''}">
      </div>
      <div class="form-group">
        <label class="form-label">Anschaffungsjahr</label>
        <input id="f-jahr" class="form-input" type="number" min="1900" max="2100" value="${s?.anschaffungsjahr ?? ''}">
      </div>
    </div>
    <div id="f-tuev-row" class="form-group" style="display:${s?.kategorie === 'fahrzeug' ? 'block' : 'none'}">
      <label class="form-label">Nächster TÜV</label>
      <input id="f-tuev" class="form-input" type="date" value="${fmt.dateISO(s?.naechster_tuev)}">
    </div>
    <div class="form-section-head">Anhänge</div>
    ${anhangPlaceholderHtml('sachwert', id)}
  `;
  document.getElementById('modal-submit').onclick = submitSachwertForm;
  openModal();
  if (id) loadAnhaenge('sachwert', id);
};

async function submitSachwertForm() {
  const anschaffwert = document.getElementById('f-anschaffwert').value;
  const jahr = document.getElementById('f-jahr').value;
  const kategorie = document.getElementById('f-kat').value;
  const data = {
    bezeichnung:       document.getElementById('f-bez').value.trim(),
    kategorie:         kategorie,
    beschreibung:      document.getElementById('f-desc').value.trim() || null,
    aktueller_wert:    parseFloat(document.getElementById('f-wert').value) || 0,
    anteil_pct:        parseFloat(document.getElementById('f-anteil').value) || 100,
    anschaffungswert:  anschaffwert ? parseFloat(anschaffwert) : null,
    anschaffungsjahr:  jahr ? parseInt(jahr) : null,
    naechster_tuev:    kategorie === 'fahrzeug'
      ? (document.getElementById('f-tuev').value || null)
      : null,
  };
  if (!data.bezeichnung) return toast('Bitte Bezeichnung ausfüllen.');
  try {
    if (state.editingId) {
      await api.sachvermoegen.update(state.editingId, data);
      toast('Sachwert aktualisiert.');
    } else {
      await api.sachvermoegen.create(data);
      toast('Sachwert gespeichert.');
    }
    closeModal();
    await refresh();
  } catch (e) { toast(e.message); }
}

window.deleteSachwert = async function(id) {
  const name = state.sachwerte.find(x => x.id === id)?.bezeichnung ?? '';
  if (!confirm(`Sachwert „${name}" wirklich löschen?`)) return;
  try {
    await api.sachvermoegen.delete(id);
    toast('Sachwert gelöscht.');
    await refresh();
  } catch (e) { toast(e.message); }
};

// ── Snapshot ────────────────────────────────────────────────────────────────

window.createSnapshot = async function() {
  try {
    await api.networth.snapshot();
    toast('Snapshot gespeichert — Verlauf aktualisiert.');
    await refresh();
  } catch (e) { toast(e.message); }
};

// ── Modal ───────────────────────────────────────────────────────────────────

function openModal() {
  // Reset auf den Standard-Zustand — ein reiner Anzeige-Modal (z. B.
  // Tilgungsplan) blendet den Submit-Button danach gezielt wieder aus.
  const submitBtn = document.getElementById('modal-submit');
  submitBtn.textContent = 'Speichern';
  submitBtn.style.display = '';
  document.getElementById('modal-overlay').classList.add('open');
}

window.closeModal = function() {
  document.getElementById('modal-overlay').classList.remove('open');
  document.querySelector('#modal-overlay .modal')?.classList.remove('modal--wide');
  state.editingId = null;
};

// ── Helpers ─────────────────────────────────────────────────────────────────

function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[c]);
}

async function refresh() {
  await loadAll();
  renderCurrentView();
  if (state.view !== 'dashboard') renderDashboard();
}

// ── Spending Plan ────────────────────────────────────────────────────────────

// IWT-Zielkorridore in % vom Nettoeinkommen
const IWT = {
  fixkosten:   { min: 0.50, max: 0.60, label: 'Ziel: 50–60 %', dot: 'dot-fix',  seg: 'sp-seg-fix'  },
  investments: { min: 0.10, max: 0.10, label: 'Ziel: 10 %',    dot: 'dot-inv',  seg: 'sp-seg-inv'  },
  sparziele:   { min: 0.05, max: 0.10, label: 'Ziel: 5–10 %',  dot: 'dot-spar', seg: 'sp-seg-spar' },
  gfs:         { min: 0.20, max: 0.35, label: 'Ziel: 20–35 %', dot: 'dot-gfs',  seg: 'sp-seg-gfs'  },
};

let spPlan = null;          // aktueller Plan (Objekt aus API)
let spSaveTimer = null;     // Debounce-Timer

function spGetPositionen(kat) {
  return (spPlan?.positionen ?? []).filter(p => p.kategorie === kat);
}

// Netto = Summe der Einnahme-Positionen. Solange keine erfasst sind,
// Fallback auf den manuell gespeicherten Wert (Rückwärtskompatibilität / Demo).
function spNetto() {
  const einnahmen = spGetPositionen('einnahmen');
  if (einnahmen.length) return einnahmen.reduce((s, p) => s + (Number(p.betrag) || 0), 0);
  return spPlan?.netto_monatlich ?? 0;
}

const SP_EMPF_LABEL = { ich: 'Ich', ehefrau: 'Ehefrau', beide: 'Beide' };

// Eine Einnahme-Zeile (modulweit, damit Voll-Render UND Append-in-place sie nutzen)
function einnahmeRowHtml(p) {
  return `
    <div class="sp-position sp-income-pos" data-pos-id="${p.id}">
      <input class="sp-pos-name" value="${escapeHtml(p.bezeichnung)}"
        placeholder="z. B. Gehalt"
        oninput="spQueueSaveName(${p.id}, this.value)"
        onblur="spSavePosName(${p.id}, this.value)"
        onkeydown="if(event.key==='Enter')this.blur()">
      <select class="sp-pos-empf" onchange="spSavePosEmpf(${p.id}, this.value)" title="Empfänger">
        ${['ich','ehefrau','beide'].map(e => `<option value="${e}"${(p.empfaenger??'ich')===e?' selected':''}>${SP_EMPF_LABEL[e]}</option>`).join('')}
      </select>
      <input class="sp-pos-amount" type="number" step="0.01" value="${p.betrag}"
        oninput="spRecalc(); spQueueSaveAmount(${p.id}, this.value)"
        onblur="spSavePosAmount(${p.id}, this.value)"
        onkeydown="if(event.key==='Enter')this.blur()">
      <span class="sp-pos-unit">€</span>
      <button class="sp-pos-delete" onclick="spDeletePos(${p.id})" title="Löschen">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
          <path d="M18 6L6 18M6 6l12 12"/>
        </svg>
      </button>
    </div>`;
}

function spKatSumme(kat) {
  return spGetPositionen(kat).reduce((s, p) => s + (p.betrag || 0), 0);
}

// Automatisch aus anderen Modulen abgeleitete Fixkosten (monatlich).
// Darlehen → Monatsrate · Versicherungen/Verträge → Jahresbeitrag / 12.
function spAutoPositionen() {
  const items = [];
  for (const d of (state.darlehen ?? [])) {
    const betrag = (Number(d.rate_monatlich) || 0) * (Number(d.anteil_pct ?? 100) / 100);
    if (betrag > 0) items.push({ quelle: 'darlehen', view: 'darlehen', bezeichnung: d.bezeichnung, betrag });
  }
  for (const v of (state.versicherungen ?? [])) {
    const betrag = vsJahresbeitrag(v, 'beitrag') / 12;
    if (betrag > 0) items.push({ quelle: 'versicherung', view: 'versicherungen', bezeichnung: v.bezeichnung, betrag });
  }
  for (const v of (state.vertraege ?? [])) {
    const betrag = vsJahresbeitrag(v, 'kosten') / 12;
    if (betrag > 0) items.push({ quelle: 'vertrag', view: 'vertraege', bezeichnung: v.bezeichnung, betrag });
  }
  return items;
}

function spAutoTotal() {
  return spAutoPositionen().reduce((s, p) => s + p.betrag, 0);
}

function spSonstiges() {
  const sub = spKatSumme('fixkosten') + spAutoTotal();
  return sub * (spPlan?.sonstiges_puffer_pct ?? 0.05);
}

function spFixTotal()  { return spKatSumme('fixkosten') + spAutoTotal() + spSonstiges(); }
function spInvTotal()  { return spKatSumme('investments'); }
function spSparTotal() { return spKatSumme('sparziele'); }
function spGFS()       {
  const n = spNetto();
  return Math.max(0, n - spFixTotal() - spInvTotal() - spSparTotal());
}

function spPct(val) {
  const n = spNetto() || 1;
  return n ? val / n : 0;
}

function spPctColor(pct, min, max) {
  if (pct >= min - 0.005 && pct <= max + 0.005) return 'var(--ink-black)';
  if (pct > max + 0.05 || pct < min - 0.05) return '#F87171';
  return '#D97706';
}

// Guilt-Free: green whenever the remaining budget is positive
function spGfsColor(gfs, pct) {
  return gfs > 0 ? '#4ADE80' : spPctColor(pct, 0.20, 0.35);
}

async function renderSpendinPlan() {
  const el = document.getElementById('sp-content');
  if (!el) return;

  if (!spPlan) {
    el.innerHTML = `
      <div class="sp-empty">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.2">
          <rect x="2" y="3" width="20" height="14" rx="2"/>
          <path d="M8 21h8M12 17v4"/>
          <path d="M7 8h10M7 12h6"/>
        </svg>
        <h3>Kein Spending Plan vorhanden</h3>
        <p>Erstelle deinen persönlichen Conscious Spending Plan nach der IWT-Methode — einmal eingerichtet, zeigt er dir auf einen Blick, ob deine Ausgaben im grünen Bereich liegen.</p>
        <button class="btn btn-primary" onclick="spCreateNew()">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M12 5v14M5 12h14"/></svg>
          Neuen Plan erstellen
        </button>
      </div>`;
    return;
  }

  const netto    = spNetto();
  const fixT     = spFixTotal();
  const invT     = spInvTotal();
  const sparT    = spSparTotal();
  const gfs      = spGFS();
  const sonstT   = spSonstiges();
  const pctFix   = spPct(fixT);
  const pctInv   = spPct(invT);
  const pctSpar  = spPct(sparT);
  const pctGFS   = spPct(gfs);

  const fmtPct = v => (v * 100).toFixed(1) + ' %';
  const allocLabel = (key, pct, total, conf) => `
    <div class="sp-alloc-label">
      <div class="al-name">${{fixkosten:'Fixkosten',investments:'Investments',sparziele:'Spar-Ziele',gfs:'Guilt-Free'}[key]}</div>
      <div id="sp-al-pct-${key}" class="al-pct" style="color:${spPctColor(pct, conf.min, conf.max)}">
        <span id="sp-al-pct-val-${key}">${fmtPct(pct)}</span>
        <span id="sp-al-status-${key}" class="al-status ${conf.dot}"></span>
      </div>
      <div id="sp-al-target-${key}" class="al-target">${conf.label} · ${fmt.eur(total)}</div>
    </div>`;

  const renderPositionen = (kat) => spGetPositionen(kat).map(p => `
    <div class="sp-position" data-pos-id="${p.id}">
      <input class="sp-pos-name" value="${escapeHtml(p.bezeichnung)}"
        onblur="spSavePosName(${p.id}, this.value)"
        onkeydown="if(event.key==='Enter')this.blur()">
      <input class="sp-pos-amount" type="number" step="0.01" value="${p.betrag}"
        onblur="spSavePosAmount(${p.id}, this.value)"
        oninput="spRecalc()"
        onkeydown="if(event.key==='Enter')this.blur()">
      <span class="sp-pos-unit">€</span>
      <button class="sp-pos-delete" onclick="spDeletePos(${p.id})" title="Löschen">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14">
          <path d="M18 6L6 18M6 6l12 12"/>
        </svg>
      </button>
    </div>`).join('');

  const renderEinnahmen = () => spGetPositionen('einnahmen').map(einnahmeRowHtml).join('');

  const QUELLE_LABEL = { darlehen: 'Darlehen', versicherung: 'Versicherung', vertrag: 'Vertrag' };
  const hatAuto = spAutoPositionen().length > 0;

  const renderAutoPositionen = () => {
    const auto = spAutoPositionen();
    if (!auto.length) return '';
    return `
      <div class="sp-group sp-group-auto">
        <div class="sp-group-head" title="Aktualisiert sich automatisch, sobald sich die Werte dort ändern.">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12"><path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0115-6.7L21 8"/><path d="M3 22v-6h6"/><path d="M21 12a9 9 0 01-15 6.7L3 16"/></svg>
          Aus Darlehen, Versicherungen &amp; Verträgen
        </div>
        ${auto.map(p => `
        <div class="sp-position sp-position-auto" onclick="navigate('${p.view}')" title="Aus ${QUELLE_LABEL[p.quelle]} — zum Bearbeiten klicken">
          <span class="sp-pos-name-auto">
            ${escapeHtml(p.bezeichnung)}
            <span class="sp-pos-quelle">${QUELLE_LABEL[p.quelle]}</span>
          </span>
          <span class="sp-pos-amount-auto mono">${fmt.eur(p.betrag)}</span>
        </div>`).join('')}
      </div>`;
  };

  // Manuelle Fixkosten — nur mit Überschrift versehen, wenn auch Auto-Positionen existieren
  const renderManuelleFixkosten = () => {
    const rows = renderPositionen('fixkosten');
    if (!hatAuto) return rows;
    return `
      <div class="sp-group sp-group-manual">
        <div class="sp-group-head">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="12" height="12"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4 12.5-12.5z"/></svg>
          Manuell eingetragen
        </div>
        ${rows}
      </div>`;
  };

  el.innerHTML = `
    <div class="page-header">
      <div style="flex:1">
        <input class="sp-plan-name" value="${escapeHtml(spPlan.name)}"
          onblur="spSavePlanField('name', this.value)"
          onkeydown="if(event.key==='Enter')this.blur()">
        <p style="font-size:var(--text-sm);color:var(--wash-grey);margin-top:0.25rem;display:flex;align-items:center;gap:0.35rem">
          <span>Stand:</span>
          <input type="date" class="sp-stand-input mono" value="${fmt.dateISO(spPlan.stand)}"
            onchange="spSavePlanField('stand', this.value || null)"
            title="Datum anpassen — z. B. auf den aktuellen Monat">
        </p>
      </div>
    </div>

    <!-- Allokations-Balken -->
    <div class="sp-alloc-bar">
      <div class="sp-alloc-segments" id="sp-alloc-segs">
        <div class="sp-seg sp-seg-fix"  style="width:${(pctFix*100).toFixed(1)}%"></div>
        <div class="sp-seg sp-seg-inv"  style="width:${(pctInv*100).toFixed(1)}%"></div>
        <div class="sp-seg sp-seg-spar" style="width:${(pctSpar*100).toFixed(1)}%"></div>
        <div class="sp-seg sp-seg-gfs"  style="width:${(pctGFS*100).toFixed(1)}%"></div>
      </div>
      <div class="sp-alloc-labels" id="sp-alloc-labels">
        ${allocLabel('fixkosten',   pctFix,  fixT,  IWT.fixkosten)}
        ${allocLabel('investments', pctInv,  invT,  IWT.investments)}
        ${allocLabel('sparziele',   pctSpar, sparT, IWT.sparziele)}
        ${allocLabel('gfs',         pctGFS,  gfs,   IWT.gfs)}
      </div>
    </div>

    <!-- Kategorien-Karten -->
    <div class="sp-grid">

      <!-- Fixkosten -->
      <div class="sp-card">
        <div class="sp-card-header">
          <div class="sp-card-dot dot-fix"></div>
          <div class="sp-card-title">Fixe Kosten</div>
          <div class="sp-card-target">${IWT.fixkosten.label}</div>
          <div class="sp-card-pct" id="sp-fix-pct"
            style="color:${spPctColor(pctFix,0.50,0.60)}">${fmtPct(pctFix)}</div>
        </div>
        <div class="sp-position-list" id="sp-fix-list">
          ${renderAutoPositionen()}
          ${renderManuelleFixkosten()}
        </div>
        <button class="sp-add-btn" onclick="spAddPos('fixkosten')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M12 5v14M5 12h14"/></svg>
          Position hinzufügen
        </button>
        <div class="sp-sonstiges-row">
          <svg class="sp-sonstiges-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" width="16" height="16"><path d="M12 2l8 4v6c0 5-3.5 8.5-8 10-4.5-1.5-8-5-8-10V6z"/></svg>
          <span class="sp-sonstiges-label">Sonstiges-Puffer <input id="sp-puffer-input"
            class="sp-sonstiges-input"
            type="number" step="1" min="0" max="30"
            value="${Math.round((spPlan.sonstiges_puffer_pct ?? 0.05) * 100)}"
            onblur="spSavePlanField('sonstiges_puffer_pct', this.value/100)"
            oninput="spRecalc()"
            onkeydown="if(event.key==='Enter')this.blur()"> % auf Fixkosten</span>
          <span id="sp-sonstiges-val" class="sp-sonstiges-val mono">${fmt.eur(sonstT)}</span>
        </div>
        <div class="sp-total-row">
          <span class="sp-total-label">Gesamt Fixkosten</span>
          <span class="sp-total-value" id="sp-fix-total">${fmt.eur(fixT)}</span>
        </div>
      </div>

      <!-- Rechte Spalte: Einnahmen, Investments, Spar-Ziele, Guilt-Free gestapelt -->
      <div class="sp-col-right">
      <!-- Einnahmen-Karte -->
      <div class="sp-card sp-card-income">
        <div class="sp-card-header">
          <div class="sp-card-dot dot-income"></div>
          <div class="sp-card-title">Einnahmen</div>
          <div class="sp-card-target">Woraus sich das Netto-Einkommen zusammensetzt</div>
          <div class="sp-card-pct mono" id="sp-income-total-head">${fmt.eur(spNetto())}</div>
        </div>
        <div class="sp-position-list" id="sp-einnahmen-list">
          ${renderEinnahmen() || '<p class="sp-income-empty">Noch keine Einnahmen erfasst — füge deine Einkommensquellen hinzu.</p>'}
        </div>
        <button class="sp-add-btn" onclick="spAddPos('einnahmen')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M12 5v14M5 12h14"/></svg>
          Einnahme hinzufügen
        </button>
        <div class="sp-total-row">
          <span class="sp-total-label">Summe Einnahmen (Netto)</span>
          <span class="sp-total-value" id="sp-income-total">${fmt.eur(spNetto())}</span>
        </div>
      </div>

      <!-- Investments -->
      <div class="sp-card">
        <div class="sp-card-header">
          <div class="sp-card-dot dot-inv"></div>
          <div class="sp-card-title">Investments</div>
          <div class="sp-card-target">${IWT.investments.label}</div>
          <div class="sp-card-pct" id="sp-inv-pct"
            style="color:${spPctColor(pctInv,0.10,0.10)}">${fmtPct(pctInv)}</div>
        </div>
        <div class="sp-position-list" id="sp-inv-list">
          ${renderPositionen('investments')}
        </div>
        <button class="sp-add-btn" onclick="spAddPos('investments')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M12 5v14M5 12h14"/></svg>
          Position hinzufügen
        </button>
        <div class="sp-total-row">
          <span class="sp-total-label">Gesamt Investments</span>
          <span class="sp-total-value" id="sp-inv-total">${fmt.eur(invT)}</span>
        </div>
      </div>

      <!-- Spar-Ziele -->
      <div class="sp-card">
        <div class="sp-card-header">
          <div class="sp-card-dot dot-spar"></div>
          <div class="sp-card-title">Spar-Ziele</div>
          <div class="sp-card-target">${IWT.sparziele.label}</div>
          <div class="sp-card-pct" id="sp-spar-pct"
            style="color:${spPctColor(pctSpar,0.05,0.10)}">${fmtPct(pctSpar)}</div>
        </div>
        <div class="sp-position-list" id="sp-spar-list">
          ${renderPositionen('sparziele')}
        </div>
        <button class="sp-add-btn" onclick="spAddPos('sparziele')">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M12 5v14M5 12h14"/></svg>
          Ziel hinzufügen
        </button>
        <div class="sp-total-row">
          <span class="sp-total-label">Gesamt Spar-Ziele</span>
          <span class="sp-total-value" id="sp-spar-total">${fmt.eur(sparT)}</span>
        </div>
      </div>

      <!-- Guilt-Free Spending -->
      <div class="sp-card">
        <div class="sp-card-header">
          <div class="sp-card-dot dot-gfs"></div>
          <div class="sp-card-title">Guilt-Free Spending</div>
          <div class="sp-card-target">${IWT.gfs.label}</div>
          <div class="sp-card-pct" id="sp-gfs-pct"
            style="color:${spGfsColor(gfs,pctGFS)}">${fmtPct(pctGFS)}</div>
        </div>
        <div class="sp-gfs-card">
          <div class="sp-alloc-label" style="text-align:center">
            <div class="al-name">Verbleibendes Budget</div>
          </div>
          <div class="sp-gfs-amount" id="sp-gfs-amount"
            style="color:${spGfsColor(gfs,pctGFS)}">${fmt.eur(gfs)}</div>
          <div class="sp-gfs-hint">
            Ausgeben ohne schlechtes Gewissen — Essen gehen, Ausflüge, Hobbies.
          </div>
        </div>
      </div>
      </div><!-- /sp-col-right -->

    </div>

    <!-- Jahres-Übersicht -->
    <div class="sp-summary-footer">
      <div>
        <strong class="mono sum-fix">${fmt.eur(fixT * 12)} / Jahr</strong>
        Fixkosten
      </div>
      <div>
        <strong class="mono sum-inv">${fmt.eur(invT * 12)} / Jahr</strong>
        Investments
      </div>
      <div>
        <strong class="mono sum-spar">${fmt.eur(sparT * 12)} / Jahr</strong>
        Spar-Ziele
      </div>
      <div>
        <strong class="mono sum-gfs">${fmt.eur(gfs * 12)} / Jahr</strong>
        Guilt-Free
      </div>
      <div style="margin-left:auto">
        <strong class="mono sum-income">${fmt.eur(netto * 12)} / Jahr</strong>
        Nettoeinkommen
      </div>
    </div>
  `;
}

// Echtzeit-Neuberechnung der Zahlen ohne vollständiges Re-Render
function spRecalc() {
  if (!spPlan) return;

  // Beträge aus amount-Inputs in spPlan.positionen spiegeln (auch Einnahmen)
  document.querySelectorAll('.sp-position[data-pos-id]').forEach(row => {
    const posId = parseInt(row.dataset.posId);
    const amtInput = row.querySelector('.sp-pos-amount');
    if (!amtInput) return;
    const pos = spPlan.positionen.find(p => p.id === posId);
    if (pos) pos.betrag = parseFloat(amtInput.value) || 0;
  });

  const puffInput = document.getElementById('sp-puffer-input');
  if (puffInput) spPlan.sonstiges_puffer_pct = parseFloat(puffInput.value) / 100 || 0.05;

  // Netto live DIREKT aus den sichtbaren Einnahme-Feldern summieren —
  // garantiert, dass die angezeigte Summe immer mit den Zeilen übereinstimmt.
  let nettoLive = 0, hatEinnahmen = false;
  document.querySelectorAll('#sp-einnahmen-list .sp-income-pos').forEach(row => {
    hatEinnahmen = true;
    nettoLive += parseFloat(row.querySelector('.sp-pos-amount')?.value) || 0;
  });
  if (!hatEinnahmen) nettoLive = Number(spPlan.netto_monatlich) || 0;

  const setN = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  setN('sp-netto-display',     fmt.eur(nettoLive));
  setN('sp-income-total',      fmt.eur(nettoLive));
  setN('sp-income-total-head', fmt.eur(nettoLive));

  const n = nettoLive || 1;
  const fixT  = spFixTotal();
  const invT  = spInvTotal();
  const sparT = spSparTotal();
  const gfs   = spGFS();
  const sonstT = spSonstiges();
  const pctFix  = fixT / n;
  const pctInv  = invT / n;
  const pctSpar = sparT / n;
  const pctGFS  = gfs / n;
  const fmtPct  = v => (v * 100).toFixed(1) + ' %';
  const pc = (el, v, mn, mx) => {
    if (!el) return;
    el.textContent = fmtPct(v);
    el.style.color = spPctColor(v, mn, mx);
  };

  pc(document.getElementById('sp-fix-pct'),  pctFix,  0.50, 0.60);
  pc(document.getElementById('sp-inv-pct'),  pctInv,  0.10, 0.10);
  pc(document.getElementById('sp-spar-pct'), pctSpar, 0.05, 0.10);
  pc(document.getElementById('sp-gfs-pct'),  pctGFS,  0.20, 0.35);
  const gfsPctEl = document.getElementById('sp-gfs-pct');
  if (gfsPctEl) gfsPctEl.style.color = spGfsColor(gfs, pctGFS);

  const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
  set('sp-fix-total',     fmt.eur(fixT));
  set('sp-inv-total',     fmt.eur(invT));
  set('sp-spar-total',    fmt.eur(sparT));
  set('sp-gfs-amount',    fmt.eur(gfs));
  set('sp-sonstiges-val', fmt.eur(sonstT));

  const gfsEl = document.getElementById('sp-gfs-amount');
  if (gfsEl) gfsEl.style.color = spGfsColor(gfs, pctGFS);

  // Alloc-Segmente
  const segs = document.getElementById('sp-alloc-segs');
  if (segs) {
    const children = segs.children;
    if (children[0]) children[0].style.width = (pctFix * 100).toFixed(1) + '%';
    if (children[1]) children[1].style.width = (pctInv * 100).toFixed(1) + '%';
    if (children[2]) children[2].style.width = (pctSpar * 100).toFixed(1) + '%';
    if (children[3]) children[3].style.width = (pctGFS * 100).toFixed(1) + '%';
  }

  // Alloc-Bar-Labels
  const updateAlLabel = (key, pct, total, mn, mx) => {
    const pctEl = document.getElementById(`sp-al-pct-${key}`);
    const valEl = document.getElementById(`sp-al-pct-val-${key}`);
    const targetEl = document.getElementById(`sp-al-target-${key}`);
    if (pctEl) pctEl.style.color = spPctColor(pct, mn, mx);
    if (valEl) valEl.textContent = fmtPct(pct);
    if (targetEl) targetEl.textContent = IWT[key].label + ' · ' + fmt.eur(total);
    // Der Status-Dot bleibt unverändert die Kategorie-Farbe (dot-fix/-inv/-spar/-gfs,
    // gesetzt beim Erstrender) — sie soll dieselbe Legende sein wie der Balken direkt
    // darüber, nicht den Ziel-Status doppeln (den zeigt schon die Prozent-Textfarbe).
  };
  updateAlLabel('fixkosten',   pctFix,  fixT,  0.50, 0.60);
  updateAlLabel('investments', pctInv,  invT,  0.10, 0.10);
  updateAlLabel('sparziele',   pctSpar, sparT, 0.05, 0.10);
  updateAlLabel('gfs',         pctGFS,  gfs,   0.20, 0.35);
}

async function spSavePlanField(field, value) {
  if (!spPlan) return;
  try {
    const updated = await api.spending.update(spPlan.id, { [field]: value });
    spPlan[field] = updated[field];
    spRecalc();
  } catch (e) { toast(e.message); }
}

async function spSavePosName(posId, value) {
  if (!spPlan) return;
  clearTimeout(spSaveTimers['n' + posId]);
  if (!value.trim()) return;
  try {
    await api.spending.updatePosition(spPlan.id, posId, { bezeichnung: value.trim() });
    const pos = spPlan.positionen.find(p => p.id === posId);
    if (pos) pos.bezeichnung = value.trim();
  } catch (e) { toast(e.message); }
}

async function spSavePosAmount(posId, value) {
  if (!spPlan) return;
  clearTimeout(spSaveTimers['a' + posId]);
  const betrag = parseFloat(value) || 0;
  try {
    await api.spending.updatePosition(spPlan.id, posId, { betrag });
    const pos = spPlan.positionen.find(p => p.id === posId);
    if (pos) pos.betrag = betrag;
    if (pos?.kategorie === 'einnahmen') await spSyncNetto();
  } catch (e) { toast(e.message); }
}

// Debounced Persistierung beim Tippen — schützt vor Datenverlust, falls
// kein sauberes blur erfolgt (z. B. schnelles Klicken auf „Hinzufügen").
const spSaveTimers = {};
function spQueueSaveAmount(posId, value) {
  clearTimeout(spSaveTimers['a' + posId]);
  spSaveTimers['a' + posId] = setTimeout(() => spSavePosAmount(posId, value), 600);
}
function spQueueSaveName(posId, value) {
  clearTimeout(spSaveTimers['n' + posId]);
  spSaveTimers['n' + posId] = setTimeout(() => spSavePosName(posId, value), 600);
}

async function spSavePosEmpf(posId, value) {
  if (!spPlan) return;
  try {
    await api.spending.updatePosition(spPlan.id, posId, { empfaenger: value });
    const pos = spPlan.positionen.find(p => p.id === posId);
    if (pos) pos.empfaenger = value;
  } catch (e) { toast(e.message); }
}

// Hält spPlan.netto_monatlich = Summe der Einnahmen (persistiert, falls erfasst)
async function spSyncNetto() {
  if (!spPlan) return;
  const einnahmen = spGetPositionen('einnahmen');
  if (!einnahmen.length) return;
  const netto = einnahmen.reduce((s, p) => s + (Number(p.betrag) || 0), 0);
  if (Number(spPlan.netto_monatlich) === netto) return;
  spPlan.netto_monatlich = netto;
  try { await api.spending.update(spPlan.id, { netto_monatlich: netto }); } catch {}
}

const SP_LIST_ID = { einnahmen: 'sp-einnahmen-list', fixkosten: 'sp-fix-list', investments: 'sp-inv-list', sparziele: 'sp-spar-list' };

window.spAddPos = async function(kat) {
  if (!spPlan) return;
  const maxOrder = Math.max(0, ...spGetPositionen(kat).map(p => p.sort_order));
  const bezeichnung = kat === 'einnahmen' ? '' : 'Neue Position';
  try {
    const pos = await api.spending.addPosition(spPlan.id, {
      kategorie: kat, bezeichnung, betrag: 0, sort_order: maxOrder + 1,
    });
    spPlan.positionen.push(pos);

    if (kat === 'einnahmen') {
      // Zeile in-place anhängen — zerstört keine laufenden Eingaben in anderen Zeilen
      const list = document.getElementById('sp-einnahmen-list');
      if (list) {
        const empty = list.querySelector('.sp-income-empty');
        if (empty) empty.remove();
        list.insertAdjacentHTML('beforeend', einnahmeRowHtml(pos));
        const newRow = list.lastElementChild;
        newRow?.querySelector('.sp-pos-name')?.focus();
        spRecalc();
        return;
      }
    }

    await renderSpendinPlan();
    // Fokus auf neue Zeile
    const rows = document.querySelectorAll(`#${SP_LIST_ID[kat] ?? 'sp-fix-list'} .sp-pos-name`);
    if (rows.length) rows[rows.length - 1].focus();
  } catch (e) { toast(e.message); }
};

window.spDeletePos = async function(posId) {
  if (!spPlan) return;
  const wasEinnahme = spPlan.positionen.find(p => p.id === posId)?.kategorie === 'einnahmen';
  try {
    await api.spending.deletePosition(spPlan.id, posId);
    spPlan.positionen = spPlan.positionen.filter(p => p.id !== posId);
    if (wasEinnahme) {
      // Zeile in-place entfernen, Totals neu rechnen — kein Voll-Neurender
      const row = document.querySelector(`#sp-einnahmen-list .sp-income-pos[data-pos-id="${posId}"]`);
      row?.remove();
      await spSyncNetto();
      spRecalc();
      return;
    }
    await renderSpendinPlan();
  } catch (e) { toast(e.message); }
};

window.spCreateNew = async function() {
  document.getElementById('modal-title').textContent = 'Neuer Spending Plan';
  const today = new Date().toISOString().substring(0, 10);
  document.getElementById('modal-body').innerHTML = `
    <div class="form-group">
      <label class="form-label">Plan-Name</label>
      <input id="f-spname" class="form-input" value="Conscious Spending Plan ${new Date().getFullYear()}">
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Brutto / Monat (€) <span class="required">*</span></label>
        <input id="f-brutto" class="form-input" type="number" step="50">
      </div>
      <div class="form-group">
        <label class="form-label">Netto / Monat (€) <span class="required">*</span></label>
        <input id="f-netto" class="form-input" type="number" step="50">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Stand (Datum)</label>
        <input id="f-stand" class="form-input" type="date" value="${today}">
      </div>
      <div class="form-group">
        <label class="form-label">Sonstiges-Puffer (%)</label>
        <input id="f-puffer" class="form-input" type="number" step="1" value="5" min="0" max="30">
        <p class="form-hint">Automatischer Buffer auf Fixkosten</p>
      </div>
    </div>
  `;
  document.getElementById('modal-submit').onclick = async () => {
    const data = {
      name: document.getElementById('f-spname').value.trim() || 'Spending Plan',
      brutto_monatlich: parseFloat(document.getElementById('f-brutto').value) || 0,
      netto_monatlich:  parseFloat(document.getElementById('f-netto').value) || 0,
      stand: document.getElementById('f-stand').value || today,
      sonstiges_puffer_pct: (parseFloat(document.getElementById('f-puffer').value) || 5) / 100,
    };
    if (!data.netto_monatlich) return toast('Bitte Netto-Einkommen eingeben.');
    try {
      spPlan = await api.spending.create(data);
      closeModal();
      await renderSpendinPlan();
      toast('Spending Plan erstellt.');
    } catch (e) { toast(e.message); }
  };
  openModal();
};

async function renderSpending() {
  if (state.demoMode) {
    spPlan = DEMO.spending;
    await renderSpendinPlan();
    return;
  }
  try {
    spPlan = await api.spending.aktiv();
  } catch {
    spPlan = null;
  }
  await renderSpendinPlan();
}

// ── Versicherungen & Verträge ─────────────────────────────────────────────────

const VS_ART_LABEL = {
  haftpflicht: 'Haftpflicht', kfz: 'KFZ', kranken: 'Kranken', leben: 'Leben',
  haus: 'Haus', unfall: 'Unfall', rechtsschutz: 'Rechtsschutz', sonstiges: 'Sonstiges',
};
const VT_ART_LABEL = {
  strom: 'Strom', gas: 'Wärme/Wasser', internet: 'Internet', handy: 'Handy',
  streaming: 'Streaming', gym: 'Fitness', sonstiges: 'Sonstiges',
};
const ZAHLWEISE_FAKTOR = { monatlich: 12, quartalsweise: 4, 'halbjährlich': 2, jährlich: 1 };

function vsJahresbeitrag(item, feld = 'beitrag') {
  return (item[feld] || 0) * (ZAHLWEISE_FAKTOR[item.zahlweise] ?? 12);
}

function vsDaysTillKuendigung(item) {
  if (!item.laufzeit_bis || !item.kuendigungsfrist_tage) return null;
  const laufzeit = new Date(item.laufzeit_bis);
  const deadline = new Date(laufzeit);
  deadline.setDate(deadline.getDate() - item.kuendigungsfrist_tage);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.floor((deadline - today) / 86400000);
}

function vsLaufzeitCell(item) {
  if (!item.laufzeit_bis) return '<span class="vs-laufzeit-cell unbefristet">unbefristet</span>';
  const d = new Date(item.laufzeit_bis);
  const daysToDeadline = vsDaysTillKuendigung(item);
  const fmt_date = d.toLocaleDateString('de-DE', { year: 'numeric', month: '2-digit', day: '2-digit' });
  if (daysToDeadline !== null && daysToDeadline <= 30) {
    return `<span class="vs-laufzeit-cell urgent">${fmt_date}</span>`;
  }
  if (daysToDeadline !== null && daysToDeadline <= 90) {
    return `<span class="vs-laufzeit-cell soon">${fmt_date}</span>`;
  }
  return `<span class="vs-laufzeit-cell">${fmt_date}</span>`;
}

function vsFristCell(item) {
  if (!item.kuendigungsfrist_tage) return '<span style="color:var(--wash-grey)">—</span>';
  const days = vsDaysTillKuendigung(item);
  const txt = `${item.kuendigungsfrist_tage} Tage`;
  if (days !== null && days <= 30) return `<span class="vs-frist-cell urgent">${txt} ⚠ noch ${days}d</span>`;
  if (days !== null && days <= 90) return `<span class="vs-frist-cell soon">${txt} · noch ${days}d</span>`;
  return `<span class="vs-frist-cell">${txt}</span>`;
}

function renderFristenBanner(items, bannerId) {
  const urgent = [];
  for (const item of items) {
    const days = vsDaysTillKuendigung(item);
    if (days !== null && days <= 90) urgent.push({ ...item, _days: days });
  }
  urgent.sort((a, b) => a._days - b._days);
  const banner = document.getElementById(bannerId);
  if (!banner) return;
  if (!urgent.length) { banner.innerHTML = ''; return; }
  banner.innerHTML = `<div class="vs-fristen-banner">${urgent.map(item => {
    const cls = item._days <= 30 ? 'urgent' : 'warn';
    const name = item.bezeichnung || item.art;
    const deadline = new Date(new Date(item.laufzeit_bis).setDate(
      new Date(item.laufzeit_bis).getDate() - item.kuendigungsfrist_tage
    )).toLocaleDateString('de-DE');
    return `<div class="vs-frist-item ${cls}">
      <div class="vs-frist-stamp">${item._days}d</div>
      <div class="vs-frist-text">
        <strong>${escapeHtml(name)}</strong> (${escapeHtml(item.anbieter ?? '')}) —
        Kündigung bis <strong>${deadline}</strong> möglich
        ${item._days <= 0 ? ' — <em>Frist abgelaufen!</em>' : ''}
      </div>
      <span class="vs-frist-days">${item._days <= 0 ? 'abgelaufen' : `${item._days} Tage`}</span>
    </div>`;
  }).join('')}</div>`;
}

function renderVersicherungen() {
  const vs = state.versicherungen ?? [];
  renderFristenBanner(vs, 'vs-fristen-banner');
  const sumVs = vs.reduce((s, v) => s + vsJahresbeitrag(v, 'beitrag'), 0);
  const elSum = document.getElementById('vs-sum-versicherungen');
  if (elSum) elSum.textContent = fmt.eur(sumVs);

  const vstb = document.getElementById('versicherungen-tbody');
  if (!vstb) return;
  if (!vs.length) {
    vstb.innerHTML = `<tr><td colspan="7" class="empty-row">Noch keine Versicherungen erfasst</td></tr>`;
    return;
  }
  vstb.innerHTML = vs.map(v => {
    const artKey = v.art?.toLowerCase().replace(/\s+/g,'') || 'sonstiges';
    const artLabel = VS_ART_LABEL[artKey] ?? v.art;
    const jahres = vsJahresbeitrag(v, 'beitrag');
    return `<tr>
      <td><span class="vs-art-badge vs-badge-${artKey}">${escapeHtml(artLabel)}</span></td>
      <td>
        <strong>${escapeHtml(v.bezeichnung)}</strong>
        <br><span style="font-size:var(--text-xs);color:var(--wash-grey)">${escapeHtml(v.anbieter)}</span>
      </td>
      <td class="mono" style="font-size:var(--text-xs)">${v.vertragsnummer ? escapeHtml(v.vertragsnummer) : '—'}</td>
      <td class="mono">
        ${fmt.eur(jahres)}
        <br><span style="font-size:var(--text-xs);color:var(--wash-grey)">${fmt.eur(v.beitrag)} / ${v.zahlweise}</span>
      </td>
      <td>${vsLaufzeitCell(v)}</td>
      <td>${vsFristCell(v)}</td>
      <td class="right">
        <div class="action-cell">
          <button class="btn-icon" onclick="openVersicherungForm(${v.id})" title="Bearbeiten">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="btn-icon danger" onclick="deleteVersicherung(${v.id})" title="Löschen">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
          </button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

function renderVertraege() {
  const vt = state.vertraege ?? [];
  renderFristenBanner(vt, 'vt-fristen-banner');
  const sumVt = vt.reduce((s, v) => s + vsJahresbeitrag(v, 'kosten'), 0);
  const elSum = document.getElementById('vt-sum-vertraege');
  if (elSum) elSum.textContent = fmt.eur(sumVt);

  const vttb = document.getElementById('vertraege-tbody');
  if (!vttb) return;
  if (!vt.length) {
    vttb.innerHTML = `<tr><td colspan="7" class="empty-row">Noch keine Verträge erfasst</td></tr>`;
    return;
  }
  vttb.innerHTML = vt.map(v => {
    const artKey = v.art?.toLowerCase().replace(/\s+/g,'') || 'sonstiges';
    const artLabel = VT_ART_LABEL[artKey] ?? v.art;
    const jahres = vsJahresbeitrag(v, 'kosten');
    return `<tr>
      <td><span class="vs-art-badge vs-badge-${artKey}">${escapeHtml(artLabel)}</span></td>
      <td>
        <strong>${escapeHtml(v.bezeichnung)}</strong>
        <br><span style="font-size:var(--text-xs);color:var(--wash-grey)">${escapeHtml(v.anbieter)}</span>
      </td>
      <td class="mono" style="font-size:var(--text-xs)">${v.vertragsnummer ? escapeHtml(v.vertragsnummer) : '—'}</td>
      <td class="mono">
        ${fmt.eur(jahres)}
        <br><span style="font-size:var(--text-xs);color:var(--wash-grey)">${fmt.eur(v.kosten)} / ${v.zahlweise}</span>
      </td>
      <td>${vsLaufzeitCell(v)}</td>
      <td>${vsFristCell(v)}</td>
      <td class="right">
        <div class="action-cell">
          <button class="btn-icon" onclick="openVertragForm(${v.id})" title="Bearbeiten">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="btn-icon danger" onclick="deleteVertrag(${v.id})" title="Löschen">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
          </button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

// ── Steuern (Steuerbescheide) ─────────────────────────────────────────────────

// Gesamtbelastung = was tatsächlich an Fiskus und Gemeinde fließt. Die
// festgesetzte ESt ist bereits um die § 35-Anrechnung gemindert, deshalb darf
// die Gewerbesteuer hier voll dazu — das ist kein Doppelansatz.
function sbGesamtbelastung(b) {
  return (b.einkommensteuer ?? 0) + (b.soli ?? 0) + (b.kirchensteuer ?? 0) + (b.gewerbesteuer ?? 0);
}

// Belastungsquote auf den Gesamtbetrag der Einkünfte — also auf das, was
// tatsächlich verdient wurde. Das zvE taugt als Nenner nicht: es ist um
// Kinderfreibeträge gemindert und treibt die Quote dadurch künstlich hoch
// (im Bescheid 2023: 32,4 % statt 23,8 %). Fehlt der Gesamtbetrag der
// Einkünfte, fällt die Anzeige auf das zvE zurück und weist das aus.
function sbBezugsgroesse(b) {
  const gde = b.gesamtbetrag_einkuenfte ?? 0;
  if (gde > 0) return { wert: gde, basis: 'GdE' };
  return { wert: b.zu_versteuerndes_einkommen ?? 0, basis: 'zvE' };
}

function sbEffektiverSatz(b) {
  const { wert } = sbBezugsgroesse(b);
  return wert > 0 ? (sbGesamtbelastung(b) / wert) * 100 : 0;
}

// Durchschnittssteuersatz der reinen Einkommensteuer auf das zvE — die
// klassische Kennzahl aus dem Bescheid, ergänzend zur Gesamtquote oben.
function sbDurchschnittssatzEst(b) {
  const zve = b.zu_versteuerndes_einkommen ?? 0;
  return zve > 0 ? ((b.einkommensteuer ?? 0) / zve) * 100 : 0;
}

// Was unterm Strich zu zahlen war, inkl. Nachzahlungszinsen (§ 233a AO).
function sbZahlbetrag(b) {
  return (b.nachzahlung_erstattung ?? 0) + (b.nachzahlungszinsen ?? 0);
}

function renderSteuerbelastungChart() {
  const bescheide = [...(state.steuerbescheide ?? [])].sort((a, b) => a.jahr - b.jahr);

  if (!chartEmptyState('chart-steuerbelastung', bescheide.length === 0, 'Noch keine Steuerbescheide erfasst.')) {
    if (state.charts.steuerbelastung) { state.charts.steuerbelastung.destroy(); state.charts.steuerbelastung = null; }
    return;
  }
  const ctx = document.getElementById('chart-steuerbelastung').getContext('2d');
  const theme = chartTheme();

  const gesamt = bescheide.map(sbGesamtbelastung);
  const effSatz = bescheide.map(sbEffektiverSatz);

  if (state.charts.steuerbelastung) state.charts.steuerbelastung.destroy();

  state.charts.steuerbelastung = new Chart(ctx, {
    data: {
      labels: bescheide.map(b => String(b.jahr)),
      datasets: [
        {
          type: 'bar',
          label: 'Gesamtbelastung',
          data: gesamt,
          backgroundColor: theme.accent,
          borderRadius: 4,
          yAxisID: 'y',
        },
        {
          type: 'line',
          label: 'Belastungsquote',
          data: effSatz,
          borderColor: theme.grey,
          backgroundColor: theme.grey,
          borderWidth: 2,
          tension: 0.3,
          pointRadius: 4,
          yAxisID: 'y1',
        },
      ],
    },
    options: {
      plugins: {
        legend: {
          display: true,
          labels: { font: { family: "'JetBrains Mono', monospace", size: 10 }, color: theme.grey },
        },
        tooltip: {
          callbacks: {
            label: (ctx) => ctx.dataset.yAxisID === 'y1' ? ` ${ctx.raw.toFixed(1)} %` : ` ${fmt.eur(ctx.raw)}`,
          },
          bodyFont: { family: "'JetBrains Mono', monospace" },
        },
      },
      scales: {
        y: {
          position: 'left',
          ticks: {
            font: { family: "'JetBrains Mono', monospace", size: 10 },
            color: theme.grey,
            callback: (v) => (v === 0 ? '€0' : '€' + (v / 1000).toFixed(0) + 'k'),
          },
          grid: { color: theme.grid },
        },
        y1: {
          position: 'right',
          ticks: {
            font: { family: "'JetBrains Mono', monospace", size: 10 },
            color: theme.grey,
            callback: (v) => v.toFixed(0) + ' %',
          },
          grid: { drawOnChartArea: false },
        },
        x: {
          ticks: { font: { family: "'JetBrains Mono', monospace", size: 10 }, color: theme.grey },
          grid: { display: false },
        },
      },
    },
  });
}

// Der Vergleich läuft über die Jahre, also stehen die Jahre als SPALTEN und die
// Kennzahlen als Zeilen — so liest man "was hat sich verändert" in einer Zeile
// ab, und die Tabelle wächst mit jedem Jahr in die Breite statt in unlesbar
// viele Spalten pro Zeile. Die Zeilenfolge ist die Rechenkette des Bescheids.
// erklaerung: nur bei Posten gesetzt, deren Bedeutung sich nicht von selbst
// erschließt — erscheint als Tooltip am Label. Selbsterklärende Zeilen (z. B.
// "Kirchensteuer", "Gesamtbelastung") bekommen bewusst keine, sonst verliert
// sich der Hinweis unter zu vielen unterstrichenen Wörtern.
// Der Gewerbesteuermessbetrag ist bewusst NICHT mehr in dieser Übersicht —
// er ist nur eine Zwischen-Rechengröße für die Gewerbesteuer der Gemeinde
// (Messbetrag × Hebesatz), keine Zahl, die für sich genommen etwas übers
// eigene Geld aussagt. Wer ihn braucht, findet ihn in der Gewerbesteuer-
// Zerlegung je Gemeinde weiter unten.
const SB_ZEILEN = [
  { gruppenkopf: 'Einkünfte' },
  { label: 'Gewinn Gewerbebetrieb (Ehemann)', feld: 'einkuenfte_gewerbebetrieb' },
  { label: 'Gewinn Gewerbebetrieb (Ehefrau)', feld: 'einkuenfte_gewerbebetrieb_ehefrau' },
  { label: 'Nichtselbstständige Arbeit (Ehefrau, netto)', feld: 'einkuenfte_nichtselbststaendig_ehefrau',
    erklaerung: 'Bruttolohn abzüglich Werbungskosten (mindestens der Arbeitnehmer-Pauschbetrag von 1.230 €).' },
  { label: 'Vermietung und Verpachtung (netto)', feld: 'einkuenfte_vermietung',
    erklaerung: 'Mieteinnahmen abzüglich Werbungskosten und Abschreibung (AfA) — nicht die Kaltmiete selbst.' },
  { label: 'Sonstige Einkünfte', feld: 'einkuenfte_sonstige' },
  { label: 'Gesamtbetrag der Einkünfte', feld: 'gesamtbetrag_einkuenfte', stark: true, hervor: true },
  { label: '− Kinderfreibeträge', feld: 'kinderfreibetraege', vorzeichen: '−',
    erklaerung: 'Wird nur für die Steuerberechnung abgezogen. Das Finanzamt prüft automatisch, ob der Freibetrag oder das bereits erhaltene Kindergeld günstiger ist — war der Freibetrag günstiger, wird das Kindergeld weiter unten wieder hinzugerechnet (§ 31 EStG).' },
  { label: 'zu versteuerndes Einkommen', feld: 'zu_versteuerndes_einkommen', stark: true, hervor: true,
    erklaerung: 'Dazwischen liegen noch abgezogene Sonderausgaben (Vorsorgeaufwendungen, Kirchensteuer, Kinderbetreuung u. ä.) — die stehen hier nicht als eigene Zeile, nur ihr Ergebnis fließt in diese Zahl ein.' },

  { gruppenkopf: 'Steuerlast' },
  { label: 'Tarifliche Einkommensteuer', feld: 'est_tariflich' },
  { label: '− Anrechnung Gewerbesteuer (§ 35)', feld: 'anrechnung_35', vorzeichen: '−', farbe: '#4ADE80',
    erklaerung: 'Rechnet die bereits gezahlte Gewerbesteuer pauschal auf die Einkommensteuer an — verhindert, dass derselbe Gewinn doppelt belastet wird (Gewerbe- und Einkommensteuer).' },
  { label: '+ Kindergeld-Hinzurechnung (§ 31)', feld: 'kindergeld_hinzurechnung', farbe: '#F0A030',
    erklaerung: 'War oben der Kinderfreibetrag günstiger als das Kindergeld, wird das bereits monatlich ausgezahlte Kindergeld hier wieder hinzugerechnet — sonst hätte man beides zugleich.' },
  { label: 'Festgesetzte Einkommensteuer', feld: 'einkommensteuer', stark: true, hervor: true },
  { label: 'Solidaritätszuschlag', feld: 'soli',
    erklaerung: '5,5 % auf die Einkommensteuer — entfällt seit der 2021 stark angehobenen Freigrenze für die meisten Haushalte komplett.' },
  { label: 'Kirchensteuer', feld: 'kirchensteuer' },
  { label: 'Gewerbesteuer', feld: 'gewerbesteuer' },
  { label: 'Gesamtbelastung', fn: sbGesamtbelastung, stark: true, hervor: true },

  { gruppenkopf: 'Kennzahlen' },
  { label: 'Belastungsquote', fn: sbEffektiverSatz, prozent: true, quelle: true },
  { label: 'Ø-Steuersatz ESt (auf zvE)', fn: sbDurchschnittssatzEst, prozent: true },

  { gruppenkopf: 'Abrechnung' },
  { label: '− Steuerabzugsbeträge', feld: 'steuerabzugsbetraege', vorzeichen: '−',
    erklaerung: 'Steuern, die während des Jahres schon einbehalten wurden und jetzt gegengerechnet werden — z. B. abgeführte Kapitalertragsteuer auf Zinsen oder Dividenden.' },
  { label: '− Vorauszahlungen', feld: 'vorauszahlungen_gesamt', vorzeichen: '−' },
  { label: '+ Nachzahlungszinsen (§ 233a)', feld: 'nachzahlungszinsen', farbe: '#F0A030',
    erklaerung: 'Zinsen, die das Finanzamt für die Zeit zwischen Ende des Steuerjahres und dem Bescheid auf eine Nachzahlung erhebt (§ 233a AO) — unabhängig vom eigenen Verschulden.' },
  { label: 'Nachzahlung / Erstattung', fn: sbZahlbetrag, stark: true, hervor: true, nachErstattung: true },
];

function sbZelle(b, zeile) {
  if (zeile.fn) {
    const wert = zeile.fn(b);
    if (zeile.prozent) return fmt.pct(wert);
    // Nachzahlung/Erstattung: das Wort sagt schon, was gemeint ist — kein
    // Vorzeichen mehr nötig. Nur die Zahl selbst trägt die Farbe, das Wort
    // bleibt in normaler Textfarbe (analog zu den "Erwartete
    // Nachzahlung/Erstattung"-Stat-Cards in der Prognose).
    if (zeile.nachErstattung) {
      const istNachzahlung = wert > 0;
      const farbe = istNachzahlung ? '#F87171' : '#4ADE80';
      return `${istNachzahlung ? 'Nachzahlung' : 'Erstattung'} <span style="color:${farbe}">${fmt.eur(Math.abs(wert))}</span>`;
    }
    return fmt.eur(wert);
  }
  const roh = b[zeile.feld];
  if (roh == null) return '—';
  return `${zeile.vorzeichen ?? ''}${zeile.vorzeichen ? ' ' : ''}${fmt.eur(roh)}`;
}

function renderSteuern() {
  renderSteuerbelastungChart();

  const container = document.getElementById('steuerbescheide-vergleich');
  if (!container) return;

  const bescheide = [...(state.steuerbescheide ?? [])].sort((a, b) => b.jahr - a.jahr);
  if (!bescheide.length) {
    container.innerHTML = `<p class="form-hint" style="padding:1.5rem">Noch keine Steuerbescheide erfasst.</p>`;
    return;
  }

  const kopf = bescheide.map(b => `
    <th class="right">
      <div style="display:flex;align-items:center;justify-content:flex-end;gap:0.4rem">
        <span class="mono">${b.jahr}</span>
        ${b.vorlaeufig ? `<span class="vs-art-badge" title="§ 165 AO — Festsetzung teilweise vorläufig, kann sich noch ändern">vorläufig</span>` : ''}
        <button class="btn-icon" onclick="openSteuerbescheidForm(${b.jahr})" title="Bearbeiten">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        </button>
        <button class="btn-icon danger" onclick="deleteSteuerbescheid(${b.jahr})" title="Löschen">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M18 6L6 18M6 6l12 12"/></svg>
        </button>
      </div>
      <div style="font-size:var(--text-xs);color:var(--wash-grey);font-weight:400;margin-top:0.15rem">
        ${b.bescheiddatum ? fmt.date(b.bescheiddatum) : '—'}
      </div>
    </th>`).join('');

  const zeilen = SB_ZEILEN.map(z => {
    if (z.gruppenkopf) {
      return `<tr class="sb-gruppe-row"><td colspan="${bescheide.length + 1}" class="sb-gruppe-kopf">${z.gruppenkopf}</td></tr>`;
    }
    const zellen = bescheide.map(b => {
      const inhalt = sbZelle(b, z);
      const farbe = z.farbe ?? '';
      const stil = [farbe ? `color:${farbe}` : '', z.hervor ? 'font-size:var(--text-sm)' : ''].filter(Boolean).join(';');
      return `<td class="right mono" style="${stil}">${z.stark ? `<strong>${inhalt}</strong>` : inhalt}</td>`;
    }).join('');
    const zusatz = z.quelle
      ? ` <span style="font-size:var(--text-xs);color:var(--wash-grey)">(auf ${sbBezugsgroesse(bescheide[0]).basis})</span>`
      : '';
    const labelHtml = z.erklaerung
      ? `<span class="sb-hilfe" title="${escapeHtml(z.erklaerung)}">${z.label}</span>`
      : z.label;
    return `<tr${z.hervor ? ' style="background:rgba(255,255,255,0.03)"' : ''}>
      <td${z.stark ? ' style="font-weight:600"' : ''}>${labelHtml}${zusatz}</td>${zellen}
    </tr>`;
  }).join('');

  container.innerHTML = `
    <table class="data-table">
      <thead><tr><th>Kennzahl</th>${kopf}</tr></thead>
      <tbody>${zeilen}</tbody>
    </table>
    ${renderSbZerlegung(bescheide)}`;
}

// Gewerbesteuer nach Gemeinden — der eigentliche Treiber hinter der GewSt-Zeile.
function renderSbZerlegung(bescheide) {
  const mitGemeinden = bescheide.filter(b => (b.gemeinden ?? []).length);
  if (!mitGemeinden.length) return '';

  const bloecke = mitGemeinden.map(b => {
    const zeilen = b.gemeinden.map(g => `
      <tr>
        <td>${escapeHtml(g.gemeinde)}</td>
        <td class="right mono">${fmt.eur(g.arbeitsloehne)}</td>
        <td class="right mono">${fmt.eur(g.zerlegungsanteil)}</td>
        <td class="right mono">${Number(g.hebesatz ?? 0).toFixed(0)} %</td>
        <td class="right mono">${fmt.eur(g.gewerbesteuer)}</td>
      </tr>`).join('');
    const summeLohn = b.gemeinden.reduce((s, g) => s + (g.arbeitsloehne ?? 0), 0);
    const summeAnteil = b.gemeinden.reduce((s, g) => s + (g.zerlegungsanteil ?? 0), 0);
    const summeGewSt = b.gemeinden.reduce((s, g) => s + (g.gewerbesteuer ?? 0), 0);
    return `
      <div style="margin-top:1.25rem">
        <div class="form-section-head">Gewerbesteuer-Zerlegung ${b.jahr}</div>
        <table class="data-table">
          <thead><tr>
            <th>Gemeinde</th><th class="right">Arbeitslöhne</th><th class="right">Zerlegungsanteil</th>
            <th class="right">Hebesatz</th><th class="right">Gewerbesteuer</th>
          </tr></thead>
          <tbody>
            ${zeilen}
            <tr style="border-top:1px solid var(--ink-wash)">
              <td style="font-weight:600">Summe</td>
              <td class="right mono"><strong>${fmt.eur(summeLohn)}</strong></td>
              <td class="right mono"><strong>${fmt.eur(summeAnteil)}</strong></td>
              <td></td>
              <td class="right mono"><strong>${fmt.eur(summeGewSt)}</strong></td>
            </tr>
          </tbody>
        </table>
      </div>`;
  }).join('');

  return `<div style="padding:0 1.5rem 1.5rem">${bloecke}</div>`;
}

// Zerlegungszeilen des gerade offenen Formulars. Wie bei den Betriebsstätten
// der Prognose lokal gehalten und erst beim Speichern mitgeschickt.
let sbGemeinden = [];

window.sbAddGemeinde = function() {
  sbGemeinden.push({ gemeinde: '', arbeitsloehne: 0, zerlegungsanteil: 0, hebesatz: 400, gewerbesteuer: 0 });
  sbRenderGemeinden();
};

window.sbRemoveGemeinde = function(i) {
  sbGemeinden.splice(i, 1);
  sbRenderGemeinden();
};

window.sbSetGemeindeField = function(i, key, value, isNumber = true) {
  sbGemeinden[i][key] = isNumber ? (parseFloat(value) || 0) : value;
};

function sbRenderGemeinden() {
  const el = document.getElementById('sb-gemeinden-container');
  if (!el) return;
  if (!sbGemeinden.length) {
    el.innerHTML = `<p class="form-hint">Noch keine Gemeinde erfasst.</p>`;
    return;
  }
  el.innerHTML = sbGemeinden.map((g, i) => `
    <div class="form-row" style="align-items:flex-end;gap:0.5rem;margin-bottom:0.5rem">
      <div class="form-group" style="flex:1;margin-bottom:0">
        <label class="form-label">Gemeinde</label>
        <input class="form-input" value="${escapeHtml(g.gemeinde ?? '')}" onblur="sbSetGemeindeField(${i},'gemeinde',this.value,false)">
      </div>
      <div class="form-group" style="width:7.5rem;margin-bottom:0">
        <label class="form-label">Arbeitslöhne €</label>
        <input class="form-input mono" type="number" step="500" value="${g.arbeitsloehne ?? 0}" onblur="sbSetGemeindeField(${i},'arbeitsloehne',this.value)">
      </div>
      <div class="form-group" style="width:7.5rem;margin-bottom:0">
        <label class="form-label">Zerlegungsanteil</label>
        <input class="form-input mono" type="number" step="0.01" value="${g.zerlegungsanteil ?? 0}" onblur="sbSetGemeindeField(${i},'zerlegungsanteil',this.value)">
      </div>
      <div class="form-group" style="width:5.5rem;margin-bottom:0">
        <label class="form-label">Hebesatz %</label>
        <input class="form-input mono" type="number" step="1" value="${g.hebesatz ?? 0}" onblur="sbSetGemeindeField(${i},'hebesatz',this.value)">
      </div>
      <div class="form-group" style="width:7rem;margin-bottom:0">
        <label class="form-label">GewSt €</label>
        <input class="form-input mono" type="number" step="1" value="${g.gewerbesteuer ?? 0}" onblur="sbSetGemeindeField(${i},'gewerbesteuer',this.value)">
      </div>
      <button class="btn btn-ghost btn-sm" onclick="sbRemoveGemeinde(${i})" title="Gemeinde entfernen" style="margin-bottom:0.1rem">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
    </div>`).join('');
}

window.openSteuerbescheidForm = async function(jahr = null) {
  let b = null;
  if (jahr) {
    try { b = await api.steuerbescheide.get(jahr); } catch { toast('Steuerbescheid nicht gefunden.'); return; }
  }
  sbGemeinden = (b?.gemeinden ?? []).map(g => ({ ...g }));

  document.getElementById('modal-title').textContent = b ? `Steuerbescheid ${b.jahr} bearbeiten` : 'Steuerbescheid hinzufügen';
  document.getElementById('modal-body').innerHTML = `
    <p class="form-hint" style="margin-top:0">Die Reihenfolge folgt dem Bescheid — von oben nach unten abtippbar. Nicht zutreffende Felder bleiben leer.</p>

    <div class="form-section-head">Eckdaten</div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Steuerjahr <span class="required">*</span></label>
        <input id="f-sb-jahr" class="form-input mono" type="number" step="1" value="${b?.jahr ?? new Date().getFullYear() - 1}" ${b ? 'disabled' : ''}>
      </div>
      <div class="form-group">
        <label class="form-label">Bescheiddatum</label>
        <input id="f-sb-datum" class="form-input" type="date" value="${fmt.dateISO(b?.bescheiddatum)}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Veranlagung</label>
        <select id="f-sb-veranlagung" class="form-select">
          <option value="zusammen" ${(b?.veranlagung ?? 'zusammen') === 'zusammen' ? 'selected' : ''}>Zusammenveranlagung (Splitting)</option>
          <option value="einzeln" ${b?.veranlagung === 'einzeln' ? 'selected' : ''}>Einzelveranlagung (Grundtarif)</option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Status</label>
        <label style="display:flex;align-items:center;gap:0.5rem;margin-top:0.5rem;font-size:var(--text-sm)">
          <input id="f-sb-vorlaeufig" type="checkbox" ${b?.vorlaeufig ? 'checked' : ''}>
          <span>Vorläufig (§ 165 AO)</span>
        </label>
      </div>
    </div>

    <div class="form-section-head">Einkünfte</div>
    <p class="form-hint" style="margin-top:0">Die einzelnen Quellen — für den Jahresvergleich, damit sich eine Veränderung des Gesamtbetrags auf ihre Ursache zurückführen lässt.</p>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Gewinn Gewerbebetrieb, Ehemann (€)</label>
        <input id="f-sb-ek-gewerbe" class="form-input" type="number" step="1" value="${b?.einkuenfte_gewerbebetrieb ?? ''}">
      </div>
      <div class="form-group">
        <label class="form-label">Gewinn Gewerbebetrieb, Ehefrau (€)</label>
        <input id="f-sb-ek-gewerbe-ehefrau" class="form-input" type="number" step="1" value="${b?.einkuenfte_gewerbebetrieb_ehefrau ?? ''}">
        <p class="form-hint">Eigenes Einzelunternehmen, falls vorhanden.</p>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Nichtselbstständige Arbeit, Ehefrau (€)</label>
        <input id="f-sb-ek-lohn" class="form-input" type="number" step="1" value="${b?.einkuenfte_nichtselbststaendig_ehefrau ?? ''}">
        <p class="form-hint">Netto, nach Werbungskosten.</p>
      </div>
      <div class="form-group">
        <label class="form-label">Vermietung und Verpachtung (€)</label>
        <input id="f-sb-ek-vermietung" class="form-input" type="number" step="1" value="${b?.einkuenfte_vermietung ?? ''}">
        <p class="form-hint">Netto, nach Werbungskosten und AfA.</p>
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Sonstige Einkünfte (€)</label>
      <input id="f-sb-ek-sonstige" class="form-input" type="number" step="1" value="${b?.einkuenfte_sonstige ?? ''}">
    </div>

    <div class="form-section-head">Einkommensteuer</div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Gesamtbetrag der Einkünfte (€)</label>
        <input id="f-sb-gde" class="form-input" type="number" step="1" value="${b?.gesamtbetrag_einkuenfte ?? ''}">
        <p class="form-hint">Bezugsgröße der Belastungsquote — das tatsächlich Verdiente. Steht im Bescheid als eigene Summenzeile, deshalb hier weiterhin frei eintragbar statt aus den Quellen oben berechnet.</p>
      </div>
      <div class="form-group">
        <label class="form-label">Freibeträge für Kinder (€)</label>
        <input id="f-sb-kfb" class="form-input" type="number" step="1" value="${b?.kinderfreibetraege ?? ''}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Zu versteuerndes Einkommen (€)</label>
        <input id="f-sb-zve" class="form-input" type="number" step="1" value="${b?.zu_versteuerndes_einkommen ?? ''}">
      </div>
      <div class="form-group">
        <label class="form-label">Tarifliche Einkommensteuer (€)</label>
        <input id="f-sb-esttarif" class="form-input" type="number" step="1" value="${b?.est_tariflich ?? ''}">
        <p class="form-hint">Vor Anrechnungen — im Bescheid „zu versteuern nach dem …tarif".</p>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">− Anrechnung Gewerbesteuer § 35 (€)</label>
        <input id="f-sb-anr35" class="form-input" type="number" step="1" value="${b?.anrechnung_35 ?? ''}">
      </div>
      <div class="form-group">
        <label class="form-label">+ Kindergeld-Hinzurechnung § 31 (€)</label>
        <input id="f-sb-kghinz" class="form-input" type="number" step="1" value="${b?.kindergeld_hinzurechnung ?? ''}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Festgesetzte Einkommensteuer (€)</label>
        <input id="f-sb-est" class="form-input" type="number" step="1" value="${b?.einkommensteuer ?? ''}">
      </div>
      <div class="form-group">
        <label class="form-label">Solidaritätszuschlag (€)</label>
        <input id="f-sb-soli" class="form-input" type="number" step="1" value="${b?.soli ?? ''}">
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Kirchensteuer (€)</label>
      <input id="f-sb-kist" class="form-input" type="number" step="1" value="${b?.kirchensteuer ?? ''}">
    </div>

    <div class="form-section-head">Gewerbesteuer</div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Gewerbesteuermessbetrag (€)</label>
        <input id="f-sb-gewstmb" class="form-input" type="number" step="1" value="${b?.gewerbesteuermessbetrag ?? ''}">
      </div>
      <div class="form-group">
        <label class="form-label">Gewerbesteuer gesamt (€)</label>
        <input id="f-sb-gewst" class="form-input" type="number" step="1" value="${b?.gewerbesteuer ?? ''}">
      </div>
    </div>
    <p class="form-hint">Zerlegung laut Zerlegungsbescheid — je Gemeinde eine Zeile. Ohne sie lässt sich später nicht unterscheiden, ob ein Anstieg vom Gewinn oder vom Hebesatz kommt.</p>
    <div id="sb-gemeinden-container"></div>
    <button class="sp-add-btn" onclick="sbAddGemeinde()" style="margin-bottom:0.5rem">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M12 5v14M5 12h14"/></svg>
      Gemeinde hinzufügen
    </button>

    <div class="form-section-head">Abrechnung</div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">− Steuerabzugsbeträge (€)</label>
        <input id="f-sb-abzug" class="form-input" type="number" step="1" value="${b?.steuerabzugsbetraege ?? ''}">
        <p class="form-hint">z. B. angerechnete Kapitalertragsteuer.</p>
      </div>
      <div class="form-group">
        <label class="form-label">− Vorauszahlungen / bereits getilgt (€)</label>
        <input id="f-sb-vz" class="form-input" type="number" step="1" value="${b?.vorauszahlungen_gesamt ?? ''}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Nachzahlung (+) / Erstattung (−) (€)</label>
        <input id="f-sb-nz" class="form-input" type="number" step="1" value="${b?.nachzahlung_erstattung ?? ''}">
      </div>
      <div class="form-group">
        <label class="form-label">+ Nachzahlungszinsen § 233a (€)</label>
        <input id="f-sb-zinsen" class="form-input" type="number" step="1" value="${b?.nachzahlungszinsen ?? ''}">
      </div>
    </div>

    <div class="form-section-head">Ausblick</div>
    <div class="form-group">
      <label class="form-label">Neu festgesetzte Vorauszahlung je Quartal (€)</label>
      <input id="f-sb-vzfolge" class="form-input" type="number" step="1" value="${b?.vz_folgejahr_quartal ?? ''}">
      <p class="form-hint">Der Betrag, den der Bescheid für die Folgejahre festsetzt — Grundlage für die Rücklage.</p>
    </div>
    <div class="form-group">
      <label class="form-label">Notiz</label>
      <input id="f-sb-notiz" class="form-input" value="${escapeHtml(b?.notiz ?? '')}">
    </div>
    <div class="form-section-head">Anhänge</div>
    ${anhangPlaceholderHtml('steuerbescheid', b?.id)}
  `;
  sbRenderGemeinden();
  document.getElementById('modal-submit').onclick = async () => {
    const jahrVal = parseInt(document.getElementById('f-sb-jahr').value);
    const zahl = (id) => parseFloat(document.getElementById(id).value) || 0;
    const optZahl = (id) => {
      const v = document.getElementById(id).value;
      return v !== '' ? parseFloat(v) : null;
    };
    const data = {
      jahr: jahrVal,
      bescheiddatum: document.getElementById('f-sb-datum').value || null,
      veranlagung: document.getElementById('f-sb-veranlagung').value,
      vorlaeufig: document.getElementById('f-sb-vorlaeufig').checked,
      einkuenfte_gewerbebetrieb: zahl('f-sb-ek-gewerbe'),
      einkuenfte_gewerbebetrieb_ehefrau: zahl('f-sb-ek-gewerbe-ehefrau'),
      einkuenfte_nichtselbststaendig_ehefrau: zahl('f-sb-ek-lohn'),
      einkuenfte_vermietung: zahl('f-sb-ek-vermietung'),
      einkuenfte_sonstige: zahl('f-sb-ek-sonstige'),
      gesamtbetrag_einkuenfte: zahl('f-sb-gde'),
      zu_versteuerndes_einkommen: zahl('f-sb-zve'),
      kinderfreibetraege: zahl('f-sb-kfb'),
      est_tariflich: zahl('f-sb-esttarif'),
      anrechnung_35: zahl('f-sb-anr35'),
      kindergeld_hinzurechnung: zahl('f-sb-kghinz'),
      einkommensteuer: zahl('f-sb-est'),
      soli: zahl('f-sb-soli'),
      kirchensteuer: zahl('f-sb-kist'),
      gewerbesteuermessbetrag: optZahl('f-sb-gewstmb'),
      gewerbesteuer: optZahl('f-sb-gewst'),
      steuerabzugsbetraege: zahl('f-sb-abzug'),
      vorauszahlungen_gesamt: zahl('f-sb-vz'),
      nachzahlungszinsen: zahl('f-sb-zinsen'),
      nachzahlung_erstattung: zahl('f-sb-nz'),
      vz_folgejahr_quartal: zahl('f-sb-vzfolge'),
      notiz: document.getElementById('f-sb-notiz').value.trim() || null,
      gemeinden: sbGemeinden.filter(g => (g.gemeinde ?? '').trim()),
    };
    if (!jahrVal) return toast('Steuerjahr erforderlich.');
    try {
      if (b) {
        const upd = await api.steuerbescheide.update(b.jahr, data);
        state.steuerbescheide = state.steuerbescheide.map(x => x.jahr === b.jahr ? upd : x);
        toast('Steuerbescheid aktualisiert.');
      } else {
        const neu = await api.steuerbescheide.create(data);
        state.steuerbescheide.push(neu);
        toast('Steuerbescheid hinzugefügt.');
      }
      closeModal();
      renderSteuern();
    } catch (e) { toast(e.message); }
  };
  openModal();
  if (b) loadAnhaenge('steuerbescheid', b.id);
};

window.deleteSteuerbescheid = async function(jahr) {
  if (!confirm(`Steuerbescheid ${jahr} wirklich löschen?`)) return;
  try {
    await api.steuerbescheide.delete(jahr);
    state.steuerbescheide = state.steuerbescheide.filter(x => x.jahr !== jahr);
    renderSteuern();
    toast('Steuerbescheid gelöscht.');
  } catch (e) { toast(e.message); }
};

// ── Versicherung Form ─────────────────────────────────────────────────────────

window.openVersicherungForm = async function(id = null) {
  const v = id ? state.versicherungen.find(x => x.id === id) : null;
  document.getElementById('modal-title').textContent = v ? 'Versicherung bearbeiten' : 'Versicherung hinzufügen';
  document.getElementById('modal-body').innerHTML = `
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Art <span class="required">*</span></label>
        <select id="f-art" class="form-input">
          ${Object.entries(VS_ART_LABEL).map(([k,l]) =>
            `<option value="${k}"${v?.art===k?' selected':''}>${l}</option>`
          ).join('')}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Bezeichnung <span class="required">*</span></label>
        <input id="f-bez" class="form-input" value="${escapeHtml(v?.bezeichnung??'')}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Anbieter <span class="required">*</span></label>
        <input id="f-anbieter" class="form-input" value="${escapeHtml(v?.anbieter??'')}">
      </div>
      <div class="form-group">
        <label class="form-label">Vertragsnummer</label>
        <input id="f-vnr" class="form-input mono" value="${escapeHtml(v?.vertragsnummer??'')}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Beitrag (€) <span class="required">*</span></label>
        <input id="f-beitrag" class="form-input" type="number" step="1" value="${v?.beitrag??''}">
      </div>
      <div class="form-group">
        <label class="form-label">Zahlweise</label>
        <select id="f-zahlweise" class="form-input">
          ${['monatlich','quartalsweise','halbjährlich','jährlich'].map(z =>
            `<option value="${z}"${v?.zahlweise===z?' selected':''}>${z}</option>`
          ).join('')}
        </select>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Läuft bis</label>
        <input id="f-laufzeit" class="form-input" type="date" value="${v?.laufzeit_bis??''}">
      </div>
      <div class="form-group">
        <label class="form-label">Kündigungsfrist (Tage)</label>
        <div class="frist-input-row">
          <input id="f-frist" class="form-input" type="number" step="1" value="${v?.kuendigungsfrist_tage??0}">
          ${fristBellHtml(v?.frist_erinnerung)}
        </div>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Kontakt Telefon</label>
        <input id="f-tel" class="form-input" value="${escapeHtml(v?.kontakt_telefon??'')}">
      </div>
      <div class="form-group">
        <label class="form-label">Kontakt E-Mail</label>
        <input id="f-email" class="form-input" value="${escapeHtml(v?.kontakt_email??'')}">
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Notiz</label>
      <input id="f-notiz" class="form-input" value="${escapeHtml(v?.notiz??'')}">
    </div>
    <div class="form-section-head">Anhänge</div>
    ${anhangPlaceholderHtml('versicherung', id)}
  `;
  document.getElementById('modal-submit').onclick = async () => {
    const data = {
      art:                  document.getElementById('f-art').value,
      bezeichnung:          document.getElementById('f-bez').value.trim(),
      anbieter:             document.getElementById('f-anbieter').value.trim(),
      vertragsnummer:       document.getElementById('f-vnr').value.trim() || null,
      beitrag:              parseFloat(document.getElementById('f-beitrag').value) || 0,
      zahlweise:            document.getElementById('f-zahlweise').value,
      laufzeit_bis:         document.getElementById('f-laufzeit').value || null,
      kuendigungsfrist_tage: parseInt(document.getElementById('f-frist').value) || 0,
      frist_erinnerung:     document.getElementById('f-frist-bell').dataset.active === 'true',
      kontakt_telefon:      document.getElementById('f-tel').value.trim() || null,
      kontakt_email:        document.getElementById('f-email').value.trim() || null,
      notiz:                document.getElementById('f-notiz').value.trim() || null,
    };
    if (!data.bezeichnung || !data.anbieter) return toast('Bezeichnung und Anbieter erforderlich.');
    try {
      if (id) {
        const upd = await api.versicherungen.update(id, data);
        state.versicherungen = state.versicherungen.map(x => x.id === id ? upd : x);
        toast('Versicherung aktualisiert.');
      } else {
        const neu = await api.versicherungen.create(data);
        state.versicherungen.push(neu);
        toast('Versicherung hinzugefügt.');
      }
      closeModal();
      renderVersicherungen();
    } catch (e) { toast(e.message); }
  };
  openModal();
  if (id) loadAnhaenge('versicherung', id);
};

window.deleteVersicherung = async function(id) {
  const name = state.versicherungen.find(x => x.id === id)?.bezeichnung ?? '';
  if (!confirm(`„${name}" wirklich löschen?`)) return;
  try {
    await api.versicherungen.delete(id);
    state.versicherungen = state.versicherungen.filter(x => x.id !== id);
    renderVersicherungen();
    toast('Versicherung gelöscht.');
  } catch (e) { toast(e.message); }
};

// ── Vertrag Form ──────────────────────────────────────────────────────────────

window.openVertragForm = async function(id = null) {
  const v = id ? state.vertraege.find(x => x.id === id) : null;
  document.getElementById('modal-title').textContent = v ? 'Vertrag bearbeiten' : 'Vertrag hinzufügen';
  document.getElementById('modal-body').innerHTML = `
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Art <span class="required">*</span></label>
        <select id="f-art" class="form-input">
          ${Object.entries(VT_ART_LABEL).map(([k,l]) =>
            `<option value="${k}"${v?.art===k?' selected':''}>${l}</option>`
          ).join('')}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Bezeichnung <span class="required">*</span></label>
        <input id="f-bez" class="form-input" value="${escapeHtml(v?.bezeichnung??'')}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Anbieter <span class="required">*</span></label>
        <input id="f-anbieter" class="form-input" value="${escapeHtml(v?.anbieter??'')}">
      </div>
      <div class="form-group">
        <label class="form-label">Vertragsnummer</label>
        <input id="f-vnr" class="form-input mono" value="${escapeHtml(v?.vertragsnummer??'')}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Kosten (€) <span class="required">*</span></label>
        <input id="f-kosten" class="form-input" type="number" step="1" value="${v?.kosten??''}">
      </div>
      <div class="form-group">
        <label class="form-label">Zahlweise</label>
        <select id="f-zahlweise" class="form-input">
          ${['monatlich','quartalsweise','halbjährlich','jährlich'].map(z =>
            `<option value="${z}"${v?.zahlweise===z?' selected':''}>${z}</option>`
          ).join('')}
        </select>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Läuft bis</label>
        <input id="f-laufzeit" class="form-input" type="date" value="${v?.laufzeit_bis??''}">
      </div>
      <div class="form-group">
        <label class="form-label">Kündigungsfrist (Tage)</label>
        <div class="frist-input-row">
          <input id="f-frist" class="form-input" type="number" step="1" value="${v?.kuendigungsfrist_tage??0}">
          ${fristBellHtml(v?.frist_erinnerung)}
        </div>
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Notiz</label>
      <input id="f-notiz" class="form-input" value="${escapeHtml(v?.notiz??'')}">
    </div>
    <div class="form-section-head">Anhänge</div>
    ${anhangPlaceholderHtml('vertrag', id)}
  `;
  document.getElementById('modal-submit').onclick = async () => {
    const data = {
      art:                  document.getElementById('f-art').value,
      bezeichnung:          document.getElementById('f-bez').value.trim(),
      anbieter:             document.getElementById('f-anbieter').value.trim(),
      vertragsnummer:       document.getElementById('f-vnr').value.trim() || null,
      kosten:               parseFloat(document.getElementById('f-kosten').value) || 0,
      zahlweise:            document.getElementById('f-zahlweise').value,
      laufzeit_bis:         document.getElementById('f-laufzeit').value || null,
      kuendigungsfrist_tage: parseInt(document.getElementById('f-frist').value) || 0,
      frist_erinnerung:     document.getElementById('f-frist-bell').dataset.active === 'true',
      notiz:                document.getElementById('f-notiz').value.trim() || null,
    };
    if (!data.bezeichnung || !data.anbieter) return toast('Bezeichnung und Anbieter erforderlich.');
    try {
      if (id) {
        const upd = await api.vertraege.update(id, data);
        state.vertraege = state.vertraege.map(x => x.id === id ? upd : x);
        toast('Vertrag aktualisiert.');
      } else {
        const neu = await api.vertraege.create(data);
        state.vertraege.push(neu);
        toast('Vertrag hinzugefügt.');
      }
      closeModal();
      renderVertraege();
    } catch (e) { toast(e.message); }
  };
  openModal();
  if (id) loadAnhaenge('vertrag', id);
};

window.deleteVertrag = async function(id) {
  const name = state.vertraege.find(x => x.id === id)?.bezeichnung ?? '';
  if (!confirm(`„${name}" wirklich löschen?`)) return;
  try {
    await api.vertraege.delete(id);
    state.vertraege = state.vertraege.filter(x => x.id !== id);
    renderVertraege();
    toast('Vertrag gelöscht.');
  } catch (e) { toast(e.message); }
};

// ── Notfall ─────────────────────────────────────────────────────────────────

const NF_KAT_LABEL = {
  zugaenge:        'Zugänge & Passwörter',
  dokumente:       'Dokumente & Aufbewahrung',
  finanzen:        'Finanzielles',
  digital:         'Digitales Erbe',
  sofortmassnahme: 'Sofortmaßnahmen-Checkliste',
  sonstiges:       'Sonstiges',
};

const NF_KAT_ORDER = ['sofortmassnahme','zugaenge','dokumente','finanzen','digital','sonstiges'];

const NF_ROLLE_LABEL = {
  bank:            'Bank',
  versicherung:    'Versicherung',
  steuerberater:   'Steuerberater',
  anwalt:          'Anwalt',
  notar:           'Notar',
  arzt:            'Arzt',
  sonstiges:       'Sonstiges',
};

function nfRolleBadge(rolle) {
  // Feste, helle Textfarbe je Sparte + eigener dunkler Hintergrundton (statt
  // derselben Farbe nur transparent abgesetzt) — sonst verschwindet die
  // Badge im dunklen Theme (tokens.css: --surface #242424) fast vollständig,
  // weil Text und Hintergrund dieselbe dunkle Ausgangsfarbe teilen.
  const colors = {
    bank:          { bg: 'rgba(59, 74, 107, 0.35)',  fg: '#9DB4E0' },
    versicherung:  { bg: 'rgba(74, 82, 37, 0.35)',   fg: '#C3D17A' },
    steuerberater: { bg: 'rgba(107, 21, 16, 0.35)',  fg: '#F0958A' },
    anwalt:        { bg: 'rgba(92, 63, 26, 0.35)',   fg: '#E0B685' },
    notar:         { bg: 'rgba(61, 50, 96, 0.35)',   fg: '#C4B5F0' },
    arzt:          { bg: 'rgba(29, 77, 56, 0.35)',   fg: '#7FDBB0' },
    sonstiges:     { bg: 'rgba(255, 255, 255, 0.08)', fg: 'var(--wash-grey)' },
  };
  const c = colors[rolle] ?? colors.sonstiges;
  return `<span class="nf-rolle-badge" style="background:${c.bg};color:${c.fg};border:1px solid ${c.bg}">${NF_ROLLE_LABEL[rolle] ?? rolle}</span>`;
}

function renderNotfall() {
  const kontakte = state.kontakte ?? [];
  const eintraege = state.notfall ?? [];
  const sofort = eintraege.filter(e => e.kategorie === 'sofortmassnahme');
  const offenCount = sofort.filter(e => !e.erledigt).length;

  // Stats
  document.getElementById('nf-stat-kontakte').textContent   = kontakte.length;
  document.getElementById('nf-stat-eintraege').textContent  = eintraege.filter(e => e.kategorie !== 'sofortmassnahme').length;
  document.getElementById('nf-stat-offen').textContent      = offenCount;

  renderNotfallVersorgung();

  // Sofortmaßnahmen-Banner
  const banner = document.getElementById('notfall-checkliste-banner');
  if (offenCount > 0) {
    banner.innerHTML = `<div class="nf-alert-banner">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="18" height="18"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>
      <span><strong>${offenCount} Sofortmaßnahme${offenCount !== 1 ? 'n' : ''}</strong> noch offen — bitte baldmöglichst abarbeiten.</span>
    </div>`;
  } else {
    banner.innerHTML = '';
  }

  // Kontakte-Tabelle
  const tbody = document.getElementById('notfall-kontakte-tbody');
  if (!kontakte.length) {
    tbody.innerHTML = `<tr><td colspan="6" class="empty-row">Noch keine Kontakte erfasst.</td></tr>`;
  } else {
    tbody.innerHTML = kontakte.map(k => {
      const name = escHtml(k.name);
      const firma = k.firma ? `<br><small style="color:var(--wash-grey)">${escHtml(k.firma)}</small>` : '';
      const tel = k.telefon ? `<a href="tel:${escHtml(k.telefon)}" class="nf-link">${escHtml(k.telefon)}</a>` : '—';
      const mail = k.email ? `<a href="mailto:${escHtml(k.email)}" class="nf-link">${escHtml(k.email)}</a>` : '—';
      return `<tr>
        <td>${nfRolleBadge(k.rolle)}</td>
        <td><strong>${name}</strong>${firma}</td>
        <td class="mono">${tel}</td>
        <td>${mail}</td>
        <td style="color:var(--wash-grey);font-style:italic">${k.notiz ? escHtml(k.notiz) : '—'}</td>
        <td class="right"><div class="action-cell">
          <button class="btn-icon" onclick="openKontaktForm(${k.id})" title="Bearbeiten">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="btn-icon danger" onclick="deleteKontakt(${k.id})" title="Löschen">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
          </button>
        </div></td>
      </tr>`;
    }).join('');
  }

  // Einträge nach Kategorie
  const container = document.getElementById('notfall-eintraege-container');
  const byKat = {};
  eintraege.forEach(e => {
    if (!byKat[e.kategorie]) byKat[e.kategorie] = [];
    byKat[e.kategorie].push(e);
  });

  const sections = NF_KAT_ORDER.filter(k => byKat[k]?.length).map(kat => {
    const items = byKat[kat];
    const isSofort = kat === 'sofortmassnahme';

    const rows = items.map(e => {
      const titel = escHtml(e.titel);
      if (isSofort) {
        const done = e.erledigt;
        return `<tr class="${done ? 'nf-row-done' : ''}">
          <td style="width:36px">
            <button class="nf-check-btn ${done ? 'done' : ''}" onclick="nfToggleErledigt(${e.id},${!done})" title="${done ? 'Als offen markieren' : 'Als erledigt markieren'}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="16" height="16"><polyline points="20 6 9 17 4 12"/></svg>
            </button>
          </td>
          <td><span class="${done ? 'nf-done-text' : ''}">${titel}</span></td>
          <td style="color:var(--wash-grey)">${e.verweis ? escHtml(e.verweis) : '—'}</td>
          <td style="color:var(--wash-grey);font-style:italic">${e.hinweis ? escHtml(e.hinweis) : ''}</td>
          <td class="right"><div class="action-cell">
            <button class="btn-icon" onclick="openNotfallForm(${e.id})" title="Bearbeiten">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
            </button>
            <button class="btn-icon danger" onclick="deleteNotfallEintrag(${e.id})" title="Löschen">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
            </button>
          </div></td>
        </tr>`;
      }

      const prioBadge = e.prioritaet === 1
        ? '<span class="nf-prio prio-1">Sofort</span>'
        : e.prioritaet === 3
          ? '<span class="nf-prio prio-3">Irgendwann</span>'
          : '';

      return `<tr>
        <td><strong>${titel}</strong> ${prioBadge}</td>
        <td class="mono" style="color:var(--ink-black)">${e.verweis ? escHtml(e.verweis) : '—'}</td>
        <td style="color:var(--wash-grey);font-style:italic">${e.hinweis ? escHtml(e.hinweis) : ''}</td>
        <td>${nfGueltigBisCell(e.gueltig_bis)}</td>
        <td class="right"><div class="action-cell">
          <button class="btn-icon" onclick="openNotfallForm(${e.id})" title="Bearbeiten">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="btn-icon danger" onclick="deleteNotfallEintrag(${e.id})" title="Löschen">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
          </button>
        </div></td>
      </tr>`;
    }).join('');

    const headers = isSofort
      ? '<th style="width:36px"></th><th>Aufgabe</th><th>Wo / Was</th><th>Hinweis</th><th class="right">Aktionen</th>'
      : '<th>Titel</th><th>Wo liegt es / Verweis</th><th>Hinweis</th><th>Gültig bis</th><th class="right">Aktionen</th>';

    return `
      <div class="section-heading" style="margin-top:var(--space-6)">
        <span>${NF_KAT_LABEL[kat] ?? kat}</span>
      </div>
      <div class="card" style="padding:0;margin-bottom:var(--space-6)">
        <table class="data-table">
          <thead><tr>${headers}</tr></thead>
          <tbody>${rows}</tbody>
        </table>
      </div>`;
  }).join('');

  container.innerHTML = sections || `<div style="color:var(--wash-grey);font-style:italic;padding:var(--space-4) 0">Noch keine Einträge. Klicke "+ Eintrag" um zu beginnen.</div>`;
}

function escHtml(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function nfGueltigBisCell(gueltigBis) {
  if (!gueltigBis) return '<span style="color:var(--wash-grey)">—</span>';
  const d = new Date(gueltigBis);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const fmtDate = d.toLocaleDateString('de-DE', { year: 'numeric', month: '2-digit', day: '2-digit' });
  const abgelaufen = d < today;
  const bald = !abgelaufen && (d - today) / 86400000 <= 90;
  const cls = abgelaufen ? 'urgent' : bald ? 'soon' : '';
  return `<span class="vs-laufzeit-cell ${cls}">${fmtDate}${abgelaufen ? ' ⚠' : ''}</span>`;
}

window.nfToggleErledigt = async (id, erledigt) => {
  try {
    await api.notfall.update(id, { erledigt });
    state.notfall = await api.notfall.list();
    renderNotfall();
  } catch (e) { toast(e.message); }
};

window.openKontaktForm = (id = null) => {
  state.editingId = id;
  const k = id ? state.kontakte.find(x => x.id === id) : null;
  document.getElementById('modal-title').textContent = id ? 'Kontakt bearbeiten' : 'Kontakt hinzufügen';
  document.getElementById('modal-body').innerHTML = `
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Name <span class="required">*</span></label>
        <input id="f-name" class="form-input" type="text" value="${k?.name ?? ''}">
      </div>
      <div class="form-group">
        <label class="form-label">Rolle <span class="required">*</span></label>
        <select id="f-rolle" class="form-input">
          ${Object.entries(NF_ROLLE_LABEL).map(([v,l]) =>
            `<option value="${v}" ${k?.rolle===v?'selected':''}>${l}</option>`
          ).join('')}
        </select>
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Firma / Institut</label>
      <input id="f-firma" class="form-input" type="text" value="${k?.firma ?? ''}">
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Telefon</label>
        <input id="f-telefon" class="form-input" type="text" value="${k?.telefon ?? ''}">
      </div>
      <div class="form-group">
        <label class="form-label">E-Mail</label>
        <input id="f-email" class="form-input" type="email" value="${k?.email ?? ''}">
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Adresse</label>
      <input id="f-adresse" class="form-input" type="text" value="${k?.adresse ?? ''}">
    </div>
    <div class="form-group">
      <label class="form-label">Notiz</label>
      <textarea id="f-notiz" class="form-input" rows="2">${k?.notiz ?? ''}</textarea>
    </div>`;
  document.getElementById('modal-submit').onclick = saveKontakt;
  openModal();
};

async function saveKontakt() {
  const data = {
    name:    document.getElementById('f-name').value.trim(),
    rolle:   document.getElementById('f-rolle').value,
    firma:   document.getElementById('f-firma').value.trim() || null,
    telefon: document.getElementById('f-telefon').value.trim() || null,
    email:   document.getElementById('f-email').value.trim() || null,
    adresse: document.getElementById('f-adresse').value.trim() || null,
    notiz:   document.getElementById('f-notiz').value.trim() || null,
  };
  if (!data.name) { toast('Name ist Pflichtfeld.'); return; }
  try {
    if (state.editingId) {
      await api.kontakte.update(state.editingId, data);
      toast('Kontakt aktualisiert.');
    } else {
      await api.kontakte.create(data);
      toast('Kontakt gespeichert.');
    }
    closeModal();
    state.kontakte = await api.kontakte.list();
    renderNotfall();
  } catch (e) { toast(e.message); }
}

window.deleteKontakt = async (id) => {
  const name = state.kontakte.find(x => x.id === id)?.name ?? '';
  if (!confirm(`Kontakt „${name}" wirklich löschen?`)) return;
  try {
    await api.kontakte.delete(id);
    toast('Kontakt gelöscht.');
    state.kontakte = await api.kontakte.list();
    renderNotfall();
  } catch (e) { toast(e.message); }
};

window.openNotfallForm = (id = null) => {
  state.editingId = id;
  const e = id ? state.notfall.find(x => x.id === id) : null;
  document.getElementById('modal-title').textContent = id ? 'Eintrag bearbeiten' : 'Notfall-Eintrag hinzufügen';
  document.getElementById('modal-body').innerHTML = `
    <div class="form-group">
      <label class="form-label">Titel <span class="required">*</span></label>
      <input id="f-titel" class="form-input" type="text" value="${e?.titel ?? ''}">
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Kategorie <span class="required">*</span></label>
        <select id="f-kategorie" class="form-input">
          ${Object.entries(NF_KAT_LABEL).map(([v,l]) =>
            `<option value="${v}" ${e?.kategorie===v?'selected':''}>${l}</option>`
          ).join('')}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Priorität</label>
        <select id="f-prioritaet" class="form-input">
          <option value="1" ${e?.prioritaet===1?'selected':''}>Sofort</option>
          <option value="2" ${(!e||e.prioritaet===2)?'selected':''}>Normal</option>
          <option value="3" ${e?.prioritaet===3?'selected':''}>Irgendwann</option>
        </select>
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Wo liegt es / Verweis</label>
      <input id="f-verweis" class="form-input" type="text" value="${e?.verweis ?? ''}">
    </div>
    <div class="form-group">
      <label class="form-label">Hinweis <span style="color:var(--wash-grey);font-weight:400">(kein Klartext-Passwort!)</span></label>
      <textarea id="f-hinweis" class="form-input" rows="3">${e?.hinweis ?? ''}</textarea>
    </div>
    <div class="form-group">
      <label class="form-label">Gültig bis <span style="color:var(--wash-grey);font-weight:400">(optional, z. B. bei Vollmachten/Verfügungen)</span></label>
      <input id="f-gueltig-bis" class="form-input" type="date" value="${fmt.dateISO(e?.gueltig_bis)}">
    </div>
    <div class="form-section-head">Anhänge</div>
    ${anhangPlaceholderHtml('notfall', id)}
  `;
  document.getElementById('modal-submit').onclick = saveNotfallEintrag;
  openModal();
  if (id) loadAnhaenge('notfall', id);
};

async function saveNotfallEintrag() {
  const data = {
    titel:      document.getElementById('f-titel').value.trim(),
    kategorie:  document.getElementById('f-kategorie').value,
    prioritaet: parseInt(document.getElementById('f-prioritaet').value),
    verweis:    document.getElementById('f-verweis').value.trim() || null,
    hinweis:    document.getElementById('f-hinweis').value.trim() || null,
    gueltig_bis: document.getElementById('f-gueltig-bis').value || null,
  };
  if (!data.titel) { toast('Titel ist Pflichtfeld.'); return; }
  try {
    if (state.editingId) {
      await api.notfall.update(state.editingId, data);
      toast('Eintrag aktualisiert.');
    } else {
      await api.notfall.create(data);
      toast('Eintrag gespeichert.');
    }
    closeModal();
    state.notfall = await api.notfall.list();
    renderNotfall();
  } catch (e) { toast(e.message); }
}

window.deleteNotfallEintrag = async (id) => {
  const titel = state.notfall.find(x => x.id === id)?.titel ?? '';
  if (!confirm(`Eintrag „${titel}" wirklich löschen?`)) return;
  try {
    await api.notfall.delete(id);
    toast('Eintrag gelöscht.');
    state.notfall = await api.notfall.list();
    renderNotfall();
  } catch (e) { toast(e.message); }
};

// ── Update ──────────────────────────────────────────────────────────────────

window.triggerUpdate = async () => {
  const modal = document.getElementById('update-modal');
  const body  = document.getElementById('update-modal-body');
  const btn   = document.getElementById('update-btn');

  modal.style.display = 'flex';
  setTimeout(() => modal.classList.add('open'), 10);
  body.innerHTML = `
    <div class="update-spinner">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="28" height="28" class="spin">
        <path d="M21 12a9 9 0 11-6.219-8.56"/>
      </svg>
      <span>Update wird geladen…</span>
    </div>`;
  btn.classList.add('loading');

  try {
    const res = await fetch('/api/v1/system/update', { method: 'POST' });
    const data = await res.json();
    const msgClass = data.success ? 'success' : 'error';
    const reloadBtn = (data.success && data.detail)
      ? `<button class="update-reload-btn" onclick="location.reload()">Seite neu laden</button>`
      : '';
    body.innerHTML = `
      <p class="update-result-msg ${msgClass}">${escHtml(data.message)}</p>
      ${data.detail ? `<p class="update-detail">${escHtml(data.detail)}</p>` : ''}
      ${reloadBtn}`;
  } catch (e) {
    body.innerHTML = `<p class="update-result-msg error">Keine Verbindung zur App. Bitte Seite neu laden.</p>`;
  } finally {
    btn.classList.remove('loading');
  }
};

window.triggerPublish = async () => {
  const modal = document.getElementById('update-modal');
  const body  = document.getElementById('update-modal-body');
  const btn   = document.getElementById('publish-btn');

  modal.style.display = 'flex';
  setTimeout(() => modal.classList.add('open'), 10);
  body.innerHTML = `
    <div class="update-spinner">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="28" height="28" class="spin">
        <path d="M21 12a9 9 0 11-6.219-8.56"/>
      </svg>
      <span>Wird veröffentlicht…</span>
    </div>`;
  btn.classList.add('loading');

  try {
    const res  = await fetch('/api/v1/system/publish', { method: 'POST' });
    const data = await res.json();
    const msgClass = data.success ? 'success' : 'error';
    body.innerHTML = `
      <p class="update-result-msg ${msgClass}">${escHtml(data.message)}</p>
      ${data.detail ? `<p class="update-detail">${escHtml(data.detail)}</p>` : ''}`;
  } catch (e) {
    body.innerHTML = `<p class="update-result-msg error">Keine Verbindung zur App. Bitte Seite neu laden.</p>`;
  } finally {
    btn.classList.remove('loading');
  }
};

window.closeUpdateModal = () => {
  const modal = document.getElementById('update-modal');
  modal.classList.remove('open');
  setTimeout(() => { modal.style.display = 'none'; }, 300);
};

// ── ToDo-Liste ───────────────────────────────────────────────────────────────

// Ampelfarben für Priorität / Dringlichkeit
const AMPEL_COLOR = { hoch: '#C0392B', mittel: '#D9A40B', niedrig: '#3E9C5F' };
const PRIO_LABEL  = { hoch: 'Hoch', mittel: 'Mittel', niedrig: 'Niedrig' };

function ampelBadge(prio) {
  const c = AMPEL_COLOR[prio] ?? 'var(--wash-grey)';
  return `<span class="badge ampel-badge" style="color:${c};border-color:${c}">
    <span class="ampel-dot" style="background:${c}"></span>${PRIO_LABEL[prio] ?? prio}</span>`;
}

const TODO_PRIO_LABEL = PRIO_LABEL;
const TODO_ZUSTAEND_LABEL = { ich: 'Ich', ehefrau: 'Ehefrau', beide: 'Beide' };

function renderTodos() {
  const todos = state.todos ?? [];
  const host = document.getElementById('todos-container');
  if (!host) return;

  if (!todos.length) {
    host.innerHTML = '<p class="empty-state">Noch keine Aufgaben erfasst.</p>';
    return;
  }

  const offen    = todos.filter(t => !t.erledigt);
  const erledigt = todos.filter(t => t.erledigt);

  const renderItem = (t) => {
    const overdue = t.faelligkeit && !t.erledigt && new Date(t.faelligkeit) < new Date();
    const fällig  = t.faelligkeit
      ? `<span class="todo-date mono${overdue ? ' overdue' : ''}">${fmt.date(t.faelligkeit)}${overdue ? ' ⚠' : ''}</span>`
      : '';
    return `
      <div class="todo-item${t.erledigt ? ' done' : ''}">
        <button class="todo-check" onclick="toggleTodo(${t.id}, ${!t.erledigt})" title="${t.erledigt ? 'Als offen markieren' : 'Erledigt'}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" width="16" height="16">
            ${t.erledigt ? '<polyline points="20 6 9 17 4 12"/>' : '<rect x="3" y="3" width="18" height="18" rx="2"/>'}
          </svg>
        </button>
        <div class="todo-body">
          <span class="todo-titel">${escapeHtml(t.titel)}</span>
          ${t.notiz ? `<span class="todo-notiz">${escapeHtml(t.notiz)}</span>` : ''}
        </div>
        <div class="todo-meta">
          ${fällig}
          ${ampelBadge(t.prioritaet)}
          <span class="badge">${TODO_ZUSTAEND_LABEL[t.zustaendigkeit] ?? t.zustaendigkeit}</span>
        </div>
        <div class="todo-actions">
          <button class="btn-icon" onclick="openTodoForm(${t.id})" title="Bearbeiten">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="btn-icon danger" onclick="deleteTodo(${t.id})" title="Löschen">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
          </button>
        </div>
      </div>`;
  };

  host.innerHTML = `
    <div class="card todo-card">
      <div class="todo-section-head">Offen (${offen.length})</div>
      ${offen.length ? offen.map(renderItem).join('') : '<p class="todo-empty">Alles erledigt!</p>'}
    </div>
    ${erledigt.length ? `
    <div class="card todo-card" style="margin-top:var(--space-6)">
      <div class="todo-section-head muted">Erledigt (${erledigt.length})</div>
      ${erledigt.map(renderItem).join('')}
    </div>` : ''}`;
}

window.toggleTodo = async function(id, erledigt) {
  try {
    const upd = await api.todos.update(id, { erledigt });
    state.todos = state.todos.map(t => t.id === id ? upd : t);
    renderTodos();
  } catch (e) { toast(e.message); }
};

window.openTodoForm = function(id = null) {
  state.editingId = id;
  const t = id ? state.todos.find(x => x.id === id) : null;
  document.getElementById('modal-title').textContent = id ? 'Aufgabe bearbeiten' : 'Aufgabe hinzufügen';
  document.getElementById('modal-body').innerHTML = `
    <div class="form-group">
      <label class="form-label">Titel <span class="required">*</span></label>
      <input id="f-titel" class="form-input" value="${escapeHtml(t?.titel ?? '')}">
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Priorität</label>
        <select id="f-prio" class="form-input">
          ${['hoch','mittel','niedrig'].map(p => `<option value="${p}"${t?.prioritaet===p?' selected':''}>${TODO_PRIO_LABEL[p]}</option>`).join('')}
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Zuständigkeit</label>
        <select id="f-zustaend" class="form-input">
          ${['ich','ehefrau','beide'].map(z => `<option value="${z}"${t?.zustaendigkeit===z?' selected':''}>${TODO_ZUSTAEND_LABEL[z]}</option>`).join('')}
        </select>
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Fälligkeitsdatum</label>
      <input id="f-faellig" class="form-input" type="date" value="${fmt.dateISO(t?.faelligkeit)}">
    </div>
    <div class="form-group">
      <label class="form-label">Notiz</label>
      <textarea id="f-notiz" class="form-input" rows="3" style="resize:vertical">${escapeHtml(t?.notiz ?? '')}</textarea>
    </div>`;
  document.getElementById('modal-submit').onclick = submitTodoForm;
  openModal();
};

async function submitTodoForm() {
  const data = {
    titel:          document.getElementById('f-titel').value.trim(),
    prioritaet:     document.getElementById('f-prio').value,
    zustaendigkeit: document.getElementById('f-zustaend').value,
    faelligkeit:    document.getElementById('f-faellig').value || null,
    notiz:          document.getElementById('f-notiz').value.trim() || null,
  };
  if (!data.titel) return toast('Bitte Titel ausfüllen.');
  try {
    if (state.editingId) {
      const upd = await api.todos.update(state.editingId, data);
      state.todos = state.todos.map(t => t.id === state.editingId ? upd : t);
      toast('Aufgabe aktualisiert.');
    } else {
      const neu = await api.todos.create(data);
      state.todos.unshift(neu);
      toast('Aufgabe gespeichert.');
    }
    closeModal();
    renderTodos();
  } catch (e) { toast(e.message); }
}

window.deleteTodo = async function(id) {
  const name = state.todos.find(x => x.id === id)?.titel ?? '';
  if (!confirm(`Aufgabe „${name}" wirklich löschen?`)) return;
  try {
    await api.todos.delete(id);
    state.todos = state.todos.filter(x => x.id !== id);
    renderTodos();
    toast('Aufgabe gelöscht.');
  } catch (e) { toast(e.message); }
};




// ── Hausverbrauch ─────────────────────────────────────────────────────────────

const HV_ARTEN = {
  waerme: { titel: 'Wärme je Jahr',  einheit: 'kWh', feld: 'waerme_kwh' },
  strom:  { titel: 'Strom je Jahr',  einheit: 'kWh', feld: 'strom_gesamt_kwh' },
  wasser: { titel: 'Wasser je Jahr', einheit: 'm³',  feld: 'wasser_m3' },
};
let hvArt = 'waerme';

const hvZahl = (v) => (v === null || v === undefined || v === '')
  ? '—'
  : new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(v);

// Strom aufgeteilt in Haushalt, E-Auto und (optional, bis 2024) geschäftlich.
// Was nicht als E-Auto oder geschäftlich erfasst ist, zählt zum Haushalt.
const hvPrivat = (e) => e.strom_gesamt_kwh == null ? null
  : e.strom_gesamt_kwh - (e.strom_geschaeftlich_kwh ?? 0) - (e.strom_eauto_kwh ?? 0) - (e.strom_eauto2_kwh ?? 0);

// Strom beider E-Autos zusammen (null, wenn für keines etwas erfasst ist)
const hvEautoSumme = (e) => (e.strom_eauto_kwh == null && e.strom_eauto2_kwh == null) ? null
  : (e.strom_eauto_kwh ?? 0) + (e.strom_eauto2_kwh ?? 0);

// Jahre aufsteigend sortiert, mit abgeleiteter E-Auto-Summe für Kennzahlen
const hvListe = () => [...(state.hausverbrauch ?? [])]
  .sort((a, b) => a.jahr - b.jahr)
  .map(e => ({ ...e, strom_eauto_summe: hvEautoSumme(e) }));

// Gibt es überhaupt Jahre mit einem zweiten E-Auto?
const hvZweiAutos = (liste) => liste.some(e => e.strom_eauto2_kwh != null);

// Anteil eines Teilwerts am Gesamtstrom in Prozent, z. B. „36 %“
const hvAnteil = (teil, e) => (teil == null || !e.strom_gesamt_kwh) ? ''
  : `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 }).format(teil / e.strom_gesamt_kwh * 100)} %`;

// Veränderung gegenüber dem letzten Jahr davor, das für dieses Feld einen Wert hat
function hvVorjahr(liste, idx, feld) {
  for (let i = idx - 1; i >= 0; i--) {
    if (liste[i][feld] != null) return liste[i];
  }
  return null;
}

function hvDeltaHtml(akt, vor) {
  if (akt == null || vor == null || !vor) return '';
  const pct = (akt - vor) / vor * 100;
  const cls = pct > 0.05 ? 'hv-delta--mehr' : pct < -0.05 ? 'hv-delta--weniger' : '';
  const sign = pct > 0 ? '+' : pct < 0 ? '−' : '±';
  return `<span class="hv-delta ${cls}">${sign}${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(Math.abs(pct))} %</span>`;
}

function hvKennzahl(liste, feld, label, einheit, zusatz = null) {
  const mitWert = liste.filter(e => e[feld] != null);
  if (!mitWert.length) {
    return `<div class="stat-card"><div class="label">${label}</div><div class="value">—</div></div>`;
  }
  const letzt = mitWert[mitWert.length - 1];
  const vor   = mitWert.length > 1 ? mitWert[mitWert.length - 2] : null;
  const schnitt = mitWert.reduce((s, e) => s + Number(e[feld]), 0) / mitWert.length;
  return `
    <div class="stat-card">
      <div class="label">${label} ${letzt.jahr}</div>
      <div class="value">${hvZahl(letzt[feld])} <span class="hv-einheit">${einheit}</span></div>
      <div class="hint mono">
        ${vor ? `${hvDeltaHtml(letzt[feld], vor[feld])} ggü. ${vor.jahr}` : ''}
        ${zusatz ? `<span class="hv-schnitt">${zusatz(letzt)}</span>` : ''}
        <span class="hv-schnitt">Ø ${mitWert.length} Jahre: ${hvZahl(Math.round(schnitt))} ${einheit}</span>
      </div>
    </div>`;
}

function renderHausverbrauch() {
  const liste = hvListe();
  const zweiAutos = hvZweiAutos(liste);

  const letztesStromjahr = liste.filter(e => e.strom_gesamt_kwh != null).pop();
  document.getElementById('hv-kpis').innerHTML =
    hvKennzahl(liste, 'waerme_kwh', 'Wärme', 'kWh') +
    hvKennzahl(liste, 'strom_gesamt_kwh', 'Strom gesamt', 'kWh') +
    (liste.some(e => e.strom_eauto_summe != null)
      ? hvKennzahl(liste, 'strom_eauto_summe', zweiAutos ? 'Strom E-Autos' : 'Strom E-Auto', 'kWh',
          (e) => `${hvAnteil(e.strom_eauto_summe, e)} vom Strom`) : '') +
    (letztesStromjahr?.strom_geschaeftlich_kwh != null
      ? hvKennzahl(liste, 'strom_geschaeftlich_kwh', 'Strom geschäftlich', 'kWh') : '') +
    hvKennzahl(liste, 'wasser_m3', 'Wasser', 'm³');

  document.getElementById('hv-th-eauto').textContent = zweiAutos ? 'davon E-Auto 1' : 'davon E-Auto';
  document.getElementById('hv-th-eauto2').style.display = zweiAutos ? '' : 'none';
  const tbody = document.getElementById('hausverbrauch-tbody');
  if (!liste.length) {
    tbody.innerHTML = '<tr><td colspan="${zweiAutos ? 10 : 9}" class="text-muted" style="text-align:center;padding:2rem">Noch keine Jahre erfasst</td></tr>';
  } else {
    const zelle = (idx, feld) => {
      const e = liste[idx];
      const vor = hvVorjahr(liste, idx, feld);
      return `<td class="right mono">${hvZahl(e[feld])}${e[feld] != null && vor ? `<br>${hvDeltaHtml(e[feld], vor[feld])}` : ''}</td>`;
    };
    tbody.innerHTML = liste.map((e, idx) => ({ e, idx })).reverse().map(({ e, idx }) => `
      <tr>
        <td class="mono"><strong>${e.jahr}</strong></td>
        ${zelle(idx, 'waerme_kwh')}
        ${zelle(idx, 'strom_gesamt_kwh')}
        ${zelle(idx, 'strom_eauto_kwh')}
        ${zweiAutos ? zelle(idx, 'strom_eauto2_kwh') : ''}
        ${zelle(idx, 'strom_geschaeftlich_kwh')}
        <td class="right mono">${hvZahl(hvPrivat(e))}</td>
        ${zelle(idx, 'wasser_m3')}
        <td class="text-muted">${escapeHtml(e.notiz ?? '')}</td>
        <td class="right">
          <button class="btn-icon" onclick="openHausverbrauchForm(${e.id})" title="Bearbeiten">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="btn-icon danger" onclick="deleteHausverbrauch(${e.id})" title="Löschen">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
          </button>
        </td>
      </tr>`).join('');
  }

  renderHausverbrauchChart(liste);
}

function renderHausverbrauchChart(liste) {
  const art = HV_ARTEN[hvArt];
  document.getElementById('hv-chart-title').textContent = art.titel;
  document.getElementById('hv-chart-subtitle').textContent =
    hvArt === 'strom' ? 'kWh · Haushalt, E-Auto und Geschäft gestapelt · gestrichelt: Durchschnitt gesamt'
                      : `${art.einheit} · gestrichelt: Durchschnitt`;
  document.querySelectorAll('.hv-switch-btn').forEach(b => {
    const an = b.dataset.hvArt === hvArt;
    b.classList.toggle('active', an);
    b.setAttribute('aria-selected', an ? 'true' : 'false');
  });

  const mitWert = liste.filter(e => e[art.feld] != null);
  if (!chartEmptyState('chart-hausverbrauch', mitWert.length === 0, 'Für diese Verbrauchsart sind noch keine Werte erfasst.')) {
    if (state.charts.hausverbrauch) { state.charts.hausverbrauch.destroy(); state.charts.hausverbrauch = null; }
    return;
  }
  if (state.charts.hausverbrauch) state.charts.hausverbrauch.destroy();

  const theme = chartTheme();
  const labels = liste.map(e => String(e.jahr));
  const schnitt = mitWert.reduce((s, e) => s + Number(e[art.feld]), 0) / mitWert.length;
  const mono = { family: "'JetBrains Mono', monospace", size: 10 };

  const datasets = [];
  if (hvArt === 'strom') {
    // Nicht zugeordneter Strom zählt zum Haushalt
    datasets.push({
      label: 'Haushalt',
      data: liste.map(hvPrivat),
      backgroundColor: '#4DA8E0', stack: 's', borderRadius: 2,
    });
    const zweiAutos = hvZweiAutos(liste);
    if (liste.some(e => e.strom_eauto_kwh != null)) {
      datasets.push({
        label: zweiAutos ? 'E-Auto 1' : 'E-Auto',
        data: liste.map(e => e.strom_eauto_kwh),
        backgroundColor: '#4ADE80', stack: 's', borderRadius: 2,
      });
    }
    if (zweiAutos) {
      datasets.push({
        label: 'E-Auto 2',
        data: liste.map(e => e.strom_eauto2_kwh),
        backgroundColor: '#15803D', stack: 's', borderRadius: 2,
      });
    }
    if (liste.some(e => e.strom_geschaeftlich_kwh != null)) {
      datasets.push({
        label: 'Geschäftlich',
        data: liste.map(e => e.strom_geschaeftlich_kwh),
        backgroundColor: '#F0A030', stack: 's', borderRadius: 2,
      });
    }
  } else {
    datasets.push({
      label: hvArt === 'waerme' ? 'Wärme' : 'Wasser',
      data: liste.map(e => e[art.feld]),
      backgroundColor: hvArt === 'waerme' ? theme.accent : '#4DA8E0',
      borderRadius: 2,
    });
  }
  datasets.push({
    type: 'line',
    label: 'Durchschnitt',
    data: labels.map(() => Math.round(schnitt)),
    borderColor: theme.grey,
    borderDash: [5, 5],
    borderWidth: 1.5,
    pointRadius: 0,
    pointHoverRadius: 0,
  });

  state.charts.hausverbrauch = new Chart(document.getElementById('chart-hausverbrauch').getContext('2d'), {
    type: 'bar',
    data: { labels, datasets },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          display: hvArt === 'strom',
          labels: { font: mono, color: theme.grey, boxWidth: 10, filter: (it) => it.text !== 'Durchschnitt' },
        },
        tooltip: {
          bodyFont: mono,
          filter: (it) => it.raw != null,
          callbacks: {
            label: (ctx) => {
              const basis = ` ${ctx.dataset.label}: ${hvZahl(ctx.raw)} ${art.einheit}`;
              const anteil = hvArt === 'strom' && ctx.dataset.type !== 'line'
                ? hvAnteil(ctx.raw, liste[ctx.dataIndex]) : '';
              return anteil ? `${basis} (${anteil})` : basis;
            },
          },
        },
      },
      scales: {
        x: { stacked: true, ticks: { font: mono, color: theme.grey }, grid: { display: false } },
        y: {
          stacked: true,
          beginAtZero: true,
          ticks: { font: mono, color: theme.grey, callback: (v) => hvZahl(v) },
          grid: { color: theme.grid },
          border: { dash: [4, 4] },
        },
      },
    },
  });
}

document.addEventListener('click', (ev) => {
  const btn = ev.target.closest('.hv-switch-btn');
  if (!btn) return;
  hvArt = btn.dataset.hvArt;
  renderHausverbrauchChart(hvListe());
});

window.openHausverbrauchForm = function(id = null) {
  state.editingId = id;
  const e = id ? state.hausverbrauch.find(x => x.id === id) : null;
  const jahre = state.hausverbrauch.map(x => x.jahr);
  const vorschlag = e?.jahr ?? (jahre.length ? Math.max(...jahre) + 1 : new Date().getFullYear() - 1);
  const wert = (v) => v ?? '';
  const mitGesch = e?.strom_geschaeftlich_kwh != null;
  const mitAuto2 = e?.strom_eauto2_kwh != null;
  document.getElementById('modal-title').textContent = id ? `Verbrauch ${e.jahr} bearbeiten` : 'Jahresverbrauch erfassen';
  document.getElementById('modal-body').innerHTML = `
    <div class="form-group">
      <label class="form-label">Jahr <span class="required">*</span></label>
      <input id="f-hv-jahr" class="form-input mono" type="number" step="1" value="${vorschlag}">
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Wärme (kWh)</label>
        <input id="f-hv-waerme" class="form-input mono" type="number" min="0" step="any" value="${wert(e?.waerme_kwh)}">
      </div>
      <div class="form-group">
        <label class="form-label">Wasser (m³)</label>
        <input id="f-hv-wasser" class="form-input mono" type="number" min="0" step="any" value="${wert(e?.wasser_m3)}">
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Strom (kWh)</label>
      <input id="f-hv-strom" class="form-input mono" type="number" min="0" step="any" value="${wert(e?.strom_gesamt_kwh)}">
    </div>
    <div class="form-group">
      <label class="form-label">davon E-Auto (kWh)</label>
      <input id="f-hv-strom-eauto" class="form-input mono" type="number" min="0" step="any" value="${wert(e?.strom_eauto_kwh)}" placeholder="z. B. Wallbox-Zähler">
    </div>
    <div class="form-group">
      <label style="display:flex;align-items:center;gap:0.5rem;cursor:pointer">
        <input id="f-hv-eauto2-an" type="checkbox" ${mitAuto2 ? 'checked' : ''}
          onchange="document.getElementById('f-hv-eauto2-row').style.display=this.checked?'block':'none'">
        Zweites E-Auto erfassen
      </label>
    </div>
    <div id="f-hv-eauto2-row" class="form-group" style="display:${mitAuto2 ? 'block' : 'none'}">
      <label class="form-label">davon E-Auto 2 (kWh)</label>
      <input id="f-hv-strom-eauto2" class="form-input mono" type="number" min="0" step="any" value="${wert(e?.strom_eauto2_kwh)}">
    </div>
    <div class="form-group">
      <label style="display:flex;align-items:center;gap:0.5rem;cursor:pointer">
        <input id="f-hv-gesch-an" type="checkbox" ${mitGesch ? 'checked' : ''}
          onchange="document.getElementById('f-hv-gesch-row').style.display=this.checked?'block':'none'">
        Geschäftlichen Anteil erfassen
      </label>
    </div>
    <div id="f-hv-gesch-row" class="form-group" style="display:${mitGesch ? 'block' : 'none'}">
      <label class="form-label">davon geschäftlich (kWh)</label>
      <input id="f-hv-strom-gesch" class="form-input mono" type="number" min="0" step="any" value="${wert(e?.strom_geschaeftlich_kwh)}">
    </div>
    <p class="form-hint">Leere Felder bleiben offen und können später ergänzt werden.</p>
    <div class="form-group">
      <label class="form-label">Notiz</label>
      <input id="f-hv-notiz" class="form-input" value="${escapeHtml(e?.notiz ?? '')}" placeholder="z. B. neue Heizung, Zählertausch">
    </div>`;
  document.getElementById('modal-submit').onclick = submitHausverbrauchForm;
  openModal();
};

async function submitHausverbrauchForm() {
  const num = (id) => {
    const v = document.getElementById(id).value.trim();
    return v === '' ? null : Number(v);
  };
  const data = {
    jahr:                    num('f-hv-jahr'),
    waerme_kwh:              num('f-hv-waerme'),
    strom_gesamt_kwh:        num('f-hv-strom'),
    strom_eauto_kwh:         num('f-hv-strom-eauto'),
    strom_eauto2_kwh:        document.getElementById('f-hv-eauto2-an').checked ? num('f-hv-strom-eauto2') : null,
    strom_geschaeftlich_kwh: document.getElementById('f-hv-gesch-an').checked ? num('f-hv-strom-gesch') : null,
    wasser_m3:               num('f-hv-wasser'),
    notiz:                   document.getElementById('f-hv-notiz').value.trim() || null,
  };
  if (!data.jahr) return toast('Bitte das Jahr angeben.');
  if (data.strom_gesamt_kwh != null
      && (data.strom_geschaeftlich_kwh ?? 0) + (data.strom_eauto_kwh ?? 0) + (data.strom_eauto2_kwh ?? 0) > data.strom_gesamt_kwh) {
    return toast('E-Autos und geschäftlicher Strom zusammen können nicht größer sein als der Gesamtverbrauch.');
  }
  try {
    if (state.editingId) {
      const upd = await api.hausverbrauch.update(state.editingId, data);
      state.hausverbrauch = state.hausverbrauch.map(x => x.id === state.editingId ? upd : x);
      toast(`Verbrauch ${upd.jahr} aktualisiert.`);
    } else {
      const neu = await api.hausverbrauch.create(data);
      state.hausverbrauch.push(neu);
      toast(`Verbrauch ${neu.jahr} gespeichert.`);
    }
    closeModal();
    renderHausverbrauch();
  } catch (e) { toast(e.message); }
}

window.deleteHausverbrauch = async function(id) {
  const jahr = state.hausverbrauch.find(x => x.id === id)?.jahr ?? '';
  if (!confirm(`Verbrauch ${jahr} wirklich löschen?`)) return;
  try {
    await api.hausverbrauch.delete(id);
    state.hausverbrauch = state.hausverbrauch.filter(x => x.id !== id);
    renderHausverbrauch();
    toast(`Verbrauch ${jahr} gelöscht.`);
  } catch (e) { toast(e.message); }
};


// ── Rentenplanung ─────────────────────────────────────────────────────────────

const RP_SCHICHTEN = {
  gesetzlich:  { label: 'Gesetzliche Rente',            farbe: '#4DA8E0' },
  basis:       { label: 'Basisrente / Pension',         farbe: '#A880D8' },
  betrieblich: { label: 'Betriebliche Altersvorsorge',  farbe: '#6DC44E' },
  privat:      { label: 'Private Vorsorge',             farbe: '#F0A030' },
  sonstige:    { label: 'Sonstiges',                    farbe: '#C09060' },
};
const RP_PERSON = { ich: 'Ich', ehefrau: 'Ehefrau' };

// Steuer-, KV- und Wertbasis-Optionen — Standardwerte spiegeln backend/services/rente.py
const RP_STEUER_RENTE = {
  kohorte:       'Besteuerungsanteil (gesetzl. Rente, Rürup)',
  voll:          'voll steuerpflichtig (bAV, Riester, Pension)',
  ertragsanteil: 'Ertragsanteil (private Rente)',
  keine:         'steuerfrei',
};
const RP_STEUER_KAPITAL = {
  halbeinkuenfte: 'Halber Ertrag (LV nach 12 J. und ab 62)',
  abgeltung:      'Abgeltungsteuer auf den Ertrag',
  fuenftel:       'voll, Fünftelregelung (bAV-Kapital)',
  keine:          'steuerfrei',
};
const RP_KV = {
  rente:      'wie gesetzliche Rente (halber KV-Satz)',
  versorgung: 'Versorgungsbezug (voller Satz, Freibetrag)',
  keine:      'beitragsfrei (in der KVdR)',
};
const RP_WERTBASIS = {
  heute:   'heutige Kaufkraft (wächst mit Inflation)',
  nominal: 'fester Euro-Betrag zum Beginn',
};
const RP_STD_STEUER   = { gesetzlich: 'kohorte', basis: 'kohorte', betrieblich: 'voll', privat: 'ertragsanteil', sonstige: 'keine' };
const RP_STD_STEUER_K = { gesetzlich: 'keine', basis: 'keine', betrieblich: 'fuenftel', privat: 'halbeinkuenfte', sonstige: 'keine' };
const RP_STD_KV       = { gesetzlich: 'rente', basis: 'keine', betrieblich: 'versorgung', privat: 'keine', sonstige: 'keine' };
const RP_STD_BASIS    = { gesetzlich: 'heute', basis: 'heute', betrieblich: 'nominal', privat: 'nominal', sonstige: 'heute' };
const RP_KV_STATUS    = { kvdr: 'KVdR (Pflicht)', freiwillig: 'Freiwillig gesetzl.', privat: 'Privat' };

let rpPrognose = null;
let rpRenderLauf = 0;
let rpBasis = 'real';

const rpMonat = (iso) => iso
  ? new Date(iso).toLocaleDateString('de-DE', { month: '2-digit', year: 'numeric' }) : '—';
const rpPct = (v) => `${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 }).format(Number(v ?? 0))} %`;
const rpAlter = (j, m) => `${j} J.${m ? ` ${m} M.` : ''}`;
const rpSteuerart = (b) => b.steuerart
  ?? (b.auszahlung === 'kapital' ? RP_STD_STEUER_K : RP_STD_STEUER)[b.schicht] ?? 'keine';
const rpKvArt = (b) => b.kv_art ?? RP_STD_KV[b.schicht] ?? 'keine';
const rpWertbasis = (b) => b.wertbasis ?? RP_STD_BASIS[b.schicht] ?? 'nominal';

async function renderRente() {
  const lauf = ++rpRenderLauf;
  const { einstellungen, bausteine } = state.rente;
  renderRenteTabelle();
  try {
    const prog = await api.rente.prognose({ einstellungen: einstellungen ?? {}, bausteine });
    if (lauf !== rpRenderLauf) return;   // ein neuerer Aufruf ist schon unterwegs
    rpPrognose = prog;
  } catch (e) { toast(e.message); return; }
  renderRenteTabelle();
  renderRenteKpis();
  renderRenteEreignisse();
  renderRenteChart();
  renderRenteSzenarien();
  renderRenteHinterbliebene();
  renderRenteMonteCarlo(lauf);
}

function renderRenteKpis() {
  const p = rpPrognose;
  document.getElementById('rp-hinweise').innerHTML = (p.hinweise ?? [])
    .map(h => `<div class="rp-hinweis">${escapeHtml(h)}</div>`).join('');
  const el = document.getElementById('rp-kpis');
  const k = p.kennzahlen;
  if (!k) { el.innerHTML = ''; return; }
  const e = state.rente.einstellungen ?? {};

  const personKarte = (key) => {
    const pe = p.personen[key];
    if (!pe) return '';
    const rag = pe.eintritt_jahre === pe.regelaltersgrenze_jahre && pe.eintritt_monate === pe.regelaltersgrenze_monate;
    return `
      <div class="stat-card stat-card--grey">
        <div class="label">Rentenbeginn ${key === 'ich' ? 'ich' : 'Ehefrau'}</div>
        <div class="value">${rpMonat(pe.rentenbeginn)}</div>
        <div class="hint mono">mit ${rpAlter(pe.eintritt_jahre, pe.eintritt_monate)}
          ${rag ? '· Regelaltersgrenze' : `<span class="rp-sub">Regelaltersgrenze ${rpAlter(pe.regelaltersgrenze_jahre, pe.regelaltersgrenze_monate)} (${rpMonat(pe.regelaltersgrenze_beginn)})</span>`}
        </div>
      </div>`;
  };

  const luecke = Number(k.luecke_monatlich);
  const ueber  = Number(k.ueberschuss_monatlich);
  const bedarf = Number(k.bedarf_monatlich);
  const jahre = Math.round(k.laufzeit_monate / 12);
  el.innerHTML =
    personKarte('ich') + personKarte('ehefrau') + `
    <div class="stat-card stat-card--blue">
      <div class="label">Netto mtl. ${k.jahr}</div>
      <div class="value">${fmt.eurKurz(k.netto_monatlich)}</div>
      <div class="hint mono">
        <span class="rp-sub">brutto ${fmt.eurKurz(k.brutto_monatlich)} · Steuer ${fmt.eurKurz(k.steuer_monatlich)} · KV/PV ${fmt.eurKurz(k.kv_monatlich)}</span>
        <span class="rp-sub">heutige Kaufkraft · nominal brutto ${fmt.eurKurz(k.brutto_nominal_monatlich)}</span>
      </div>
    </div>
    <div class="stat-card ${!bedarf ? 'stat-card--grey' : luecke > 0 ? 'stat-card--red' : 'stat-card--green'}">
      <div class="label">${luecke > 0 || !bedarf ? 'Rentenlücke mtl.' : 'Überschuss mtl.'}</div>
      <div class="value">${bedarf ? fmt.eurKurz(luecke > 0 ? luecke : ueber) : '—'}</div>
      <div class="hint mono">${bedarf
        ? `Bedarf netto ${fmt.eurKurz(bedarf)}${k.deckungsquote_pct != null ? `<span class="rp-sub">Renten decken ${Math.round(k.deckungsquote_pct)} %</span>` : ''}`
        : 'Bedarf in den Eckdaten eintragen'}</div>
    </div>
    <div class="stat-card ${luecke > 0 ? 'stat-card--gold' : 'stat-card--grey'}">
      <div class="label">Kapitalbedarf</div>
      <div class="value">${fmt.eurKurz(k.kapitalbedarf)}</div>
      <div class="hint mono">für ${jahre} Jahre · ${rpPct(e.entnahme_zins_pct)} Zins, real ${rpPct(k.realzins_pct)}
        ${Number(k.kapital_aus_auszahlungen) > 0 ? `<span class="rp-sub">nach Kapitalauszahlungen (netto) noch ${fmt.eurKurz(k.kapital_restbedarf)}</span>` : ''}
      </div>
    </div>` + rpVermoegenKarte();
}

function rpVermoegenKarte() {
  const neutral = rpPrognose.szenarien?.vermoegen?.find(v => v.name === 'neutral');
  if (!neutral) return '';
  const e = state.rente.einstellungen ?? {};
  const ok = !neutral.erschoepft_alter;
  return `
    <div class="stat-card ${ok ? 'stat-card--green' : 'stat-card--red'}">
      <div class="label">Vermögen reicht</div>
      <div class="value">${ok ? `bis ${e.planungsende_alter ?? 95}+` : `bis ${neutral.erschoepft_alter}`}</div>
      <div class="hint mono">bei ${rpPct(neutral.rendite_pct)} Rendite
        <span class="rp-sub">${ok ? `Rest mit ${e.planungsende_alter ?? 95}: ${fmt.eurKurz(neutral.rest_ende)}` : `ab ${rpMonat(neutral.erschoepft)} aufgebraucht`}</span>
      </div>
    </div>`;
}

function renderRenteEreignisse() {
  const ol = document.getElementById('rp-ereignisse');
  const ev = rpPrognose.ereignisse ?? [];
  if (!ev.length) { ol.innerHTML = '<li class="text-muted">Noch keine Meilensteine</li>'; return; }
  const kapital = Object.fromEntries((rpPrognose.kapitalauszahlungen ?? []).map(k => [`${k.datum}|${k.bezeichnung}`, k]));
  const geb = {
    ich: state.rente.einstellungen?.geburtsdatum_ich,
    ehefrau: state.rente.einstellungen?.geburtsdatum_ehefrau,
  };
  const alterBei = (person, datum) => {
    if (!geb[person]) return '';
    const g = new Date(geb[person]), d = new Date(datum);
    let a = d.getFullYear() - g.getFullYear();
    if (d.getMonth() < g.getMonth() || (d.getMonth() === g.getMonth() && d.getDate() < g.getDate())) a--;
    return ` · ${RP_PERSON[person]} ${a} J.`;
  };
  ol.innerHTML = ev.map(e => {
    const ka = e.art === 'kapital' ? kapital[`${e.datum}|${e.titel.replace('Kapitalauszahlung ', '')}`] : null;
    return `
    <li class="rp-ev--${e.art}">
      <div class="rp-ev-datum">${rpMonat(e.datum)}${alterBei(e.person, e.datum)}</div>
      <div class="rp-ev-titel">${escapeHtml(e.titel)}</div>
      ${e.betrag != null ? `<div class="rp-ev-betrag">${fmt.eur(e.betrag)}${ka ? ` · netto ${fmt.eurKurz(ka.netto_real)} heute` : ''}</div>` : ''}
    </li>`;
  }).join('');
}

function renderRenteTabelle() {
  const tbody = document.getElementById('rp-tbody');
  const liste = state.rente.bausteine ?? [];
  if (!liste.length) {
    tbody.innerHTML = '<tr><td colspan="10" class="text-muted" style="text-align:center;padding:2rem">Noch keine Rentenbausteine erfasst</td></tr>';
    return;
  }
  const beginnVon = (b) => {
    if (b.beginn) return rpMonat(b.beginn);
    const p = rpPrognose?.personen?.[b.person];
    return p ? `${rpMonat(p.rentenbeginn)}<span class="rp-sub">mit Rentenbeginn</span>` : 'mit Rentenbeginn';
  };
  const kurz = { kohorte: 'Besteuerungsanteil', voll: 'voll steuerpflichtig', ertragsanteil: 'Ertragsanteil',
                 keine: 'steuerfrei', halbeinkuenfte: 'halber Ertrag', abgeltung: 'Abgeltungsteuer', fuenftel: 'Fünftelregelung' };
  const kvKurz = { rente: 'KV halb', versorgung: 'KV Versorgungsbezug', keine: 'KV-frei' };
  const vorEinemJahr = new Date(); vorEinemJahr.setFullYear(vorEinemJahr.getFullYear() - 1);
  const stand = (b) => !b.stand_datum ? '—'
    : new Date(b.stand_datum) < vorEinemJahr
      ? `<span class="rp-alt" title="Älter als ein Jahr — neue Standmitteilung eintragen">${fmt.date(b.stand_datum)}</span>`
      : fmt.date(b.stand_datum);
  const sortiert = [...liste].sort((a, b) =>
    Object.keys(RP_PERSON).indexOf(a.person) - Object.keys(RP_PERSON).indexOf(b.person) ||
    Object.keys(RP_SCHICHTEN).indexOf(a.schicht) - Object.keys(RP_SCHICHTEN).indexOf(b.schicht));
  tbody.innerHTML = sortiert.map(b => {
    const s = RP_SCHICHTEN[b.schicht] ?? RP_SCHICHTEN.sonstige;
    const rente = b.auszahlung === 'rente';
    return `
      <tr>
        <td><strong>${escapeHtml(b.bezeichnung)}</strong>
          ${b.anbieter || b.vertragsnummer ? `<span class="rp-sub">${escapeHtml([b.anbieter, b.vertragsnummer].filter(Boolean).join(' · '))}</span>` : ''}</td>
        <td>${RP_PERSON[b.person]}</td>
        <td><span class="rp-schicht-dot" style="background:${s.farbe}"></span>${s.label}
          <span class="rp-sub">${kurz[rpSteuerart(b)]}${rente || rpKvArt(b) === 'versorgung' ? ` · ${kvKurz[rpKvArt(b)]}` : ''}</span></td>
        <td class="right mono">${rente ? fmt.eur(b.rente_monatlich) : '—'}
          ${rente ? `<span class="rp-sub">${rpWertbasis(b) === 'heute' ? 'heutiger Wert' : 'fester Betrag'}</span>` : ''}</td>
        <td class="right mono">${rente && b.rente_garantiert_monatlich != null ? fmt.eur(b.rente_garantiert_monatlich) : '—'}</td>
        <td class="right mono">${rente ? '—' : fmt.eur(b.kapital_betrag)}
          ${!rente && Number(b.eingezahlte_beitraege) ? `<span class="rp-sub">Beiträge ${fmt.eurKurz(b.eingezahlte_beitraege)}</span>` : ''}</td>
        <td class="mono">${beginnVon(b)}${b.ende ? `<span class="rp-sub">bis ${rpMonat(b.ende)}</span>` : ''}</td>
        <td class="right mono">${rente && Number(b.dynamik_pct) ? `${rpPct(b.dynamik_pct)} p. a.` : '—'}</td>
        <td class="mono">${stand(b)}</td>
        <td class="right">
          <button class="btn-icon" onclick="openRentenbausteinForm(${b.id})" title="Bearbeiten">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
          </button>
          <button class="btn-icon danger" onclick="deleteRentenbaustein(${b.id})" title="Löschen">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4h6v2"/></svg>
          </button>
        </td>
      </tr>`;
  }).join('');
}

function renderRenteChart() {
  const p = rpPrognose;
  if (!p) return;
  const nominal = rpBasis === 'nominal';
  document.querySelectorAll('.rp-switch-btn[data-rp-basis]').forEach(b => {
    const an = b.dataset.rpBasis === rpBasis;
    b.classList.toggle('active', an);
    b.setAttribute('aria-selected', an ? 'true' : 'false');
  });
  const bausteine = state.rente.bausteine ?? [];
  const renten = bausteine.filter(b => b.auszahlung === 'rente');
  // Erst ab dem Jahr vor der ersten Zahlung zeigen — davor sind alle Balken leer
  const erstesJahr = p.jahre.findIndex(z => Number(z.summe) > 0 || Number(z.bedarf) > 0);
  const zeilen = erstesJahr < 0 ? [] : p.jahre.slice(Math.max(0, erstesJahr - 1));
  const erwerb = zeilen.filter(z => z.erwerbsphase && Number(z.summe) > 0).length;
  document.getElementById('rp-chart-subtitle').textContent =
    `€ je Monat (Ø im Jahr) · ${nominal ? 'nominal, mit Inflation' : 'in heutiger Kaufkraft'} · Linie: netto, gestrichelt: Bedarf`
    + (erwerb ? ' · vor vollem Ruhestand ohne Arbeitseinkommen gerechnet' : '');
  if (!chartEmptyState('chart-rente', !zeilen.length, p.kennzahlen ? 'Noch keine laufenden Renten erfasst.' : 'Eckdaten fehlen: Geburtsdatum eintragen.')) {
    if (state.charts.rente) { state.charts.rente.destroy(); state.charts.rente = null; }
    return;
  }
  if (state.charts.rente) state.charts.rente.destroy();

  const wert = (z, v) => Number(v) * (nominal ? Number(z.faktor) : 1);
  const theme = chartTheme();
  const mono = { family: "'JetBrains Mono', monospace", size: 10 };
  const labels = zeilen.map(z => String(z.jahr));
  const datasets = Object.entries(RP_SCHICHTEN)
    .filter(([key]) => renten.some(b => b.schicht === key))
    .map(([key, s]) => ({
      label: s.label,
      data: zeilen.map(z => wert(z, renten.filter(b => b.schicht === key)
        .reduce((sum, b) => sum + Number(z.quellen[b.id] ?? 0), 0))),
      backgroundColor: s.farbe,
      stack: 's',
      borderRadius: 2,
      order: 2,
    }));
  datasets.push({
    type: 'line', label: 'Netto', stack: 'netto',
    data: zeilen.map(z => Number(z.summe) ? wert(z, z.netto) : null),
    borderColor: theme.text, borderWidth: 1.75, pointRadius: 0, pointHoverRadius: 3, order: 1,
  });
  if (zeilen.some(z => Number(z.bedarf) > 0)) {
    datasets.push({
      type: 'line', label: 'Bedarf', stack: 'bedarf',
      data: zeilen.map(z => Number(z.bedarf) ? wert(z, z.bedarf) : null),
      borderColor: theme.accent, borderDash: [5, 5], borderWidth: 1.5,
      pointRadius: 0, pointHoverRadius: 0, stepped: true, order: 0,
    });
  }
  const alterText = (i) => Object.entries(zeilen[i].alter)
    .map(([k, a]) => `${RP_PERSON[k]} ${a}`).join(' · ');

  state.charts.rente = new Chart(document.getElementById('chart-rente').getContext('2d'), {
    type: 'bar',
    data: { labels, datasets },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { labels: { font: mono, color: theme.grey, boxWidth: 10 } },
        tooltip: {
          bodyFont: mono,
          footerFont: mono,
          filter: (it) => it.raw != null && it.raw !== 0,
          callbacks: {
            title: (items) => `${items[0].label} · ${alterText(items[0].dataIndex)}`,
            label: (ctx) => ` ${ctx.dataset.label}: ${fmt.eurKurz(ctx.raw)}`,
            footer: (items) => {
              const z = zeilen[items[0].dataIndex];
              const luecke = Number(z.luecke);
              return [
                `Brutto ${fmt.eurKurz(wert(z, z.summe))} − Steuer ${fmt.eurKurz(wert(z, z.steuer))} − KV/PV ${fmt.eurKurz(wert(z, z.kv))}`,
                ...(luecke > 0 ? [`Lücke: ${fmt.eurKurz(wert(z, luecke))}`] : []),
              ];
            },
          },
        },
      },
      scales: {
        x: { stacked: true, ticks: { font: mono, color: theme.grey, maxRotation: 0, autoSkipPadding: 8 }, grid: { display: false } },
        y: {
          stacked: true, beginAtZero: true,
          ticks: { font: mono, color: theme.grey, callback: (v) => fmt.eurKurz(v) },
          grid: { color: theme.grid }, border: { dash: [4, 4] },
        },
      },
    },
  });
}

document.addEventListener('click', (ev) => {
  const btn = ev.target.closest('.rp-switch-btn');
  if (!btn) return;
  if (btn.dataset.rpBasis) { rpBasis = btn.dataset.rpBasis; renderRenteChart(); }
  if (btn.dataset.rpPerson) { rpBeginnPerson = btn.dataset.rpPerson; renderRenteBeginnTabelle(); }
  if (btn.dataset.rpTod) { rpHbPerson = btn.dataset.rpTod; renderRenteHinterbliebene(); }
});

// ── Szenarien ──

const RP_SZ_FARBE = { pessimistisch: '#F87171', neutral: '#4DA8E0', optimistisch: '#4ADE80' };
const RP_SZ_LABEL = { pessimistisch: 'Pessimistisch', neutral: 'Neutral', optimistisch: 'Optimistisch' };
let rpBeginnPerson = 'ich';

const rpPlanEnde = () => state.rente.einstellungen?.planungsende_alter ?? 95;
const rpReicht = (alter, rest) => alter
  ? `<span class="rp-warn">bis Alter ${alter}</span>`
  : `<span class="rp-ok">bis ${rpPlanEnde()}+</span><span class="rp-sub">Rest ${fmt.eurKurz(rest)}</span>`;

function renderRenteSzenarien() {
  const sz = rpPrognose?.szenarien;
  const box = document.getElementById('rp-szenarien');
  if (!sz?.vermoegen) { box.style.display = 'none'; return; }
  box.style.display = '';

  document.getElementById('rp-vermoegen-szenarien').innerHTML = sz.vermoegen.map(v => `
    <div class="rp-szen" style="border-left-color:${RP_SZ_FARBE[v.name]}">
      <div class="rp-szen-name">${RP_SZ_LABEL[v.name]} · ${rpPct(v.rendite_pct)} p. a.</div>
      <div class="rp-szen-wert">${v.erschoepft_alter ? `reicht bis ${v.erschoepft_alter}` : `reicht bis ${rpPlanEnde()}+`}</div>
      <div class="rp-szen-detail">bei Rentenbeginn ${fmt.eurKurz(v.bei_rentenbeginn)}
        · ${v.erschoepft_alter ? `leer ab ${rpMonat(v.erschoepft)}` : `Rest ${fmt.eurKurz(v.rest_ende)}`}</div>
    </div>`).join('');

  renderRenteVermoegenChart(sz.vermoegen);
  renderRenteBeginnTabelle();
  renderRenteKapitalwahl(sz.kapitalwahl ?? []);
}

function renderRenteVermoegenChart(szenarien) {
  if (state.charts.renteVermoegen) state.charts.renteVermoegen.destroy();
  const theme = chartTheme();
  const mono = { family: "'JetBrains Mono', monospace", size: 10 };
  const labels = szenarien[0].jahre.map(j => String(j.jahr));
  const geb = new Date(state.rente.einstellungen?.geburtsdatum_ich).getFullYear();
  state.charts.renteVermoegen = new Chart(document.getElementById('chart-rente-vermoegen').getContext('2d'), {
    type: 'line',
    data: {
      labels,
      datasets: szenarien.map(v => ({
        label: `${RP_SZ_LABEL[v.name]} (${rpPct(v.rendite_pct)})`,
        data: v.jahre.map(j => Number(j.wert)),
        borderColor: RP_SZ_FARBE[v.name],
        backgroundColor: RP_SZ_FARBE[v.name],
        borderWidth: v.name === 'neutral' ? 2 : 1.5,
        borderDash: v.name === 'neutral' ? [] : [4, 4],
        pointRadius: 0, pointHoverRadius: 3, tension: 0.2,
      })),
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { labels: { font: mono, color: theme.grey, boxWidth: 10 } },
        tooltip: {
          bodyFont: mono,
          callbacks: {
            title: (items) => `${items[0].label} · ich ${Number(items[0].label) - geb}`,
            label: (ctx) => ` ${ctx.dataset.label}: ${fmt.eurKurz(ctx.raw)}`,
          },
        },
      },
      scales: {
        x: { ticks: { font: mono, color: theme.grey, maxRotation: 0, autoSkipPadding: 8 }, grid: { display: false } },
        y: {
          beginAtZero: true,
          ticks: { font: mono, color: theme.grey, callback: (v) => fmt.eurKurz(v) },
          grid: { color: theme.grid }, border: { dash: [4, 4] },
        },
      },
    },
  });
}

async function renderRenteMonteCarlo(lauf) {
  const box = document.getElementById('rp-mc');
  if (!rpPrognose?.kennzahlen) { box.style.display = 'none'; return; }
  let mc;
  try {
    mc = await api.rente.montecarlo({ einstellungen: state.rente.einstellungen ?? {}, bausteine: state.rente.bausteine });
  } catch (e) { toast(e.message); return; }
  if (lauf !== rpRenderLauf) return;
  if (!mc?.jahre?.length) { box.style.display = 'none'; return; }
  box.style.display = '';

  const ende = mc.planungsende_alter;
  const quote = Number(mc.erfolgsquote_pct);
  const fmtQ = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
  const klasse = quote >= 90 ? 'rp-ok' : quote < 75 ? 'rp-warn' : '';
  document.getElementById('rp-mc-subtitle').textContent =
    `${fmtQ.format(mc.pfade)} zufällige Börsenverläufe · Rendite ${rpPct(mc.rendite_pct)} ± ${rpPct(mc.volatilitaet_pct)} p. a. · heutige Kaufkraft`;

  const schlecht = mc.reicht_bis_alter_p10
    ? `Im ungünstigsten Zehntel der Verläufe ist das Geld mit <strong>${mc.reicht_bis_alter_p10}</strong> aufgebraucht.`
    : `Auch im ungünstigsten Zehntel der Verläufe reicht das Geld bis ${ende}.`;
  const beginn = mc.bei_rentenbeginn;
  const ziel = mc.sparrate_fuer_ziel;
  let spar = '';
  if (ziel != null) {
    const z = Number(ziel), akt = Number(mc.sparrate_aktuell);
    spar = `
    <div class="rp-szen" style="border-left-color:${z > akt ? '#F87171' : '#4ADE80'}">
      <div class="rp-szen-name">Sparrate für ${rpPct(mc.zielquote_pct)} Sicherheit</div>
      <div class="rp-szen-wert">${fmt.eurKurz(z)} <span class="hv-einheit">mtl.</span></div>
      <div class="rp-szen-detail">${z > akt ? `${fmt.eurKurz(z - akt)} mehr als heute geplant (${fmt.eurKurz(akt)})`
        : z < akt ? `heute geplant ${fmt.eurKurz(akt)} · ${fmt.eurKurz(akt - z)} Puffer` : 'entspricht der geplanten Sparrate'}</div>
    </div>`;
  }
  document.getElementById('rp-mc-kpis').innerHTML = `
    <div class="rp-szen" style="border-left-color:${RP_SZ_FARBE.neutral}">
      <div class="rp-szen-name">Erfolgsquote</div>
      <div class="rp-szen-wert"><span class="${klasse}">${new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 }).format(quote)} %</span></div>
      <div class="rp-szen-detail">der Verläufe reicht das Geld bis Alter ${ende}</div>
      <div class="rp-szen-detail">${schlecht}</div>
    </div>
    ${beginn ? `
    <div class="rp-szen" style="border-left-color:var(--wash-grey)">
      <div class="rp-szen-name">Vermögen bei Rentenbeginn</div>
      <div class="rp-szen-wert">${fmt.eurKurz(beginn.p50)} <span class="hv-einheit">Median</span></div>
      <div class="rp-szen-detail">80 % der Fälle: ${fmt.eurKurz(beginn.p10)} – ${fmt.eurKurz(beginn.p90)}</div>
    </div>` : ''}
    <div class="rp-szen" style="border-left-color:var(--wash-grey)">
      <div class="rp-szen-name">Rest mit ${ende}</div>
      <div class="rp-szen-wert">${fmt.eurKurz(mc.rest_ende.p50)} <span class="hv-einheit">Median</span></div>
      <div class="rp-szen-detail">schlechtes Zehntel ${fmt.eurKurz(mc.rest_ende.p10)} · gutes Zehntel ${fmt.eurKurz(mc.rest_ende.p90)}</div>
    </div>
    ${spar}`;

  renderRenteMcChart(mc);
}

function renderRenteMcChart(mc) {
  if (state.charts.renteMc) state.charts.renteMc.destroy();
  const theme = chartTheme();
  const mono = { family: "'JetBrains Mono', monospace", size: 10 };
  const farbe = RP_SZ_FARBE.neutral;
  const linie = (label, key, extra = {}) => ({
    label, data: mc.jahre.map(j => Number(j[key])),
    borderColor: 'transparent', backgroundColor: 'transparent', borderWidth: 0,
    pointRadius: 0, pointHoverRadius: 0, tension: 0.2, fill: false, ...extra,
  });
  state.charts.renteMc = new Chart(document.getElementById('chart-rente-mc').getContext('2d'), {
    type: 'line',
    data: {
      labels: mc.jahre.map(j => String(j.jahr)),
      datasets: [
        linie('10 %', 'p10'),
        linie('90 %', 'p90', { fill: 0, backgroundColor: 'rgba(77,168,224,0.12)' }),
        linie('25 %', 'p25'),
        linie('75 %', 'p75', { fill: 2, backgroundColor: 'rgba(77,168,224,0.28)' }),
        linie('Median', 'p50', { borderColor: farbe, backgroundColor: farbe, borderWidth: 2, pointHoverRadius: 3 }),
      ],
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          bodyFont: mono,
          itemSort: (a, b) => b.raw - a.raw,
          callbacks: {
            title: (items) => `${items[0].label} · ich ${mc.jahre[items[0].dataIndex].alter}`,
            label: (ctx) => ` ${ctx.dataset.label}: ${fmt.eurKurz(ctx.raw)}`,
          },
        },
      },
      scales: {
        x: { ticks: { font: mono, color: theme.grey, maxRotation: 0, autoSkipPadding: 8 }, grid: { display: false } },
        y: {
          beginAtZero: true,
          ticks: { font: mono, color: theme.grey, callback: (v) => fmt.eurKurz(v) },
          grid: { color: theme.grid }, border: { dash: [4, 4] },
        },
      },
    },
  });
}

function renderRenteBeginnTabelle() {
  const alle = rpPrognose?.szenarien?.rentenbeginn ?? {};
  const personen = Object.keys(alle).filter(k => alle[k]?.length);
  if (!personen.includes(rpBeginnPerson)) rpBeginnPerson = personen[0] ?? 'ich';
  const sw = document.getElementById('rp-beginn-switch');
  sw.style.display = personen.length > 1 ? '' : 'none';
  sw.innerHTML = personen.map(k => `
    <button class="rp-switch-btn${k === rpBeginnPerson ? ' active' : ''}" data-rp-person="${k}" role="tab"
      aria-selected="${k === rpBeginnPerson}">${k === 'ich' ? 'Mein Beginn' : 'Beginn Ehefrau'}</button>`).join('');

  const zeilen = alle[rpBeginnPerson] ?? [];
  const tbody = document.getElementById('rp-beginn-tbody');
  if (!zeilen.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="text-muted" style="text-align:center;padding:2rem">Keine Daten</td></tr>';
    return;
  }
  const bester = Math.max(...zeilen.map(z => Number(z.netto_lebenszeit)));
  tbody.innerHTML = zeilen.map(z => {
    const diff = Number(z.zugangsfaktor_pct) - 100;
    return `
      <tr class="${z.ist_aktuell ? 'rp-row-aktuell' : ''}">
        <td class="mono"><strong>${z.alter}</strong> · ${rpMonat(z.rentenbeginn)}
          ${z.ist_aktuell ? '<span class="rp-tag rp-tag--aktuell">geplant</span>' : ''}
          ${z.ist_regelalter ? '<span class="rp-tag">Regelalter</span>' : ''}</td>
        <td class="right mono">${diff ? `<span class="${diff < 0 ? 'rp-warn' : 'rp-ok'}">${diff > 0 ? '+' : '−'}${rpPct(Math.abs(diff))}</span>` : '±0 %'}</td>
        <td class="right mono">${fmt.eurKurz(z.netto_monatlich)}</td>
        <td class="right mono">${Number(z.luecke_monatlich) ? fmt.eurKurz(z.luecke_monatlich) : '—'}</td>
        <td class="right mono">${fmt.eurKurz(z.vermoegen_bei_rentenbeginn)}</td>
        <td class="mono">${rpReicht(z.erschoepft_alter, z.rest_ende)}</td>
        <td class="right mono">${fmt.eurKurz(z.netto_lebenszeit)}${Number(z.netto_lebenszeit) === bester ? '<span class="rp-sub">höchster Wert</span>' : ''}</td>
      </tr>`;
  }).join('');
}

function renderRenteKapitalwahl(liste) {
  const el = document.getElementById('rp-kapitalwahl');
  if (!liste.length) { el.innerHTML = ''; return; }
  el.innerHTML = `
    <div class="chart-title" style="margin-bottom:var(--space-4)">Kapital oder Rente?</div>
    <div class="rp-kw-grid">${liste.map(k => {
      const fazit = k.break_even_alter
        ? `Bis etwa Alter <strong class="mono">${k.break_even_alter}</strong> liegt das Vermögen mit Kapitalwahl vorn, danach mit der Rente. Wer älter wird, fährt mit der Rente besser.`
        : `Das Vermögen mit Kapitalwahl liegt bis Alter ${rpPlanEnde()} vorn. Bei dieser Rendite ist das Kapital rechnerisch im Vorteil, die Rente sichert dafür ein längeres Leben ab.`;
      return `
      <div class="card">
        <div class="chart-title">${escapeHtml(k.bezeichnung)}</div>
        <div class="chart-subtitle">${RP_PERSON[k.person]} · ab ${rpMonat(k.beginn)} · heutige Kaufkraft</div>
        <div class="rp-kw-vergleich">
          <div class="rp-szen" style="border-left-color:#4DA8E0">
            <div class="rp-szen-name">Rente</div>
            <div class="rp-szen-wert">${fmt.eurKurz(k.rente_netto_monatlich)} <span class="hv-einheit">mtl. netto</span></div>
            <div class="rp-szen-detail">bis ${rpPlanEnde()} gesamt ${fmt.eurKurz(k.rente_netto_summe)}</div>
            <div class="rp-szen-detail">Vermögen: ${k.erschoepft_alter_rente ? `leer mit ${k.erschoepft_alter_rente}` : `Rest ${fmt.eurKurz(k.rest_ende_rente)}`}</div>
          </div>
          <div class="rp-szen" style="border-left-color:#F0A030">
            <div class="rp-szen-name">Kapital</div>
            <div class="rp-szen-wert">${fmt.eurKurz(k.kapital_netto_real)} <span class="hv-einheit">netto</span></div>
            <div class="rp-szen-detail">brutto ${fmt.eurKurz(k.kapital_brutto)} nominal · Steuer ${fmt.eurKurz(k.kapital_steuer_real)}</div>
            ${Number(k.kapital_kv_real) ? `<div class="rp-szen-detail">KV/PV-Mehrbelastung ${fmt.eurKurz(k.kapital_kv_real)} (10 Jahre)</div>` : ''}
            <div class="rp-szen-detail">Vermögen: ${k.erschoepft_alter_kapital ? `leer mit ${k.erschoepft_alter_kapital}` : `Rest ${fmt.eurKurz(k.rest_ende_kapital)}`}</div>
          </div>
        </div>
        <div class="rp-kw-fazit">${fazit}</div>
      </div>`;
    }).join('')}</div>`;
}

// ── Hinterbliebene ──

let rpHbPerson = 'ich';
const RP_HB_ZEITPUNKT = { jetzt: 'jetzt', rentenbeginn: 'bei Rentenbeginn', mit_80: 'mit 80' };

function rpHbZeitpunkt(z) {
  const wer = z.verstorben === 'ich' ? 'Ich' : 'Ehefrau';
  return `<strong>${RP_HB_ZEITPUNKT[z.zeitpunkt]}</strong> · ${rpMonat(z.tod)}
    <span class="rp-sub">${wer} ${z.alter_verstorben} J., ${z.hinterblieben === 'ich' ? 'ich' : 'Ehefrau'} ${z.alter_hinterblieben} J.</span>`;
}

function renderRenteHinterbliebene() {
  const hb = rpPrognose?.hinterbliebene ?? {};
  const card = document.getElementById('rp-hb-card');
  const personen = Object.keys(hb).filter(k => hb[k]?.length);
  if (!personen.length) {
    card.style.display = '';
    document.getElementById('rp-hb-switch').innerHTML = '';
    document.getElementById('rp-hb-tbody').innerHTML =
      '<tr><td colspan="8" class="text-muted" style="text-align:center;padding:2rem">Für diese Rechnung beide Geburtsdaten in den Eckdaten eintragen.</td></tr>';
    document.getElementById('rp-hb-hinweis').textContent = '';
    return;
  }
  card.style.display = '';
  if (!personen.includes(rpHbPerson)) rpHbPerson = personen[0];
  document.getElementById('rp-hb-switch').innerHTML = personen.map(k => `
    <button class="rp-switch-btn${k === rpHbPerson ? ' active' : ''}" data-rp-tod="${k}" role="tab"
      aria-selected="${k === rpHbPerson}">${k === 'ich' ? 'Wenn ich sterbe' : 'Wenn meine Frau stirbt'}</button>`).join('');

  const zeilen = hb[rpHbPerson];
  document.getElementById('rp-hb-tbody').innerHTML = zeilen.map(z => {
    const n = z.nach_tod, r = z.im_ruhestand;
    const art = z.witwenrente_art === 'klein'
      ? `<span class="rp-sub">kleine, große ab ${rpMonat(z.grosse_witwenrente_ab)}</span>`
      : (z.witwenrente_art ? `<span class="rp-sub">ohne Anrechnung ${fmt.eurKurz(z.witwenrente_ohne_anrechnung)}</span>` : '');
    const spaeter = (feld) => r ? `<span class="rp-sub">ab ${r.jahr}: ${fmt.eurKurz(r[feld])}</span>` : '';
    const einmal = z.einmalzahlungen.reduce((s, x) => s + Number(x.betrag), 0);
    return `
      <tr>
        <td class="mono">${rpHbZeitpunkt(z)}</td>
        <td class="right mono">${fmt.eurKurz(n.witwenrente)}${art}${spaeter('witwenrente')}</td>
        <td class="right mono">${Number(n.hinterbliebenenrenten) ? fmt.eurKurz(n.hinterbliebenenrenten) : '—'}</td>
        <td class="right mono">${fmt.eurKurz(Number(n.arbeitseinkommen) + Number(n.eigene_renten))}
          <span class="rp-sub">${Number(n.arbeitseinkommen) ? 'inkl. Arbeit' : 'eigene Renten'}</span>${spaeter('eigene_renten')}</td>
        <td class="right mono"><strong>${fmt.eurKurz(n.netto)}</strong>${spaeter('netto')}</td>
        <td class="right mono">${Number(n.luecke) ? `<span class="rp-warn">${fmt.eurKurz(n.luecke)}</span>` : '—'}${spaeter('luecke')}</td>
        <td class="right mono">${einmal ? fmt.eurKurz(einmal) : '—'}
          ${z.einmalzahlungen.map(x => `<span class="rp-sub">${escapeHtml(x.bezeichnung)}</span>`).join('')}</td>
        <td class="mono">${rpReicht(z.vermoegen.erschoepft_alter, z.vermoegen.rest_ende)}</td>
      </tr>`;
  }).join('');
  const e = state.rente.einstellungen ?? {};
  const hinweise = [...new Set(zeilen.flatMap(z => z.hinweise))];
  document.getElementById('rp-hb-hinweis').innerHTML =
    `Bedarf des Hinterbliebenen: ${rpPct(e.hinterbliebene_bedarf_pct ?? 75)} des gemeinsamen Bedarfs. `
    + 'Witwenrente 55 % (kleine: 25 % für 24 Monate), gemindert um 40 % des eigenen Einkommens über dem Freibetrag; '
    + 'nach Rentenbeginn des Verstorbenen drei Monate volle Rente (Sterbevierteljahr). Waisenrenten sind nicht enthalten.'
    + hinweise.map(h => `<br>${escapeHtml(h)}`).join('');
}

async function renderNotfallVersorgung() {
  const el = document.getElementById('nf-versorgung');
  if (!el) return;
  if (!state.rente?.einstellungen?.geburtsdatum_ich || !state.rente?.einstellungen?.geburtsdatum_ehefrau
      || !state.rente.bausteine?.length) { el.innerHTML = ''; return; }
  if (!rpPrognose) {
    try { rpPrognose = await api.rente.prognose({ einstellungen: state.rente.einstellungen, bausteine: state.rente.bausteine }); }
    catch { el.innerHTML = ''; return; }
  }
  const hb = rpPrognose.hinterbliebene ?? {};
  const karte = (key, titel) => {
    const z = (hb[key] ?? []).find(x => x.zeitpunkt === 'jetzt');
    if (!z) return '';
    const n = z.nach_tod;
    const zeile = (l, v, cls = '') => `<div class="rp-zeile ${cls}"><span>${l}</span><span>${v}</span></div>`;
    return `
      <div class="card">
        <div class="chart-title">${titel}</div>
        <div class="chart-subtitle">Schätzung für einen Todesfall jetzt · heutige Kaufkraft</div>
        ${zeile('Witwen-/Witwerrente', `${fmt.eurKurz(n.witwenrente)} / Monat`)}
        ${Number(n.hinterbliebenenrenten) ? zeile('Hinterbliebenenrenten', `${fmt.eurKurz(n.hinterbliebenenrenten)} / Monat`) : ''}
        ${zeile('Eigenes Einkommen', `${fmt.eurKurz(Number(n.arbeitseinkommen) + Number(n.eigene_renten))} / Monat`)}
        ${zeile('Netto gesamt', `${fmt.eurKurz(n.netto)} / Monat`, 'rp-zeile--summe')}
        ${zeile('Lücke zum Bedarf', Number(n.luecke) ? `<span class="rp-warn">${fmt.eurKurz(n.luecke)} / Monat</span>` : '—')}
        ${z.einmalzahlungen.map(x => zeile(escapeHtml(x.bezeichnung), fmt.eurKurz(x.betrag))).join('')}
        ${zeile('Vermögen reicht', rpReicht(z.vermoegen.erschoepft_alter, z.vermoegen.rest_ende).replace(/<span class="rp-sub">.*<\/span>/, ''))}
      </div>`;
  };
  el.innerHTML = `
    <div class="chart-title" style="margin-bottom:var(--space-4)">Versorgung im Todesfall
      <a href="#" class="nf-link" style="font-weight:400;margin-left:var(--space-3)" onclick="navigate('rente'); return false">Details in der Rentenplanung</a></div>
    <div class="nf-versorgung">${karte('ich', 'Wenn ich sterbe')}${karte('ehefrau', 'Wenn meine Frau stirbt')}</div>`;
}

// ── Eckdaten ──

window.rpKvStatusUmschalten = function(key) {
  const privat = document.getElementById(`f-rp-kv-${key}`).value === 'privat';
  document.getElementById(`f-rp-pkv-${key}-row`).style.display = privat ? '' : 'none';
};

window.openRentenEinstellungen = function() {
  const e = state.rente.einstellungen ?? {};
  const w = (v) => v ?? '';
  const ragHint = (key) => {
    const pe = rpPrognose?.personen?.[key];
    return pe ? `leer = Regelaltersgrenze (${rpAlter(pe.regelaltersgrenze_jahre, pe.regelaltersgrenze_monate)})` : 'leer = Regelaltersgrenze';
  };
  const opt = (map, sel) => Object.entries(map).map(([k, l]) =>
    `<option value="${k}"${k === sel ? ' selected' : ''}>${l}</option>`).join('');
  const kvBlock = (key, titel) => `
    <div class="form-group">
      <label class="form-label">Krankenversicherung ${titel}</label>
      <select id="f-rp-kv-${key}" class="form-input" onchange="rpKvStatusUmschalten('${key}')">${opt(RP_KV_STATUS, e[`kv_status_${key}`] ?? 'kvdr')}</select>
    </div>
    <div id="f-rp-pkv-${key}-row" class="form-group" style="display:${e[`kv_status_${key}`] === 'privat' ? '' : 'none'}">
      <label class="form-label">PKV-Beitrag ${titel} mtl. im Ruhestand (€, heute)</label>
      <input id="f-rp-pkv-${key}" class="form-input mono" type="number" min="0" step="10" value="${w(e[`kv_beitrag_privat_${key}`])}">
    </div>`;
  state.editingId = null;
  document.getElementById('modal-title').textContent = 'Eckdaten der Rentenplanung';
  document.getElementById('modal-body').innerHTML = `
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Mein Geburtsdatum <span class="required">*</span></label>
        <input id="f-rp-geb-ich" class="form-input mono" type="date" value="${w(e.geburtsdatum_ich)}">
      </div>
      <div class="form-group">
        <label class="form-label">Geburtsdatum Ehefrau</label>
        <input id="f-rp-geb-ehefrau" class="form-input mono" type="date" value="${w(e.geburtsdatum_ehefrau)}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Mein Renteneintritt (Jahre / Monate)</label>
        <div class="form-row" style="gap:0.5rem">
          <input id="f-rp-ej-ich" class="form-input mono" type="number" min="50" max="80" step="1" value="${w(e.eintritt_jahre_ich)}" placeholder="Jahre">
          <input id="f-rp-em-ich" class="form-input mono" type="number" min="0" max="11" step="1" value="${e.eintritt_monate_ich || ''}" placeholder="Monate">
        </div>
        <p class="form-hint">${ragHint('ich')}</p>
      </div>
      <div class="form-group">
        <label class="form-label">Renteneintritt Ehefrau (Jahre / Monate)</label>
        <div class="form-row" style="gap:0.5rem">
          <input id="f-rp-ej-ehefrau" class="form-input mono" type="number" min="50" max="80" step="1" value="${w(e.eintritt_jahre_ehefrau)}" placeholder="Jahre">
          <input id="f-rp-em-ehefrau" class="form-input mono" type="number" min="0" max="11" step="1" value="${e.eintritt_monate_ehefrau || ''}" placeholder="Monate">
        </div>
        <p class="form-hint">${ragHint('ehefrau')}</p>
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Monatlicher Bedarf im Ruhestand, netto (€, heutige Kaufkraft)</label>
      <input id="f-rp-bedarf" class="form-input mono" type="number" min="0" step="50" value="${w(e.bedarf_monatlich)}">
      <p class="form-hint">Was ihr beide zusammen im Monat ausgeben wollt, nach Steuer und Krankenversicherung.</p>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Planen bis Alter</label>
        <input id="f-rp-ende" class="form-input mono" type="number" min="60" max="110" step="1" value="${w(e.planungsende_alter ?? 95)}">
      </div>
      <div class="form-group">
        <label class="form-label">Inflation (% p. a.)</label>
        <input id="f-rp-inflation" class="form-input mono" type="number" min="-2" max="15" step="0.1" value="${w(e.inflation_pct ?? 2)}">
      </div>
    </div>

    <div class="form-section-head">Vermögen für den Ruhestand</div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Heute vorhanden (€)</label>
        <input id="f-rp-startverm" class="form-input mono" type="number" min="0" step="1000" value="${w(e.start_vermoegen || '')}">
        <p class="form-hint"><a href="#" onclick="rpVermoegenUebernehmen(); return false">Konten + Depots übernehmen</a> (${fmt.eurKurz(rpVermoegenHeute())})</p>
      </div>
      <div class="form-group">
        <label class="form-label">Sparrate bis Rentenbeginn (€ mtl.)</label>
        <input id="f-rp-sparrate" class="form-input mono" type="number" min="0" step="50" value="${w(e.sparrate_monatlich || '')}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Rendite pessimistisch (%)</label>
        <input id="f-rp-rpess" class="form-input mono" type="number" min="-10" max="20" step="0.1" value="${w(e.rendite_pess_pct ?? 1)}">
      </div>
      <div class="form-group">
        <label class="form-label">Rendite neutral (%)</label>
        <input id="f-rp-zins" class="form-input mono" type="number" min="-5" max="15" step="0.1" value="${w(e.entnahme_zins_pct ?? 3)}">
      </div>
      <div class="form-group">
        <label class="form-label">Rendite optimistisch (%)</label>
        <input id="f-rp-ropt" class="form-input mono" type="number" min="-10" max="20" step="0.1" value="${w(e.rendite_opt_pct ?? 5)}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Schwankung der Rendite (% p. a.)</label>
        <input id="f-rp-vola" class="form-input mono" type="number" min="0" max="40" step="1" value="${w(e.volatilitaet_pct ?? 10)}">
        <p class="form-hint">Für die Monte-Carlo-Simulation. Anhalt: Tagesgeld 0–1, Mischdepot 60/40 etwa 10, reines Aktien-ETF-Depot etwa 15–18.</p>
      </div>
    </div>
    <p class="form-hint">Renditen nominal p. a., nach Kosten. Die neutrale Rendite gilt auch für den Kapitalbedarf und als Mittelwert der Simulation.</p>

    <div class="form-section-head">Wenn einer von uns stirbt</div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Mein Arbeitseinkommen netto (€ mtl.)</label>
        <input id="f-rp-lohn-ich" class="form-input mono" type="number" min="0" step="50" value="${w(e.erwerbseinkommen_ich || '')}">
      </div>
      <div class="form-group">
        <label class="form-label">Arbeitseinkommen Ehefrau netto (€ mtl.)</label>
        <input id="f-rp-lohn-ehefrau" class="form-input mono" type="number" min="0" step="50" value="${w(e.erwerbseinkommen_ehefrau || '')}">
      </div>
    </div>
    <p class="form-hint">Läuft beim Überlebenden bis zu dessen Rentenbeginn weiter und mindert die Witwenrente (Einkommensanrechnung).</p>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Risiko-LV, wenn ich sterbe (€)</label>
        <input id="f-rp-rlv-ich" class="form-input mono" type="number" min="0" step="1000" value="${w(e.risikoleben_ich || '')}">
      </div>
      <div class="form-group">
        <label class="form-label">läuft bis</label>
        <input id="f-rp-rlv-ich-bis" class="form-input mono" type="date" value="${w(e.risikoleben_ich_bis)}">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Risiko-LV, wenn meine Frau stirbt (€)</label>
        <input id="f-rp-rlv-ehefrau" class="form-input mono" type="number" min="0" step="1000" value="${w(e.risikoleben_ehefrau || '')}">
      </div>
      <div class="form-group">
        <label class="form-label">läuft bis</label>
        <input id="f-rp-rlv-ehefrau-bis" class="form-input mono" type="date" value="${w(e.risikoleben_ehefrau_bis)}">
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Bedarf des Hinterbliebenen (% des gemeinsamen Bedarfs)</label>
      <input id="f-rp-hb-bedarf" class="form-input mono" type="number" min="0" max="150" step="5" value="${w(e.hinterbliebene_bedarf_pct ?? 75)}">
    </div>

    <div class="form-section-head">Steuer &amp; Krankenversicherung im Ruhestand</div>
    <div class="form-row">
      <div>${kvBlock('ich', 'ich')}</div>
      <div>${kvBlock('ehefrau', 'Ehefrau')}</div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">KV-Zusatzbeitrag (%)</label>
        <input id="f-rp-kvz" class="form-input mono" type="number" min="0" max="10" step="0.1" value="${w(e.kv_zusatz_pct ?? 2.9)}">
      </div>
      <div class="form-group">
        <label class="form-label">Pflegeversicherung (%)</label>
        <input id="f-rp-pv" class="form-input mono" type="number" min="0" max="10" step="0.1" value="${w(e.pv_satz_pct ?? 3.6)}">
        <p class="form-hint">3,6 %, kinderlos 4,2 %</p>
      </div>
      <div class="form-group">
        <label class="form-label">Kirchensteuer</label>
        <select id="f-rp-kist" class="form-input">
          ${[[0, 'keine'], [8, '8 % (BY, BW)'], [9, '9 %']].map(([v, l]) =>
            `<option value="${v}"${Number(e.kirchensteuer_pct ?? 0) === v ? ' selected' : ''}>${l}</option>`).join('')}
        </select>
      </div>
    </div>
    <p class="form-hint">Steuer nach heutigem Tarif, bei eingetragener Ehefrau mit Splitting. Freibeträge und Grenzen wachsen in der Rechnung mit der Inflation, nur der Rentenfreibetrag bleibt fest.</p>`;
  document.getElementById('modal-submit').onclick = submitRentenEinstellungen;
  openModal();
};

async function submitRentenEinstellungen() {
  const v = (id) => document.getElementById(id).value.trim();
  const n = (id) => v(id) === '' ? null : Number(v(id));
  const data = {
    geburtsdatum_ich:          v('f-rp-geb-ich') || null,
    geburtsdatum_ehefrau:      v('f-rp-geb-ehefrau') || null,
    eintritt_jahre_ich:        n('f-rp-ej-ich'),
    eintritt_monate_ich:       n('f-rp-em-ich') ?? 0,
    eintritt_jahre_ehefrau:    n('f-rp-ej-ehefrau'),
    eintritt_monate_ehefrau:   n('f-rp-em-ehefrau') ?? 0,
    bedarf_monatlich:          n('f-rp-bedarf') ?? 0,
    planungsende_alter:        n('f-rp-ende') ?? 95,
    entnahme_zins_pct:         n('f-rp-zins') ?? 0,
    inflation_pct:             n('f-rp-inflation') ?? 0,
    kv_zusatz_pct:             n('f-rp-kvz') ?? 0,
    pv_satz_pct:               n('f-rp-pv') ?? 0,
    kirchensteuer_pct:         n('f-rp-kist') ?? 0,
    kv_status_ich:             v('f-rp-kv-ich'),
    kv_status_ehefrau:         v('f-rp-kv-ehefrau'),
    kv_beitrag_privat_ich:     n('f-rp-pkv-ich') ?? 0,
    kv_beitrag_privat_ehefrau: n('f-rp-pkv-ehefrau') ?? 0,
    start_vermoegen:           n('f-rp-startverm') ?? 0,
    sparrate_monatlich:        n('f-rp-sparrate') ?? 0,
    rendite_pess_pct:          n('f-rp-rpess') ?? 0,
    rendite_opt_pct:           n('f-rp-ropt') ?? 0,
    volatilitaet_pct:          n('f-rp-vola') ?? 10,
    erwerbseinkommen_ich:      n('f-rp-lohn-ich') ?? 0,
    erwerbseinkommen_ehefrau:  n('f-rp-lohn-ehefrau') ?? 0,
    risikoleben_ich:           n('f-rp-rlv-ich') ?? 0,
    risikoleben_ich_bis:       v('f-rp-rlv-ich-bis') || null,
    risikoleben_ehefrau:       n('f-rp-rlv-ehefrau') ?? 0,
    risikoleben_ehefrau_bis:   v('f-rp-rlv-ehefrau-bis') || null,
    hinterbliebene_bedarf_pct: n('f-rp-hb-bedarf') ?? 75,
  };
  if (!data.geburtsdatum_ich) return toast('Bitte dein Geburtsdatum angeben.');
  try {
    state.rente.einstellungen = await api.rente.saveEinstellungen(data);
    closeModal();
    toast('Eckdaten gespeichert.');
    renderRente();
  } catch (e) { toast(e.message); }
}

function rpVermoegenHeute() {
  const nw = state.networth?.aktuell ?? {};
  return Math.round(Number(nw.summe_konten ?? 0) + Number(nw.summe_depots ?? 0));
}
window.rpVermoegenUebernehmen = function() {
  document.getElementById('f-rp-startverm').value = rpVermoegenHeute();
};

// ── Bausteine ──

// Auswahl „Automatisch" zeigt, was die Schicht als Standard ergibt
function rpStandardOptionen() {
  const schicht = document.getElementById('f-rp-schicht').value;
  const kapital = document.getElementById('f-rp-auszahlung').value === 'kapital';
  const setze = (id, map, std) => {
    const sel = document.getElementById(id);
    const wert = sel.value;
    sel.innerHTML = `<option value="">Automatisch: ${map[std]}</option>` +
      Object.entries(map).map(([k, l]) => `<option value="${k}">${l}</option>`).join('');
    sel.value = wert in map ? wert : '';
  };
  setze('f-rp-steuer', kapital ? RP_STEUER_KAPITAL : RP_STEUER_RENTE,
        (kapital ? RP_STD_STEUER_K : RP_STD_STEUER)[schicht]);
  setze('f-rp-kvart', RP_KV, RP_STD_KV[schicht]);
  setze('f-rp-wertbasis', RP_WERTBASIS, RP_STD_BASIS[schicht]);
}
window.rpStandardOptionen = rpStandardOptionen;

window.rpAuszahlungUmschalten = function() {
  const kapital = document.getElementById('f-rp-auszahlung').value === 'kapital';
  document.getElementById('f-rp-rente-felder').style.display = kapital ? 'none' : '';
  document.getElementById('f-rp-kapital-felder').style.display = kapital ? '' : 'none';
  document.getElementById('f-rp-beginn-label').textContent = kapital ? 'Auszahlung am' : 'Beginn';
  rpStandardOptionen();
};

window.openRentenbausteinForm = function(id = null) {
  state.editingId = id;
  const b = id ? state.rente.bausteine.find(x => x.id === id) : null;
  const w = (v) => v ?? '';
  const opt = (map, sel) => Object.entries(map).map(([k, l]) =>
    `<option value="${k}"${k === sel ? ' selected' : ''}>${typeof l === 'string' ? l : l.label}</option>`).join('');
  const kapital = b?.auszahlung === 'kapital';
  document.getElementById('modal-title').textContent = id ? 'Rentenbaustein bearbeiten' : 'Rentenbaustein erfassen';
  document.getElementById('modal-body').innerHTML = `
    <div class="form-group">
      <label class="form-label">Bezeichnung <span class="required">*</span></label>
      <input id="f-rp-bez" class="form-input" value="${escapeHtml(b?.bezeichnung ?? '')}" placeholder="z. B. Gesetzliche Rente, Direktversicherung">
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Für wen</label>
        <select id="f-rp-person" class="form-input">${opt(RP_PERSON, b?.person ?? 'ich')}</select>
      </div>
      <div class="form-group">
        <label class="form-label">Art</label>
        <select id="f-rp-schicht" class="form-input" onchange="rpStandardOptionen()">${opt(RP_SCHICHTEN, b?.schicht ?? 'gesetzlich')}</select>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Anbieter</label>
        <input id="f-rp-anbieter" class="form-input" value="${escapeHtml(b?.anbieter ?? '')}">
      </div>
      <div class="form-group">
        <label class="form-label">Vertragsnummer</label>
        <input id="f-rp-vnr" class="form-input mono" value="${escapeHtml(b?.vertragsnummer ?? '')}">
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Auszahlung</label>
      <select id="f-rp-auszahlung" class="form-input" onchange="rpAuszahlungUmschalten()">
        <option value="rente"${!kapital ? ' selected' : ''}>Monatliche Rente</option>
        <option value="kapital"${kapital ? ' selected' : ''}>Einmalige Kapitalauszahlung</option>
      </select>
    </div>
    <div id="f-rp-rente-felder" style="display:${kapital ? 'none' : ''}">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Rente mtl. brutto, Prognose (€)</label>
          <input id="f-rp-rente" class="form-input mono" type="number" min="0" step="any" value="${w(b?.rente_monatlich)}">
        </div>
        <div class="form-group">
          <label class="form-label">davon garantiert (€)</label>
          <input id="f-rp-garantiert" class="form-input mono" type="number" min="0" step="any" value="${w(b?.rente_garantiert_monatlich)}">
        </div>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Bereits erreichte Rente (€)</label>
          <input id="f-rp-bisher" class="form-input mono" type="number" min="0" step="any" value="${w(b?.rente_bisher_monatlich)}">
          <p class="form-hint">Nur gesetzliche Rente: Wert aus der Renteninfo, für die Rechnung bei früherem oder späterem Rentenbeginn</p>
        </div>
        <div class="form-group">
          <label class="form-label">Kapitalwahlrecht: Kapital statt Rente (€)</label>
          <input id="f-rp-kapalt" class="form-input mono" type="number" min="0" step="any" value="${w(b?.kapital_alternativ)}">
          <p class="form-hint">Leer, wenn es keine Kapitaloption gibt</p>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Betrag gilt in</label>
        <select id="f-rp-wertbasis" class="form-input"></select>
        <p class="form-hint">Die DRV-Renteninfo nennt Werte ohne künftige Anpassungen, also in heutiger Kaufkraft. Private Verträge nennen feste Euro-Beträge.</p>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Steigerung ab Beginn (% p. a.)</label>
          <input id="f-rp-dynamik" class="form-input mono" type="number" min="-10" max="20" step="0.1" value="${w(b?.dynamik_pct ?? 0)}">
          <p class="form-hint">Rentenanpassung bzw. Überschüsse, nominal</p>
        </div>
        <div class="form-group">
          <label class="form-label">Ende (nur befristete Renten)</label>
          <input id="f-rp-ende-datum" class="form-input mono" type="date" value="${w(b?.ende)}">
        </div>
      </div>
    </div>
    <div id="f-rp-kapital-felder" style="display:${kapital ? '' : 'none'}">
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Kapital (€)</label>
          <input id="f-rp-kapital" class="form-input mono" type="number" min="0" step="any" value="${w(b?.kapital_betrag)}">
        </div>
        <div class="form-group">
          <label class="form-label">Eingezahlte Beiträge (€)</label>
          <input id="f-rp-beitraege" class="form-input mono" type="number" min="0" step="any" value="${w(b?.eingezahlte_beitraege || '')}">
          <p class="form-hint">Für die Besteuerung des Ertrags</p>
        </div>
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label" id="f-rp-beginn-label">${kapital ? 'Auszahlung am' : 'Beginn'}</label>
        <input id="f-rp-beginn" class="form-input mono" type="date" value="${w(b?.beginn)}">
        <p class="form-hint">leer = mit dem Rentenbeginn der Person</p>
      </div>
      <div class="form-group">
        <label class="form-label">Stand der Mitteilung</label>
        <input id="f-rp-stand" class="form-input mono" type="date" value="${w(b?.stand_datum)}">
        <p class="form-hint">Datum der Renteninfo / Standmitteilung</p>
      </div>
    </div>
    <div class="form-section-head">Im Todesfall</div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Erwerbsminderungsrente (€ mtl.)</label>
        <input id="f-rp-em" class="form-input mono" type="number" min="0" step="any" value="${w(b?.em_rente_monatlich)}">
        <p class="form-hint">Nur gesetzliche Rente: „Rente wegen voller Erwerbsminderung" aus der Renteninfo, Basis der Witwenrente vor Rentenbeginn</p>
      </div>
      <div class="form-group">
        <label class="form-label">Hinterbliebenenrente (%)</label>
        <input id="f-rp-hbpct" class="form-input mono" type="number" min="0" max="100" step="5" value="${w(b?.hinterbliebenen_pct)}">
        <p class="form-hint">bAV/privat: Anteil, der an den Partner weiterläuft</p>
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Todesfallleistung vor Auszahlung (€)</label>
      <input id="f-rp-todesfall" class="form-input mono" type="number" min="0" step="any" value="${w(b?.todesfall_kapital)}">
      <p class="form-hint">z. B. Beitragsrückgewähr oder Todesfallsumme der Lebensversicherung</p>
    </div>

    <div class="form-section-head">Steuer &amp; Krankenversicherung</div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Besteuerung</label>
        <select id="f-rp-steuer" class="form-input"></select>
      </div>
      <div class="form-group">
        <label class="form-label">Kranken-/Pflegeversicherung</label>
        <select id="f-rp-kvart" class="form-input"></select>
      </div>
    </div>
    <div class="form-group">
      <label class="form-label">Notiz</label>
      <input id="f-rp-notiz" class="form-input" value="${escapeHtml(b?.notiz ?? '')}">
    </div>`;
  rpStandardOptionen();
  document.getElementById('f-rp-steuer').value = b?.steuerart ?? '';
  document.getElementById('f-rp-kvart').value = b?.kv_art ?? '';
  document.getElementById('f-rp-wertbasis').value = b?.wertbasis ?? '';
  document.getElementById('modal-submit').onclick = submitRentenbaustein;
  openModal();
};

async function submitRentenbaustein() {
  const v = (id) => document.getElementById(id).value.trim();
  const n = (id) => v(id) === '' ? null : Number(v(id));
  const kapital = v('f-rp-auszahlung') === 'kapital';
  const data = {
    bezeichnung:                v('f-rp-bez'),
    person:                     v('f-rp-person'),
    schicht:                    v('f-rp-schicht'),
    anbieter:                   v('f-rp-anbieter') || null,
    vertragsnummer:             v('f-rp-vnr') || null,
    auszahlung:                 kapital ? 'kapital' : 'rente',
    rente_monatlich:            kapital ? 0 : (n('f-rp-rente') ?? 0),
    rente_garantiert_monatlich: kapital ? null : n('f-rp-garantiert'),
    kapital_betrag:             kapital ? (n('f-rp-kapital') ?? 0) : 0,
    eingezahlte_beitraege:      kapital ? (n('f-rp-beitraege') ?? 0) : 0,
    beginn:                     v('f-rp-beginn') || null,
    ende:                       kapital ? null : (v('f-rp-ende-datum') || null),
    dynamik_pct:                kapital ? 0 : (n('f-rp-dynamik') ?? 0),
    wertbasis:                  kapital ? null : (v('f-rp-wertbasis') || null),
    rente_bisher_monatlich:     kapital ? null : n('f-rp-bisher'),
    kapital_alternativ:         kapital ? null : n('f-rp-kapalt'),
    em_rente_monatlich:         kapital ? null : n('f-rp-em'),
    hinterbliebenen_pct:        kapital ? null : n('f-rp-hbpct'),
    todesfall_kapital:          n('f-rp-todesfall'),
    steuerart:                  v('f-rp-steuer') || null,
    kv_art:                     v('f-rp-kvart') || null,
    stand_datum:                v('f-rp-stand') || null,
    notiz:                      v('f-rp-notiz') || null,
  };
  if (!data.bezeichnung) return toast('Bitte eine Bezeichnung angeben.');
  if (!kapital && data.rente_garantiert_monatlich != null && data.rente_garantiert_monatlich > data.rente_monatlich) {
    return toast('Der garantierte Teil kann nicht größer sein als die prognostizierte Rente.');
  }
  try {
    if (state.editingId) {
      const upd = await api.rente.update(state.editingId, data);
      state.rente.bausteine = state.rente.bausteine.map(x => x.id === state.editingId ? upd : x);
      toast(`„${upd.bezeichnung}“ aktualisiert.`);
    } else {
      const neu = await api.rente.create(data);
      state.rente.bausteine.push(neu);
      toast(`„${neu.bezeichnung}“ gespeichert.`);
    }
    closeModal();
    renderRente();
  } catch (e) { toast(e.message); }
}

window.deleteRentenbaustein = async function(id) {
  const b = state.rente.bausteine.find(x => x.id === id);
  if (!confirm(`„${b?.bezeichnung ?? ''}“ wirklich löschen?`)) return;
  try {
    await api.rente.delete(id);
    state.rente.bausteine = state.rente.bausteine.filter(x => x.id !== id);
    renderRente();
    toast(`„${b?.bezeichnung ?? ''}“ gelöscht.`);
  } catch (e) { toast(e.message); }
};


// ── Globale Exports (für onclick-Handler in HTML) ───────────────────────────

window.navigate         = navigate;
window.openKontaktForm  = window.openKontaktForm;
window.openNotfallForm  = window.openNotfallForm;
window.spRecalc         = spRecalc;
window.spSavePlanField  = spSavePlanField;
window.spSavePosName    = spSavePosName;
window.spSavePosAmount  = spSavePosAmount;
window.spSavePosEmpf    = spSavePosEmpf;
window.spQueueSaveName  = spQueueSaveName;
window.spQueueSaveAmount = spQueueSaveAmount;

// ── Init ────────────────────────────────────────────────────────────────────

// ── Demo-Modus ──────────────────────────────────────────────────────────────

function applyDemoMode() {
  document.body.classList.toggle('demo-mode', state.demoMode);
  const btn    = document.getElementById('demo-toggle-btn');
  const banner = document.getElementById('demo-banner');
  if (btn) btn.classList.toggle('active', state.demoMode);
  if (banner) banner.style.display = state.demoMode ? 'flex' : 'none';

  // Notfall-Mappe (PDF) und Backup-ZIP laden serverseitig immer echte Daten —
  // im Demo-Modus reicht CSS (pointer-events) nicht, weil ein fokussierter
  // Link auch per Tastatur ausgelöst werden kann. Deshalb href hart entfernen.
  const ECHTE_DATEN_LINKS = {
    'notfall-pdf-link': 'Im Demo-Modus deaktiviert — die Notfall-Mappe enthält immer echte Daten.',
    'backup-zip-link':  'Im Demo-Modus deaktiviert — das Backup enthält immer echte Daten.',
  };
  for (const [id, demoTitel] of Object.entries(ECHTE_DATEN_LINKS)) {
    const link = document.getElementById(id);
    if (!link) continue;
    if (state.demoMode) {
      link.dataset.hrefReal = link.dataset.hrefReal || link.getAttribute('href');
      link.dataset.titelReal = link.dataset.titelReal || link.title;
      link.removeAttribute('href');
      link.setAttribute('aria-disabled', 'true');
      link.title = demoTitel;
    } else if (link.dataset.hrefReal) {
      link.setAttribute('href', link.dataset.hrefReal);
      link.removeAttribute('aria-disabled');
      link.title = link.dataset.titelReal ?? '';
    }
  }
}

window.toggleDemoMode = async function() {
  state.demoMode = !state.demoMode;
  sessionStorage.setItem('mfb-demo', state.demoMode ? '1' : '0');
  applyDemoMode();
  spPlan = null;
  await refresh();
  toast(state.demoMode ? 'Demo-Modus aktiv — es werden Musterdaten angezeigt.' : 'Demo-Modus deaktiviert — echte Daten werden geladen.');
};

document.addEventListener('DOMContentLoaded', async () => {
  // Navigation
  document.querySelectorAll('.nav-item[data-view]').forEach(el => {
    el.addEventListener('click', () => {
      if (el.classList.contains('disabled')) return;
      navigate(el.dataset.view);
    });
  });

  // Modal Escape
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeModal();
  });

  // mousedown statt click: schließt das Modal nur wenn der Klick auf dem
  // Overlay *beginnt* — verhindert unbeabsichtigtes Schließen beim Textarea-
  // Resize, falls die Maus dabei über den Rand des Modals hinausgleitet.
  document.getElementById('modal-overlay')?.addEventListener('mousedown', e => {
    if (e.target === document.getElementById('modal-overlay')) closeModal();
  });

  // Snapshot-Popup bei Klick außerhalb oder Escape schließen
  document.addEventListener('mousedown', e => {
    const popup = document.getElementById('snapshot-popup');
    if (popup && !popup.contains(e.target)) closeSnapshotPopup();
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') closeSnapshotPopup();
  });

  // Demo-Modus aus sessionStorage wiederherstellen
  applyDemoMode();

  try {
    await loadAll();
    await autoSnapshotWennNeuerMonat();
    navigate('dashboard');
  } catch (e) {
    console.error('Init-Fehler:', e);
  }
});

// Setzt beim ersten App-Start eines Kalendermonats automatisch einen
// Nettovermögens-Snapshot — vorher entstand der Verlauf nur, wenn man aktiv
// auf "Snapshot speichern" klickte, wodurch die Kurve über Monate lückenhaft
// blieb. Läuft nur einmal pro Monat (nicht bei jedem Öffnen der App).
async function autoSnapshotWennNeuerMonat() {
  if (state.demoMode) return;
  const verlauf = state.networth?.verlauf ?? [];
  const letzter = verlauf[verlauf.length - 1];
  const aktMonat = new Date().toISOString().substring(0, 7);
  if (letzter && letzter.datum.substring(0, 7) === aktMonat) return;
  try {
    await api.networth.snapshot();
    state.networth = await api.networth.get();
  } catch (e) {
    console.warn('Automatischer Monats-Snapshot fehlgeschlagen:', e.message);
  }
}

// ── Steuerprognose ───────────────────────────────────────────────────────────
// Reine Planungsrechnung (Einkommen-, Gewerbesteuer, Vorauszahlungs-Abgleich).
// Die eigentliche Steuermathematik liegt ausschließlich im Backend
// (backend/services/steuer.py) — hier wird nur der Eingabe-Zustand gehalten,
// gespeichert und das fertige Ergebnis dargestellt. Keine Duplikation der
// Rechenlogik in JS, um Drift zwischen Frontend und der getesteten
// Backend-Quelle der Wahrheit zu vermeiden (vgl. tilgung.py-Konvention).

let stState = null;
let stErgebnis = null;
let stExists = false;

function stDefaultState(jahr) {
  return {
    jahr, veranlagung: 'zusammen', kirchensteuerpflicht: 'niemand', zerlegungsmodus: 'arbeitsloehne',
    gewinn_gewerbebetrieb: 0, gewinn_gewerbebetrieb_ehefrau: 0, sonstige_einkuenfte: 0,
    bruttolohn_ehefrau: 0, werbungskosten_ehefrau: 0,
    vermietung_einnahmen: 0, vermietung_werbungskosten: 0, vermietung_afa: 0,
    kv_pv_beitraege_gesamt: 0, basisrente_beitrag: 0,
    uebrige_vorsorge_ich: 0, uebrige_vorsorge_ehefrau: 0,
    spenden: 0, kinderbetreuungskosten: 0, handwerkerleistungen: 0,
    gewst_hinzurechnung_zinsen_mieten: 0, gewst_kuerzung_grundbesitz: 0,
    est_vz_q1: 0, est_vz_q2: 0, est_vz_q3: 0, est_vz_q4: 0,
    lohnsteuer_ehefrau: 0, soli_ehefrau: 0, kirchensteuer_ehefrau: 0,
    notiz: '',
    kinder: [],
    betriebsstaetten: [
      { gemeinde: '', hebesatz: 400, arbeitsloehne: 0, taetigkeitsanteil_pct: 0, prozent_manuell: 0 },
    ],
  };
}

function stFromApi(obj) {
  const felder = [
    'jahr', 'veranlagung', 'kirchensteuerpflicht', 'zerlegungsmodus',
    'gewinn_gewerbebetrieb', 'gewinn_gewerbebetrieb_ehefrau', 'sonstige_einkuenfte', 'bruttolohn_ehefrau', 'werbungskosten_ehefrau',
    'vermietung_einnahmen', 'vermietung_werbungskosten', 'vermietung_afa',
    'kv_pv_beitraege_gesamt', 'basisrente_beitrag', 'uebrige_vorsorge_ich', 'uebrige_vorsorge_ehefrau',
    'spenden', 'kinderbetreuungskosten', 'handwerkerleistungen',
    'gewst_hinzurechnung_zinsen_mieten', 'gewst_kuerzung_grundbesitz',
    'est_vz_q1', 'est_vz_q2', 'est_vz_q3', 'est_vz_q4',
    'lohnsteuer_ehefrau', 'soli_ehefrau', 'kirchensteuer_ehefrau',
  ];
  const out = {};
  felder.forEach(f => { out[f] = obj[f]; });
  out.notiz = obj.notiz || '';
  out.kinder = (obj.kinder || []).map(k => ({
    name: k.name || '', geburtsdatum: fmt.dateISO(k.geburtsdatum), in_ausbildung_18_25: !!k.in_ausbildung_18_25,
  }));
  out.betriebsstaetten = (obj.betriebsstaetten || []).map(b => ({
    gemeinde: b.gemeinde, hebesatz: b.hebesatz, arbeitsloehne: b.arbeitsloehne,
    taetigkeitsanteil_pct: b.taetigkeitsanteil_pct, prozent_manuell: b.prozent_manuell ?? 0,
  }));
  return out;
}

function stNum(v) {
  const n = parseFloat(v);
  return Number.isFinite(n) ? n : 0;
}

let stIstNaeherung = false;

// Wählbare Jahre im Formular: zwei zurück, eins voraus ab dem aktuellen Jahr.
function stJahresliste() {
  const aktuell = new Date().getFullYear();
  return [aktuell - 2, aktuell - 1, aktuell, aktuell + 1];
}

async function stLadeJahr(jahr) {
  stErgebnis = null;

  try {
    const existing = await api.steuer.get(jahr);
    stState = stFromApi(existing);
    stExists = true;
  } catch {
    stState = stDefaultState(jahr);
    stExists = false;
    try {
      const heb = await api.steuer.hebesatzDefaults(jahr);
      stState.betriebsstaetten.forEach(b => { if (heb[b.gemeinde] != null) b.hebesatz = heb[b.gemeinde]; });
    } catch { /* Defaults bleiben hart im Formular hinterlegt */ }
  }

  try { stIstNaeherung = (await api.steuer.meta(jahr)).ist_naeherung; } catch { stIstNaeherung = false; }

  document.getElementById('modal-title').textContent = `Steuerprognose ${jahr}`;
  stRender();

  if (stExists) {
    try { stErgebnis = await api.steuer.berechnung(jahr); } catch { /* Formular bleibt trotzdem nutzbar */ }
    stRender();
  }
}

window.stSwitchJahr = function(jahr) {
  stLadeJahr(parseInt(jahr, 10));
};

window.openSteuerprognose = async function() {
  openModal();
  document.querySelector('#modal-overlay .modal')?.classList.add('modal--wide');
  const submitBtn = document.getElementById('modal-submit');
  submitBtn.textContent = 'Speichern & berechnen';
  submitBtn.onclick = stSaveUndBerechnen;

  await stLadeJahr(new Date().getFullYear());
};

window.stSetField = function(key, value, isNumber = true) {
  stState[key] = isNumber ? stNum(value) : value;
};

window.stSetFieldRerender = function(key, value) {
  stState[key] = value;
  stRender();
};

// ── Kinder ───────────────────────────────────────────────────────────────────

window.stAddKind = function() {
  stState.kinder.push({ name: '', geburtsdatum: '', in_ausbildung_18_25: false });
  stRenderKinderListe();
};
window.stRemoveKind = function(i) {
  stState.kinder.splice(i, 1);
  stRenderKinderListe();
};
window.stSetKindField = function(i, key, value) {
  stState.kinder[i][key] = value;
};
window.stSetKindCheckbox = function(i, key, checked) {
  stState.kinder[i][key] = checked;
};

function stKinderListeHtml() {
  if (stState.kinder.length === 0) {
    return `<p class="form-hint">Noch keine Kinder erfasst — Kindergeld/-freibetrag bleiben dann unberücksichtigt.</p>`;
  }
  return stState.kinder.map((k, i) => `
    <div class="st-kind-card">
      <button class="st-kind-remove" onclick="stRemoveKind(${i})" title="Kind entfernen">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="16" height="16"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
      <div class="form-row">
        <div class="form-group" style="flex:1.2;margin-bottom:0">
          <label class="form-label">Name (optional)</label>
          <input class="form-input" value="${escapeHtml(k.name)}" onblur="stSetKindField(${i},'name',this.value)">
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label class="form-label">Geburtsdatum</label>
          <input class="form-input" type="date" value="${k.geburtsdatum}" onchange="stSetKindField(${i},'geburtsdatum',this.value)">
        </div>
      </div>
      <label class="st-kind-checkbox">
        <input type="checkbox" ${k.in_ausbildung_18_25 ? 'checked' : ''} onchange="stSetKindCheckbox(${i},'in_ausbildung_18_25',this.checked)">
        18–25, in Ausbildung
      </label>
    </div>`).join('');
}

function stRenderKinderListe() {
  const el = document.getElementById('st-kinder-liste');
  if (el) el.innerHTML = stKinderListeHtml();
}

// ── Betriebsstätten ──────────────────────────────────────────────────────────

window.stAddBetriebsstaette = function() {
  stState.betriebsstaetten.push({ gemeinde: '', hebesatz: 400, arbeitsloehne: 0, taetigkeitsanteil_pct: 0, prozent_manuell: 0, vorauszahlung: 0 });
  stRenderBetriebsstaettenTabelle();
};
window.stRemoveBetriebsstaette = function(i) {
  stState.betriebsstaetten.splice(i, 1);
  stRenderBetriebsstaettenTabelle();
};
window.stSetBetriebsstaetteField = function(i, key, value, isNumber = true) {
  stState.betriebsstaetten[i][key] = isNumber ? stNum(value) : value;
};

function stBetriebsstaettenTabelleHtml() {
  const arbeitsloehneModus = stState.zerlegungsmodus === 'arbeitsloehne';
  const rows = stState.betriebsstaetten.map((b, i) => `
    <div class="form-row" style="align-items:flex-end;gap:0.5rem;margin-bottom:0.5rem">
      <div class="form-group" style="flex:1;margin-bottom:0">
        <label class="form-label">Gemeinde</label>
        <input class="form-input" value="${escapeHtml(b.gemeinde)}" onblur="stSetBetriebsstaetteField(${i},'gemeinde',this.value,false)">
      </div>
      <div class="form-group" style="width:6rem;margin-bottom:0">
        <label class="form-label">Hebesatz %</label>
        <input class="form-input mono" type="number" step="1" value="${b.hebesatz}" onblur="stSetBetriebsstaetteField(${i},'hebesatz',this.value)">
      </div>
      ${arbeitsloehneModus ? `
      <div class="form-group" style="width:8rem;margin-bottom:0">
        <label class="form-label">Arbeitslöhne €</label>
        <input class="form-input mono" type="number" step="500" value="${b.arbeitsloehne}" onblur="stSetBetriebsstaetteField(${i},'arbeitsloehne',this.value)"
          title="Bereits je Arbeitnehmer auf 50.000 € gedeckelt eintragen (§ 31 Abs. 4 GewStG)">
      </div>
      <div class="form-group" style="width:7rem;margin-bottom:0">
        <label class="form-label">Inhaber tätig %</label>
        <input class="form-input mono" type="number" step="5" min="0" max="100" value="${b.taetigkeitsanteil_pct}" onblur="stSetBetriebsstaetteField(${i},'taetigkeitsanteil_pct',this.value)"
          title="Anteil deiner Arbeitszeit an diesem Standort — verteilt den fiktiven Unternehmerlohn (25.000 €, § 31 Abs. 5 GewStG)">
      </div>` : `
      <div class="form-group" style="width:7rem;margin-bottom:0">
        <label class="form-label">Anteil %</label>
        <input class="form-input mono" type="number" step="1" min="0" max="100" value="${b.prozent_manuell}" onblur="stSetBetriebsstaetteField(${i},'prozent_manuell',this.value)">
      </div>`}
      <div class="form-group" style="width:8rem;margin-bottom:0">
        <label class="form-label">GewSt-VZ €</label>
        <input class="form-input mono" type="number" step="100" value="${b.vorauszahlung ?? 0}" onblur="stSetBetriebsstaetteField(${i},'vorauszahlung',this.value)"
          title="Bereits geleistete Gewerbesteuer-Vorauszahlung an diese Gemeinde">
      </div>
      <button class="btn btn-ghost btn-sm" onclick="stRemoveBetriebsstaette(${i})" title="Betriebsstätte entfernen" style="margin-bottom:0.1rem">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="14" height="14"><path d="M18 6L6 18M6 6l12 12"/></svg>
      </button>
    </div>`).join('');
  return rows || `<p class="form-hint">Mindestens eine Betriebsstätte wird für die Gewerbesteuer benötigt.</p>`;
}

function stRenderBetriebsstaettenTabelle() {
  const el = document.getElementById('st-betriebsstaetten-tabelle');
  if (el) el.innerHTML = stBetriebsstaettenTabelleHtml();
}

// ── Speichern & Berechnen ────────────────────────────────────────────────────

async function stSaveUndBerechnen() {
  const payload = { ...stState };
  delete payload.jahr; // Jahr wird über den URL-Pfad adressiert, nicht im Body geändert
  payload.jahr = stState.jahr;
  try {
    if (stExists) {
      await api.steuer.update(stState.jahr, payload);
    } else {
      await api.steuer.create(payload);
      stExists = true;
    }
    stErgebnis = await api.steuer.berechnung(stState.jahr);
    toast('Steuerprognose gespeichert');
    stRender();
  } catch (e) {
    toast(e.message);
  }
}

// ── Ergebnis-Darstellung ─────────────────────────────────────────────────────

// Listet die einzelnen Einkunftsquellen auf, bevor sie zur "Summe der
// Einkünfte" addiert werden — sonst verschwindet die Herkunft einer
// Veränderung (z. B. Fotostudio-Gewinn gestiegen vs. Vermietung geschrumpft)
// hinter einer einzigen Zahl. Quellen ohne Wert werden ausgeblendet, damit die
// Liste nicht mit Nullzeilen (z. B. keine Vermietung) vollläuft.
function stEinkuenfteZeilenHtml(ek) {
  if (!ek) return '';
  const zeilen = [
    ['Gewinn Gewerbebetrieb (Ehemann)', ek.gewerbebetrieb],
    ['Gewinn Gewerbebetrieb (Ehefrau)', ek.gewerbebetrieb_ehefrau],
    ['Nichtselbstständige Arbeit (Ehefrau, netto)', ek.nichtselbststaendig_ehefrau],
    ['Vermietung und Verpachtung (netto)', ek.vermietung],
    ['Sonstige Einkünfte', ek.sonstige],
  ].filter(([, wert]) => wert !== 0);
  if (!zeilen.length) return '';
  return zeilen.map(([label, wert]) => `
      <div style="display:flex;justify-content:space-between;padding:0.25rem 0;color:var(--wash-grey)">
        <span>${label}</span><span class="mono">${fmt.eur(wert)}</span>
      </div>`).join('');
}

function stErgebnisHtml() {
  if (!stErgebnis) return '';
  const e = stErgebnis;
  const nachzahlungFarbe = e.nachzahlung_gesamt > 0 ? 'stat-card--red' : 'stat-card--green';
  const nachzahlungLabel = e.nachzahlung_gesamt > 0 ? 'Erwartete Nachzahlung' : 'Erwartete Erstattung';

  return `
    <div class="form-section-head" style="margin-top:1.5rem">Ergebnis</div>
    <div class="stat-grid" style="grid-template-columns:repeat(auto-fit,minmax(160px,1fr))">
      <div class="stat-card stat-card--gold">
        <div class="label">Gesamtbelastung</div>
        <div class="value mono">${fmt.eur(e.gesamtbelastung)}</div>
      </div>
      <div class="stat-card ${nachzahlungFarbe}">
        <div class="label">${nachzahlungLabel}</div>
        <div class="value mono">${fmt.eur(Math.abs(e.nachzahlung_gesamt))}</div>
      </div>
      <div class="stat-card stat-card--amber">
        <div class="label">Monatliche Rücklage</div>
        <div class="value mono">${fmt.eur(e.monatliche_ruecklage_empfehlung)}</div>
      </div>
      <div class="stat-card">
        <div class="label">Gewerbesteuer gesamt</div>
        <div class="value mono">${fmt.eur(e.gewerbesteuer_gesamt)}</div>
      </div>
    </div>

    <div class="card" style="padding:1rem 1.25rem;margin-top:1rem">
      ${stEinkuenfteZeilenHtml(e.einkuenfte)}
      <div style="display:flex;justify-content:space-between;padding:0.25rem 0;font-weight:600;border-top:1px dashed var(--ink-wash);margin-top:0.35rem;padding-top:0.6rem">
        <span>Summe der Einkünfte</span><span class="mono">${fmt.eur(e.summe_einkuenfte)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;padding:0.25rem 0">
        <span>zu versteuerndes Einkommen (vor Kinderfreibetrag)</span><span class="mono">${fmt.eur(e.zve_vor_kinderfreibetrag)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;padding:0.25rem 0;border-top:1px dashed var(--ink-wash);margin-top:0.35rem;padding-top:0.6rem">
        <span>Tarifliche Einkommensteuer</span><span class="mono">${fmt.eur(e.est_tariflich)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;padding:0.25rem 0;color:var(--wash-grey)">
        <span>− Anrechnung Gewerbesteuer (§ 35 EStG)</span><span class="mono">− ${fmt.eur(e.anrechnung_35a)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;padding:0.25rem 0;font-weight:600">
        <span>ESt nach Anrechnung</span><span class="mono">${fmt.eur(e.est_nach_anrechnung)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;padding:0.25rem 0">
        <span>+ Solidaritätszuschlag</span><span class="mono">${fmt.eur(e.soli)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;padding:0.25rem 0">
        <span>+ Kirchensteuer</span><span class="mono">${fmt.eur(e.kirchensteuer)}</span>
      </div>
      <div style="display:flex;justify-content:space-between;padding:0.25rem 0">
        <span>+ Gewerbesteuer (nach Zerlegung)</span><span class="mono">${fmt.eur(e.gewerbesteuer_gesamt)}</span>
      </div>
    </div>

    <div class="card" style="padding:1rem 1.25rem;margin-top:0.75rem">
      <div class="form-section-head" style="margin:0 0 0.5rem">Günstigerprüfung Kinder</div>
      <p style="font-size:var(--text-sm)">
        ${e.kinder.anzahl_anspruchsberechtigt} anspruchsberechtigte(s) Kind(er) —
        ${e.kinder.kinderfreibetrag_guenstiger
          ? `Kinderfreibetrag ist günstiger. Ersparnis ${fmt.eur(e.kinder.steuerersparnis_kfb)}, davon wird das erhaltene Kindergeld (${fmt.eur(e.kinder.kindergeld_gesamt)}) der Steuer wieder hinzugerechnet.`
          : `Kindergeld (${fmt.eur(e.kinder.kindergeld_gesamt)}) bleibt günstiger als der Kinderfreibetrag.`}
      </p>
    </div>

    <div class="card" style="padding:0;margin-top:0.75rem">
      <table class="data-table">
        <thead><tr><th>Gemeinde</th><th>Hebesatz</th><th class="right">Anteil</th><th class="right">Messbetrag-Anteil</th><th class="right">Gewerbesteuer</th></tr></thead>
        <tbody>
          ${e.zerlegung.map(z => `
            <tr>
              <td>${escapeHtml(z.gemeinde)}</td>
              <td class="mono">${z.hebesatz.toFixed(0)} %</td>
              <td class="right mono">${z.anteil_pct.toFixed(1)} %</td>
              <td class="right mono">${fmt.eur(z.messbetrag_anteil)}</td>
              <td class="right mono">${fmt.eur(z.gewerbesteuer)}</td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>

    <p class="form-hint" style="margin-top:0.75rem">${escapeHtml(e.hinweis)}</p>
  `;
}

function stRender() {
  const s = stState;
  document.getElementById('modal-body').innerHTML = `
    <p class="form-hint">Planungsrechnung zur eigenen Vorsorge — ersetzt keine Steuerberatung. Werte einmal im Monat nachpflegen, um die Prognose aktuell zu halten.</p>

    <div class="form-section-head">Grunddaten</div>
    <div class="form-group" style="max-width:12rem">
      <label class="form-label">Steuerjahr</label>
      <select class="form-select mono" onchange="stSwitchJahr(this.value)">
        ${stJahresliste().map(j => `<option value="${j}" ${j === s.jahr ? 'selected' : ''}>${j}</option>`).join('')}
      </select>
    </div>
    ${stIstNaeherung ? `<p class="form-hint" style="color:#F87171">Für ${s.jahr} liegt noch kein eigens recherchierter Tarif vor — die Berechnung nähert sich mit den Werten des jüngsten bekannten Jahres an.</p>` : ''}
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Veranlagung</label>
        <select class="form-select" onchange="stSetFieldRerender('veranlagung', this.value)">
          <option value="zusammen" ${s.veranlagung === 'zusammen' ? 'selected' : ''}>Zusammenveranlagung (Splitting)</option>
          <option value="einzeln" ${s.veranlagung === 'einzeln' ? 'selected' : ''}>Einzelveranlagung</option>
        </select>
      </div>
      <div class="form-group">
        <label class="form-label">Kirchensteuerpflicht</label>
        <select class="form-select" onchange="stSetField('kirchensteuerpflicht', this.value, false)">
          <option value="niemand" ${s.kirchensteuerpflicht === 'niemand' ? 'selected' : ''}>Niemand</option>
          <option value="beide" ${s.kirchensteuerpflicht === 'beide' ? 'selected' : ''}>Beide</option>
          <option value="ich" ${s.kirchensteuerpflicht === 'ich' ? 'selected' : ''}>Nur ich</option>
          <option value="ehefrau" ${s.kirchensteuerpflicht === 'ehefrau' ? 'selected' : ''}>Nur meine Frau</option>
        </select>
      </div>
    </div>

    <div class="form-section-head">Einkünfte</div>
    <div class="st-person-cols">
      <div class="st-person-card">
        <div class="st-person-card-head">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" width="15" height="15"><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a8 8 0 0116 0v1"/></svg>
          Ich
        </div>
        <div class="form-group">
          <label class="form-label">Gewinn aus Gewerbebetrieb (€)</label>
          <input class="form-input mono" type="number" step="500" value="${s.gewinn_gewerbebetrieb}" onblur="stSetField('gewinn_gewerbebetrieb', this.value)">
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label class="form-label">Sonstige Einkünfte (€)</label>
          <input class="form-input mono" type="number" step="100" value="${s.sonstige_einkuenfte}" onblur="stSetField('sonstige_einkuenfte', this.value)">
        </div>
      </div>
      <div class="st-person-card">
        <div class="st-person-card-head">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" width="15" height="15"><circle cx="12" cy="8" r="4"/><path d="M4 21v-1a8 8 0 0116 0v1"/></svg>
          Ehefrau
        </div>
        <div class="form-group">
          <label class="form-label">Gewinn aus Gewerbebetrieb (€)</label>
          <input class="form-input mono" type="number" step="500" value="${s.gewinn_gewerbebetrieb_ehefrau}" onblur="stSetField('gewinn_gewerbebetrieb_ehefrau', this.value)">
        </div>
        <div class="form-group">
          <label class="form-label">Bruttolohn (€)</label>
          <input class="form-input mono" type="number" step="500" value="${s.bruttolohn_ehefrau}" onblur="stSetField('bruttolohn_ehefrau', this.value)">
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label class="form-label">Werbungskosten (€)</label>
          <input class="form-input mono" type="number" step="50" value="${s.werbungskosten_ehefrau}" onblur="stSetField('werbungskosten_ehefrau', this.value)">
          <p class="form-hint">Mindestens der Arbeitnehmer-Pauschbetrag wird automatisch angesetzt.</p>
        </div>
      </div>
    </div>
    <div class="st-person-card" style="margin-top:0.75rem">
      <div class="st-person-card-head">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" width="15" height="15"><path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2z"/></svg>
        Gemeinsam — Vermietung
      </div>
      <div class="form-row">
        <div class="form-group" style="margin-bottom:0">
          <label class="form-label">Einnahmen (€)</label>
          <input class="form-input mono" type="number" step="100" value="${s.vermietung_einnahmen}" onblur="stSetField('vermietung_einnahmen', this.value)">
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label class="form-label">Werbungskosten (€)</label>
          <input class="form-input mono" type="number" step="100" value="${s.vermietung_werbungskosten}" onblur="stSetField('vermietung_werbungskosten', this.value)">
        </div>
        <div class="form-group" style="margin-bottom:0">
          <label class="form-label">AfA (€)</label>
          <input class="form-input mono" type="number" step="50" value="${s.vermietung_afa}" onblur="stSetField('vermietung_afa', this.value)">
        </div>
      </div>
    </div>

    <div class="form-section-head">Abzüge / Sonderausgaben</div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Kranken-/Pflegeversicherung gesamt (€)</label>
        <input class="form-input mono" type="number" step="100" value="${s.kv_pv_beitraege_gesamt}" onblur="stSetField('kv_pv_beitraege_gesamt', this.value)">
      </div>
      <div class="form-group">
        <label class="form-label">Basisrente / Rürup (€)</label>
        <input class="form-input mono" type="number" step="100" value="${s.basisrente_beitrag}" onblur="stSetField('basisrente_beitrag', this.value)">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Übrige Vorsorge — ich (€)</label>
        <input class="form-input mono" type="number" step="50" value="${s.uebrige_vorsorge_ich}" onblur="stSetField('uebrige_vorsorge_ich', this.value)">
      </div>
      <div class="form-group">
        <label class="form-label">Übrige Vorsorge — Ehefrau (€)</label>
        <input class="form-input mono" type="number" step="50" value="${s.uebrige_vorsorge_ehefrau}" onblur="stSetField('uebrige_vorsorge_ehefrau', this.value)">
      </div>
    </div>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Spenden (€)</label>
        <input class="form-input mono" type="number" step="50" value="${s.spenden}" onblur="stSetField('spenden', this.value)">
      </div>
      <div class="form-group">
        <label class="form-label">Kinderbetreuungskosten (€)</label>
        <input class="form-input mono" type="number" step="50" value="${s.kinderbetreuungskosten}" onblur="stSetField('kinderbetreuungskosten', this.value)">
      </div>
      <div class="form-group">
        <label class="form-label">Handwerkerleistungen — Lohnanteil (€)</label>
        <input class="form-input mono" type="number" step="50" value="${s.handwerkerleistungen}" onblur="stSetField('handwerkerleistungen', this.value)">
      </div>
    </div>

    <div class="form-section-head">Kinder</div>
    <div id="st-kinder-liste">${stKinderListeHtml()}</div>
    <button class="sp-add-btn" onclick="stAddKind()" style="margin-bottom:0.5rem">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M12 5v14M5 12h14"/></svg>
      Kind hinzufügen
    </button>

    <div class="form-section-head">Gewerbesteuer — Zerlegung</div>
    <div class="form-group">
      <label class="form-label">Zerlegungsmaßstab</label>
      <select class="form-select" onchange="stSetFieldRerender('zerlegungsmodus', this.value)">
        <option value="arbeitsloehne" ${s.zerlegungsmodus === 'arbeitsloehne' ? 'selected' : ''}>Arbeitslöhne (gesetzeskonform, § 29 GewStG)</option>
        <option value="prozent" ${s.zerlegungsmodus === 'prozent' ? 'selected' : ''}>Fester Prozentsatz (eigene Schätzung)</option>
      </select>
    </div>
    <div id="st-betriebsstaetten-tabelle">${stBetriebsstaettenTabelleHtml()}</div>
    <button class="sp-add-btn" onclick="stAddBetriebsstaette()" style="margin-bottom:0.5rem">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" width="13" height="13"><path d="M12 5v14M5 12h14"/></svg>
      Betriebsstätte hinzufügen
    </button>
    <div class="form-row">
      <div class="form-group">
        <label class="form-label">Finanzierungsanteile § 8 Nr. 1 GewStG (€)</label>
        <input class="form-input mono" type="number" step="1000" value="${s.gewst_hinzurechnung_zinsen_mieten}" onblur="stSetField('gewst_hinzurechnung_zinsen_mieten', this.value)">
        <p class="form-hint">Bereits gewichtete Summe wie im Bescheid: Zinsen voll, Miete bewegliche WG ⅕, unbewegliche ⅟₂, Lizenzen ¼. Der Freibetrag von 200.000 € wird automatisch abgezogen.</p>
      </div>
      <div class="form-group">
        <label class="form-label">Kürzung Grundbesitz (§ 9 GewStG, €)</label>
        <input class="form-input mono" type="number" step="100" value="${s.gewst_kuerzung_grundbesitz}" onblur="stSetField('gewst_kuerzung_grundbesitz', this.value)">
      </div>
    </div>

    <div class="form-section-head">Vorauszahlungen &amp; Abgleich</div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">ESt-VZ Q1 (€)</label><input class="form-input mono" type="number" step="100" value="${s.est_vz_q1}" onblur="stSetField('est_vz_q1', this.value)"></div>
      <div class="form-group"><label class="form-label">ESt-VZ Q2 (€)</label><input class="form-input mono" type="number" step="100" value="${s.est_vz_q2}" onblur="stSetField('est_vz_q2', this.value)"></div>
      <div class="form-group"><label class="form-label">ESt-VZ Q3 (€)</label><input class="form-input mono" type="number" step="100" value="${s.est_vz_q3}" onblur="stSetField('est_vz_q3', this.value)"></div>
      <div class="form-group"><label class="form-label">ESt-VZ Q4 (€)</label><input class="form-input mono" type="number" step="100" value="${s.est_vz_q4}" onblur="stSetField('est_vz_q4', this.value)"></div>
    </div>
    <div class="form-row">
      <div class="form-group"><label class="form-label">Lohnsteuer Ehefrau (€)</label><input class="form-input mono" type="number" step="100" value="${s.lohnsteuer_ehefrau}" onblur="stSetField('lohnsteuer_ehefrau', this.value)"></div>
      <div class="form-group"><label class="form-label">Soli Ehefrau (€)</label><input class="form-input mono" type="number" step="10" value="${s.soli_ehefrau}" onblur="stSetField('soli_ehefrau', this.value)"></div>
      <div class="form-group"><label class="form-label">Kirchensteuer Ehefrau (€)</label><input class="form-input mono" type="number" step="10" value="${s.kirchensteuer_ehefrau}" onblur="stSetField('kirchensteuer_ehefrau', this.value)"></div>
    </div>
    <div class="form-row">
    </div>

    ${stErgebnisHtml()}
  `;
}
