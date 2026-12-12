"""Validated local API contracts. Whitespace-only inputs are not accepted."""
from __future__ import annotations
from typing import Literal
from pydantic import BaseModel, Field, ConfigDict, field_validator, model_validator
from gateway import allowed


class StrictModel(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True, allow_inf_nan=False)


def validated_ids(values):
    values = [value.strip() for value in values]
    if len(set(values)) != len(values):
        raise ValueError('Choose distinct model IDs. Repeating the free router is not a model comparison.')
    if not all(allowed(value) for value in values):
        raise ValueError('Only free model IDs (:free variants or openrouter/free) are enabled.')
    return values


class CompareRequest(StrictModel):
    model_ids: list[str] = Field(min_length=1, max_length=6)
    prompt: str = Field(min_length=1, max_length=4000)
    max_tokens: int = Field(default=600, ge=64, le=2000)
    stream: bool = False
    judge_model_ids: list[str] | None = Field(default=None,min_length=1,max_length=3)

    @field_validator('judge_model_ids')
    @classmethod
    def judges(cls,value):
        if value is None:return value
        value=validated_ids(value)
        if 'openrouter/free' in value:raise ValueError('Choose fixed :free judge IDs for a reproducible ensemble, not the free router.')
        return value

    @field_validator('model_ids')
    @classmethod
    def ids(cls, value):
        return validated_ids(value)


class GoldenCase(StrictModel):
    prompt: str = Field(min_length=1, max_length=4000)
    reference: str = Field(min_length=1, max_length=4000)
    grading: Literal['judge', 'exact', 'human'] = 'judge'


class Dataset(StrictModel):
    name: str = Field(min_length=1, max_length=100)
    cases: list[GoldenCase] = Field(min_length=1, max_length=2000)


class BenchmarkRequest(StrictModel):
    dataset_id: str = Field(min_length=1, max_length=100)
    model_ids: list[str] = Field(min_length=1, max_length=6)
    max_tokens: int = Field(default=600, ge=64, le=2000)
    stream: bool = False
    judge_model_ids: list[str] | None = Field(default=None,min_length=1,max_length=3)
    team_id: str | None = Field(default=None,max_length=100)

    @field_validator('judge_model_ids')
    @classmethod
    def judges(cls,value):
        return CompareRequest.judges(value)

    @field_validator('model_ids')
    @classmethod
    def ids(cls, value):
        return validated_ids(value)


class Evidence(StrictModel):
    id: str = Field(min_length=1, max_length=200)
    name: str | None = Field(default=None, max_length=150)
    provider: str | None = Field(default=None, max_length=100)
    demo: bool = False
    cost: float = Field(ge=0)
    quality: float = Field(ge=0, le=100)
    latency: float = Field(ge=0)
    context: int = Field(gt=0)
    open_weights: bool | None

    @model_validator(mode='after')
    def fallback_name(self):
        if not self.name:
            self.name = self.id
        return self


class RankingWeights(StrictModel):
    quality: float = Field(default=.4, ge=0, le=1)
    cost: float = Field(default=.3, ge=0, le=1)
    latency: float = Field(default=.3, ge=0, le=1)

    @model_validator(mode='after')
    def sums_to_one(self):
        if abs(self.quality + self.cost + self.latency - 1) > 1e-6:
            raise ValueError('Ranking weights must sum to 1.')
        return self


class RecommendationRequest(StrictModel):
    candidates: list[Evidence] = Field(min_length=1, max_length=5000)
    budget: float = Field(gt=0)
    min_quality: float = Field(ge=0, le=100)
    max_latency: float = Field(gt=0)
    required_context: int = Field(gt=0)
    requires_open_weights: bool = False
    weights: RankingWeights = Field(default_factory=RankingWeights)
    use_ai: bool = False

    @field_validator('candidates')
    @classmethod
    def unique_candidates(cls, values):
        if len({v.id for v in values}) != len(values):
            raise ValueError('Candidate IDs must be unique.')
        return values


class RoutingRequest(RecommendationRequest):
    easy_share: float = Field(ge=0, le=1)


class JobRequest(StrictModel):
    kind: Literal['compare', 'evaluate', 'benchmark', 'recommend']
    payload: dict
