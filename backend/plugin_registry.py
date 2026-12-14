"""Versioned third-party *data* plugin protocol. External plugins execute elsewhere.
Only operator-pinned Ed25519 public keys can verify typed bundles. Signature is
identity/integrity, never evidence validity or execution permission.
"""
import base64
import hashlib
import json
import os
import re
from datetime import datetime,timezone
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from errors import ServiceError

TYPES={'volume_tariff','quality_evidence','latency_samples'}

def bad(msg):return ServiceError('plugin_invalid',msg,http_status=422)
def canonical(value):
    # This protocol signs Python canonical UTF-8 JSON, not generic JCS. SDK uses same encoder.
    return json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode('utf-8')
def configured_keys():
    raw=os.getenv('CONSTRAINT_PLUGIN_PUBLIC_KEYS_JSON','{}')
    try:
        keys=json.loads(raw)
        if not isinstance(keys,dict) or len(keys)>100:raise ValueError()
        return keys
    except (ValueError,TypeError):raise bad('Invalid operator plugin registry.')
def verify(envelope):
    try:
        if not isinstance(envelope,dict) or set(envelope)!={'manifest','signature'}:raise ValueError()
        m=envelope['manifest'];payload=canonical(m)
        if len(payload)>200000 or not isinstance(m,dict) or set(m)!={'schema','plugin_id','version','issued_at','model_id','kind','payload'}:raise ValueError()
        if m['schema']!='constraint-data-plugin/v1' or not re.fullmatch(r'[a-z0-9][a-z0-9_.-]{2,79}',m['plugin_id']) or not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+',m['version']) or m['kind'] not in TYPES:raise ValueError()
        stamp=datetime.fromisoformat(m['issued_at'].replace('Z','+00:00'));now=datetime.now(timezone.utc)
        if stamp.tzinfo is None or (now-stamp).total_seconds() < -60 or (now-stamp).total_seconds()>90*86400:raise ValueError()
        if not isinstance(m['model_id'],str) or not 1<=len(m['model_id'])<=200 or not isinstance(m['payload'],dict):raise ValueError()
        registry=configured_keys();key_info=registry.get(m['plugin_id'])
        if not isinstance(key_info,dict) or m['kind'] not in key_info.get('kinds',[]) or m['version'] not in key_info.get('versions',[]):raise bad('Plugin ID, version or operation is not approved by this host.')
        key_bytes=base64.b64decode(key_info['public_key'],validate=True)
        key=Ed25519PublicKey.from_public_bytes(key_bytes);key.verify(base64.b64decode(envelope['signature'],validate=True),payload)
        # Tight allowlist on top-level data patches. No code, network instructions or arbitrary model field assignment.
        expected={'volume_tariff':{'volume_tariff'},'quality_evidence':{'dimension','score','evidence'},'latency_samples':{'profile'}}[m['kind']]
        if set(m['payload'])!=expected:raise ValueError()
        return {'verified':True,'manifest':m,'manifest_sha256':hashlib.sha256(payload).hexdigest(),'public_key_sha256':hashlib.sha256(key_bytes).hexdigest(),'note':'Signature and pinned operation verified. Metric applicability and sources still need review. No plugin code executed.'}
    except ServiceError:raise
    except (ValueError,TypeError,KeyError,AttributeError,InvalidSignature,OverflowError):raise bad('Invalid, expired or untrusted signed data plugin.') from None
