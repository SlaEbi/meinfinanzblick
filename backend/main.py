import os
from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse

from sqlalchemy import text
from .db import Base, engine
from .routers import konten, darlehen, darlehens_szenarien, depots, sachvermoegen, spending, versicherungen, notfall, networth, system, anhaenge, todos, export, backup, steuer, steuerbescheide, zinseszins, kapitalentnahme, sparziele, immobilie, hausverbrauch, rente

Base.metadata.create_all(bind=engine)

# Fehlende Spalten in bestehenden Datenbanken ergänzen
def _migrate():
    migrations = [
        ("konten",   "kontoinhaber",         "TEXT"),
        ("konten",   "bic",                  "TEXT"),
        ("konten",   "notiz",                "TEXT"),
        ("konten",   "bitwarden_name",       "TEXT"),
        ("depots",   "broker",               "TEXT"),
        ("depots",   "depotinhaber",         "TEXT"),
        ("depots",   "wertpapierdepot_nr",   "TEXT"),
        ("depots",   "verrechnungskonto",    "TEXT"),
        ("depots",   "auszahlungskonto",     "TEXT"),
        ("depots",   "bitwarden_name",       "TEXT"),
        ("depots",   "notiz",                "TEXT"),
        ("darlehen", "sondertilgung_betrag",    "NUMERIC"),
        ("darlehen", "notiz",                   "TEXT"),
        ("darlehen", "darlehen_typ",             "TEXT DEFAULT 'annuitaet'"),
        ("darlehen", "tilgungsrate_monatlich",   "NUMERIC"),
        ("darlehen", "anteil_pct",              "NUMERIC DEFAULT 100"),
        ("sachvermoegen", "anteil_pct",         "NUMERIC DEFAULT 100"),
        ("versicherungen", "frist_erinnerung",  "BOOLEAN DEFAULT 0"),
        ("vertraege",      "frist_erinnerung",  "BOOLEAN DEFAULT 0"),
        ("spending_positionen", "empfaenger",   "TEXT DEFAULT 'ich'"),
        ("depots",   "depot_bic",               "TEXT"),
        ("depots",   "verrechnungskonto_bic",   "TEXT"),
        ("depots",   "auszahlungskonto_name",   "TEXT"),
        ("depots",   "auszahlungskonto_bank",   "TEXT"),
        ("depots",   "auszahlungskonto_bic",    "TEXT"),
        ("notfall_eintraege", "gueltig_bis",    "TEXT"),
        ("steuer_betriebsstaetten", "vorauszahlung", "NUMERIC DEFAULT 0"),
        # Steuerbescheid: Felder aus der realen Bescheidstruktur nachgezogen
        ("steuer_bescheide", "veranlagung",              "TEXT DEFAULT 'zusammen'"),
        ("steuer_bescheide", "einkuenfte_gewerbebetrieb",              "NUMERIC DEFAULT 0"),
        ("steuer_bescheide", "einkuenfte_gewerbebetrieb_ehefrau",      "NUMERIC DEFAULT 0"),
        ("steuer_bescheide", "einkuenfte_nichtselbststaendig_ehefrau", "NUMERIC DEFAULT 0"),
        ("steuer_bescheide", "einkuenfte_vermietung",                  "NUMERIC DEFAULT 0"),
        ("steuer_bescheide", "einkuenfte_sonstige",                    "NUMERIC DEFAULT 0"),
        ("steuer_bescheide", "gesamtbetrag_einkuenfte",  "NUMERIC DEFAULT 0"),
        ("steuer_bescheide", "est_tariflich",            "NUMERIC DEFAULT 0"),
        ("steuer_bescheide", "anrechnung_35",            "NUMERIC DEFAULT 0"),
        ("steuer_bescheide", "kinderfreibetraege",       "NUMERIC DEFAULT 0"),
        ("steuer_bescheide", "kindergeld_hinzurechnung", "NUMERIC DEFAULT 0"),
        ("steuer_bescheide", "steuerabzugsbetraege",     "NUMERIC DEFAULT 0"),
        ("steuer_bescheide", "nachzahlungszinsen",       "NUMERIC DEFAULT 0"),
        ("steuer_bescheide", "vz_folgejahr_quartal",     "NUMERIC DEFAULT 0"),
        ("steuer_bescheide", "vorlaeufig",               "BOOLEAN DEFAULT 0"),
        ("sparziele", "aufbewahrungsort", "TEXT"),
        ("steuer_prognosen", "gewinn_gewerbebetrieb_ehefrau", "NUMERIC DEFAULT 0"),
        ("darlehens_szenarien", "tilgungsfreie_monate", "INTEGER DEFAULT 0"),
        ("darlehens_szenarien", "erste_rate_datum", "DATE"),
        ("hausverbrauch", "strom_eauto_kwh", "NUMERIC"),
        ("hausverbrauch", "strom_eauto2_kwh", "NUMERIC"),
        ("renten_einstellungen", "inflation_pct",             "NUMERIC DEFAULT 2"),
        ("renten_einstellungen", "kv_zusatz_pct",             "NUMERIC DEFAULT 2.9"),
        ("renten_einstellungen", "pv_satz_pct",               "NUMERIC DEFAULT 3.6"),
        ("renten_einstellungen", "kirchensteuer_pct",         "NUMERIC DEFAULT 0"),
        ("renten_einstellungen", "kv_status_ich",             "TEXT DEFAULT 'kvdr'"),
        ("renten_einstellungen", "kv_status_ehefrau",         "TEXT DEFAULT 'kvdr'"),
        ("renten_einstellungen", "kv_beitrag_privat_ich",     "NUMERIC DEFAULT 0"),
        ("renten_einstellungen", "kv_beitrag_privat_ehefrau", "NUMERIC DEFAULT 0"),
        ("rentenbausteine",      "steuerart",                 "TEXT"),
        ("rentenbausteine",      "kv_art",                    "TEXT"),
        ("rentenbausteine",      "wertbasis",                 "TEXT"),
        ("rentenbausteine",      "rente_bisher_monatlich",    "NUMERIC"),
        ("rentenbausteine",      "kapital_alternativ",        "NUMERIC"),
        ("renten_einstellungen", "start_vermoegen",           "NUMERIC DEFAULT 0"),
        ("renten_einstellungen", "sparrate_monatlich",        "NUMERIC DEFAULT 0"),
        ("renten_einstellungen", "rendite_pess_pct",          "NUMERIC DEFAULT 1"),
        ("renten_einstellungen", "rendite_opt_pct",           "NUMERIC DEFAULT 5"),
        ("renten_einstellungen", "volatilitaet_pct",          "NUMERIC DEFAULT 10"),
        ("renten_einstellungen", "erwerbseinkommen_ich",      "NUMERIC DEFAULT 0"),
        ("renten_einstellungen", "erwerbseinkommen_ehefrau",  "NUMERIC DEFAULT 0"),
        ("renten_einstellungen", "hinterbliebene_bedarf_pct", "NUMERIC DEFAULT 75"),
        ("renten_einstellungen", "risikoleben_ich",           "NUMERIC DEFAULT 0"),
        ("renten_einstellungen", "risikoleben_ich_bis",       "DATE"),
        ("renten_einstellungen", "risikoleben_ehefrau",       "NUMERIC DEFAULT 0"),
        ("renten_einstellungen", "risikoleben_ehefrau_bis",   "DATE"),
        ("rentenbausteine",      "em_rente_monatlich",        "NUMERIC"),
        ("rentenbausteine",      "hinterbliebenen_pct",       "NUMERIC"),
        ("rentenbausteine",      "todesfall_kapital",         "NUMERIC"),
        ("rentenbausteine",      "eingezahlte_beitraege",     "NUMERIC DEFAULT 0"),
    ]
    with engine.connect() as conn:
        for table, col, typ in migrations:
            existing = [r[1] for r in conn.execute(text(f"PRAGMA table_info({table})"))]
            if col not in existing:
                conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {col} {typ}"))
        conn.commit()

