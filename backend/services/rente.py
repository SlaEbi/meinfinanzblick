"""Rentenplanung — Rentenbeginn, Einkommens-Zeitstrahl, Netto-Lücke.

Phase A: Brutto-Renten je Baustein, Rentenbeginn nach Regelaltersgrenze.
Phase B: Netto nach Einkommensteuer, Soli, Kirchensteuer und Kranken-/
Pflegeversicherung, alles in heutiger Kaufkraft.

Rechenansatz „real": Jede nominale Zahlung wird mit der angenommenen
Inflation auf heutige Euro abgezinst. Steuertarif, KV-Freibeträge und
Beitragsbemessungsgrenze werden mit den heutigen Werten angewendet — das
entspricht der Annahme, dass sie mit der Inflation mitwachsen. Nur der
Rentenfreibetrag der gesetzlichen Rente bleibt nominal fest (§ 22 EStG)
und verliert darum real an Wert.

Planungsrechnung für die eigene Vorsorge, keine Steuer- oder Rentenberatung.
"""
from dataclasses import dataclass, field, replace
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Optional

from .steuer import est_tarif, solidaritaetszuschlag

D = Decimal
CENT = D('0.01')
PERSONEN = ('ich', 'ehefrau')

# ── Sozialversicherung (Rechengrößen 2026, monatlich) ──
KV_ALLGEMEIN_PCT = D('14.6')
KV_BBG_MONAT = D('5812.50')            # Beitragsbemessungsgrenze KV/PV 2026
VERSORGUNG_FREIBETRAG_MONAT = D('197.75')   # 1/20 der Bezugsgröße 2026 (§ 226 Abs. 2 SGB V)
WERBUNGSKOSTEN_RENTE = D(102)          # § 9a Nr. 3 EStG, je Person mit Renteneinkünften
SONDERAUSGABEN_PAUSCH = D(36)          # § 10c EStG, je Person
ABGELTUNG_PCT = D(25)


def _cent(x: D) -> D:
    return x.quantize(CENT, rounding=ROUND_HALF_UP)


def _add_months(d: date, monate: int) -> date:
    """Monate addieren; Tag wird auf das Monatsende gekappt (31.01. + 1 → 28./29.02.)."""
    m = d.month - 1 + monate
    jahr, monat = d.year + m // 12, m % 12 + 1
    naechster = date(jahr + (monat == 12), monat % 12 + 1, 1)
    return date(jahr, monat, min(d.day, (naechster - timedelta(days=1)).day))


def _monatserster(d: date) -> date:
    return date(d.year, d.month, 1)


def _monate_zwischen(von: date, bis: date) -> int:
    """Ganze Kalendermonate von Monat `von` bis Monat `bis` (Tage egal)."""
    return (bis.year - von.year) * 12 + bis.month - von.month


def _lebensjahre(geburt: date, stichtag: date) -> int:
    return stichtag.year - geburt.year - ((stichtag.month, stichtag.day) < (geburt.month, geburt.day))


def regelaltersgrenze(geburtsjahr: int) -> tuple[int, int]:
    """Regelaltersgrenze der gesetzlichen Rente (§ 235 SGB VI) als (Jahre, Monate)."""
    if geburtsjahr <= 1946:
        return 65, 0
    if geburtsjahr <= 1958:
        zusatz = geburtsjahr - 1946           # 1947: +1 Monat … 1958: +12 Monate
        return 65 + zusatz // 12, zusatz % 12
    if geburtsjahr <= 1963:
        return 66, (geburtsjahr - 1958) * 2   # 1959: +2 … 1963: +10 Monate
    return 67, 0


def rentenbeginn(geburtsdatum: date, alter_jahre: int, alter_monate: int = 0) -> date:
    """Rentenbeginn: Monatserster nach Vollendung des Alters (§ 99 SGB VI).

    Vollendet ist ein Lebensjahr am Tag vor dem Geburtstag — wer am 1. eines
    Monats geboren ist, bekommt die Rente darum schon ab diesem Monat."""
    vollendung = _add_months(geburtsdatum, alter_jahre * 12 + alter_monate) - timedelta(days=1)
    return _add_months(_monatserster(vollendung), 1)


