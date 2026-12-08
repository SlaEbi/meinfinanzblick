"""Rentenplanung — Monte-Carlo-Simulation des Vermögensverlaufs.

Gleiche Zahlungsströme wie der deterministische Vermögensverlauf (rente_szenarien):
bis zum ersten Ruhestand sparen, danach die Netto-Lücke entnehmen, Kapital-
auszahlungen zuführen. Statt einer festen Rendite wird für jedes Kalenderjahr
eine zufällige Jahresrendite gezogen (Lognormalverteilung mit dem erwarteten
Wert der neutralen Rendite und der angegebenen Schwankung). Inflation bleibt fest.

Rechnung in float: Es ist eine statistische Schätzung über viele Pfade, die
Ergebnisse werden auf ganze Euro gerundet ausgegeben. Der Zufallsgenerator hat
einen festen Startwert — gleiche Eingaben liefern immer dasselbe Ergebnis.
"""
import math
import random
from dataclasses import dataclass
from datetime import date
from decimal import Decimal
from typing import Optional

from .rente import Prognose, _add_months, _lebensjahre, _monatserster

D = Decimal
PFADE = 1000
SEED = 20240611
ZIELQUOTE = 0.9
PERZENTILE = (10, 25, 50, 75, 90)


def lognormal_parameter(erwartung_pct: float, volatilitaet_pct: float) -> tuple[float, float]:
    """μ, σ der Lognormalverteilung für (1 + Jahresrendite), sodass deren
    Erwartungswert 1 + erwartung und Standardabweichung volatilitaet ist."""
    m = 1 + erwartung_pct / 100
    s = volatilitaet_pct / 100
    if m <= 0:
        raise ValueError('Erwartete Rendite muss über −100 % liegen')
    sigma2 = math.log(1 + (s / m) ** 2)
    return math.log(m) - sigma2 / 2, math.sqrt(sigma2)


def quantil(werte: list, q: float):
    """Empirisches Quantil (nächster Rang) einer sortierten Liste."""
    if not werte:
        return None
    return werte[min(len(werte) - 1, max(0, round(q * (len(werte) - 1))))]


def _euro(x: float) -> D:
    return D(round(x))


@dataclass
class Zahlungsplan:
    monate: list           # Monatserste
    fluss: list            # Zahlung je Monat (nach Verzinsung), real
    ruhestand_idx: int     # erster Entnahmemonat (Index); 0 = schon im Ruhestand


def zahlungsplan(p: Prognose, sparrate: D, heute: date) -> Zahlungsplan:
    zufluss: dict[date, float] = {}
    for monat, betrag in p.kapital_zufluss:
        zufluss[monat] = zufluss.get(monat, 0.0) + float(betrag)
    monate, fluss = [], []
    ruhestand_idx = None
    monat = _monatserster(heute)
    while monat < p.ende_planung:
        if monat < p.erster_ruhestand:
            f = float(sparrate)
        else:
            if ruhestand_idx is None:
                ruhestand_idx = len(monate)
            f = -float(p.luecke_monat.get(monat, D(0)))
        monate.append(monat)
        fluss.append(f + zufluss.get(monat, 0.0))
        monat = _add_months(monat, 1)
    return Zahlungsplan(monate, fluss, len(monate) if ruhestand_idx is None else ruhestand_idx)


