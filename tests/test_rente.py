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
        # fester Beginn → kein Abschlag (der wird separat getestet)
        Baustein(2, 'DRV Ehefrau', 'ehefrau', 'gesetzlich', rente_monatlich=D(1000), beginn=date(2045, 1, 1)),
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


# ── Phase C: Abschläge, Szenarien, Kapitalwahl ──

from backend.services.rente import gesetzliche_rente_angepasst, zugangsfaktor
from backend.services.rente_szenarien import (
    Rahmen, break_even_jahr, kapitalwahl, real_monatszins, rentenbeginn_szenarien,
    vermoegen_szenarien, vermoegensverlauf,
)


def test_zugangsfaktor():
    assert zugangsfaktor(-48) == D('0.856')      # mit 63 statt 67: −14,4 %
    assert zugangsfaktor(0) == 1
    assert zugangsfaktor(12) == D('1.06')        # ein Jahr später: +6 %


def test_gesetzliche_rente_mit_fehlenden_beitragsjahren():
    # 2000 € zur Regelaltersgrenze, 1200 € schon erreicht, noch 200 Monate bis dahin:
    # 4 €/Monat Zuwachs → 48 Monate früher fehlen 192 €, dann −14,4 %
    assert gesetzliche_rente_angepasst(D(2000), D(1200), -48, 200) == (D(2000) - 192) * D('0.856')
    # Ohne bekannte Anwartschaft nur der Zugangsfaktor
    assert gesetzliche_rente_angepasst(D(2000), D(0), -24, 200) == D(2000) * D('0.928')


def test_frueher_rentenbeginn_mindert_gesetzliche_rente():
    bausteine = [Baustein(1, 'DRV', 'ich', 'gesetzlich', rente_monatlich=D(2000))]
    p67 = prognose({'ich': Person(date(1978, 5, 15))}, bausteine, D(0), 90, BRUTTO, date(2026, 12, 8))
    p63 = prognose({'ich': Person(date(1978, 5, 15), 63)}, bausteine, D(0), 90, BRUTTO, date(2026, 12, 8))
    assert p63.personen['ich']['zugangsfaktor_pct'] == D('85.60')
    assert p63.kennzahlen['brutto_monatlich'] == D(2000) * D('0.856')
    assert p67.kennzahlen['brutto_monatlich'] == D(2000)


def test_realzins():
    assert abs(real_monatszins(D(2), D(2))) < D('1e-20')
    assert abs((1 + real_monatszins(D('5.06'), D(2))) ** 12 - D('1.03')) < D('1e-12')


def _rahmen(**kw):
    return Rahmen(
        personen={'ich': Person(date(1978, 5, 15))},
        bausteine=[Baustein(1, 'DRV', 'ich', 'gesetzlich', rente_monatlich=D(2000))],
        bedarf=D(2500), planungsende_alter=90, annahmen=Annahmen(netto=False, zins_pct=D(0)),
        heute=date(2026, 12, 8), **kw)


def test_vermoegen_ohne_zins_ansparen_und_entnehmen():
    r = _rahmen(start_vermoegen=D(10000), sparrate=D(500))
    p = r.rechne()
    v = vermoegensverlauf(p, D(10000), D(500), D(0), D(0), r.heute)
    # 12/2026 bis 05/2045 = 222 Monate Sparen
    assert v.bei_rentenbeginn == D(10000) + 222 * 500
    # 500 € Lücke je Monat → 121.000 € decken 242 Monate (06/2045–07/2065), ab 08/2065 fehlt Geld
    assert v.erschoepft == date(2065, 8, 1)
    assert v.rest_ende == 0


def test_vermoegen_szenarien_reihenfolge():
    r = _rahmen(start_vermoegen=D(100000), sparrate=D(0), rendite_pess_pct=D(-1), rendite_opt_pct=D(4))
    sz = vermoegen_szenarien(r, r.rechne())
    assert [s['name'] for s in sz] == ['pessimistisch', 'neutral', 'optimistisch']
    assert sz[0]['bei_rentenbeginn'] < sz[1]['bei_rentenbeginn'] < sz[2]['bei_rentenbeginn']


def test_rentenbeginn_szenarien():
    r = _rahmen(start_vermoegen=D(0))
    zeilen = rentenbeginn_szenarien(r, 'ich')
    assert [z['alter'] for z in zeilen] == list(range(63, 71))
    z63, z67, z70 = zeilen[0], zeilen[4], zeilen[7]
    assert z67['ist_regelalter'] and z67['ist_aktuell']
    assert z63['zugangsfaktor_pct'] == D('85.60') and z70['zugangsfaktor_pct'] == D('118.00')
    assert z63['netto_monatlich'] < z67['netto_monatlich'] < z70['netto_monatlich']


