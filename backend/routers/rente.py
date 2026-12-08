from datetime import date, datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import RentenEinstellungen, Rentenbaustein
from ..schemas import (
    RentenEinstellungenBase, RentenEinstellungenResponse,
    RentenbausteinCreate, RentenbausteinResponse, RentenPrognoseRequest,
)
from ..services import rente as svc
from ..services import rente_szenarien as sz
from ..services import rente_hinterbliebene as hb
from ..services import rente_montecarlo as mc

router = APIRouter(prefix='/rente', tags=['Rente'])


def _einstellungen(db: Session) -> RentenEinstellungen:
    obj = db.get(RentenEinstellungen, 1)
    if obj is None:
        obj = RentenEinstellungen(id=1, **RentenEinstellungenBase().model_dump())
        db.add(obj)
        db.commit()
        db.refresh(obj)
    return obj


@router.get('/einstellungen', response_model=RentenEinstellungenResponse)
def get_einstellungen(db: Session = Depends(get_db)):
    return _einstellungen(db)


@router.put('/einstellungen', response_model=RentenEinstellungenResponse)
def put_einstellungen(data: RentenEinstellungenBase, db: Session = Depends(get_db)):
    obj = _einstellungen(db)
    for k, v in data.model_dump().items():
        setattr(obj, k, v)
    obj.aktualisiert_am = datetime.now(timezone.utc)
    db.commit()
    db.refresh(obj)
    return obj


@router.get('/bausteine', response_model=list[RentenbausteinResponse])
def list_bausteine(db: Session = Depends(get_db)):
    return db.query(Rentenbaustein).order_by(Rentenbaustein.person, Rentenbaustein.id).all()


def _pruefen(data: RentenbausteinCreate):
    if data.beginn and data.ende and data.ende < data.beginn:
        raise HTTPException(status_code=422, detail='Das Ende liegt vor dem Beginn.')


@router.post('/bausteine', response_model=RentenbausteinResponse, status_code=201)
def create_baustein(data: RentenbausteinCreate, db: Session = Depends(get_db)):
    _pruefen(data)
    obj = Rentenbaustein(**data.model_dump(), aktualisiert_am=datetime.now(timezone.utc))
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return obj


@router.put('/bausteine/{item_id}', response_model=RentenbausteinResponse)
def update_baustein(item_id: int, data: RentenbausteinCreate, db: Session = Depends(get_db)):
    _pruefen(data)
    obj = db.get(Rentenbaustein, item_id)
    if not obj:
        raise HTTPException(status_code=404, detail='Baustein nicht gefunden')
    for k, v in data.model_dump().items():
        setattr(obj, k, v)
    obj.aktualisiert_am = datetime.now(timezone.utc)
    db.commit()
    db.refresh(obj)
    return obj


@router.delete('/bausteine/{item_id}', status_code=204)
def delete_baustein(item_id: int, db: Session = Depends(get_db)):
    obj = db.get(Rentenbaustein, item_id)
    if not obj:
        raise HTTPException(status_code=404, detail='Baustein nicht gefunden')
    db.delete(obj)
    db.commit()


def _d(x) -> Decimal:
    return Decimal(str(x or 0))


