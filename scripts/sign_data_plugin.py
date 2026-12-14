"""External data-plugin SDK example. Operator provisions public keys separately.
Signs a manifest using an existing local Ed25519 PEM key. Never upload private keys.
"""
import argparse,base64,json,sys
from pathlib import Path
from cryptography.hazmat.primitives.serialization import load_pem_private_key
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
p=argparse.ArgumentParser();p.add_argument('manifest');p.add_argument('private_key');a=p.parse_args()
m=json.loads(Path(a.manifest).read_text(encoding='utf-8'));raw=json.dumps(m,sort_keys=True,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
key=load_pem_private_key(Path(a.private_key).read_bytes(),password=None)
if not isinstance(key,Ed25519PrivateKey):p.error('An existing Ed25519 key is required.')
json.dump({'manifest':m,'signature':base64.b64encode(key.sign(raw)).decode()},sys.stdout,ensure_ascii=False,indent=2);print()
