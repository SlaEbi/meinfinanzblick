"""Tests für die Rentenplanung (Phase A)."""
from datetime import date
from decimal import Decimal as D

from backend.services.kapitalentnahme import entnahme_aus_laufzeit
from backend.services.rente import (
    Annahmen, Baustein, Person, barwert_monatsrente, besteuerungsanteil, ertragsanteil,
    kv_monat, monatsbetrag, prognose, regelaltersgrenze, rentenbeginn, rentenfreibetrag,
    steuerpflichtig_monat,
)
from backend.services.steuer import est_tarif_grund

BRUTTO = Annahmen(netto=False)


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
    p = prognose(personen, bausteine, D(3500), 90, BRUTTO, date(2026, 12, 8))
    k = p.kennzahlen
    # Ich ab 01.06.2045, Ehefrau (65) ab 01.01.2045 → beide ab 01.06.2045
    assert k['stichtag'] == date(2045, 6, 1)
    assert k['jahr'] == 2046                     # erstes volles Rentenjahr
    assert k['einkommen_monatlich'] == D(3000)
    assert k['luecke_monatlich'] == D(500)
    # Planungsende: 90. Geburtstag (Monat 05/2068) → 275 Monate, 0 % Zins
    assert k['laufzeit_monate'] == 275
    assert k['kapitalbedarf'] == D(500 * 275)
    assert k['kapital_aus_auszahlungen'] == D(50000)
    assert k['kapital_restbedarf'] == D(500 * 275 - 50000)


def test_prognose_jahreszeilen_teiljahr_anteilig():
    personen, bausteine = _beispiel()
    p = prognose(personen, bausteine, D(3600), 90, BRUTTO, date(2026, 12, 8))
    zeile = next(z for z in p.jahre if z['jahr'] == 2045)
    assert zeile['quellen'][1] == D('1166.67')   # 7 von 12 Monaten à 2000 €
    assert zeile['quellen'][2] == D(1000)
    assert zeile['bedarf'] == D(3600)            # Ruhestand beginnt 01/2045 (Ehefrau)
    assert p.jahre[0]['jahr'] == 2026 and p.jahre[-1]['jahr'] == 2068
    assert [e['art'] for e in p.ereignisse] == ['rentenbeginn', 'rentenbeginn', 'kapital']


def test_prognose_ohne_geburtsdatum_gibt_hinweis():
    p = prognose({'ich': None}, [], D(1000), 95, Annahmen(), date(2026, 1, 1))
    assert p.kennzahlen is None and p.hinweise


# ── Phase B: Steuer, KV/PV, Inflation ──

def test_besteuerungsanteil_kohorten():
    assert besteuerungsanteil(2005) == 50
    assert besteuerungsanteil(2020) == 80
    assert besteuerungsanteil(2022) == 82
    assert besteuerungsanteil(2023) == D('82.5')
    assert besteuerungsanteil(2026) == 84
    assert besteuerungsanteil(2045) == D('93.5')
    assert besteuerungsanteil(2058) == 100
    assert besteuerungsanteil(2070) == 100


def test_ertragsanteil_tabelle():
    assert ertragsanteil(60) == 22 and ertragsanteil(61) == 22
    assert ertragsanteil(63) == 20
    assert ertragsanteil(65) == 18 and ertragsanteil(66) == 18
    assert ertragsanteil(67) == 17
    assert ertragsanteil(97) == 1 and ertragsanteil(100) == 1


def test_rentenfreibetrag_bleibt_nominal_fest():
    b = Baustein(1, 'DRV', 'ich', 'gesetzlich', rente_monatlich=D(2000), dynamik_pct=D(2))
    start = date(2045, 6, 1)
    # Erstes volles Jahr 2046: 5 Monate à 2000, 7 Monate à 2040 → 24.280 €; 6,5 % steuerfrei
    fb = rentenfreibetrag(b, start)
    assert fb == D('24280') * D('6.5') / 100
    # Im Startjahr gilt der Besteuerungsanteil direkt
    assert steuerpflichtig_monat(b, start, date(2045, 7, 1), D(2000), fb, 67) == D('1870.0')
    # Später wird jede Erhöhung voll steuerpflichtig
    assert steuerpflichtig_monat(b, start, date(2050, 7, 1), D(2500), fb, 67) == D(2500) - fb / 12


def test_steuerpflicht_ertragsanteil_und_voll():
    priv = Baustein(2, 'PRV', 'ich', 'privat', rente_monatlich=D(500))
    bav = Baustein(3, 'bAV', 'ich', 'betrieblich', rente_monatlich=D(300))
    s = date(2045, 6, 1)
    assert steuerpflichtig_monat(priv, s, s, D(500), D(0), 67) == D(85)
    assert steuerpflichtig_monat(bav, s, s, D(300), D(0), 67) == D(300)


