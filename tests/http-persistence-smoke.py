"""Real localhost HTTP restart + backup/restore acceptance. No provider calls.

Uses only disposable private directories, test identities, and a loopback server.
Run from the project root: python tests/http-persistence-smoke.py [report.json]
"""
from pathlib import Path
from contextlib import ExitStack
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import httpx

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'backend'))
from storage_backup import create_backup, restore_backup


def checked(client, method, path, expected=200, **kwargs):
    response = client.request(method, path, **kwargs)
    assert response.status_code == expected, (method, path, response.status_code, response.text[:800])
    return response.json()


def run():
    with tempfile.TemporaryDirectory(prefix='constraint-v15-durability-') as directory, ExitStack() as stack:
        root = Path(directory); store = root / 'live-store'; store.mkdir()
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0)); port = sock.getsockname()[1]
        origin = f'http://127.0.0.1:{port}'
        env = {**os.environ, 'ACCOUNT_MODE': 'multi', 'CONSTRAINT_DEPLOYMENT': '0',
               'WORKSPACE_ORIGIN': origin, 'WORKSPACE_PASSWORD': '', 'CONSTRAINT_STORAGE_DIR': str(store),
               'PROVIDER_KEY_ENCRYPTION_KEY': '', 'OPENROUTER_API_KEY': '', 'OPENROUTER_METADATA_KEY': '',
               'BOOTSTRAP_INVITE': '', 'SCHEDULER_ENABLED': '0', 'GUEST_LIVE_ENABLED': '0',
               'PORT': str(port), 'PYTHONDONTWRITEBYTECODE': '1'}
        invite_result = subprocess.run([sys.executable, '-c', 'import accounts,json;print(json.dumps([accounts.new_invite() for _ in range(3)]))'],
                                       cwd=ROOT / 'backend', env=env, capture_output=True, text=True, check=True)
        invites = json.loads(invite_result.stdout)
        # This fixture is loopback-only; never send its test credentials through
        # an inherited outbound HTTP proxy.
        users = [stack.enter_context(httpx.Client(base_url=origin, timeout=5, trust_env=False)) for _ in range(3)]
        guest = stack.enter_context(httpx.Client(base_url=origin, timeout=5, trust_env=False))
        process = None

        def stop():
            nonlocal process
            if process is not None:
                process.terminate()
                try: process.wait(timeout=8)
                except subprocess.TimeoutExpired: process.kill(); process.wait(timeout=5)
                process = None

        def start():
            nonlocal process
            log = stack.enter_context((root / ('server-' + str(time.monotonic_ns()) + '.log')).open('w'))
            process = subprocess.Popen([sys.executable, 'run.py'], cwd=ROOT, env=env, stdout=log, stderr=subprocess.STDOUT)
            deadline = time.monotonic() + 12
            while time.monotonic() < deadline:
                if process.poll() is not None: raise AssertionError('Local test server exited during startup; see temporary test logs.')
                try:
                    response = guest.get('/health')
                    if response.status_code == 200: return response.json()
                except httpx.TransportError: pass
                time.sleep(.1)
            raise AssertionError('Local test server did not become ready.')

        try:
            health = start()
            assets = ['/', '/app.js', '/style.css', '/lab.css', '/assets/benchmark-library.js', '/data/aider-evidence.json']
            for asset in assets:
                response = guest.get(asset)
                assert response.status_code == 200, (asset, response.status_code)
                assert 'no-store' in response.headers.get('cache-control', ''), (asset, 'stale asset cache policy')
            public_evidence = checked(guest, 'GET', '/evidence/public')
            assert public_evidence['schema'] == 'constraint-public-evidence/v1'
            assert len(public_evidence['records']) == 69
            assert all(r['quality']['evidence']['endpoint_verified'] is False for r in public_evidence['records'])
            checked(guest, 'GET', '/operations/status', 401)
            ids = []
            for client, name, invite in zip(users, ['fixture_owner', 'fixture_reviewer1', 'fixture_reviewer2'], invites):
                credentials = {'username': name, 'password': 'disposable-fixture-password-123'}
                checked(client, 'POST', '/account/register', 201, json={**credentials, 'invite': invite})
                checked(client, 'POST', '/account/login', json=credentials)
                ids.append(checked(client, 'GET', '/account/me')['id'])
            owner, first, second = users
            team = checked(owner, 'POST', '/teams', 201, json={'name': 'Disposable restart fixture'})['id']
            for name in ['fixture_reviewer1', 'fixture_reviewer2']:
                checked(owner, 'POST', f'/teams/{team}/members', json={'username': name, 'role': 'reviewer'})
            dataset = checked(owner, 'POST', '/datasets', 201, json={'name': 'Restart exact set', 'cases': [{'prompt': '2+2?', 'reference': '4', 'grading': 'exact'}]})
            decision = checked(owner, 'POST', '/decisions', 201, json={'title': 'Restart fixture record', 'service': 'fixture-service', 'team_id': team, 'snapshot': {'test_only': True, 'models': [], 'constraints': {'budget': 40}}})
            path = '/decisions/' + decision['id']
            checked(owner, 'POST', path + '/approvals', 409, json={'status': 'approved', 'note': 'Author cannot approve.'})
            checked(first, 'POST', path + '/comments', 201, json={'text': 'Independent review fixture comment.'})
            for reviewer in [first, second]:
                checked(reviewer, 'POST', path + '/approvals', 201, json={'status': 'approved', 'note': 'Independent frozen-record review fixture.'})
            before = checked(owner, 'GET', path)
            audit_before = checked(owner, 'GET', '/audit', params={'team_id': team})
            assert before['integrity_valid'] and len(before['approvals']) == 2 and len(before['comments']) == 1
            checked(guest, 'GET', path, 401)

            stop(); start()
            after_restart = checked(owner, 'GET', path)
            assert after_restart == before, 'Decision/identity/history changed after process restart.'
            assert checked(owner, 'GET', '/datasets/' + dataset['id'])['content_sha256'] == dataset['content_sha256']
            assert checked(owner, 'GET', '/audit', params={'team_id': team}) == audit_before
            checked(first, 'GET', path)
            checked(guest, 'GET', path, 401)

            stop()
            backup = create_backup(store, root / 'backup')
            restored = restore_backup(root / 'backup', root / 'restored')
            env['CONSTRAINT_STORAGE_DIR'] = restored['destination']
            start()
            after_restore = checked(owner, 'GET', path)
            assert after_restore == before, 'Restored record does not reproduce original data.'
            assert checked(owner, 'GET', '/audit', params={'team_id': team}) == audit_before
            assert checked(second, 'GET', '/account/me')['id'] == ids[2]
            checked(owner, 'POST', f'/teams/{team}/members/remove', json={'user_id': ids[1]})
            assert first.get(path).status_code in (403, 404), 'Revoked reviewer retained access after restore.'
            checked(second, 'GET', path)
            return {'status': 'passed', 'api_version': health.get('version'), 'transport': 'real loopback HTTP, three synthetic authenticated identities',
                    'checks': ['guest page and static resources with no-store', 'guest public benchmark API with 69 attributed runs',
                               'independent reviewer comments and two approvals', 'author self-approval rejected', 'guest private access rejected',
                               'process restart preserves sessions, records, dataset hash and audit events',
                               'verified backup restores unchanged records, comments, approvals, roles, sessions and audit history',
                               'membership revocation remains enforced after restore'],
                    'database_count': len(backup['databases']), 'static_paths': assets,
                    'public_benchmark_runs': len(public_evidence['records']), 'external_calls': 0,
                    'scope_limit': 'Local filesystem restart/restore; does not establish persistence of Render temporary storage, provider availability or a hosted SLA.'}
        finally:
            stop()


if __name__ == '__main__':
    result = run()
    if len(sys.argv) > 1: Path(sys.argv[1]).write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps(result, indent=2))
