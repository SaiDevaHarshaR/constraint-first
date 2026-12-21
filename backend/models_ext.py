# backend/models_ext.py
from datetime import datetime, timezone
from sqlalchemy import (
    Column, Integer, String, Float, Boolean, DateTime, Text, ForeignKey, JSON
)
from sqlalchemy.orm import relationship
from .database import Base  # adjust import to your existing Base

def utcnow():
    return datetime.now(timezone.utc)

class EvidenceRecord(Base):
    __tablename__ = "evidence_records"

    id = Column(Integer, primary_key=True)
    model_id = Column(String, index=True, nullable=False)          # exact catalog ID
    axis = Column(String, default="quality")                       # quality | latency | cost
    source = Column(String, nullable=False)                        # "aider-2024-11", "user-golden-v3", ...
    value = Column(Float, nullable=False)
    lower = Column(Float)                                          # confidence interval
    upper = Column(Float)
    sample_size = Column(Integer)
    confidence = Column(Float)                                     # e.g. 0.95
    observed_at = Column(DateTime, nullable=False)                 # when the measurement was actually taken
    endpoint = Column(String)                                      # exact endpoint tested
    workload_scope = Column(JSON)                                  # {qps, concurrency, prompt_tokens, ...}
    method = Column(String)                                        # "exact-match", "llm-judge", "human", "load-probe"
    is_decision_grade = Column(Boolean, default=False)
    created_at = Column(DateTime, default=utcnow)

class DecisionRecord(Base):
    __tablename__ = "decision_records"

    id = Column(Integer, primary_key=True)
    decision_id = Column(String, unique=True, index=True)          # uuid
    title = Column(String)
    service = Column(String)
    author_id = Column(String, nullable=False)
    constraints = Column(JSON, nullable=False)
    shortlist = Column(JSON, nullable=False)                       # list of model_ids + evidence hashes
    ranking_weights = Column(JSON)
    engine_version = Column(String)
    evidence_snapshot = Column(JSON)                               # full evidence used
    status = Column(String, default="draft")                       # draft | pending_approval | approved | revoked
    created_at = Column(DateTime, default=utcnow)
    approved_at = Column(DateTime)
    content_hash = Column(String)                                  # sha256 of canonical payload

class Approval(Base):
    __tablename__ = "approvals"

    id = Column(Integer, primary_key=True)
    decision_id = Column(String, ForeignKey("decision_records.decision_id"), index=True)
    reviewer_id = Column(String, nullable=False)
    vote = Column(String)                                          # "approve" | "reject"
    comment = Column(Text)
    created_at = Column(DateTime, default=utcnow)

class MonitoringBaseline(Base):
    __tablename__ = "monitoring_baselines"

    id = Column(Integer, primary_key=True)
    decision_id = Column(String, index=True)
    model_id = Column(String)
    metric = Column(String)                                        # "latency_p95", "quality", "cost_per_1k"
    baseline_value = Column(Float)
    threshold_pct = Column(Float, default=0.15)                    # 15% drift
    created_at = Column(DateTime, default=utcnow)

class Alert(Base):
    __tablename__ = "alerts"

    id = Column(Integer, primary_key=True)
    decision_id = Column(String, index=True)
    model_id = Column(String)
    metric = Column(String)
    observed_value = Column(Float)
    baseline_value = Column(Float)
    severity = Column(String)                                      # "warning" | "critical"
    message = Column(Text)
    acknowledged = Column(Boolean, default=False)
    created_at = Column(DateTime, default=utcnow)