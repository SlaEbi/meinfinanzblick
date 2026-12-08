"""Tests für die Rentenplanung (Phase A)."""
from datetime import date
from decimal import Decimal as D

from backend.services.kapitalentnahme import entnahme_aus_laufzeit
from backend.services.rente import (
    Baustein, Person, barwert_monatsrente, monatsbetrag, prognose,
    regelaltersgrenze, rentenbeginn,
)


def test_regelaltersgrenze_nach_jahrgang():
    assert regelaltersgrenze(1946) == (65, 0)
    assert regelaltersgrenze(1947) == (65, 1)
    assert regelaltersgrenze(1958) == (66, 0)
    assert regelaltersgrenze(1959) == (66, 2)
    assert regelaltersgrenze(1963) == (66, 10)
    assert regelaltersgrenze(1964) == (67, 0)
    assert regelaltersgrenze(1978) == (67, 0)


def test_rentenbeginn_monatserster_nach_vollendung():
    # Geboren 15.05.1978 → 67 vollendet am 14.05.2045 → Rente ab 01.06.2045
    assert rentenbeginn(date(1978, 5, 15), 67) == date(2045, 6, 1)
    # Geboren am 1. → Lebensjahr am letzten Tag des Vormonats vollendet → Rente im Geburtsmonat
    assert rentenbeginn(date(1978, 5, 1), 67) == date(2045, 5, 1)
    # DRV-Beispiel Jahrgang 1960 (66 + 4 Monate): geboren 10.03.1960 → ab 01.08.2026
    assert rentenbeginn(date(1960, 3, 10), 66, 4) == date(2026, 8, 1)
    # Schalttag
    assert rentenbeginn(date(1980, 2, 29), 67) == date(2047, 3, 1)


def test_person_ohne_eintrittsalter_nutzt_regelaltersgrenze():
    assert Person(date(1962, 7, 20)).rentenbeginn == date(2029, 4, 1)   # 66 + 8 Monate


def test_barwert_ist_umkehrung_der_entnahme():
    kapital = barwert_monatsrente(D(500), D('0.03'), 300)
    assert abs(entnahme_aus_laufzeit(float(kapital), 0.03, 300) - 500) < 0.01
    assert barwert_monatsrente(D(500), D(0), 240) == D(120000)
    assert barwert_monatsrente(D(0), D('0.03'), 240) == 0


def test_monatsbetrag_mit_dynamik_und_ende():
    b = Baustein(1, 'bAV', 'ich', 'betrieblich', rente_monatlich=D(100), dynamik_pct=D(2),
                 ende=date(2050, 12, 31))
    start = date(2045, 6, 1)
    assert monatsbetrag(b, start, date(2045, 5, 1)) == 0
    assert monatsbetrag(b, start, date(2046, 5, 1)) == D(100)        # noch im 1. Rentenjahr
    assert monatsbetrag(b, start, date(2046, 6, 1)) == D('102.00')
    assert monatsbetrag(b, start, date(2050, 12, 1)) > 0
    assert monatsbetrag(b, start, date(2051, 1, 1)) == 0


def _beispiel():
    personen = {'ich': Person(date(1978, 5, 15)), 'ehefrau': Person(date(1980, 1, 1), 65)}
    bausteine = [
        Baustein(1, 'DRV', 'ich', 'gesetzlich', rente_monatlich=D(2000)),
        Baustein(2, 'DRV Ehefrau', 'ehefrau', 'gesetzlich', rente_monatlich=D(1000)),
        Baustein(3, 'Kapital-LV', 'ich', 'privat', auszahlung='kapital', kapital_betrag=D(50000)),
    ]
    return personen, bausteine


def test_prognose_kennzahlen_ab_vollem_ruhestand():
    personen, bausteine = _beispiel()
    p = prognose(personen, bausteine, D(3500), 90, D(0), date(2026, 12, 8))
    k = p.kennzahlen
    # Ich ab 01.06.2045, Ehefrau (65) ab 01.01.2045 → beide ab 01.06.2045
    assert k['stichtag'] == date(2045, 6, 1)
    assert k['einkommen_monatlich'] == D(3000)
    assert k['luecke_monatlich'] == D(500)
    # Planungsende: 90. Geburtstag (Monat 05/2068) → 275 Monate, 0 % Zins
    assert k['laufzeit_monate'] == 275
    assert k['kapitalbedarf'] == D(500 * 275)
    assert k['kapital_aus_auszahlungen'] == D(50000)
    assert k['kapital_restbedarf'] == D(500 * 275 - 50000)


def test_prognose_jahreszeilen_teiljahr_anteilig():
    personen, bausteine = _beispiel()
    p = prognose(personen, bausteine, D(3600), 90, D(0), date(2026, 12, 8))
    zeile = next(z for z in p.jahre if z['jahr'] == 2045)
    assert zeile['quellen'][1] == D('1166.67')   # 7 von 12 Monaten à 2000 €
    assert zeile['quellen'][2] == D(1000)
    assert zeile['bedarf'] == D(3600)            # Ruhestand beginnt 01/2045 (Ehefrau)
    assert p.jahre[0]['jahr'] == 2026 and p.jahre[-1]['jahr'] == 2068
    assert [e['art'] for e in p.ereignisse] == ['rentenbeginn', 'rentenbeginn', 'kapital']


def test_prognose_ohne_geburtsdatum_gibt_hinweis():
    p = prognose({'ich': None}, [], D(1000), 95, D(2), date(2026, 1, 1))
    assert p.kennzahlen is None and p.hinweise
