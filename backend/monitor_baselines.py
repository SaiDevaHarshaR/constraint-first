"""Immutable reference windows from authorized stored observations, never inferred scores."""
import json
import uuid
from statistics import mean

import operations_store as ops
import review_store as store
from errors import ServiceError
from provenance import canonical, content_hash, now

METRICS = ('quality', 'latency_seconds', 'cost_usd')


def decode(row):
    item = dict(row)
    item['evidence'] = json.loads(item.pop('body'))
    item['integrity_valid'] = content_hash(item['evidence']) == item['content_sha256']
    return item


def list_baselines(team_id=None):
    with ops.connect() as db:
        if team_id:
            store.team_role(db, team_id)
        where = 'team_id=?' if team_id else 'team_id IS NULL AND owner=?'
        return [decode(r) for r in db.execute(
            'SELECT * FROM monitor_baselines WHERE ' + where + ' ORDER BY created_at DESC LIMIT 100',
            (team_id or store.actor(),))]


def get_baseline(db, identifier, team_id=None):
    row = store.authorize(db, db.execute('SELECT * FROM monitor_baselines WHERE id=?', (identifier,)).fetchone())
    if row['team_id'] != team_id:
        raise ServiceError('baseline_scope_mismatch', 'Choose a baseline from this exact workspace.', http_status=409)
    item = decode(row)
    if not item['integrity_valid']:
        raise ServiceError('baseline_integrity', 'The saved reference window failed its content check.', http_status=409)
    return item


def capture(data):
    team = data.get('team_id')
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        if team:
            store.team_role(db, team, {'owner', 'editor'})
        where = 'team_id=?' if team else 'team_id IS NULL AND owner=?'
        args = [team or store.actor()]
        if db.execute('SELECT COUNT(*) FROM monitor_baselines WHERE ' + where, args).fetchone()[0] >= 100:
            raise ServiceError('baseline_limit', 'A workspace supports 100 immutable reference windows.', http_status=409)
        metric = data['metric']
        if metric not in METRICS:
            raise ServiceError('invalid_baseline_metric', 'Choose quality, response time or per-event USD cost.', http_status=422)
        where += ' AND model_id=? AND source=? AND ' + metric + ' IS NOT NULL'
        args += [data['model_id'], data['source']]
        if metric == 'quality':
            where += ' AND quality_scale=?'
            args.append(data['quality_scale'])
        rows = [dict(r) for r in db.execute('SELECT * FROM observations WHERE ' + where +
                    ' ORDER BY observed_at DESC,rowid DESC LIMIT ?', [*args, data['sample_size']])]
        if len(rows) < data['sample_size']:
            raise ServiceError('baseline_samples_missing',
                f"This exact series has {len(rows)} usable samples; {data['sample_size']} were requested.", http_status=409)
        rows.reverse()
        # Reference content is frozen with the samples themselves, not only row IDs.
        evidence = {'model_id': data['model_id'], 'source': data['source'], 'metric': metric,
                    'quality_scale': data.get('quality_scale') if metric == 'quality' else None,
                    'n': len(rows), 'mean': mean(r[metric] for r in rows),
                    'first_observed_at': rows[0]['observed_at'], 'last_observed_at': rows[-1]['observed_at'],
                    'observations': [{'id': r['id'], 'observed_at': r['observed_at'], 'value': r[metric]} for r in rows],
                    'method': 'Arithmetic mean of the most recent supplied observations in this exact series.',
                    'note': 'Captured reference, not independently verified or automatically representative. Compare only equivalent workload/source/scale.'}
        ident = uuid.uuid4().hex
        db.execute('INSERT INTO monitor_baselines VALUES(?,?,?,?,?,?,?)',
                   (ident, store.actor(), team, data['name'], now(), content_hash(evidence), canonical(evidence)))
        store.audit_event(db, 'monitor.baseline_captured', {'baseline_id': ident, 'content_sha256': content_hash(evidence),
                          'model_id': data['model_id'], 'metric': metric, 'samples': len(rows)}, team)
        return decode(db.execute('SELECT * FROM monitor_baselines WHERE id=?', (ident,)).fetchone())


def series(team_id=None):
    """All authorized series summaries; no global 5,000-row slice hides quiet models."""
    with ops.connect() as db:
        if team_id:
            store.team_role(db, team_id)
        where = 'team_id=?' if team_id else 'team_id IS NULL AND owner=?'
        rows = db.execute('SELECT model_id,source,quality_scale,' + ','.join(
            f'COUNT({m}) {m}_n,AVG({m}) {m}_mean,MAX(CASE WHEN {m} IS NOT NULL THEN observed_at END) {m}_last'
            for m in METRICS) + ' FROM observations WHERE ' + where +
            ' GROUP BY model_id,source,quality_scale ORDER BY model_id,source,quality_scale LIMIT 1001',
            (team_id or store.actor(),)).fetchall()
        return {'series': [{'model_id': r['model_id'], 'source': r['source'], 'quality_scale': r['quality_scale'],
                    'metrics': {m: {'n': r[m+'_n'], 'mean': r[m+'_mean'], 'last_observed_at': r[m+'_last']}
                                for m in METRICS if r[m+'_n']}} for r in rows[:1000]],
                'truncated': len(rows) > 1000, 'limit': 1000,
                'note': 'Source and quality scale are exact series identifiers. This catalog does not merge different workloads.'}