def zugangsfaktor(monate_abweichung: int) -> D:
    """Zugangsfaktor der gesetzlichen Rente (§ 77 SGB VI): 0,3 % Abschlag je Monat
    vor der Regelaltersgrenze, 0,5 % Zuschlag je Monat danach."""
    if monate_abweichung < 0:
        return 1 + D('0.003') * monate_abweichung
    return 1 + D('0.005') * monate_abweichung


def gesetzliche_rente_angepasst(rente_rag: D, rente_bisher: D, monate_abweichung: int,
                                monate_bis_rag: int) -> D:
    """Gesetzliche Rente bei Beginn abweichend von der Regelaltersgrenze.

    rente_rag   — Prognose der Renteninfo zur Regelaltersgrenze (heutige Werte)
    rente_bisher — bereits erreichte Anwartschaft; ist sie bekannt, fehlen bzw. kommen
                   bei früherem/späterem Beginn die anteiligen Beitragsmonate dazu.
    """
    basis = D(rente_rag)
    if rente_bisher and monate_abweichung and monate_bis_rag > 0:
        zuwachs_je_monat = (D(rente_rag) - D(rente_bisher)) / monate_bis_rag
        basis = max(D(rente_bisher), basis + zuwachs_je_monat * monate_abweichung)
    return basis * zugangsfaktor(monate_abweichung)


def barwert_monatsrente(rente: D, zins_pa: D, monate: int) -> D:
    """Kapital, das eine monatliche Entnahme `rente` über `monate` Monate trägt
    (nachschüssig, monatliche Verzinsung zins_pa/12 — exakt die Umkehrung von
    kapitalentnahme.entnahme_aus_laufzeit)."""
    if rente <= 0 or monate <= 0:
        return D(0)
    r = zins_pa / 12
    if r == 0:
        return _cent(rente * monate)
    return _cent(rente * (1 - (1 + r) ** -monate) / r)


# ── Steuerliche Behandlung ───────────────────────────────────────────────────

def besteuerungsanteil(beginn_jahr: int) -> D:
    """Besteuerungsanteil der Basisversorgung in % (§ 22 Nr. 1 S. 3 a aa EStG,
    seit dem Wachstumschancengesetz +0,5 Punkte je Jahrgang ab 2023)."""
    if beginn_jahr <= 2005:
        return D(50)
    if beginn_jahr <= 2020:
        return D(50 + 2 * (beginn_jahr - 2005))
    if beginn_jahr <= 2022:
        return D(80 + (beginn_jahr - 2020))
    return min(D(100), D('82.5') + D('0.5') * (beginn_jahr - 2023))


# Ertragsanteil privater Leibrenten (§ 22 Nr. 1 S. 3 a bb EStG):
# (ab vollendetem Lebensjahr, Ertragsanteil %) — aufsteigend
_ERTRAGSANTEIL = [
    (0, 59), (2, 58), (4, 57), (6, 56), (9, 55), (11, 54), (13, 53), (15, 52), (17, 51),
    (19, 50), (21, 49), (23, 48), (25, 47), (27, 46), (28, 45), (30, 44), (32, 43),
    (33, 42), (35, 41), (36, 40), (38, 39), (39, 38), (41, 37), (42, 36), (43, 35),
    (45, 34), (46, 33), (48, 32), (49, 31), (50, 30), (51, 29), (53, 28), (54, 27),
    (55, 26), (57, 25), (58, 24), (59, 23), (60, 22), (62, 21), (63, 20), (64, 19),
    (65, 18), (67, 17), (68, 16), (69, 15), (71, 14), (72, 13), (74, 12), (75, 11),
    (76, 10), (78, 9), (80, 8), (81, 7), (83, 6), (85, 5), (88, 4), (92, 3), (94, 2), (97, 1),
]


def ertragsanteil(alter: int) -> D:
    wert = 59
    for ab, pct in _ERTRAGSANTEIL:
        if alter >= ab:
            wert = pct
    return D(wert)


