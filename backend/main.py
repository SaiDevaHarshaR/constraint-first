"""Constraint First V7 local development API."""
from contextlib import asynccontextmanager
import sqlite3
from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
import registry
import datasets
from errors import ServiceError
from gateway import key_configured
from judge import judge_model
from schemas import CompareRequest, Dataset, BenchmarkRequest, RecommendationRequest, RoutingRequest, JobRequest
from jobs import JobManager
from recommendations import recommend, simulate_routes, ROUTING_ASSUMPTION

manager = JobManager()


@asynccontextmanager
async def lifespan(app):
    yield
    await manager.shutdown()


app = FastAPI(title='Constraint First API', version='7.0', lifespan=lifespan)
app.add_middleware(CORSMiddleware,
                   allow_origins=['http://localhost:5500', 'http://127.0.0.1:5500'],
                   allow_methods=['GET', 'POST'], allow_headers=['Content-Type'])


@app.exception_handler(ServiceError)
async def service_error_handler(request: Request, error: ServiceError):
    return JSONResponse(status_code=error.http_status, content={'detail': error.public()})


def validation_detail(errors):
    # Exclude raw input values and validator objects from error responses.
    return [{'field': '.'.join(str(part) for part in error['loc']), 'message': error['msg']} for error in errors]


@app.exception_handler(RequestValidationError)
async def request_validation_error(request: Request, error: RequestValidationError):
    return JSONResponse(status_code=422, content={'detail': {'code': 'validation_error', 'message': 'Check the highlighted request fields.', 'fields': validation_detail(error.errors())}})


@app.exception_handler(ValidationError)
async def model_validation_error(request: Request, error: ValidationError):
    return JSONResponse(status_code=422, content={'detail': {'code': 'validation_error', 'message': 'Check the request fields.', 'fields': validation_detail(error.errors())}})


@app.exception_handler(sqlite3.Error)
async def sqlite_error(request: Request, error: sqlite3.Error):
    return JSONResponse(status_code=503, content={'detail': {'code': 'dataset_storage_error', 'message': 'The local dataset database could not be accessed.', 'hint': 'Check backend folder write permissions and retry. Existing datasets were not intentionally removed.'}})


@app.get('/health')
async def health():
    return {'status': 'running', 'version': '7.0', 'free_only': True,
            'key_configured': key_configured(), 'judge_model': judge_model(),
            'judge_is_router': judge_model() == 'openrouter/free', 'job_active': manager.busy()}


@app.get('/models')
async def models():
    rows = await registry.get_cached_models()
    return {'count': len(rows), 'stale': not registry.is_cache_valid(), 'fetched_at': registry.fetched_at,
            'models': rows, 'availability_note': 'Listings are not guaranteed available. Run one prompt to test a model.'}


@app.post('/compare')
async def compare(request: CompareRequest):
    return await manager.run_sync('compare', request.model_dump())


@app.post('/evaluate')
async def evaluate(request: CompareRequest):
    return await manager.run_sync('evaluate', request.model_dump())


@app.get('/datasets')
def get_datasets():
    return datasets.list_datasets()


@app.get('/datasets/{identifier}')
def get_dataset(identifier: str):
    dataset = datasets.get_dataset(identifier)
    if dataset is None:
        raise ServiceError('dataset_missing', 'That dataset does not exist.', 'Refresh the saved dataset list.', http_status=404)
    return dataset


@app.post('/datasets', status_code=201)
def create_dataset(request: Dataset):
    return datasets.save_dataset(request)


@app.post('/benchmark')
async def benchmark(request: BenchmarkRequest):
    return await manager.run_sync('benchmark', request.model_dump())


@app.post('/recommend')
async def recommendation(request: RecommendationRequest):
    if not request.use_ai:
        return recommend(request)
    return await manager.run_sync('recommend', request.model_dump())


@app.post('/routing')
def routing(request: RoutingRequest):
    rows = simulate_routes(request)
    return {'routes': rows, 'assumption': ROUTING_ASSUMPTION,
            'empty_reason': 'Add at least two distinct models to simulate a pair.' if not rows else None}


@app.post('/jobs', status_code=202)
async def create_job(request: JobRequest):
    return manager.submit(request.kind, request.payload)


@app.get('/jobs/{identifier}')
async def get_job(identifier: str):
    return manager.snapshot(identifier)


@app.post('/jobs/{identifier}/cancel')
async def cancel_job(identifier: str):
    return await manager.cancel(identifier)