_migrate()

app = FastAPI(
    title='MeinFinanzblick API',
    description='Privates lokales Finanz-Dashboard',
    version='1.0.0',
)

app.include_router(konten.router, prefix='/api/v1')
app.include_router(darlehen.router, prefix='/api/v1')
app.include_router(darlehens_szenarien.router, prefix='/api/v1')
app.include_router(depots.router, prefix='/api/v1')
app.include_router(sachvermoegen.router, prefix='/api/v1')
app.include_router(spending.router, prefix='/api/v1')
app.include_router(versicherungen.router, prefix='/api/v1')
app.include_router(notfall.router, prefix='/api/v1')
app.include_router(networth.router, prefix='/api/v1')
app.include_router(system.router, prefix='/api/v1')
app.include_router(anhaenge.router, prefix='/api/v1')
app.include_router(todos.router, prefix='/api/v1')
app.include_router(export.router, prefix='/api/v1')
app.include_router(backup.router, prefix='/api/v1')
app.include_router(steuer.router, prefix='/api/v1')
app.include_router(steuerbescheide.router, prefix='/api/v1')
app.include_router(zinseszins.router, prefix='/api/v1')
app.include_router(kapitalentnahme.router, prefix='/api/v1')
app.include_router(sparziele.router, prefix='/api/v1')
app.include_router(immobilie.router, prefix='/api/v1')
app.include_router(hausverbrauch.router, prefix='/api/v1')
app.include_router(rente.router, prefix='/api/v1')

FRONTEND = os.path.join(os.path.dirname(__file__), '..', 'frontend')
DOCS = os.path.join(os.path.dirname(__file__), '..', 'docs')

app.mount('/css', StaticFiles(directory=os.path.join(FRONTEND, 'css')), name='css')
app.mount('/js', StaticFiles(directory=os.path.join(FRONTEND, 'js')), name='js')
app.mount('/landing', StaticFiles(directory=DOCS, html=True), name='landing')


@app.get('/')
def root():
    return FileResponse(os.path.join(FRONTEND, 'index.html'))