def test_break_even_jahr():
    rente = {2045: D(0), 2050: D(40000), 2060: D(90000)}
    kapital = {2045: D(60000), 2050: D(70000), 2060: D(85000)}
    assert break_even_jahr(rente, kapital, 2045) == 2060
    assert break_even_jahr(rente, {j: v + 10 ** 6 for j, v in kapital.items()}, 2045) is None


def test_kapitalwahl():
    b = Baustein(2, 'bAV', 'ich', 'betrieblich', rente_monatlich=D(500), kapital_alternativ=D(90000))
    r = _rahmen()
    r.bausteine = r.bausteine + [b]
    r.annahmen = Annahmen(zins_pct=D(0))
    erg = kapitalwahl(r, r.rechne())
    assert len(erg) == 1
    k = erg[0]
    assert k['kapital_steuer_real'] > 0                        # Fünftelregelung greift
    assert 0 < k['rente_netto_monatlich'] < 500
    assert k['break_even_alter'] is not None and 67 < k['break_even_alter'] < 90
    assert k['kapital_kv_real'] >= 0


# ── Phase D: Hinterbliebene ──

from backend.services.rente_hinterbliebene import (
    altersgrenze_grosse_witwenrente, einkommensanrechnung, hinterbliebenen_szenario,
)


def test_altersgrenze_grosse_witwenrente():
    assert altersgrenze_grosse_witwenrente(2011) == (45, 0)
    assert altersgrenze_grosse_witwenrente(2012) == (45, 1)
    assert altersgrenze_grosse_witwenrente(2023) == (46, 0)
    assert altersgrenze_grosse_witwenrente(2026) == (46, 6)
    assert altersgrenze_grosse_witwenrente(2029) == (47, 0)
    assert altersgrenze_grosse_witwenrente(2040) == (47, 0)


def test_einkommensanrechnung():
    assert einkommensanrechnung(D(1000)) == 0
    assert einkommensanrechnung(D('2076.86')) == D(400)


def _paar(**kw):
    return Rahmen(
        personen={'ich': Person(date(1960, 1, 15), 66, 4), 'ehefrau': Person(date(1962, 3, 10))},
        bausteine=[
            Baustein(1, 'DRV', 'ich', 'gesetzlich', rente_monatlich=D(2000), em_rente_monatlich=D(1500)),
            Baustein(2, 'DRV Ehefrau', 'ehefrau', 'gesetzlich', rente_monatlich=D(600)),
            Baustein(3, 'bAV', 'ich', 'betrieblich', rente_monatlich=D(400), hinterbliebenen_pct=D(60)),
        ],
        bedarf=D(3000), planungsende_alter=90, annahmen=Annahmen(netto=False),
        heute=date(2026, 12, 8), **kw)


def test_witwenrente_nach_rentenbeginn_mit_sterbevierteljahr():
    r = _paar()
    # Ich (Rente seit 06/2026) sterbe 01/2030, Ehefrau ist 67 und selbst in Rente
    s = hinterbliebenen_szenario(r, 'ich', date(2030, 1, 1), erwerbseinkommen={}, risikoleben={},
                                 bedarf_pct=D(75))
    assert s['witwenrente_art'] == 'gross' and s['sterbevierteljahr']
    nach = s['nach_tod']
    assert nach['jahr'] == 2030
    # Eigenes Einkommen 600 + 240 bAV-Hinterbliebenenrente nach Pauschalen < Freibetrag → keine Kürzung
    assert nach['witwenrente'] == D(1100)
    assert nach['hinterbliebenenrenten'] == D(240)
    assert nach['bedarf'] == D(2250)


def test_witwenrente_vor_rentenbeginn_aus_em_rente_und_anrechnung():
    r = Rahmen(
        personen={'ich': Person(date(1978, 5, 15)), 'ehefrau': Person(date(1981, 9, 3))},
        bausteine=[Baustein(1, 'DRV', 'ich', 'gesetzlich', rente_monatlich=D(2000), em_rente_monatlich=D(1600))],
        bedarf=D(3000), planungsende_alter=90, annahmen=Annahmen(netto=False), heute=date(2026, 12, 8))
    # Tod 2030: Ehefrau 48 → große Witwenrente 55 % der EM-Rente = 880 €
    s = hinterbliebenen_szenario(r, 'ich', date(2030, 6, 1), erwerbseinkommen={'ehefrau': D(2000)},
                                 risikoleben={'ich': D(150000), 'ich_bis': date(2040, 1, 1)}, bedarf_pct=D(80))
    assert s['witwenrente_art'] == 'gross' and not s['sterbevierteljahr']
    assert s['witwenrente_ohne_anrechnung'] == D(880)
    # Arbeitseinkommen 2000 netto → (2000 − 1076,86) × 40 % = 369,26 € Kürzung
    assert s['nach_tod']['witwenrente'] == D('510.74')
    assert s['nach_tod']['arbeitseinkommen'] == D(2000)
    assert s['einmalzahlungen'] == [{'bezeichnung': 'Risiko-Lebensversicherung', 'betrag': D('150000.00')}]
    # Nach Laufzeitende zahlt die Risiko-LV nichts mehr
    s2 = hinterbliebenen_szenario(r, 'ich', date(2041, 6, 1), erwerbseinkommen={},
                                  risikoleben={'ich': D(150000), 'ich_bis': date(2040, 1, 1)}, bedarf_pct=D(80))
    assert s2['einmalzahlungen'] == []