def rahmen_aus(e: RentenEinstellungenBase, bausteine_in: list[RentenbausteinResponse]) -> sz.Rahmen:
    """Schema-Daten → Rechen-Rahmen (auch vom Notfall-PDF genutzt)."""
    personen = {
        'ich': svc.Person(e.geburtsdatum_ich, e.eintritt_jahre_ich, e.eintritt_monate_ich,
                          e.kv_status_ich, _d(e.kv_beitrag_privat_ich))
        if e.geburtsdatum_ich else None,
        'ehefrau': svc.Person(e.geburtsdatum_ehefrau, e.eintritt_jahre_ehefrau, e.eintritt_monate_ehefrau,
                              e.kv_status_ehefrau, _d(e.kv_beitrag_privat_ehefrau))
        if e.geburtsdatum_ehefrau else None,
    }
    bausteine = [
        svc.Baustein(
            id=b.id, bezeichnung=b.bezeichnung, person=b.person, schicht=b.schicht,
            auszahlung=b.auszahlung, rente_monatlich=_d(b.rente_monatlich),
            kapital_betrag=_d(b.kapital_betrag), beginn=b.beginn, ende=b.ende,
            dynamik_pct=_d(b.dynamik_pct), steuerart=b.steuerart, kv_art=b.kv_art,
            eingezahlte_beitraege=_d(b.eingezahlte_beitraege), wertbasis=b.wertbasis,
            rente_bisher_monatlich=_d(b.rente_bisher_monatlich), kapital_alternativ=_d(b.kapital_alternativ),
            em_rente_monatlich=_d(b.em_rente_monatlich), hinterbliebenen_pct=_d(b.hinterbliebenen_pct),
            todesfall_kapital=_d(b.todesfall_kapital),
        )
        for b in bausteine_in
    ]
    annahmen = svc.Annahmen(
        inflation_pct=_d(e.inflation_pct), zins_pct=_d(e.entnahme_zins_pct),
        kv_zusatz_pct=_d(e.kv_zusatz_pct), pv_satz_pct=_d(e.pv_satz_pct),
        kirchensteuer_pct=_d(e.kirchensteuer_pct),
    )
    return sz.Rahmen(
        personen=personen, bausteine=bausteine, bedarf=_d(e.bedarf_monatlich),
        planungsende_alter=e.planungsende_alter, annahmen=annahmen, heute=date.today(),
        start_vermoegen=_d(e.start_vermoegen), sparrate=_d(e.sparrate_monatlich),
        rendite_pess_pct=_d(e.rendite_pess_pct), rendite_opt_pct=_d(e.rendite_opt_pct),
    )


def hinterbliebene_aus(e: RentenEinstellungenBase, rahmen: sz.Rahmen) -> dict:
    return hb.hinterbliebenen_uebersicht(
        rahmen,
        erwerbseinkommen={'ich': _d(e.erwerbseinkommen_ich), 'ehefrau': _d(e.erwerbseinkommen_ehefrau)},
        risikoleben={'ich': _d(e.risikoleben_ich), 'ich_bis': e.risikoleben_ich_bis,
                     'ehefrau': _d(e.risikoleben_ehefrau), 'ehefrau_bis': e.risikoleben_ehefrau_bis},
        bedarf_pct=_d(e.hinterbliebene_bedarf_pct),
    )


def lade_rahmen(db: Session) -> tuple[RentenEinstellungenBase, sz.Rahmen]:
    e = RentenEinstellungenBase.model_validate(_einstellungen(db), from_attributes=True)
    bausteine = [RentenbausteinResponse.model_validate(b) for b in db.query(Rentenbaustein).all()]
    return e, rahmen_aus(e, bausteine)


@router.post('/prognose')
def berechne_prognose(req: RentenPrognoseRequest):
    """Zustandslose Berechnung aus übergebenen Einstellungen + Bausteinen."""
    e = req.einstellungen
    rahmen = rahmen_aus(e, req.bausteine)
    personen = rahmen.personen
    p = rahmen.rechne()
    szenarien = {}
    hinterbliebene = {}
    if p.kennzahlen is not None:
        szenarien = {
            'vermoegen': sz.vermoegen_szenarien(rahmen, p),
            'rentenbeginn': {k: sz.rentenbeginn_szenarien(rahmen, k) for k in personen if personen[k]},
            'kapitalwahl': sz.kapitalwahl(rahmen, p),
        }
        hinterbliebene = hinterbliebene_aus(e, rahmen)
    return {
        'szenarien': szenarien,
        'hinterbliebene': hinterbliebene,
        'personen': p.personen,
        'jahre': p.jahre,
        'kapitalauszahlungen': p.kapitalauszahlungen,
        'ereignisse': p.ereignisse,
        'kennzahlen': p.kennzahlen,
        'hinweise': p.hinweise,
    }


@router.post('/montecarlo')
def berechne_montecarlo(req: RentenPrognoseRequest):
    """Monte-Carlo-Simulation des Vermögens; getrennt, weil sie länger rechnet."""
    e = req.einstellungen
    rahmen = rahmen_aus(e, req.bausteine)
    p = rahmen.rechne()
    if p.kennzahlen is None:
        return {}
    return mc.simulation(
        p, rahmen.start_vermoegen, rahmen.sparrate, rahmen.annahmen.zins_pct, _d(e.volatilitaet_pct),
        rahmen.annahmen.inflation_pct, rahmen.heute, rahmen.personen['ich'].geburtsdatum, rahmen.planungsende_alter,
    )
