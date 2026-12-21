# backend/operations.py
from datetime import datetime, timezone
from typing import Dict, Any
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from .models_ext import MonitoringBaseline, Alert
from .database import get_db

router = APIRouter(prefix="/operations", tags=["operations"])

@router.post("/baselines")
def create_baseline(payload: Dict[str, Any], db: Session = Depends(get_db)):
    base = MonitoringBaseline(
        decision_id=payload["decision_id"],
        model_id=payload["model_id"],
        metric=payload["metric"],
        baseline_value=payload["baseline_value"],
        threshold_pct=payload.get("threshold_pct", 0.15),
    )
    db.add(base)
    db.commit()
    return {"id": base.id}

@router.post("/observations")
def ingest_observation(payload: Dict[str, Any], db: Session = Depends(get_db)):
    """Simple drift check against baseline."""
    baselines = db.query(MonitoringBaseline).filter_by(
        decision_id=payload["decision_id"],
        model_id=payload["model_id"],
        metric=payload["metric"],
    ).all()

    alerts_created = []
    for b in baselines:
        drift = abs(payload["value"] - b.baseline_value) / max(b.baseline_value, 1e-9)
        if drift > b.threshold_pct:
            severity = "critical" if drift > b.threshold_pct * 2 else "warning"
            alert = Alert(
                decision_id=payload["decision_id"],
                model_id=payload["model_id"],
                metric=payload["metric"],
                observed_value=payload["value"],
                baseline_value=b.baseline_value,
                severity=severity,
                message=f"{payload['metric']} drifted {drift:.1%} from baseline",
            )
            db.add(alert)
            alerts_created.append(alert)

    db.commit()
    return {"alerts_created": len(alerts_created)}

@router.get("/alerts/{decision_id}")
def list_alerts(decision_id: str, db: Session = Depends(get_db)):
    alerts = db.query(Alert).filter_by(decision_id=decision_id, acknowledged=False).all()
    return [
        {
            "id": a.id,
            "model_id": a.model_id,
            "metric": a.metric,
            "severity": a.severity,
            "message": a.message,
            "observed": a.observed_value,
            "baseline": a.baseline_value,
        }
        for a in alerts
    ]