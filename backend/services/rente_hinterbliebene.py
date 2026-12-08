"""Rentenplanung Phase D — Versorgung der Hinterbliebenen.

Was bekommt der überlebende Partner, wenn einer von beiden stirbt?

- Gesetzliche Witwen-/Witwerrente (§ 46 SGB VI): große 55 % (neues Recht),
  kleine 25 % für höchstens 24 Monate, solange die Altersgrenze für die
  große Rente nicht erreicht ist. Vor Rentenbeginn des Verstorbenen dient
  die Erwerbsminderungsrente aus der Renteninfo als Basis.
- Sterbevierteljahr: drei Monate die volle Rente des Verstorbenen.
- Einkommensanrechnung (§ 97 SGB VI): 40 % des eigenen Einkommens über dem
  Freibetrag mindern die Witwenrente; Einkommen nach Pauschalen (§ 18b SGB IV).
- Hinterbliebenenleistungen aus bAV/Privatverträgen (Prozent der Rente),
  Todesfallkapital und Risiko-Lebensversicherung als Einmalzahlung.

Vereinfachungen: Waisenrenten, Witwensplitting im Folgejahr, Steuer auf das
Arbeitseinkommen und Wiederheirat bleiben außen vor; Wartezeit (5 Jahre)
gilt als erfüllt.
"""
from dataclasses import replace
from datetime import date
from decimal import Decimal
from typing import Optional

from .rente import (
    Baustein, Person, _add_months, _cent, _lebensjahre, _monatserster, _monate_zwischen,
    _start, monatsbetrag, nominal_vorbereitet, prognose, rentenbeginn,
)
from .rente_szenarien import Rahmen, _verlauf_dict, vermoegensverlauf

D = Decimal

WITWENRENTE_GROSS_PCT = D(55)
WITWENRENTE_KLEIN_PCT = D(25)
KLEINE_WITWENRENTE_MONATE = 24
# Freibetrag 26,4 × aktueller Rentenwert (40,79 € ab 07/2025), in heutigen Euro
FREIBETRAG_MONAT = D('1076.86')
ANRECHNUNG_PCT = D(40)
# Pauschalabzüge vom Bruttoeinkommen (§ 18b Abs. 5 SGB IV, vereinfacht)
PAUSCHALE_PCT = {'gesetzlich': D(14), 'basis': D(23), 'betrieblich': D('17.5'),
                 'privat': D('12.7'), 'sonstige': D(0)}

# IDs der abgeleiteten Bausteine (negativ, damit sie nie mit echten kollidieren)
ID_WITWE, ID_STERBEVJ, ID_ERWERB, ID_RISIKO = -1, -2, -3, -4


def altersgrenze_grosse_witwenrente(todesjahr: int) -> tuple[int, int]:
    """Altersgrenze für die große Witwenrente (§ 242a SGB VI) als (Jahre, Monate):
    bis 2011 45 J., dann +1 Monat je Jahr bis 46 J. (2023), +2 Monate je Jahr bis 47 J. (2029)."""
    if todesjahr <= 2011:
        return 45, 0
    if todesjahr <= 2023:
        m = todesjahr - 2011
        return 45 + m // 12, m % 12
    if todesjahr >= 2029:
        return 47, 0
    return 46, (todesjahr - 2023) * 2


def einkommensanrechnung(anrechenbar: D, freibetrag: D = FREIBETRAG_MONAT) -> D:
    """Monatlicher Kürzungsbetrag der Witwenrente: 40 % über dem Freibetrag."""
    return max(D(0), D(anrechenbar) - freibetrag) * ANRECHNUNG_PCT / 100


def _uebrig(key: str) -> str:
    return 'ehefrau' if key == 'ich' else 'ich'


