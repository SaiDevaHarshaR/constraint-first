"""Operator-run pull/ingestion adapter. It never calls an LLM or changes traffic.

CONSTRAINT_API_TOKEN must contain a scoped token created in the application.
Example: python backend/integration_adapter.py --base-url https://your-host.example policies --output policy.json
"""
import argparse
import json
import os
from pathlib import Path
from urllib.parse import urlsplit
import sys
import time
import random
import math
from datetime import datetime,timezone
from email.utils import parsedate_to_datetime
import httpx
from policy_runtime import validate_document,PolicyUnavailable
from errors import ServiceError

RETRYABLE={408,429,502,503,504}


def retry_delay(response,attempt,jitter=random.random):
    value=response.headers.get('retry-after') if response is not None else None
    if value:
        try:delay=float(value)
        except ValueError:
            try:delay=(parsedate_to_datetime(value)-datetime.now(timezone.utc)).total_seconds()
            except (TypeError,ValueError,OverflowError):delay=None
        if delay is not None and math.isfinite(delay):
            # Never retry earlier than a server's longer wait; stop this bounded
            # invocation and let the caller keep/retry the original input file.
            return max(0,delay) if delay<=30 else None
    return min(8,.5*2**attempt+jitter()*.25)


def request_with_retry(client,method,url,payload=None,retries=2,safe=True,sleep=time.sleep,jitter=random.random):
    if type(retries) is not int or not 0<=retries<=3:raise ValueError('Retries must be between zero and three.')
    attempts=retries if safe else 0
    for attempt in range(attempts+1):
        try:
            response=client.request(method,url,json=payload) if payload is not None else client.request(method,url)
        except httpx.TransportError:
            if attempt>=attempts:raise
            sleep(retry_delay(None,attempt,jitter));continue
        if response.status_code not in RETRYABLE or attempt>=attempts:return response
        delay=retry_delay(response,attempt,jitter)
        if delay is None:return response
        response.close();sleep(delay)
    raise RuntimeError('Retry loop exhausted unexpectedly.')


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-url',required=True)
    parser.add_argument('--token-env',default='CONSTRAINT_API_TOKEN',help='Environment variable containing the scoped token; never pass the secret on the command line.')
    parser.add_argument('--retries',type=int,choices=range(4),default=2,help='Bounded retries for reads or idempotent event batches only (default 2).')
    commands=parser.add_subparsers(dest='command',required=True)
    policies=commands.add_parser('policies');policies.add_argument('--output',type=Path,required=True)
    commands.add_parser('metrics')
    ingest=commands.add_parser('ingest');ingest.add_argument('--file',type=Path,required=True)
    otlp=commands.add_parser('otlp');otlp.add_argument('--file',type=Path,required=True)
    args=parser.parse_args();base=args.base_url.rstrip('/');url=urlsplit(base)
    if url.username or url.password or url.query or url.fragment or url.path not in ('','/') or (url.scheme!='https' and not(url.scheme=='http' and url.hostname in ('localhost','127.0.0.1','::1'))):
        parser.error('Use an HTTPS origin, or HTTP localhost for development; no URL credentials, paths or query strings.')
    token=os.getenv(args.token_env,'').strip()
    if not token:parser.error('The configured token environment variable is empty.')
    try:
        with httpx.Client(timeout=35,follow_redirects=False,headers={'Authorization':'Bearer '+token}) as client:
            if args.command in ('ingest','otlp'):
                if args.file.stat().st_size>262144:raise ValueError('Split telemetry into batches no larger than 256 KiB.')
                data=json.loads(args.file.read_text(encoding='utf-8'))
                if args.command=='ingest':
                    if isinstance(data,list):data={'observations':data}
                    rows=data.get('observations',[]) if isinstance(data,dict) else []
                    safe=bool(rows) and all(isinstance(r,dict) and isinstance(r.get('external_id'),str) and r['external_id'] for r in rows)
                    path='/integration/observations'
                else:
                    from otlp_import import convert
                    convert(data) # Validate IDs and measurements locally before sending.
                    safe=True;path='/integration/otlp/v1/traces'
                response=request_with_retry(client,'POST',base+path,data,args.retries,safe)
            else:response=request_with_retry(client,'GET',base+'/integration/'+args.command,retries=args.retries)
            response.raise_for_status()
        if args.command=='metrics':sys.stdout.write(response.text);return 0
        body=response.json()
        if args.command=='policies':
            try:validate_document(body)
            except PolicyUnavailable:
                print('No fully valid active policy set is available. Existing output was retained; no traffic configuration changed.',file=sys.stderr);return 3
            target=args.output;target.parent.mkdir(parents=True,exist_ok=True)
            temporary=target.with_name(target.name+'.tmp')
            temporary.write_text(json.dumps(body,ensure_ascii=False,indent=2)+'\n',encoding='utf-8');temporary.replace(target)
            print('Validated policy document saved. Your application must explicitly consume and enforce it.');return 0
        if args.command=='otlp':
            body={'receipt_id':response.headers.get('x-constraint-receipt'),
                  'created':response.headers.get('x-constraint-created'),
                  'duplicates':response.headers.get('x-constraint-duplicates'),'response':body}
        print(json.dumps(body,ensure_ascii=False,indent=2));return 0
    except httpx.HTTPStatusError as exc:
        print('Integration request rejected with HTTP '+str(exc.response.status_code)+'. Check token scope, expiration and workspace membership.',file=sys.stderr);return 2
    except (httpx.HTTPError,OSError,ValueError,ServiceError):
        print('Integration request or local file operation failed. No token was printed.',file=sys.stderr);return 2


if __name__=='__main__':raise SystemExit(main())
