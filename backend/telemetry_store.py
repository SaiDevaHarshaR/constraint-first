"""Transactional scoped telemetry ingestion and receipts. No prompt/answer archive."""
import json
import logging
import uuid
from datetime import datetime,timezone
from pydantic import model_validator

import operations_store as ops
import review_store as store
import monitor_store
from errors import ServiceError
from provenance import canonical, content_hash, now

FIELDS = ('model_id', 'source', 'observed_at', 'quality', 'quality_scale', 'latency_seconds', 'cost_usd', 'external_id')


def normalized(item,allow_failed_attempt=False):
    from research_api import Observation
    raw = item.model_dump() if hasattr(item, 'model_dump') else dict(item)
    # Validate the whole batch before opening the write transaction. Floating
    # metrics and UTC timestamps normalize equivalent JSON encodings consistently.
    schema=Observation
    if allow_failed_attempt and all(raw.get(k) is None for k in ('quality','latency_seconds','cost_usd')):
        class FailedAttemptObservation(Observation):
            @model_validator(mode='after')
            def meaningful(self):
                # Only the server's OTLP parser reaches this branch for a failed
                # span. Retain unknown cost coverage without inventing a valid
                # response duration, quality score or zero-dollar charge.
                if not self.observed_at:raise ValueError('A failed attempt needs its actual observation timestamp.')
                stamp=datetime.fromisoformat(self.observed_at.replace('Z','+00:00'))
                if stamp.tzinfo is None or (stamp-datetime.now(timezone.utc)).total_seconds()>300:
                    raise ValueError('Invalid attempt observation time.')
                self.observed_at=stamp.astimezone(timezone.utc).isoformat()
                return self
        schema=FailedAttemptObservation
    validated = schema.model_validate(raw).model_dump()
    return {k: validated.get(k) for k in FIELDS}, validated.get('team_id')


def event_payload(row):
    return {k: row.get(k) for k in FIELDS}


def old_matches(old, row):
    # V13/V14 events predate the payload ledger. Missing supplied time must not
    # compare a new server ingestion time against the old server ingestion time.
    keys = [k for k in FIELDS if k != 'observed_at' or row.get('observed_at') is not None]
    return all(old[k] == row.get(k) for k in keys)