STEUERART_STANDARD = {
    'gesetzlich': 'kohorte', 'basis': 'kohorte', 'betrieblich': 'voll',
    'privat': 'ertragsanteil', 'sonstige': 'keine',
}
KAPITAL_STEUERART_STANDARD = {
    'betrieblich': 'fuenftel', 'privat': 'halbeinkuenfte', 'gesetzlich': 'keine',
    'basis': 'keine', 'sonstige': 'keine',
}
# 'heute': Betrag in heutiger Kaufkraft (z. B. DRV-Renteninfo ohne Anpassungen) —
# wächst bis zum Beginn mit der Inflation. 'nominal': fester Euro-Betrag zum Beginn.
WERTBASIS_STANDARD = {
    'gesetzlich': 'heute', 'basis': 'heute', 'betrieblich': 'nominal',
    'privat': 'nominal', 'sonstige': 'heute',
}
KV_ART_STANDARD = {
    'gesetzlich': 'rente', 'betrieblich': 'versorgung', 'basis': 'keine',
    'privat': 'keine', 'sonstige': 'keine',
}


# ── Eingaben ─────────────────────────────────────────────────────────────────

@dataclass
class Person:
    geburtsdatum: date
    eintritt_jahre: Optional[int] = None    # None → Regelaltersgrenze
    eintritt_monate: int = 0
    kv_status: str = 'kvdr'                 # kvdr | freiwillig | privat
    kv_beitrag_privat: D = D(0)             # PKV-Beitrag mtl. in heutigen Euro

    @property
    def eintrittsalter(self) -> tuple[int, int]:
        if self.eintritt_jahre is None:
            return regelaltersgrenze(self.geburtsdatum.year)
        return self.eintritt_jahre, self.eintritt_monate or 0

    @property
    def rentenbeginn(self) -> date:
        return rentenbeginn(self.geburtsdatum, *self.eintrittsalter)


@dataclass
class Baustein:
    id: int
    bezeichnung: str
    person: str                          # 'ich' | 'ehefrau'
    schicht: str
    auszahlung: str = 'rente'            # 'rente' | 'kapital'
    rente_monatlich: D = D(0)
    kapital_betrag: D = D(0)
    beginn: Optional[date] = None        # None → Rentenbeginn der Person
    ende: Optional[date] = None          # letzter Zahlmonat (befristete Renten)
    dynamik_pct: D = D(0)                # jährliche Steigerung ab Beginn
    steuerart: Optional[str] = None      # None → Standard der Schicht
    kv_art: Optional[str] = None         # None → Standard der Schicht
    eingezahlte_beitraege: D = D(0)      # für Ertragsermittlung bei Kapital-LV
    wertbasis: Optional[str] = None      # None → Standard der Schicht ('heute' | 'nominal')
    rente_bisher_monatlich: D = D(0)     # bereits erreichte Anwartschaft (DRV-Renteninfo)
    kapital_alternativ: D = D(0)         # Kapitalbetrag bei Ausübung des Kapitalwahlrechts
    em_rente_monatlich: D = D(0)         # Rente wegen voller Erwerbsminderung (DRV-Renteninfo)
    hinterbliebenen_pct: D = D(0)        # Anteil, der an den Partner weiterläuft (bAV, privat)
    todesfall_kapital: D = D(0)          # Einmalzahlung bei Tod vor Auszahlung/Rentenbeginn
    jahresfaktor: Optional[dict] = None  # Jahr → Faktor (z. B. Einkommensanrechnung Witwenrente)

    @property
    def basis(self) -> str:
        if self.auszahlung == 'kapital':
            return 'nominal'
        return self.wertbasis or WERTBASIS_STANDARD.get(self.schicht, 'nominal')

    @property
    def steuer(self) -> str:
        if self.steuerart:
            return self.steuerart
        tabelle = KAPITAL_STEUERART_STANDARD if self.auszahlung == 'kapital' else STEUERART_STANDARD
        return tabelle.get(self.schicht, 'keine')

    @property
    def kv(self) -> str:
        return self.kv_art or KV_ART_STANDARD.get(self.schicht, 'keine')