def test_kv_kvdr_rente_und_versorgungsbezuege():
    a = Annahmen()
    p = Person(date(1978, 5, 15))
    # Gesetzliche Rente: halber KV-Satz (7,3 + 1,45) + voller PV-Satz 3,6
    assert kv_monat(p, D(2000), D(0), D(0), a) == D('247.00')
    # Versorgungsbezug 300 €: KV voll nach Freibetrag 197,75, PV voll (Freigrenze überschritten)
    assert kv_monat(p, D(0), D(300), D(0), a) == (D(300) - D('197.75')) * D('17.5') / 100 + D('10.8')
    # Unter der Freigrenze beitragsfrei, Privatrente in der KVdR immer frei
    assert kv_monat(p, D(0), D(150), D(400), a) == 0


def test_kv_freiwillig_und_privat():
    a = Annahmen()
    fw = Person(date(1978, 5, 15), kv_status='freiwillig')
    assert kv_monat(fw, D(2000), D(0), D(500), a) == D('247.00') + D(500) * D('21.1') / 100
    pkv = Person(date(1978, 5, 15), kv_status='privat', kv_beitrag_privat=D(800))
    assert kv_monat(pkv, D(2000), D(0), D(0), a) == D(800) - D('175.0')


def test_netto_ohne_inflation_gegen_handrechnung():
    personen = {'ich': Person(date(1978, 5, 15))}
    bausteine = [Baustein(1, 'DRV', 'ich', 'gesetzlich', rente_monatlich=D(2000))]
    p = prognose(personen, bausteine, D(2000), 90, Annahmen(), date(2026, 12, 8))
    k = p.kennzahlen
    assert k['jahr'] == 2046 and k['brutto_monatlich'] == D(2000)
    kv_jahr = D('247.00') * 12
    zve = D(24000) - D(24000) * D('6.5') / 100 - 102 - 36 - kv_jahr
    est = est_tarif_grund(zve, 2026)
    assert k['kv_monatlich'] == D('247.00')
    assert k['steuer_monatlich'] == (est / 12).quantize(D('0.01'))
    assert k['netto_monatlich'] == D(2000) - D('247.00') - k['steuer_monatlich']
    assert k['luecke_monatlich'] == D(2000) - k['netto_monatlich']


def test_inflation_rechnet_in_heutige_kaufkraft():
    personen = {'ich': Person(date(1978, 5, 15))}
    bausteine = [Baustein(1, 'DRV', 'ich', 'gesetzlich', rente_monatlich=D(2000), wertbasis='nominal')]
    p = prognose(personen, bausteine, D(0), 90, Annahmen(inflation_pct=D(2), netto=False), date(2026, 1, 1))
    zeile = next(z for z in p.jahre if z['jahr'] == 2046)
    # Ø der 12 Monate 2046, jeweils mit 1,02^(Monate seit 01/2026 / 12) abgezinst
    erwartet = sum(D(2000) / D('1.02') ** (D(240 + m) / 12) for m in range(12)) / 12
    assert abs(zeile['summe'] - erwartet) < D('0.01')
    assert zeile['summe'] < D(2000) * D('0.68')


def test_kapitalauszahlung_besteuerung():
    personen = {'ich': Person(date(1978, 5, 15))}
    lv = Baustein(2, 'LV', 'ich', 'privat', auszahlung='kapital', kapital_betrag=D(60000),
                  eingezahlte_beitraege=D(40000), beginn=date(2045, 6, 1))
    abg = Baustein(3, 'Fonds-LV', 'ich', 'privat', auszahlung='kapital', kapital_betrag=D(30000),
                   eingezahlte_beitraege=D(20000), beginn=date(2045, 6, 1), steuerart='abgeltung')
    p = prognose(personen, [lv, abg], D(0), 90, Annahmen(), date(2026, 12, 8))
    ka = {k['baustein_id']: k for k in p.kapitalauszahlungen}
    # Halbeinkünfte: nur 10.000 € (halber Ertrag) im Tarif — ohne übriges Einkommen unter Grundfreibetrag
    assert ka[2]['steuer_real'] == 0
    assert ka[3]['steuer_real'] == (D(10000) * D('0.25') * D('1.055')).quantize(D('0.01'))
    assert p.kennzahlen['kapital_aus_auszahlungen'] == D(90000) - ka[3]['steuer_real']


def test_wertbasis_heute_haelt_kaufkraft_bis_rentenbeginn():
    personen = {'ich': Person(date(1978, 5, 15))}
    heute_b = Baustein(1, 'DRV', 'ich', 'gesetzlich', rente_monatlich=D(2000))          # Standard: heute
    fest = Baustein(2, 'PRV', 'ich', 'privat', rente_monatlich=D(500))                  # Standard: nominal
    p = prognose(personen, [heute_b, fest], D(0), 90, Annahmen(inflation_pct=D(2), netto=False),
                 date(2026, 1, 1))
    zeile = next(z for z in p.jahre if z['jahr'] == 2046)
    # Ohne Dynamik verliert die DRV-Rente erst ab Rentenbeginn (06/2045) an Kaufkraft
    assert D(1950) < zeile["quellen"][1] < D(2000)
    # Der feste Betrag ist real schon 2046 auf ~2/3 geschrumpft
    assert zeile['quellen'][2] < D(340)