def simulation(p: Prognose, start: D, sparrate: D, rendite_pct: D, volatilitaet_pct: D,
               inflation_pct: D, heute: date, geburt_ich: date, planungsende_alter: int, pfade: int = PFADE,
               seed: int = SEED) -> dict:
    plan = zahlungsplan(p, sparrate, heute)
    n = len(plan.monate)
    if n == 0:
        return {}
    jahre = sorted({m.year for m in plan.monate})
    j_idx = [jahre.index(m.year) for m in plan.monate]
    mu, sigma = lognormal_parameter(float(rendite_pct), float(volatilitaet_pct))
    inflation = 1 + float(inflation_pct) / 100
    rng = random.Random(seed)
    stichtage = sorted({i for i, m in enumerate(plan.monate) if m.month == 12} | {n - 1})
    pos = {i: d for d, i in enumerate(stichtage)}
    R = plan.ruhestand_idx
    sparfluss = float(sparrate)

    pfad_werte = [[0.0] * len(stichtage) for _ in range(pfade)]
    bei_beginn = []
    erschoepft_idx: list[Optional[int]] = []
    noetige_sparrate: list[float] = []      # je Pfad: Sparrate, mit der das Geld gerade reicht
    real_renditen = []

    for k in range(pfade):
        # Monatlicher Realfaktor je Kalenderjahr
        faktoren = [(math.exp(rng.gauss(mu, sigma)) / inflation) ** (1 / 12) for _ in jahre]
        real_renditen.append(math.prod(faktoren[j] ** 12 for j in range(len(jahre))))
        w = float(start)
        weg = None
        zeile = pfad_werte[k]
        for i in range(n):
            w *= faktoren[j_idx[i]]
            if i == R:
                bei_beginn.append(w)
            w += plan.fluss[i]
            if w < 0:
                weg = i if weg is None else weg
                w = 0.0
            if i in pos:
                zeile[pos[i]] = w
        erschoepft_idx.append(weg)

        # Rückwärts: Mindestvermögen zu Beginn des Ruhestands, damit es bis zum Ende reicht
        need = 0.0
        for i in range(n - 1, R - 1, -1):
            need = max(0.0, (need - plan.fluss[i]) / faktoren[j_idx[i]])
        if 0 < R < n:
            # Vermögen bei Ruhestand = A + Sparrate · B (in der Ansparphase linear)
            a, b = float(start), 0.0
            for i in range(R):
                f = faktoren[j_idx[i]]
                a = a * f + plan.fluss[i] - sparfluss
                b = b * f + 1
            noetige_sparrate.append(max(0.0, (need - a) / b))

    # Perzentil-Bänder je Jahresende
    baender = []
    for d, i in enumerate(stichtage):
        werte = sorted(pfad_werte[k][d] for k in range(pfade))
        m = plan.monate[i]
        baender.append({
            'jahr': m.year,
            'alter': _lebensjahre(geburt_ich, date(m.year, 12, 31)),
            **{f'p{q}': _euro(quantil(werte, q / 100)) for q in PERZENTILE},
        })

    erfolg = sum(1 for e in erschoepft_idx if e is None)
    ende_alter = planungsende_alter
    alter = sorted(
        _lebensjahre(geburt_ich, plan.monate[e]) if e is not None else ende_alter
        for e in erschoepft_idx
    )
    def reicht_bis(q):
        a = quantil(alter, q)
        return None if a >= ende_alter else a

    rest = sorted(pfad_werte[k][-1] for k in range(pfade))
    noetig = sorted(noetige_sparrate)
    renditen = sorted(real_renditen)
    jahre_anzahl = len(jahre)
    return {
        'pfade': pfade,
        'rendite_pct': D(rendite_pct),
        'volatilitaet_pct': D(volatilitaet_pct),
        'erfolgsquote_pct': D(erfolg * 100) / pfade,
        'zielquote_pct': D(int(ZIELQUOTE * 100)),
        'planungsende_alter': ende_alter,
        'reicht_bis_alter_p10': reicht_bis(0.10),
        'reicht_bis_alter_p25': reicht_bis(0.25),
        'reicht_bis_alter_p50': reicht_bis(0.50),
        'rest_ende': {f'p{q}': _euro(quantil(rest, q / 100)) for q in PERZENTILE},
        'bei_rentenbeginn': (
            {f'p{q}': _euro(quantil(sorted(bei_beginn), q / 100)) for q in PERZENTILE}
            if 0 < R < n else None
        ),
        'sparrate_aktuell': _euro(sparfluss),
        # Sparrate, mit der das Geld in ZIELQUOTE der Fälle bis zum Planungsende reicht
        'sparrate_fuer_ziel': _euro(quantil(noetig, ZIELQUOTE)) if noetig else None,
        'real_rendite_median_pct': D(
            round((quantil(renditen, 0.5) ** (1 / jahre_anzahl) - 1) * 100, 2)) if renditen else None,
        'jahre': baender,
    }

