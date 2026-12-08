"""Rentenplanung Phase C — Szenarien auf Basis der Netto-Prognose (rente.py).

- Vermögensverlauf: Startkapital + Sparrate bis zum Ruhestand, danach werden
  die monatlichen Netto-Lücken entnommen. Drei Renditeannahmen.
- Rentenbeginn-Vergleich: dieselbe Rechnung für Eintrittsalter 63–70.
- Kapital oder Rente: Break-even einer Kapitalwahl gegen die lebenslange Rente.

Alles in heutiger Kaufkraft; Renditen werden nominal eingegeben und mit der
Inflation in Realrenditen umgerechnet.
"""
from dataclasses import dataclass, replace
from datetime import date
from decimal import Decimal
from typing import Optional

from .rente import (
    Annahmen, Baustein, Person, Prognose, _add_months, _cent, _lebensjahre, _monatserster,
    _monate_zwischen, prognose,
)

D = Decimal
EINTRITTSALTER = range(63, 71)


def real_monatszins(nominal_pct: D, inflation_pct: D) -> D:
    """Monatlicher Realzins (geometrisch): ((1+n)/(1+i))^(1/12) − 1."""
    jahr = (1 + D(nominal_pct) / 100) / (1 + D(inflation_pct) / 100)
    return jahr ** (D(1) / 12) - 1


@dataclass
class Vermoegensverlauf:
    rendite_pct: D
    jahre: list                      # [{'jahr', 'wert'}] Stand jeweils Ende Dezember
    bei_rentenbeginn: D
    erschoepft: Optional[date]       # erster Monat ohne Restvermögen
    rest_ende: D
    roh: dict                        # Jahr → Dezemberwert ohne Untergrenze 0 (für Vergleiche)


def vermoegensverlauf(p: Prognose, start: D, sparrate: D, rendite_pct: D, inflation_pct: D,
                      heute: date) -> Vermoegensverlauf:
    """Monatssimulation: verzinsen, bis zum ersten Rentenbeginn ansparen,
    Kapitalauszahlungen (netto) zuführen, ab Ruhestand die Netto-Lücke entnehmen.
    Ein Überschuss der Renten wird bewusst nicht angespart (vorsichtige Rechnung)."""
    r = real_monatszins(rendite_pct, inflation_pct)
    zufluss: dict[date, D] = {}
    for monat, betrag in p.kapital_zufluss:
        zufluss[monat] = zufluss.get(monat, D(0)) + betrag
    monat = _monatserster(heute)
    wert = D(start)
    bei_beginn = wert
    erschoepft = None
    jahre = []
    roh = {}
    defizit = D(0)
    while monat < p.ende_planung:
        wert *= 1 + r
        if monat < p.erster_ruhestand:
            wert += D(sparrate)
        else:
            if monat == p.erster_ruhestand:
                bei_beginn = wert
            wert -= p.luecke_monat.get(monat, D(0))
        wert += zufluss.get(monat, D(0))
        if wert < 0:
            erschoepft = erschoepft or monat
            defizit += wert          # ungedeckte Lücke merken, Wert selbst bleibt bei 0
            wert = D(0)
        if monat.month == 12:
            jahre.append({'jahr': monat.year, 'wert': _cent(wert)})
            roh[monat.year] = wert + defizit
        monat = _add_months(monat, 1)
    roh[p.ende_planung.year] = wert + defizit   # Stand am Planungsende (Teiljahr)
    if p.erster_ruhestand <= _monatserster(heute):
        bei_beginn = D(start)
    return Vermoegensverlauf(D(rendite_pct), jahre, _cent(bei_beginn), erschoepft, _cent(wert), roh)


def _verlauf_dict(v: Vermoegensverlauf, geburt_ich: date) -> dict:
    return {
        'rendite_pct': v.rendite_pct,
        'jahre': v.jahre,
        'bei_rentenbeginn': v.bei_rentenbeginn,
        'erschoepft': v.erschoepft,
        'erschoepft_alter': _lebensjahre(geburt_ich, v.erschoepft) if v.erschoepft else None,
        'rest_ende': v.rest_ende,
    }


@dataclass
class Rahmen:
    """Alles, was eine einzelne Prognose-Rechnung braucht."""
    personen: dict
    bausteine: list
    bedarf: D
    planungsende_alter: int
    annahmen: Annahmen
    heute: date
    start_vermoegen: D = D(0)
    sparrate: D = D(0)
    rendite_pess_pct: D = D(1)
    rendite_opt_pct: D = D(5)

    def rechne(self, personen=None, bausteine=None) -> Prognose:
        return prognose(personen or self.personen, bausteine if bausteine is not None else self.bausteine,
                        self.bedarf, self.planungsende_alter, self.annahmen, self.heute)

    def verlauf(self, p: Prognose, rendite_pct: D) -> Vermoegensverlauf:
        return vermoegensverlauf(p, self.start_vermoegen, self.sparrate, rendite_pct,
                                 self.annahmen.inflation_pct, self.heute)


def vermoegen_szenarien(r: Rahmen, p: Prognose) -> list[dict]:
    geburt = r.personen['ich'].geburtsdatum
    return [
        {'name': name, **_verlauf_dict(r.verlauf(p, D(pct)), geburt)}
        for name, pct in (('pessimistisch', r.rendite_pess_pct),
                          ('neutral', r.annahmen.zins_pct),
                          ('optimistisch', r.rendite_opt_pct))
    ]


def _netto_lebenszeit(p: Prognose) -> D:
    return _cent(sum((z['netto'] * 12 for z in p.jahre), D(0)))


