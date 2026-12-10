from pydantic import BaseModel, Field, ConfigDict, field_validator
from gateway import allowed
class CompareRequest(BaseModel):
    model_ids:list[str]=Field(min_length=2,max_length=6)
    prompt:str=Field(min_length=1,max_length=4000)
    @field_validator('model_ids')
    @classmethod
    def ids(cls,v):
        if len(set(v))!=len(v) or not all(allowed(m) and len(m)<=200 for m in v): raise ValueError('Select distinct free model IDs')
        return v
class GoldenCase(BaseModel):
    prompt:str=Field(min_length=1,max_length=4000)
    reference:str=Field(min_length=1,max_length=4000)
class Dataset(BaseModel):
    name:str=Field(min_length=1,max_length=100)
    cases:list[GoldenCase]=Field(min_length=1,max_length=10)
class BenchmarkRequest(BaseModel):
    dataset_id:str
    model_ids:list[str]=Field(min_length=2,max_length=6)
    model_config=ConfigDict(extra='forbid')
    @field_validator('model_ids')
    @classmethod
    def ids(cls,v): return CompareRequest.ids(v)
class Evidence(BaseModel):
    id:str=Field(min_length=1,max_length=200)
    cost:float=Field(ge=0,allow_inf_nan=False)
    quality:float=Field(ge=0,le=100,allow_inf_nan=False)
    latency:float=Field(ge=0,allow_inf_nan=False)
    context:int=Field(gt=0)
    open_weights:bool
class RecommendationRequest(BaseModel):
    candidates:list[Evidence]=Field(min_length=1,max_length=100)
    budget:float=Field(gt=0,allow_inf_nan=False)
    min_quality:float=Field(ge=0,le=100,allow_inf_nan=False)
    max_latency:float=Field(gt=0,allow_inf_nan=False)
    required_context:int=Field(gt=0)
    requires_open_weights:bool=False
    use_ai:bool=False
class RoutingRequest(RecommendationRequest):
    easy_share:float=Field(ge=0,le=1,allow_inf_nan=False)