@dataclass
class Annahmen:
    inflation_pct: D = D(0)
    zins_pct: D = D(0)                   # nominaler Zins auf Rücklagen
    kv_zusatz_pct: D = D('2.9')          # durchschnittl. Zusatzbeitrag
    pv_satz_pct: D = D('3.6')
    kirchensteuer_pct: D = D(0)
    netto: bool = True                   # False → reine Brutto-Rechnung (Phase A)


@dataclass
class Prognose:
    personen: dict = field(default_factory=dict)
    jahre: list = field(default_factory=list)
    kapitalauszahlungen: list = field(default_factory=list)
    ereignisse: list = field(default_factory=list)
    kennzahlen: Optional[dict] = None
    hinweise: list = field(default_factory=list)
    # Zwischenwerte für die Szenario-Rechnung (werden nicht ausgeliefert)
    luecke_monat: dict = field(default_factory=dict, repr=False)
    kapital_zufluss: list = field(default_factory=list, repr=False)   # (Monat, netto real)
    erster_ruhestand: Optional[date] = None
    voll_ruhestand: Optional[date] = None
    ende_planung: Optional[date] = None


# ── Bausteine im Zeitverlauf ─────────────────────────────────────────────────

def _start(b: Baustein, personen: dict[str, Person]) -> Optional[date]:
    if b.beginn:
        return _monatserster(b.beginn)
    p = personen.get(b.person)
    return p.rentenbeginn if p else None


def monatsbetrag(b: Baustein, start: date, monat: date) -> D:
    """Nominale Rente eines Bausteins im Kalendermonat `monat` (Monatserster)."""
    if b.auszahlung != 'rente' or monat < start:
        return D(0)
    if b.ende and monat > _monatserster(b.ende):
        return D(0)
    jahre = _monate_zwischen(start, monat) // 12
    betrag = D(b.rente_monatlich) * (1 + D(b.dynamik_pct) / 100) ** jahre
    if b.jahresfaktor:
        betrag *= b.jahresfaktor.get(monat.year, D(1))
    return betrag


def _deflator(heute_monat: date, inflation_pct: D, monat: date) -> D:
    k = _monate_zwischen(heute_monat, monat)
    return (1 + D(inflation_pct) / 100) ** (D(k) / 12) if k else D(1)


def abschlag_anpassen(b: Baustein, personen: dict, heute_monat: date) -> Baustein:
    """Gesetzliche Rente mit Abschlag/Zuschlag, wenn sie mit dem (abweichenden)
    Rentenbeginn der Person startet — die Renteninfo rechnet zur Regelaltersgrenze."""
    p = personen.get(b.person)
    if b.schicht != 'gesetzlich' or b.beginn or p is None:
        return b
    rag_beginn = rentenbeginn(p.geburtsdatum, *regelaltersgrenze(p.geburtsdatum.year))
    abw = _monate_zwischen(rag_beginn, p.rentenbeginn)
    if not abw:
        return b
    neu = gesetzliche_rente_angepasst(D(b.rente_monatlich), D(b.rente_bisher_monatlich or 0), abw,
                                      _monate_zwischen(heute_monat, rag_beginn))
    return replace(b, rente_monatlich=neu)


def nominal_vorbereitet(b: Baustein, personen: dict, start: date, heute_monat: date, inflation_pct: D) -> Baustein:
    """Baustein mit nominalem Anfangsbetrag zum Beginn (Abschlag + Wertbasis eingerechnet)."""
    b = abschlag_anpassen(b, personen, heute_monat)
    if b.basis == 'heute':
        b = replace(b, rente_monatlich=D(b.rente_monatlich) * _deflator(heute_monat, inflation_pct, start))
    return b


def rentenfreibetrag(b: Baustein, start: date) -> D:
    """Nominaler steuerfreier Jahresbetrag (§ 22 EStG): (100 % − Besteuerungsanteil)
    der Jahresrente des ersten vollen Kalenderjahres nach Rentenbeginn — danach fest."""
    folgejahr = start.year + 1
    jahresrente = sum((monatsbetrag(b, start, date(folgejahr, m, 1)) for m in range(1, 13)), D(0))
    return jahresrente * (100 - besteuerungsanteil(start.year)) / 100


