"""One origin, one process. Set deployment mode for a protected hosted pilot."""
import os
from pathlib import Path
import sys
from dotenv import load_dotenv

ROOT=Path(__file__).resolve().parent
load_dotenv(ROOT/'backend'/'.env')
production=os.getenv('CONSTRAINT_DEPLOYMENT')=='1'
if production:
    if os.getenv('ACCOUNT_MODE')!='multi' and len(os.getenv('WORKSPACE_PASSWORD',''))<20:
        raise SystemExit('Hosted mode requires WORKSPACE_PASSWORD (at least 20 characters).')
    if os.getenv('ACCOUNT_MODE')=='multi' and not os.getenv('CONSTRAINT_STORAGE_DIR'):
        raise SystemExit('Set CONSTRAINT_STORAGE_DIR explicitly for hosted accounts.')
    username=os.getenv('WORKSPACE_USERNAME','owner')
    if not username or ':' in username:
        raise SystemExit('Invalid WORKSPACE_USERNAME.')
    if not (os.getenv('WORKSPACE_ORIGIN') or os.getenv('RENDER_EXTERNAL_URL')):
        raise SystemExit('Set WORKSPACE_ORIGIN to the exact HTTPS origin when hosting outside Render.')
    if not (os.getenv('WORKSPACE_ORIGIN') or os.getenv('RENDER_EXTERNAL_URL')).startswith('https://'):
        raise SystemExit('Hosted mode must use HTTPS behind a trusted reverse proxy.')
port=int(os.getenv('PORT','8000'))
sys.path.insert(0,str(ROOT/'backend'))
import uvicorn
if __name__=='__main__':
    mode = 'multi (guest access + optional sign-in)' if os.getenv('ACCOUNT_MODE') == 'multi' else ('private password (no guest access)' if production or os.getenv('WORKSPACE_PASSWORD') else 'local (no login)')
    print(f'Constraint First V11.3 | {mode}', flush=True)
    print('SQLite storage: ' + str(Path(os.getenv('CONSTRAINT_STORAGE_DIR', str(ROOT/'backend'))).resolve()), flush=True)
    uvicorn.run('main:app', host='0.0.0.0' if production else '127.0.0.1',port=port,workers=1,proxy_headers=production,forwarded_allow_ips=os.getenv('FORWARDED_ALLOW_IPS','127.0.0.1'))
