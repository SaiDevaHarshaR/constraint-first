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
import httpx
from policy_runtime import validate_document,PolicyUnavailable


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--base-url',required=True)
    parser.add_argument('--token-env',default='CONSTRAINT_API_TOKEN',help='Environment variable containing the scoped token; never pass the secret on the command line.')
    commands=parser.add_subparsers(dest='command',required=True)
    policies=commands.add_parser('policies');policies.add_argument('--output',type=Path,required=True)
    commands.add_parser('metrics')
    ingest=commands.add_parser('ingest');ingest.add_argument('--file',type=Path,required=True)
    args=parser.parse_args();base=args.base_url.rstrip('/');url=urlsplit(base)
    if url.username or url.password or url.query or url.fragment or url.path not in ('','/') or (url.scheme!='https' and not(url.scheme=='http' and url.hostname in ('localhost','127.0.0.1','::1'))):
        parser.error('Use an HTTPS origin, or HTTP localhost for development; no URL credentials, paths or query strings.')
    token=os.getenv(args.token_env,'').strip()
    if not token:parser.error('The configured token environment variable is empty.')
    try:
        with httpx.Client(timeout=35,follow_redirects=False,headers={'Authorization':'Bearer '+token}) as client:
            if args.command=='ingest':
                data=json.loads(args.file.read_text(encoding='utf-8'))
                if isinstance(data,list):data={'observations':data}
                response=client.post(base+'/integration/observations',json=data)
            else:response=client.get(base+'/integration/'+args.command)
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
        print(json.dumps(body,ensure_ascii=False,indent=2));return 0
    except httpx.HTTPStatusError as exc:
        print('Integration request rejected with HTTP '+str(exc.response.status_code)+'. Check token scope, expiration and workspace membership.',file=sys.stderr);return 2
    except (httpx.HTTPError,OSError,ValueError):
        print('Integration request or local file operation failed. No token was printed.',file=sys.stderr);return 2


if __name__=='__main__':raise SystemExit(main())