def steuerpflichtig_monat(b: Baustein, start: date, monat: date, nominal: D, freibetrag: D,
                          alter_bei_start: int) -> D:
    """Steuerpflichtiger Teil einer nominalen Monatsrente."""
    art = b.steuer
    if art == 'voll':
        return nominal
    if art == 'ertragsanteil':
        return nominal * ertragsanteil(alter_bei_start) / 100
    if art == 'kohorte':
        if monat.year == start.year:
            return nominal * besteuerungsanteil(start.year) / 100
        return max(D(0), nominal - freibetrag / 12)
    return D(0)


def kv_monat(person: Person, rente: D, versorgung: D, sonstige: D, a: Annahmen) -> D:
    """KV-/PV-Beitrag einer Person im Monat (heutige Euro).

    rente      — gesetzliche Rente (Träger zahlt die Hälfte des KV-Beitrags)
    versorgung — Versorgungsbezüge (bAV, Versorgungswerk): voller Beitrag
    sonstige   — übrige Einnahmen (nur bei freiwillig Versicherten beitragspflichtig)
    """
    kv_voll = KV_ALLGEMEIN_PCT + a.kv_zusatz_pct
    pv = a.pv_satz_pct
    if person.kv_status == 'privat':
        if person.kv_beitrag_privat <= 0:
            return D(0)
        zuschuss = min(rente * kv_voll / 2 / 100, person.kv_beitrag_privat / 2)
        return person.kv_beitrag_privat - zuschuss

    rente_b = min(rente, KV_BBG_MONAT)
    rest = KV_BBG_MONAT - rente_b
    if person.kv_status == 'freiwillig':
        uebrige = min(versorgung + sonstige, rest)
        return rente_b * (kv_voll / 2 + pv) / 100 + uebrige * (kv_voll + pv) / 100

    # Pflichtversichert in der KVdR: Freibetrag (KV) bzw. Freigrenze (PV) für Versorgungsbezüge
    vers_kv = min(max(D(0), versorgung - VERSORGUNG_FREIBETRAG_MONAT), rest)
    vers_pv = min(versorgung, rest) if versorgung > VERSORGUNG_FREIBETRAG_MONAT else D(0)
    return (rente_b * (kv_voll / 2 + pv) + vers_kv * kv_voll + vers_pv * pv) / 100


def _einkommensteuer(zve: D, jahr: int, splitting: bool, kist_pct: D) -> D:
    est = est_tarif(max(D(0), zve), jahr, splitting)
    return est + solidaritaetszuschlag(est, jahr, splitting) + est * kist_pct / 100


# ── Prognose ─────────────────────────────────────────────────────────────────

