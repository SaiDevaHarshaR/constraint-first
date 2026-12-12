"""Explicit, bounded benchmark monitoring for an operator-controlled scheduler.

Defaults to a plan only. Add --run to make inference calls. Invoke once from
cron/Task Scheduler for ongoing monitoring; no schedule is silently installed.
"""
import argparse
import asyncio
import json
import os
from pathlib import Path
from dotenv import load_dotenv
load_dotenv(Path(__file__).with_name('.env'))
import accounts
import datasets
import review_store
from jobs import JobManager, prepare
from provenance import now
from errors import ServiceError


async def execute(args):
    ident='local'
    if args.username:
        with accounts.db() as db:
            row=db.execute('SELECT id FROM users WHERE username=?',(accounts.username(args.username),)).fetchone()
        if row is None:raise ValueError('Unknown registered username')
        ident=row['id']
    elif accounts.enabled():
        raise ValueError('In account mode, choose the dataset owner with --username. This CLI is for the trusted server operator.')
    token=accounts.owner.set(ident)
    try:
        payload={'dataset_id':args.dataset_id,'model_ids':args.model,'max_tokens':args.max_tokens,'stream':True}
        if args.judge:payload['judge_model_ids']=args.judge
        if args.team_id:payload['team_id']=args.team_id
        # prepare checks ownership, the 24-call run limit and free-only IDs.
        request,dataset,total=prepare('benchmark',payload,require_key=False)
        plan={'dataset_id':dataset['id'],'dataset_version':dataset['version'],'dataset_sha256':dataset['content_sha256'],
              'model_ids':args.model,'maximum_calls':total,'executes':args.run,
              'note':'Each scheduled invocation counts against daily limits. No provider retries or paid fallbacks.'}
        if not args.run:return {'plan':plan}
        manager=JobManager()
        try:result=await manager.run_sync('benchmark',payload)
        finally:await manager.shutdown()
        for summary in result['summary']:
            values={'model_id':summary['model'],'source':'scheduled-benchmark:'+dataset['lineage_id'],
                    'observed_at':now(),'external_id':str(result.get('run_id') or now())+':'+summary['model'],'team_id':args.team_id}
            if summary['eligible_for_ranking']:
                values.update(quality=summary['mean_quality'],quality_scale='dataset:'+dataset['content_sha256'])
            if summary.get('mean_latency') is not None:values['latency_seconds']=summary['mean_latency']
            if summary.get('generation_cost') is not None and summary['total']:
                values['cost_usd']=summary['generation_cost']/summary['total']
            if any(k in values for k in ('quality','latency_seconds','cost_usd')):review_store.observe(values)
        report=review_store.monitor_report(args.team_id)
        return {'plan':plan,'run_id':result.get('run_id'),'run_status':result['run_status'],'summary':result['summary'],'alerts':report['alerts']}
    finally:accounts.owner.reset(token)


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--dataset-id',required=True)
    p.add_argument('--model',action='append',required=True,help='Repeat for up to six fixed free IDs.')
    p.add_argument('--judge',action='append',help='Repeat for up to three fixed free judge IDs.')
    p.add_argument('--username',help='Registered owner; trusted operator only, no account impersonation HTTP endpoint.')
    p.add_argument('--team-id')
    p.add_argument('--max-tokens',type=int,default=600)
    p.add_argument('--run',action='store_true',help='Actually execute the planned inference requests.')
    args=p.parse_args()
    try:result=asyncio.run(execute(args))
    except (ServiceError,ValueError) as exc:
        print(json.dumps({'error':exc.public() if isinstance(exc,ServiceError) else str(exc)}))
        return 1
    print(json.dumps(result,indent=2,allow_nan=False));return 0


if __name__=='__main__':raise SystemExit(main())