def hinterbliebenen_szenario(r: Rahmen, verstorben: str, tod: date, *,
                             erwerbseinkommen: dict, risikoleben: dict, bedarf_pct: D) -> Optional[dict]:
    """Rechnet den Haushalt des überlebenden Partners ab dem Todesmonat.

    erwerbseinkommen: {'ich': netto mtl., 'ehefrau': …} (heutige Euro, bis zum Rentenbeginn)
    risikoleben:      {'ich': Summe, 'ich_bis': Laufzeitende, 'ehefrau': …, 'ehefrau_bis': …}
    """
    vp: Person = r.personen.get(verstorben)
    ueb = _uebrig(verstorben)
    sp: Person = r.personen.get(ueb)
    if vp is None or sp is None:
        return None
    heute_monat = _monatserster(r.heute)
    tod = max(_monatserster(tod), _add_months(heute_monat, 1))
    inflation = r.annahmen.inflation_pct
    alter_ueb = _lebensjahre(sp.geburtsdatum, tod)

    # Eigene Bausteine des Überlebenden → als 'ich' in eine Einzel-Prognose
    eigene = [replace(b, person='ich') for b in r.bausteine if b.person == ueb]
    neu: list[Baustein] = []
    einmal: list[dict] = []

    # Arbeitseinkommen des Überlebenden bis zu seinem Rentenbeginn (netto, heutige Euro)
    lohn = D(erwerbseinkommen.get(ueb) or 0)
    if lohn > 0 and sp.rentenbeginn > heute_monat:
        neu.append(Baustein(ID_ERWERB, 'Eigenes Arbeitseinkommen (netto)', 'ich', 'sonstige',
                            rente_monatlich=lohn, beginn=heute_monat, ende=_add_months(sp.rentenbeginn, -1),
                            steuerart='keine', kv_art='keine', wertbasis='heute'))

    # Gesetzliche Witwenrente
    grenze = altersgrenze_grosse_witwenrente(tod.year)
    grosse_ab = rentenbeginn(sp.geburtsdatum, *grenze)   # Monatserster nach Vollendung
    gross = tod >= grosse_ab
    witwen_basis = D(0)
    gesetzliche = [b for b in r.bausteine if b.person == verstorben and b.schicht == 'gesetzlich'
                   and b.auszahlung == 'rente']
    rente_lief = False
    hinweise = []
    for b in gesetzliche:
        start = _start(b, r.personen)
        if start and tod >= start:
            rente_lief = True
            nom = nominal_vorbereitet(b, r.personen, start, heute_monat, inflation)
            witwen_basis += monatsbetrag(nom, start, tod)          # nominal im Todesmonat
        else:
            em = D(b.em_rente_monatlich or 0)
            if not em:
                hinweise.append(f'Für „{b.bezeichnung}“ fehlt die Erwerbsminderungsrente aus der '
                                'Renteninfo — ersatzweise zählt die Altersrente.')
                em = D(b.rente_monatlich)
            witwen_basis += em * ((1 + D(inflation) / 100) ** (D(_monate_zwischen(heute_monat, tod)) / 12))
    dynamik = gesetzliche[0].dynamik_pct if gesetzliche else D(0)
    if witwen_basis > 0:
        satz = WITWENRENTE_GROSS_PCT if gross else WITWENRENTE_KLEIN_PCT
        if gross:
            neu.append(Baustein(ID_WITWE, 'Witwenrente (gesetzlich)', 'ich', 'gesetzlich',
                                rente_monatlich=witwen_basis * satz / 100, beginn=tod, dynamik_pct=dynamik,
                                steuerart='kohorte', kv_art='rente', wertbasis='nominal'))
        else:
            ende_klein = min(_add_months(tod, KLEINE_WITWENRENTE_MONATE - 1), _add_months(grosse_ab, -1))
            neu.append(Baustein(ID_WITWE, 'Kleine Witwenrente', 'ich', 'gesetzlich',
                                rente_monatlich=witwen_basis * satz / 100, beginn=tod, ende=ende_klein,
                                dynamik_pct=dynamik, steuerart='kohorte', kv_art='rente', wertbasis='nominal'))
            # Ab Erreichen der Altersgrenze die große Witwenrente
            jahre_bis = _monate_zwischen(tod, grosse_ab) // 12
            neu.append(Baustein(ID_WITWE - 10, 'Witwenrente (gesetzlich)', 'ich', 'gesetzlich',
                                rente_monatlich=witwen_basis * WITWENRENTE_GROSS_PCT / 100
                                * (1 + D(dynamik) / 100) ** jahre_bis,
                                beginn=grosse_ab, dynamik_pct=dynamik, steuerart='kohorte', kv_art='rente',
                                wertbasis='nominal'))
        if rente_lief:
            # Sterbevierteljahr: drei Monate volle Rente statt Witwenrente
            neu.append(Baustein(ID_STERBEVJ, 'Sterbevierteljahr', 'ich', 'gesetzlich',
                                rente_monatlich=witwen_basis * (100 - satz) / 100, beginn=tod,
                                ende=_add_months(tod, 2), steuerart='kohorte', kv_art='rente',
                                wertbasis='nominal'))

    # Hinterbliebenenleistungen bAV/privat und Todesfallkapital
    for b in r.bausteine:
        if b.person != verstorben:
            continue
        start = _start(b, r.personen) or tod
        if b.auszahlung == 'rente' and D(b.hinterbliebenen_pct or 0) > 0 and b.schicht != 'gesetzlich':
            if tod >= start:
                nom = nominal_vorbereitet(b, r.personen, start, heute_monat, inflation)
                betrag, basis = monatsbetrag(nom, start, tod), 'nominal'
            else:
                betrag, basis = D(b.rente_monatlich), b.basis
            neu.append(replace(b, id=10_000 + b.id, bezeichnung=f'{b.bezeichnung} (Hinterbliebenenrente)',
                               person='ich', rente_monatlich=betrag * D(b.hinterbliebenen_pct) / 100,
                               beginn=tod, wertbasis=basis,
                               rente_bisher_monatlich=D(0), kapital_alternativ=D(0), hinterbliebenen_pct=D(0)))
        if D(b.todesfall_kapital or 0) > 0 and tod < start:
            neu.append(Baustein(20_000 + b.id, f'{b.bezeichnung} (Todesfallleistung)', 'ich', b.schicht,
                                auszahlung='kapital', kapital_betrag=D(b.todesfall_kapital), beginn=tod,
                                steuerart='keine', kv_art='keine'))
            einmal.append({'bezeichnung': f'{b.bezeichnung} (Todesfallleistung)',
                           'betrag': _cent(D(b.todesfall_kapital))})
        # Kapitalauszahlungen des Verstorbenen nach dem Tod entfallen (ohne Todesfallleistung)
    risiko = D(risikoleben.get(verstorben) or 0)
    risiko_bis = risikoleben.get(f'{verstorben}_bis')
    if risiko > 0 and (risiko_bis is None or tod <= risiko_bis):
        neu.append(Baustein(ID_RISIKO, 'Risiko-Lebensversicherung', 'ich', 'sonstige', auszahlung='kapital',
                            kapital_betrag=risiko, beginn=tod, steuerart='keine', kv_art='keine'))
        einmal.append({'bezeichnung': 'Risiko-Lebensversicherung', 'betrag': _cent(risiko)})

    # Bereits vor dem Tod ausgezahlte Kapitalleistungen beider sind im Vermögen
    vorher = [b for b in r.bausteine if b.person == verstorben and b.auszahlung == 'kapital'
              and (_start(b, r.personen) or tod) < tod]
    bausteine = eigene + neu + [replace(b, person='ich') for b in vorher]
    personen = {'ich': sp}
    bedarf = r.bedarf * D(bedarf_pct) / 100

    def rechne(bs):
        return prognose(personen, bs, bedarf, r.planungsende_alter, r.annahmen, r.heute, ruhestand_ab=tod)

    # 1. Lauf ohne Einkommensanrechnung → eigenes Einkommen je Jahr
    p = rechne(bausteine)
    if p.kennzahlen is None:
        return None
    schicht = {b.id: b.schicht for b in bausteine}
    witwen_ids = {ID_WITWE, ID_WITWE - 10}
    faktoren = {}
    for z in p.jahre:
        w = sum((z['quellen'].get(i, D(0)) for i in witwen_ids), D(0))
        if not w:
            continue
        # Eigenes Einkommen nach Pauschalabzug; Arbeitseinkommen ist schon netto erfasst
        anrechenbar = sum((v * (100 - PAUSCHALE_PCT.get(schicht.get(i), D(0))) / 100
                           for i, v in z['quellen'].items()
                           if i not in witwen_ids and i != ID_STERBEVJ), D(0))
        kuerzung = min(w, einkommensanrechnung(anrechenbar))
        faktoren[z['jahr']] = (w - kuerzung) / w
    if faktoren:
        bausteine = [replace(b, jahresfaktor=faktoren) if b.id in witwen_ids else b for b in bausteine]
        p = rechne(bausteine)

    # Kennzahlen: erstes volles Jahr nach dem Tod und erstes volles Rentenjahr
    def zeile_ab(datum: date):
        jahr = datum.year + (datum.month > 1)
        return next((z for z in p.jahre if z['jahr'] == jahr), p.jahre[-1] if p.jahre else None)

    def kenn(z):
        if z is None:
            return None
        witwe = sum((z['quellen'].get(i, D(0)) for i in witwen_ids), D(0))
        hinterbl = sum((v for i, v in z['quellen'].items() if 10_000 <= i < 20_000), D(0))
        lohn_z = z['quellen'].get(ID_ERWERB, D(0))
        eigene_renten = z['summe'] - witwe - hinterbl - lohn_z
        return {
            'jahr': z['jahr'],
            'alter': z['alter']['ich'],
            'witwenrente': _cent(witwe),
            'hinterbliebenenrenten': _cent(hinterbl),
            'arbeitseinkommen': _cent(lohn_z),
            'eigene_renten': _cent(max(D(0), eigene_renten)),
            'brutto': z['summe'],
            'steuer': z['steuer'],
            'kv': z['kv'],
            'netto': z['netto'],
            'bedarf': z['bedarf'],
            'luecke': z['luecke'],
        }

    verlauf = vermoegensverlauf(p, r.start_vermoegen, r.sparrate, r.annahmen.zins_pct, inflation, r.heute)
    v = _verlauf_dict(verlauf, sp.geburtsdatum)
    nach_tod = kenn(zeile_ab(tod))
    im_ruhestand = kenn(zeile_ab(max(tod, sp.rentenbeginn)))
    return {
        'verstorben': verstorben,
        'hinterblieben': ueb,
        'tod': tod,
        'alter_verstorben': _lebensjahre(vp.geburtsdatum, tod),
        'alter_hinterblieben': alter_ueb,
        'witwenrente_art': ('gross' if gross else 'klein') if witwen_basis > 0 else None,
        'grosse_witwenrente_ab': grosse_ab if not gross and witwen_basis > 0 else None,
        'sterbevierteljahr': rente_lief and witwen_basis > 0,
        'witwenrente_ohne_anrechnung': _cent(witwen_basis * (WITWENRENTE_GROSS_PCT if gross else WITWENRENTE_KLEIN_PCT)
                                             / 100 / ((1 + D(inflation) / 100) ** (D(_monate_zwischen(heute_monat, tod)) / 12))),
        'einmalzahlungen': einmal,
        'nach_tod': nach_tod,
        'im_ruhestand': im_ruhestand if im_ruhestand and nach_tod and im_ruhestand['jahr'] != nach_tod['jahr'] else None,
        'vermoegen': v,
        'bedarf_pct': D(bedarf_pct),
        'hinweise': hinweise,
    }


def hinterbliebenen_uebersicht(r: Rahmen, *, erwerbseinkommen: dict, risikoleben: dict,
                               bedarf_pct: D) -> dict:
    """Je verstorbener Person drei Zeitpunkte: jetzt, bei ihrem Rentenbeginn, mit 80."""
    erg = {}
    if not (r.personen.get('ich') and r.personen.get('ehefrau')):
        return erg
    for key in ('ich', 'ehefrau'):
        p = r.personen[key]
        zeitpunkte = [
            ('jetzt', _add_months(_monatserster(r.heute), 1)),
            ('rentenbeginn', p.rentenbeginn),
            ('mit_80', _add_months(_monatserster(p.geburtsdatum), 80 * 12 + 1)),
        ]
        zeilen = []
        for name, tod in zeitpunkte:
            s = hinterbliebenen_szenario(r, key, tod, erwerbseinkommen=erwerbseinkommen,
                                         risikoleben=risikoleben, bedarf_pct=bedarf_pct)
            if s:
                zeilen.append({'zeitpunkt': name, **s})
        erg[key] = zeilen
    return erg
