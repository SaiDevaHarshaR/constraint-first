"""Stream visible answer deltas. TTFT measures first visible text, not reasoning."""
import asyncio, json, os, time, sqlite3
import httpx
import provider_keys
from provenance import now as observed_time
from gateway import allowed, ensure_ready, semaphore, API_URL, provider_error, usage_fields, failed_result
from release_security import reserve_call
from errors import ServiceError


async def stream_model(model_id, prompt, max_tokens=600, on_delta=None):
    if not allowed(model_id):
        raise ServiceError('paid_model_blocked', 'Only free models are enabled.', http_status=400)
    ensure_ready()
    payload = {'model': model_id, 'messages': [{'role':'user','content':prompt}], 'max_tokens':max_tokens,
               'stream':True, 'stream_options':{'include_usage':True},
               'provider':{'max_price':{'prompt':0,'completion':0}}}
    text, resolved, finish, first, last = [], model_id, None, None, None
    provider,system_fingerprint=None,None
    usage = usage_fields({})
    async with semaphore:
        reserve_call()
        started = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(75,connect=10)) as client:
                async with client.stream('POST', API_URL, json=payload, headers={'Authorization':'Bearer '+provider_keys.key_for_request()}) as response:
                    if response.status_code >= 400:
                        await response.aread()
                        try: data = response.json()
                        except ValueError: data = None
                        raise provider_error(response.status_code,data,response.headers.get('Retry-After'))
                    done = False
                    async for line in response.aiter_lines():
                        if time.perf_counter()-started > 100: raise TimeoutError()
                        if not line.startswith('data:'): continue
                        raw = line[5:].strip()
                        if raw == '[DONE]': done=True; break
                        try: data=json.loads(raw)
                        except ValueError: raise ServiceError('invalid_stream','Provider sent malformed streaming data.')
                        if not isinstance(data,dict): raise ServiceError('invalid_stream','Unexpected streaming data.')
                        if data.get('error'): raise provider_error(502,data)
                        if isinstance(data.get('model'),str): resolved=data['model']
                        if isinstance(data.get('provider'),str):provider=data['provider'][:300]
                        if isinstance(data.get('system_fingerprint'),str):system_fingerprint=data['system_fingerprint'][:300]
                        if data.get('usage'): usage=usage_fields(data)
                        choices=data.get('choices') or []
                        if not choices: continue
                        choice=choices[0]
                        if choice.get('error'): raise provider_error(502,{'error':choice['error']})
                        finish=choice.get('finish_reason') or finish
                        delta=(choice.get('delta') or {}).get('content')
                        if isinstance(delta,str) and delta:
                            now=time.perf_counter()
                            if first is None: first=now
                            last=now; text.append(delta)
                            if on_delta: await on_delta(model_id,delta)
                    if not done and not finish: raise ServiceError('incomplete_stream','Stream ended before a completion signal.')
        except (httpx.TimeoutException, TimeoutError):
            raise ServiceError('request_timeout','Model stream timed out.',http_status=504,usage=usage)
        except httpx.RequestError:
            raise ServiceError('network_error','Could not reach the inference provider.',http_status=503,usage=usage)
        finally:
            try:
                provider_keys.record_usage(model_id, usage)
            except (OSError, sqlite3.Error):
                usage['accounting_warning'] = 'This request could not be added to observed spend history.'
    answer=''.join(text)
    if not answer.strip(): raise ServiceError('no_visible_output','Model returned no visible text.',usage=usage)
    # Output usage can contain hidden reasoning tokens; never call it visible-token throughput.
    generation_span = last-first if last is not None and first is not None else None
    return {'requested_model':model_id,'model':resolved,'success':True,'answer':answer,
            'provider':provider,'system_fingerprint':system_fingerprint,
            'measured_at':observed_time(),'measurement_conditions':{'observer':'backend streaming HTTP client','max_concurrent_requests':2,'streamed':True,'network_included':True,'temperature':'provider default','input_tokens_reported':usage.get('input_tokens')},
            'latency_seconds':time.perf_counter()-started,'ttft_ms':(first-started)*1000,
            'visible_stream_span_seconds':generation_span,'output_tokens_per_second':None,
            'reported_tokens_per_second': usage['output_tokens']/(time.perf_counter()-started) if usage['output_tokens'] is not None and time.perf_counter()>started else None,
            **usage,'finish_reason':finish,'truncated':finish=='length','measurement':'Client-observed first visible text and end-to-end wall time; exact visible token throughput unavailable.'}


async def stream_many(ids,prompt,max_tokens,on_event):
    async def one(mid):
        try:
            async def delta(model,text): await on_event({'type':'delta','model':model,'text':text})
            row=await stream_model(mid,prompt,max_tokens,delta)
        except Exception as exc: row=failed_result(mid,exc)
        await on_event({'type':'result','result':row})
        return row
    return await asyncio.gather(*(one(mid) for mid in ids))
