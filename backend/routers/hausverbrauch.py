from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from datetime import datetime, timezone

from ..db import get_db
from ..models import Hausverbrauch
from ..schemas import HausverbrauchCreate, HausverbrauchUpdate, HausverbrauchResponse

router = APIRouter(prefix='/hausverbrauch', tags=['Hausverbrauch'])


def _jahr_belegt(db: Session, jahr: int, ausser_id: int | None = None) -> bool:
    q = db.query(Hausverbrauch).filter(Hausverbrauch.jahr == jahr)
    if ausser_id is not None:
        q = q.filter(Hausverbrauch.id != ausser_id)
    return db.query(q.exists()).scalar()


@router.get('/', response_model=list[HausverbrauchResponse])
def list_hausverbrauch(db: Session = Depends(get_db)):
    return db.query(Hausverbrauch).order_by(Hausverbrauch.jahr).all()


@router.post('/', response_model=HausverbrauchResponse, status_code=201)
def create_hausverbrauch(data: HausverbrauchCreate, db: Session = Depends(get_db)):
    if _jahr_belegt(db, data.jahr):
        raise HTTPException(status_code=409, detail=f'Für {data.jahr} gibt es schon einen Eintrag.')
    obj = Hausverbrauch(**data.model_dump(), aktualisiert_am=datetime.now(timezone.utc))
    db.add(obj)
    db.commit()
    db.refresh(obj)
    return obj


@router.put('/{item_id}', response_model=HausverbrauchResponse)
def update_hausverbrauch(item_id: int, data: HausverbrauchUpdate, db: Session = Depends(get_db)):
    obj = db.query(Hausverbrauch).filter(Hausverbrauch.id == item_id).first()
    if not obj:
        raise HTTPException(status_code=404, detail='Eintrag nicht gefunden')
    werte = data.model_dump(exclude_unset=True)
    if 'jahr' in werte and _jahr_belegt(db, werte['jahr'], item_id):
        raise HTTPException(status_code=409, detail=f'Für {werte["jahr"]} gibt es schon einen Eintrag.')
    for field, value in werte.items():
        setattr(obj, field, value)
    obj.aktualisiert_am = datetime.now(timezone.utc)
    db.commit()
    db.refresh(obj)
    return obj


@router.delete('/{item_id}', status_code=204)
def delete_hausverbrauch(item_id: int, db: Session = Depends(get_db)):
    obj = db.query(Hausverbrauch).filter(Hausverbrauch.id == item_id).first()
    if not obj:
        raise HTTPException(status_code=404, detail='Eintrag nicht gefunden')
    db.delete(obj)
    db.commit()
