"""Authenticated, observed setup state; never a self-issued production certificate."""
import os
from pathlib import Path
import accounts
import monitor_store
import operations_store as ops
import review_store as store
import registry
import scheduler
import alert_delivery
from provenance import now
from release_security import storage_dir,quota_status
from errors import ServiceError


def report(team_id=None):
    with ops.connect() as db:
        if team_id:role=store.team_role(db,team_id)
        else:role=None
        where='team_id=?' if team_id else 'team_id IS NULL AND owner=?';param=team_id or store.actor()
        counts={table:db.execute('SELECT COUNT(*) FROM '+table+' WHERE '+where,(param,)).fetchone()[0]
                for table in ('decisions','runs','observations','monitor_rules','monitor_schedules','integration_tokens','integration_receipts','monitor_baselines')}
        integrity=store.audit_integrity(db,team_id)
        services=[dict(r) for r in db.execute('SELECT * FROM services WHERE team_id=?',(team_id,))] if team_id else []
    monitor=monitor_store.status(team_id)
    policies=ops.active_policies(team_id) if team_id else []
    fresh=registry.freshness()
    try:quota=quota_status()
    except ServiceError as error:quota={'error':error.public(),'remaining_calls':0}
    checks=[
        {'code':'identity','status':'configured' if accounts.enabled() and store.actor()!='local' else 'needs_configuration',
         'message':'Signed-in account roles are enforced.' if accounts.enabled() and store.actor()!='local' else 'Use multi-account mode and invited identities for independent organizational approvals.'},
        {'code':'storage','status':'needs_verification','message':'Private SQLite storage is accessible. Persistence across restart, backups and restore still require an operator test.',
         'configured':bool(os.getenv('CONSTRAINT_STORAGE_DIR')),'write_access_observed':True,'durability_verified':False},
        {'code':'audit','status':'verified' if integrity['valid'] else 'blocked','message':'Scoped stored audit linkage verified.' if integrity['valid'] else 'Audit content/linkage failed verification.'},
        {'code':'catalog','status':'observed' if fresh.get('status')=='fresh' else 'needs_refresh','message':'Catalog observation freshness is separate from live provider availability.','details':fresh},
        {'code':'monitoring','status':'configured' if scheduler.runtime_enabled() and monitor['summary']['enabled_schedules'] else 'needs_configuration',
         'message':'Background checks need the worker enabled, a saved enabled schedule and an awake host.','worker_enabled':scheduler.runtime_enabled(),'enabled_schedules':monitor['summary']['enabled_schedules']},
        {'code':'service_publication','status':'configured' if policies and all(p['gates']['valid'] for p in policies) else 'needs_configuration',
         'message':'Published policies are valid only while current evidence, quorums, ownership and pins pass. A consumer must enforce them.',
         'active_policies':len(policies),'invalid_policies':sum(not p['gates']['valid'] for p in policies)},
        {'code':'deployment_acceptance','status':'needs_verification','message':'Browser, HTTPS/cookie, restart/restore and actual provider checks are not established by configuration or an offline test suite.'}
    ]
    return {'version':'15.0','scope':{'team_id':team_id,'role':role,'authenticated':store.actor()!='local'},
            'checked_at':now(),'counts':{**counts,'services':len(services)},'checks':checks,
            'audit':integrity,'quota':quota,'monitoring':monitor,'active_policies':[{'id':p['id'],'service_id':p['service_id'],'gates':p['gates']} for p in policies],
            'alert_delivery':alert_delivery.status(store.actor(),team_id),'production_certified':False,'note':'Observed setup and enforceable gates. This endpoint cannot certify a host, benchmark representativeness, independent data accuracy or production availability.'}
