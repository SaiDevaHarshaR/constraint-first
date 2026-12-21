# backend/evidence_grade.py
from datetime import datetime, timezone, timedelta
from typing import Optional, Dict, Any, List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from .models_ext import EvidenceRecord
from .database import get_db

router = APIRouter(prefix="/evidence", tags=["evidence"])

# Strict policy used for production eligibility
STRICT_POLICY = {
    "quality": {
        "min_samples": 30,
        "max_age_days": 180,
        "min_confidence": 0.95,
        "require_interval": True,
    },
    "latency": {
        "min_samples": 100,
        "max_age_days": 30,
        "require_endpoint_match": True,
    },
}

def is_decision_grade(rec: EvidenceRecord, axis: str = "quality") -> bool:
    policy = STRICT_POLICY.get(axis, {})
    now = datetime.now(timezone.utc)

    if rec.sample_size is None or rec.sample_size < policy.get("min_samples", 0):
        return False

    age = (now - rec.observed_at.replace(tzinfo=timezone.utc)).days
    if age > policy.get("max_age_days", 9999):
        return False

    if policy.get("require_interval") and (rec.lower is None or rec.upper is None):
        return False

    if policy.get("min_confidence") and (rec.confidence or 0) < policy["min_confidence"]:
        return False

    return True

@router.post("/record")
def record_evidence(payload: Dict[str, Any], db: Session = Depends(get_db)):
    """Attach a new measurement. Marks is_decision_grade automatically."""
    rec = EvidenceRecord(
        model_id=payload["model_id"],
        axis=payload.get("axis", "quality"),
        source=payload["source"],
        value=payload["value"],
        lower=payload.get("lower"),
        upper=payload.get("upper"),
        sample_size=payload.get("sample_size"),
        confidence=payload.get("confidence"),
        observed_at=datetime.fromisoformat(payload["observed_at"]),
        endpoint=payload.get("endpoint"),
        workload_scope=payload.get("workload_scope"),
        method=payload.get("method", "user"),
    )
    rec.is_decision_grade = is_decision_grade(rec, rec.axis)
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {"id": rec.id, "is_decision_grade": rec.is_decision_grade}

@router.get("/eligibility/{model_id}")
def check_eligibility(model_id: str, db: Session = Depends(get_db)):
    """Return whether a model currently has decision-grade evidence."""
    q = db.query(EvidenceRecord).filter(
        EvidenceRecord.model_id == model_id,
        EvidenceRecord.is_decision_grade == True
    ).all()

    has_quality = any(r.axis == "quality" for r in q)
    has_latency = any(r.axis == "latency" for r in q)

    return {
        "model_id": model_id,
        "decision_grade_quality": has_quality,
        "decision_grade_latency": has_latency,
        "eligible_for_production": has_quality and has_latency,
        "records": [
            {
                "axis": r.axis,
                "value": r.value,
                "source": r.source,
                "observed_at": r.observed_at.isoformat(),
                "sample_size": r.sample_size,
            }
            for r in q
        ],
    }