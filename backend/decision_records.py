# backend/decision_records.py
"""Simple immutable decision records + independent approval quorum."""

import hashlib
import json
import uuid
from datetime import datetime, timezone
from typing import Dict, Any

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from .models_ext import DecisionRecord, Approval
from .database import get_db

router = APIRouter(prefix="/decisions", tags=["decisions"])

REQUIRED_APPROVALS = 2  # author cannot count toward this


def canonical_hash(payload: dict) -> str:
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode()).hexdigest()


@router.post("")
def create_decision(payload: Dict[str, Any], db: Session = Depends(get_db)):
    decision_id = str(uuid.uuid4())
    content = {
        "constraints": payload["constraints"],
        "shortlist": payload["shortlist"],
        "ranking_weights": payload.get("ranking_weights"),
        "evidence_snapshot": payload.get("evidence_snapshot"),
        "engine_version": payload.get("engine_version", "15.5"),
    }
    rec = DecisionRecord(
        decision_id=decision_id,
        title=payload.get("title", "Model selection"),
        service=payload.get("service"),
        author_id=payload["author_id"],
        constraints=payload["constraints"],
        shortlist=payload["shortlist"],
        ranking_weights=payload.get("ranking_weights"),
        engine_version=payload.get("engine_version", "15.5"),
        evidence_snapshot=payload.get("evidence_snapshot"),
        status="pending_approval",
        content_hash=canonical_hash(content),
    )
    db.add(rec)
    db.commit()
    db.refresh(rec)
    return {
        "decision_id": decision_id,
        "content_hash": rec.content_hash,
        "status": rec.status,
    }


@router.post("/{decision_id}/approve")
def approve_decision(
    decision_id: str,
    reviewer_id: str,
    vote: str = "approve",
    comment: str = "",
    db: Session = Depends(get_db),
):
    decision = db.query(DecisionRecord).filter_by(decision_id=decision_id).first()
    if not decision:
        raise HTTPException(status_code=404, detail="Decision not found")

    if reviewer_id == decision.author_id:
        raise HTTPException(status_code=403, detail="Author cannot approve their own decision")

    existing = db.query(Approval).filter_by(
        decision_id=decision_id, reviewer_id=reviewer_id
    ).first()
    if existing:
        raise HTTPException(status_code=400, detail="Reviewer already voted")

    approval = Approval(
        decision_id=decision_id,
        reviewer_id=reviewer_id,
        vote=vote,
        comment=comment,
    )
    db.add(approval)
    db.commit()

    approvals_count = db.query(Approval).filter_by(
        decision_id=decision_id, vote="approve"
    ).count()

    if approvals_count >= REQUIRED_APPROVALS:
        decision.status = "approved"
        decision.approved_at = datetime.now(timezone.utc)
        db.commit()

    return {
        "decision_id": decision_id,
        "status": decision.status,
        "approvals": approvals_count,
        "required": REQUIRED_APPROVALS,
    }