def prognose(
    personen: dict[str, Optional[Person]],
    bausteine: list[Baustein],
    bedarf_monatlich: D,
    planungsende_alter: int,
    annahmen: Annahmen,
    heute: date,
    ruhestand_ab: Optional[date] = None,
) -> Prognose:
    """ruhestand_ab: abweichender Beginn des Bedarfs (z. B. Todesfall) — sonst der
    früheste Rentenbeginn im Haushalt."""
    erg = Prognose()
    a = annahmen
    personen = {k: v for k, v in personen.items() if v is not None}
    ich = personen.get('ich')
    if ich is None:
        erg.hinweise.append('Bitte zuerst dein Geburtsdatum in den Eckdaten eintragen.')
        return erg

    splitting = 'ehefrau' in personen
    tarifjahr = heute.year
    heute_monat = _monatserster(heute)
    inflation = 1 + D(a.inflation_pct) / 100

    def deflator(monat: date) -> D:
        return _deflator(heute_monat, a.inflation_pct, monat)

    for key, p in personen.items():
        jahre, monate = p.eintrittsalter
        rag = regelaltersgrenze(p.geburtsdatum.year)
        erg.personen[key] = {
            'geburtsdatum': p.geburtsdatum,
            'rentenbeginn': p.rentenbeginn,
            'eintritt_jahre': jahre,
            'eintritt_monate': monate,
            'regelaltersgrenze_jahre': rag[0],
            'regelaltersgrenze_monate': rag[1],
            'regelaltersgrenze_beginn': rentenbeginn(p.geburtsdatum, *rag),
            'monate_abweichung': _monate_zwischen(rentenbeginn(p.geburtsdatum, *rag), p.rentenbeginn),
            'zugangsfaktor_pct': _cent(zugangsfaktor(
                _monate_zwischen(rentenbeginn(p.geburtsdatum, *rag), p.rentenbeginn)) * 100),
        }
        label = 'Mein Rentenbeginn' if key == 'ich' else 'Rentenbeginn Ehefrau'
        erg.ereignisse.append({'datum': p.rentenbeginn, 'titel': label, 'art': 'rentenbeginn', 'person': key})

    starts: dict[int, date] = {}
    for b in bausteine:
        s = _start(b, personen)
        if s is None:
            erg.hinweise.append(
                f'„{b.bezeichnung}“ hat keinen Beginn: Geburtsdatum der Ehefrau oder Beginn des Bausteins fehlt.')
            continue
        starts[b.id] = s
        if b.auszahlung == 'rente':
            p = personen.get(b.person)
            if b.beginn and (p is None or s != p.rentenbeginn):
                erg.ereignisse.append({'datum': s, 'titel': f'Beginn {b.bezeichnung}', 'art': 'beginn',
                                       'person': b.person})
            if b.ende:
                erg.ereignisse.append({'datum': _monatserster(b.ende), 'titel': f'Ende {b.bezeichnung}',
                                       'art': 'ende', 'person': b.person})

    # Abschlag/Zuschlag und Wertbasis → nominaler Anfangsbetrag zum Beginn
    renten = [nominal_vorbereitet(b, personen, starts[b.id], heute_monat, a.inflation_pct)
              for b in bausteine if b.auszahlung == 'rente' and b.id in starts]
    kapitale = [b for b in bausteine if b.auszahlung == 'kapital' and b.id in starts]
    freibetraege = {b.id: rentenfreibetrag(b, starts[b.id]) for b in renten if b.steuer == 'kohorte'}

    def alter_bei(b: Baustein) -> int:
        p = personen.get(b.person)
        return _lebensjahre(p.geburtsdatum, starts[b.id]) if p else 65

    alter_start = {b.id: alter_bei(b) for b in renten}
    bedarf = D(bedarf_monatlich or 0)
    erster_ruhestand = ruhestand_ab or min(p.rentenbeginn for p in personen.values())
    voll_ruhestand = max(p.rentenbeginn for p in personen.values())
    ende_planung = _add_months(_monatserster(ich.geburtsdatum), planungsende_alter * 12)
    kist = D(a.kirchensteuer_pct)

    # Kapitalauszahlungen: Betrag real, Steuer je nach Art — die Einkommensteuer-
    # wirkung hängt vom übrigen Einkommen des Jahres ab und wird dort ergänzt.
    kapital_im_jahr: dict[int, list] = {}
    for b in kapitale:
        s = starts[b.id]
        f = deflator(s)
        brutto_real = D(b.kapital_betrag) / f
        ertrag_real = max(D(0), D(b.kapital_betrag) - D(b.eingezahlte_beitraege)) / f
        eintrag = {'baustein': b, 'datum': s, 'brutto_nominal': _cent(D(b.kapital_betrag)),
                   'brutto_real': brutto_real, 'ertrag_real': ertrag_real, 'steuer_real': D(0)}
        kapital_im_jahr.setdefault(s.year, []).append(eintrag)

    luecke_monat: dict[date, D] = {}
    for jahr in range(heute.year, ende_planung.year + 1):
        quellen = {b.id: D(0) for b in renten}
        brutto_monate: list[D] = []
        brutto = kv_summe = bedarf_jahr = D(0)
        stpfl = {k: D(0) for k in personen}
        sonst_kv = {k: D(0) for k in personen}
        f_mitte = deflator(date(jahr, 7, 1))
        for m in range(1, 13):
            monat = date(jahr, m, 1)
            f = deflator(monat)
            brutto_vorher = brutto
            rente_kv = {k: D(0) for k in personen}
            vers_kv = {k: D(0) for k in personen}
            sonst_m = {k: D(0) for k in personen}
            for b in renten:
                nominal = monatsbetrag(b, starts[b.id], monat)
                if not nominal:
                    continue
                real = nominal / f
                quellen[b.id] += real
                brutto += real
                if b.person in personen:
                    stpfl[b.person] += steuerpflichtig_monat(
                        b, starts[b.id], monat, nominal, freibetraege.get(b.id, D(0)), alter_start[b.id]) / f
                    {'rente': rente_kv, 'versorgung': vers_kv}.get(b.kv, sonst_m)[b.person] += real
            # bAV-Kapital: 1/120 je Monat über zehn Jahre als Versorgungsbezug (§ 229 SGB V)
            for liste in kapital_im_jahr.values():
                for k_ in liste:
                    b = k_['baustein']
                    if b.kv == 'versorgung' and b.person in personen \
                            and 0 <= _monate_zwischen(k_['datum'], monat) < 120:
                        vers_kv[b.person] += k_['brutto_real'] / 120
            if a.netto:
                for key, p in personen.items():
                    aktiv = monat >= p.rentenbeginn or rente_kv[key] or vers_kv[key] or sonst_m[key]
                    if aktiv:
                        kv_summe += kv_monat(p, rente_kv[key], vers_kv[key], sonst_m[key], a)
            brutto_monate.append(brutto - brutto_vorher)
            if monat >= erster_ruhestand:
                bedarf_jahr += bedarf

        steuer = kapital_steuer = D(0)
        if a.netto:
            einkuenfte = sum((max(D(0), v - WERBUNGSKOSTEN_RENTE) for v in stpfl.values() if v > 0), D(0))
            abzuege = SONDERAUSGABEN_PAUSCH * len(personen) + kv_summe
            zve = einkuenfte - abzuege
            steuer = _einkommensteuer(zve, tarifjahr, splitting, kist) if einkuenfte > 0 else D(0)
            for k_ in kapital_im_jahr.get(jahr, []):
                art = k_['baustein'].steuer
                if art == 'abgeltung':
                    # 25 % + Soli + KiSt (Sparerpauschbetrag bleibt außen vor)
                    est = k_['ertrag_real'] * ABGELTUNG_PCT / 100
                    k_['steuer_real'] = est * (1 + D('0.055') + kist / 100)
                elif art in ('halbeinkuenfte', 'fuenftel'):
                    basis = _einkommensteuer(zve, tarifjahr, splitting, kist)
                    if art == 'halbeinkuenfte':
                        mit = _einkommensteuer(zve + k_['ertrag_real'] / 2, tarifjahr, splitting, kist)
                        k_['steuer_real'] = max(D(0), mit - basis)
                    else:
                        mit = _einkommensteuer(zve + k_['brutto_real'] / 5, tarifjahr, splitting, kist)
                        k_['steuer_real'] = max(D(0), (mit - basis) * 5)
                kapital_steuer += k_['steuer_real']

        # Monatliche Lücke: Abzüge des Jahres anteilig zum Monatsbrutto verteilt
        netto_quote = (brutto - steuer - kv_summe) / brutto if brutto else D(1)
        for m, bm in enumerate(brutto_monate, start=1):
            monat = date(jahr, m, 1)
            if monat >= erster_ruhestand:
                luecke_monat[monat] = max(D(0), bedarf - bm * netto_quote)

        brutto_m = _cent(brutto / 12)
        steuer_m = _cent(steuer / 12)
        kv_m = _cent(kv_summe / 12)
        netto_m = brutto_m - steuer_m - kv_m
        bedarf_m = _cent(bedarf_jahr / 12)
        erg.jahre.append({
            'jahr': jahr,
            'alter': {k: jahr - p.geburtsdatum.year for k, p in personen.items()},
            'quellen': {k: _cent(v / 12) for k, v in quellen.items()},
            'summe': brutto_m,
            'steuer': steuer_m,
            'kv': kv_m,
            'netto': netto_m,
            'bedarf': bedarf_m,
            'luecke': max(D(0), bedarf_m - netto_m),
            'faktor': _cent(f_mitte * 100) / 100,   # real → nominal (Jahresmitte)
            'erwerbsphase': date(jahr, 12, 1) < voll_ruhestand,
        })

    for liste in kapital_im_jahr.values():
        for k_ in liste:
            b = k_['baustein']
            netto_real = k_['brutto_real'] - k_['steuer_real']
            erg.kapitalauszahlungen.append({
                'baustein_id': b.id, 'bezeichnung': b.bezeichnung, 'person': b.person,
                'datum': k_['datum'], 'betrag': k_['brutto_nominal'],
                'brutto_real': _cent(k_['brutto_real']), 'steuer_real': _cent(k_['steuer_real']),
                'netto_real': _cent(netto_real),
            })
            erg.ereignisse.append({'datum': k_['datum'], 'titel': f'Kapitalauszahlung {b.bezeichnung}',
                                   'art': 'kapital', 'person': b.person, 'betrag': k_['brutto_nominal']})
    erg.kapitalauszahlungen.sort(key=lambda k_: k_['datum'])
    erg.ereignisse.sort(key=lambda e: e['datum'])

    # Kennzahlen: erstes volles Kalenderjahr, in dem alle Personen in Rente sind
    kenn_jahr = voll_ruhestand.year + (voll_ruhestand.month > 1)
    zeile = next((z for z in erg.jahre if z['jahr'] == kenn_jahr), erg.jahre[-1] if erg.jahre else None)
    if zeile is None:
        return erg

    # Kapitalbedarf: Barwert aller künftigen Monatslücken ab vollem Ruhestand,
    # abgezinst mit dem Realzins (nominaler Zins abzüglich Inflation)
    real_zins = (1 + D(a.zins_pct) / 100) / inflation - 1
    r = real_zins / 12
    kapitalbedarf = D(0)
    laufzeit = max(0, _monate_zwischen(voll_ruhestand, ende_planung))
    monat = voll_ruhestand
    for k in range(laufzeit):
        l = luecke_monat.get(monat, D(0))
        if l:
            kapitalbedarf += l / (1 + r) ** (k + 1)
        monat = _add_months(monat, 1)
    kapitalbedarf = _cent(kapitalbedarf)
    kapital_netto = sum((k_['netto_real'] for k_ in erg.kapitalauszahlungen), D(0))
    erg.luecke_monat = luecke_monat
    erg.kapital_zufluss = [(_monatserster(k_['datum']), k_['netto_real']) for k_ in erg.kapitalauszahlungen]
    erg.erster_ruhestand, erg.voll_ruhestand, erg.ende_planung = erster_ruhestand, voll_ruhestand, ende_planung

    netto = zeile['netto'] if a.netto else zeile['summe']
    erg.kennzahlen = {
        'stichtag': voll_ruhestand,
        'jahr': zeile['jahr'],
        'brutto_monatlich': zeile['summe'],
        'brutto_nominal_monatlich': _cent(zeile['summe'] * zeile['faktor']),
        'steuer_monatlich': zeile['steuer'],
        'kv_monatlich': zeile['kv'],
        'netto_monatlich': netto,
        'einkommen_monatlich': netto,
        'bedarf_monatlich': _cent(bedarf),
        'luecke_monatlich': _cent(max(D(0), bedarf - netto)),
        'ueberschuss_monatlich': _cent(max(D(0), netto - bedarf)),
        'deckungsquote_pct': _cent(netto / bedarf * 100) if bedarf > 0 else None,
        'laufzeit_monate': laufzeit,
        'realzins_pct': _cent(real_zins * 100),
        'kapitalbedarf': kapitalbedarf,
        'kapital_aus_auszahlungen': _cent(kapital_netto),
        'kapital_restbedarf': _cent(max(D(0), kapitalbedarf - kapital_netto)),
    }
    return erg