def test_kleine_witwenrente_wird_spaeter_gross():
    r = Rahmen(
        personen={'ich': Person(date(1985, 1, 15)), 'ehefrau': Person(date(1990, 7, 1))},
        bausteine=[Baustein(1, 'DRV', 'ich', 'gesetzlich', rente_monatlich=D(1800), em_rente_monatlich=D(1000))],
        bedarf=D(2500), planungsende_alter=90, annahmen=Annahmen(netto=False), heute=date(2026, 12, 8))
    s = hinterbliebenen_szenario(r, 'ich', date(2027, 1, 1), erwerbseinkommen={}, risikoleben={},
                                 bedarf_pct=D(80))
    assert s['witwenrente_art'] == 'klein'
    assert s['witwenrente_ohne_anrechnung'] == D(250)
    # Tod 2027 → Altersgrenze 46 J. 8 M., vollendet am 28.02.2037 → große Witwenrente ab 03/2037
    assert s['grosse_witwenrente_ab'] == date(2037, 3, 1)


# ── Monte Carlo ──

import math

from backend.services.rente_montecarlo import lognormal_parameter, quantil, simulation


def _mc(r, vol, sparrate=None, rendite=D(3), **kw):
    p = r.rechne()
    return simulation(p, r.start_vermoegen, r.sparrate if sparrate is None else sparrate, rendite, D(vol),
                      D(2), r.heute, r.personen['ich'].geburtsdatum, r.planungsende_alter, **kw)


def test_lognormal_trifft_erwartung_und_schwankung():
    mu, sigma = lognormal_parameter(5, 15)
    assert math.isclose(math.exp(mu + sigma ** 2 / 2), 1.05)
    var = (math.exp(sigma ** 2) - 1) * math.exp(2 * mu + sigma ** 2)
    assert math.isclose(math.sqrt(var), 0.15)
    assert lognormal_parameter(3, 0) == (math.log(1.03), 0.0)


def test_quantil():
    werte = list(range(101))
    assert quantil(werte, 0.1) == 10 and quantil(werte, 0.5) == 50 and quantil([], 0.5) is None


def test_montecarlo_ohne_schwankung_gleich_deterministisch():
    r = _rahmen(start_vermoegen=D(100000), sparrate=D(300))
    r.annahmen = Annahmen(netto=False, zins_pct=D(3), inflation_pct=D(2))
    p = r.rechne()
    v = vermoegensverlauf(p, r.start_vermoegen, r.sparrate, D(3), D(2), r.heute)
    mc = _mc(r, 0, pfade=20)
    assert mc['erfolgsquote_pct'] == (0 if v.erschoepft else 100)
    assert abs(mc['bei_rentenbeginn']['p50'] - v.bei_rentenbeginn) <= 1
    assert abs(mc['rest_ende']['p50'] - v.rest_ende) <= 1
    assert mc['rest_ende']['p10'] == mc['rest_ende']['p90']


def test_montecarlo_reproduzierbar_und_baender_geordnet():
    r = _rahmen(start_vermoegen=D(150000), sparrate=D(500))
    a, b = _mc(r, 12, pfade=300), _mc(r, 12, pfade=300)
    assert a == b
    for z in a['jahre']:
        assert z['p10'] <= z['p25'] <= z['p50'] <= z['p75'] <= z['p90']
    assert 0 < a['erfolgsquote_pct'] < 100


def test_montecarlo_sparrate_fuer_ziel_trifft_zielquote():
    r = _rahmen(start_vermoegen=D(50000), sparrate=D(200))
    mc = _mc(r, 12, pfade=400)
    assert mc['erfolgsquote_pct'] < 90
    ziel = mc['sparrate_fuer_ziel']
    # Mit der berechneten Rate (gleiche Zufallszahlen) reichen ~90 % der Pfade
    assert 89 <= _mc(r, 12, sparrate=ziel + 1, pfade=400)['erfolgsquote_pct'] <= 91
    assert _mc(r, 12, sparrate=ziel - 20, pfade=400)['erfolgsquote_pct'] < 90


def test_montecarlo_mehr_schwankung_senkt_erfolgsquote():
    r = _rahmen(start_vermoegen=D(150000), sparrate=D(500))
    assert _mc(r, 20, pfade=400)['erfolgsquote_pct'] < _mc(r, 5, pfade=400)['erfolgsquote_pct']
