"""Rentenplanung (Phase A) — Rentenbeginn, Einkommens-Zeitstrahl, Brutto-Lücke.

Alle Beträge sind Brutto-Monatswerte ohne Inflation, Steuer und KV/PV
(kommt in Phase B). Gerechnet wird in Decimal, gerundet wird erst am Ende
auf volle Cent.
"""
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
from typing import Optional

D = Decimal
CENT = D('0.01')
PERSONEN = ('ich', 'ehefrau')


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


@dataclass
class Person:
    geburtsdatum: date
    eintritt_jahre: Optional[int] = None    # None → Regelaltersgrenze
    eintritt_monate: int = 0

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


@dataclass
class Prognose:
    personen: dict = field(default_factory=dict)
    jahre: list = field(default_factory=list)
    kapitalauszahlungen: list = field(default_factory=list)
    ereignisse: list = field(default_factory=list)
    kennzahlen: Optional[dict] = None
    hinweise: list = field(default_factory=list)


def _start(b: Baustein, personen: dict[str, Person]) -> Optional[date]:
    if b.beginn:
        return _monatserster(b.beginn)
    p = personen.get(b.person)
    return p.rentenbeginn if p else None


def monatsbetrag(b: Baustein, start: date, monat: date) -> D:
    """Rente eines Bausteins im Kalendermonat `monat` (Monatserster)."""
    if b.auszahlung != 'rente' or monat < start:
        return D(0)
    if b.ende and monat > _monatserster(b.ende):
        return D(0)
    jahre = _monate_zwischen(start, monat) // 12
    return D(b.rente_monatlich) * (1 + D(b.dynamik_pct) / 100) ** jahre


def prognose(
    personen: dict[str, Optional[Person]],
    bausteine: list[Baustein],
    bedarf_monatlich: D,
    planungsende_alter: int,
    zins_pct: D,
    heute: date,
) -> Prognose:
    erg = Prognose()
    personen = {k: v for k, v in personen.items() if v is not None}
    ich = personen.get('ich')
    if ich is None:
        erg.hinweise.append('Bitte zuerst dein Geburtsdatum in den Einstellungen eintragen.')
        return erg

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
        if b.auszahlung == 'kapital':
            erg.kapitalauszahlungen.append({
                'baustein_id': b.id, 'bezeichnung': b.bezeichnung, 'person': b.person,
                'datum': s, 'betrag': _cent(D(b.kapital_betrag)),
            })
            erg.ereignisse.append({'datum': s, 'titel': f'Kapitalauszahlung {b.bezeichnung}',
                                   'art': 'kapital', 'person': b.person, 'betrag': _cent(D(b.kapital_betrag))})
        else:
            p = personen.get(b.person)
            if b.beginn and (p is None or s != p.rentenbeginn):
                erg.ereignisse.append({'datum': s, 'titel': f'Beginn {b.bezeichnung}', 'art': 'beginn',
                                       'person': b.person})
            if b.ende:
                erg.ereignisse.append({'datum': _monatserster(b.ende), 'titel': f'Ende {b.bezeichnung}',
                                       'art': 'ende', 'person': b.person})
    erg.ereignisse.sort(key=lambda e: e['datum'])

    renten = [b for b in bausteine if b.auszahlung == 'rente' and b.id in starts]
    bedarf = D(bedarf_monatlich or 0)
    erster_ruhestand = min(p.rentenbeginn for p in personen.values())
    voll_ruhestand = max(p.rentenbeginn for p in personen.values())
    ende_planung = _add_months(_monatserster(ich.geburtsdatum), planungsende_alter * 12)

    # Jahreszeilen: Ø-Monatswerte je Kalenderjahr (Teiljahre zählen anteilig)
    for jahr in range(heute.year, ende_planung.year + 1):
        quellen = {b.id: D(0) for b in renten}
        bedarf_jahr = D(0)
        for m in range(1, 13):
            monat = date(jahr, m, 1)
            for b in renten:
                quellen[b.id] += monatsbetrag(b, starts[b.id], monat)
            if monat >= erster_ruhestand:
                bedarf_jahr += bedarf
        quellen = {k: _cent(v / 12) for k, v in quellen.items()}
        summe = sum(quellen.values(), D(0))
        bedarf_avg = _cent(bedarf_jahr / 12)
        erg.jahre.append({
            'jahr': jahr,
            'alter': {k: jahr - p.geburtsdatum.year for k, p in personen.items()},
            'quellen': quellen,
            'summe': summe,
            'bedarf': bedarf_avg,
            'luecke': max(D(0), bedarf_avg - summe),
        })

    # Kennzahlen ab dem Monat, in dem alle (erfassten) Personen in Rente sind
    einkommen = _cent(sum((monatsbetrag(b, starts[b.id], voll_ruhestand) for b in renten), D(0)))
    luecke = max(D(0), bedarf - einkommen)
    laufzeit = max(0, _monate_zwischen(voll_ruhestand, ende_planung))
    kapitalbedarf = barwert_monatsrente(luecke, D(zins_pct) / 100, laufzeit)
    kapital_verfuegbar = sum((k['betrag'] for k in erg.kapitalauszahlungen), D(0))
    erg.kennzahlen = {
        'stichtag': voll_ruhestand,
        'einkommen_monatlich': einkommen,
        'bedarf_monatlich': _cent(bedarf),
        'luecke_monatlich': _cent(luecke),
        'ueberschuss_monatlich': _cent(max(D(0), einkommen - bedarf)),
        'deckungsquote_pct': _cent(einkommen / bedarf * 100) if bedarf > 0 else None,
        'laufzeit_monate': laufzeit,
        'kapitalbedarf': kapitalbedarf,
        'kapital_aus_auszahlungen': _cent(kapital_verfuegbar),
        'kapital_restbedarf': _cent(max(D(0), kapitalbedarf - kapital_verfuegbar)),
    }
    return erg