def ingest(token, items, format_name='observations', summary=None):
    if not isinstance(items, list) or len(items) > 100:
        raise ServiceError('telemetry_batch_limit', 'Submit at most 100 observations per batch.', http_status=422)
    prefix = 'integration:' + token['id'] + ':'
    rows = []
    for item in items:
        row, supplied_team = normalized(item,format_name=='otlp_json_traces')
        if supplied_team not in (None, token['team_id']):
            raise ServiceError('scope_mismatch', 'Observation scope is fixed by the integration token.', http_status=403)
        row['source'] = prefix + row['source']
        if row['external_id']:
            row['external_id'] = prefix + row['external_id']
        rows.append(row)
    team = token['team_id']
    receipt_id = uuid.uuid4().hex
    # Input order does not change the batch digest; repeated event occurrences
    # remain represented. No unrelated OTLP attributes enter this digest.
    batch_sha = content_hash(sorted(content_hash(event_payload(row)) for row in rows))
    stamp = now()
    with ops.connect() as db:
        db.execute('BEGIN IMMEDIATE')
        if team:
            store.team_role(db, team, {'owner', 'editor'})
        current = db.execute('SELECT * FROM integration_tokens WHERE id=?', (token['id'],)).fetchone()
        if not current or current['revoked_at'] or current['expires_at'] <= stamp or current['owner'] != store.actor():
            raise ServiceError('integration_token_invalid', 'Token was revoked, expired or changed before ingestion.', http_status=401)
        if current['team_id'] != team or 'observations:write' not in json.loads(current['scopes']):
            raise ServiceError('integration_scope_required', 'Token does not grant this observation workspace.', http_status=403)
        if db.execute('SELECT COUNT(*) FROM integration_receipts WHERE owner=?', (store.actor(),)).fetchone()[0] >= 20000:
            raise ServiceError('receipt_limit', 'The account has reached its 20,000 ingestion-receipt archive limit.', http_status=409)
        count = db.execute('SELECT COUNT(*) FROM observations WHERE owner=?', (store.actor(),)).fetchone()[0]
        results = []
        for row in rows:
            digest = content_hash(event_payload(row))
            key = content_hash({'token_id': token['id'], 'external_id': row['external_id']}) if row['external_id'] else None
            ledger = db.execute('SELECT * FROM integration_events WHERE event_key=?', (key,)).fetchone() if key else None
            if ledger:
                if ledger['payload_sha256'] != digest:
                    raise ServiceError('telemetry_event_conflict', 'An external event ID was reused with different metric content. No rows from this batch were committed.', http_status=409)
                results.append({'id': ledger['observation_id'], 'duplicate': True})
                continue
            old = db.execute('SELECT * FROM observations WHERE owner=? AND team_id IS ? AND external_id=?',
                             (store.actor(), team, row['external_id'])).fetchone() if key else None
            if old:
                if not old_matches(old, row):
                    raise ServiceError('telemetry_event_conflict', 'A previous external event ID contains different values. No rows from this batch were committed.', http_status=409)
                identifier = old['id']
            else:
                if count >= 20000:
                    raise ServiceError('observation_limit', 'Observation archive limit of 20,000 reached. This batch was rolled back.', http_status=409)
                identifier = uuid.uuid4().hex
                db.execute('INSERT INTO observations VALUES(?,?,?,?,?,?,?,?,?,?,?)',
                    (identifier, store.actor(), team, row['model_id'], row['source'], row['observed_at'] or stamp,
                     row['quality'], row['quality_scale'], row['latency_seconds'], row['cost_usd'], row['external_id']))
                count += 1
            if key:
                db.execute('INSERT INTO integration_events VALUES(?,?,?,?,?,?,?)',
                           (key, store.actor(), team, token['id'], digest, identifier, stamp))
            results.append({'id': identifier, 'duplicate': bool(old)})
        created = sum(not item['duplicate'] for item in results)
        body = {'format': format_name, 'accepted': len(results), 'created': created,
                'duplicates': len(results) - created, 'observation_ids': [r['id'] for r in results],
                'source_prefix': prefix, 'atomic': True, 'summary': summary or {},
                'provenance': 'Caller-submitted telemetry. Receipt confirms storage, not provider or measurement authenticity.'}
        db.execute('INSERT INTO integration_receipts VALUES(?,?,?,?,?,?,?)',
                   (receipt_id, store.actor(), team, token['id'], stamp, batch_sha, canonical(body)))
        store.audit_event(db, 'integration.batch_committed', {'receipt_id': receipt_id, 'token_id': token['id'],
                          'batch_sha256': batch_sha, 'created': created, 'duplicates': len(results) - created}, team)
    response = {'accepted': len(results), 'created': created, 'duplicates': len(results) - created,
                'results': results, 'receipt_id': receipt_id, 'batch_sha256': batch_sha, 'atomic': True,
                'source_prefix': prefix, 'new_alert_ids': [],
                'note': 'Committed atomically. Stable external IDs are idempotent for this token; changed values conflict. Unknown/unreported costs are not zero.'}
    try:
        response['new_alert_ids'] = monitor_store.evaluate_rules(team)
    except Exception as exc:
        # Never turn an already committed telemetry batch into an ambiguous error.
        logging.getLogger(__name__).warning('Post-ingestion rule evaluation failed: %s', type(exc).__name__)
        response['monitoring_warning'] = 'Telemetry is saved. Rule evaluation is pending; use Evaluate now or the enabled worker after correcting the failure.'
    return response


def receipts(team_id=None):
    with ops.connect() as db:
        if team_id:
            store.team_role(db, team_id)
        where = 'team_id=?' if team_id else 'team_id IS NULL AND owner=?'
        result = []
        for row in db.execute('SELECT * FROM integration_receipts WHERE ' + where +
                              ' ORDER BY created_at DESC,rowid DESC LIMIT 100', (team_id or store.actor(),)):
            item = dict(row)
            item['receipt'] = json.loads(item.pop('body'))
            result.append(item)
        return {'receipts': result, 'limit': 100,
                'note': 'Successful atomic batch receipts. No prompts, answers, credentials or arbitrary trace attributes are stored here.'}