def rentenbeginn_szenarien(r: Rahmen, person: str) -> list[dict]:
    """Eintrittsalter 63–70 für eine Person, alle anderen Annahmen unverändert."""
    basis = r.personen.get(person)
    if basis is None:
        return []
    aktuell = basis.eintrittsalter
    geburt_ich = r.personen['ich'].geburtsdatum
    zeilen = []
    for alter in EINTRITTSALTER:
        personen = {**r.personen, person: replace(basis, eintritt_jahre=alter, eintritt_monate=0)}
        p = r.rechne(personen=personen)
        if p.kennzahlen is None:
            continue
        v = r.verlauf(p, r.annahmen.zins_pct)
        pe = p.personen[person]
        k = p.kennzahlen
        zeilen.append({
            'alter': alter,
            'rentenbeginn': pe['rentenbeginn'],
            'zugangsfaktor_pct': pe['zugangsfaktor_pct'],
            'ist_regelalter': alter == pe['regelaltersgrenze_jahre'] and pe['regelaltersgrenze_monate'] == 0,
            'ist_aktuell': (alter, 0) == aktuell,
            'netto_monatlich': k['netto_monatlich'],
            'luecke_monatlich': k['luecke_monatlich'],
            'kapitalbedarf': k['kapitalbedarf'],
            'netto_lebenszeit': _netto_lebenszeit(p),
            'vermoegen_bei_rentenbeginn': v.bei_rentenbeginn,
            'erschoepft_alter': _lebensjahre(geburt_ich, v.erschoepft) if v.erschoepft else None,
            'rest_ende': v.rest_ende,
        })
    return zeilen


def break_even_jahr(roh_rente: dict, roh_kapital: dict, ab_jahr: int) -> Optional[int]:
    """Erstes Jahr ab Auszahlung, in dem das Vermögen mit Rente das Vermögen mit
    Kapitalwahl einholt. Beide Verläufe enthalten Steuer, KV/PV und Zinsen — der
    Vergleich ist darum vollständig. None: Kapital bleibt bis Planungsende vorn."""
    for jahr in sorted(roh_rente):
        if jahr >= ab_jahr and jahr in roh_kapital and roh_rente[jahr] >= roh_kapital[jahr]:
            return jahr
    return None


def kapitalwahl(r: Rahmen, basis: Prognose) -> list[dict]:
    """Für jede Rente mit Kapitalwahlrecht: Kapital (netto) gegen die Netto-Rente."""
    ergebnisse = []
    netto_quote = {z['jahr']: (z['netto'] / z['summe'] if z['summe'] else D(1)) for z in basis.jahre}
    for b in r.bausteine:
        if b.auszahlung != 'rente' or not b.kapital_alternativ:
            continue
        person = r.personen.get(b.person)
        if person is None:
            continue
        start = _monatserster(b.beginn) if b.beginn else person.rentenbeginn
        variante = replace(b, auszahlung='kapital', kapital_betrag=D(b.kapital_alternativ), beginn=start,
                           steuerart=None, rente_monatlich=D(0))
        alt = r.rechne(bausteine=[variante if x.id == b.id else x for x in r.bausteine])
        kap = next((k for k in alt.kapitalauszahlungen if k['baustein_id'] == b.id), None)
        if kap is None or alt.kennzahlen is None:
            continue

        # Monatliche Netto-Rente des Bausteins (real): Jahres-Ø × Netto-Quote des Jahres
        renten = []
        monat = start
        while monat < basis.ende_planung:
            z = next((z for z in basis.jahre if z['jahr'] == monat.year), None)
            if z:
                renten.append((monat, z['quellen'].get(b.id, D(0)) * netto_quote[monat.year]))
            monat = _add_months(monat, 1)
        erstes_volles = next((rt for m, rt in renten if m.year > start.year), renten[0][1] if renten else D(0))
        v_rente = r.verlauf(basis, r.annahmen.zins_pct)
        v_kapital = r.verlauf(alt, r.annahmen.zins_pct)
        be = break_even_jahr(v_rente.roh, v_kapital.roh, start.year)
        # KV/PV-Mehrbelastung der Kapitalwahl (bAV-Kapital wird zehn Jahre lang verbeitragt)
        kv_mehr = sum((za['kv'] - zb['kv'] for za, zb in zip(alt.jahre, basis.jahre)), D(0)) * 12
        ergebnisse.append({
            'baustein_id': b.id,
            'bezeichnung': b.bezeichnung,
            'person': b.person,
            'beginn': start,
            'kapital_brutto': _cent(D(b.kapital_alternativ)),
            'kapital_netto_real': kap['netto_real'],
            'kapital_steuer_real': kap['steuer_real'],
            'rente_netto_monatlich': _cent(erstes_volles),
            'rente_netto_summe': _cent(sum((rt for _, rt in renten), D(0))),
            'kapital_kv_real': _cent(max(D(0), kv_mehr)),
            'break_even_jahr': be,
            'break_even_alter': be - person.geburtsdatum.year if be else None,
            'erschoepft_alter_rente': _lebensjahre(r.personen['ich'].geburtsdatum, v_rente.erschoepft)
            if v_rente.erschoepft else None,
            'erschoepft_alter_kapital': _lebensjahre(r.personen['ich'].geburtsdatum, v_kapital.erschoepft)
            if v_kapital.erschoepft else None,
            'rest_ende_rente': v_rente.rest_ende,
            'rest_ende_kapital': v_kapital.rest_ende,
        })
    return ergebnisse
