"""Versioned SQLite backups; restore only into a new private directory.

Pause writes for consistency across databases. A checksum verifies copied bytes,
not the durability of a hosting plan or the truth of saved observations.
"""
from contextlib import closing
from datetime import datetime, timezone
import hashlib
import json
import shutil
import sqlite3
from pathlib import Path

DATABASES = ('accounts.sqlite3', 'datasets.sqlite3', 'quota.sqlite3', 'prices.sqlite3',
             'catalog.sqlite3', 'research.sqlite3', 'provider_keys.sqlite3', 'public-evidence.sqlite3')
MANIFEST = 'BACKUP-MANIFEST.json'
SCHEMA = 'constraint-sqlite-backup/v1'


class BackupError(RuntimeError):
    pass


def digest(path):
    result = hashlib.sha256()
    with Path(path).open('rb') as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b''):
            result.update(chunk)
    return result.hexdigest()


def check_database(path):
    with closing(sqlite3.connect(Path(path).resolve().as_uri() + '?mode=ro', uri=True)) as db:
        if db.execute('PRAGMA integrity_check').fetchall() != [('ok',)]:
            raise BackupError('SQLite integrity check failed for ' + Path(path).name)


def new_destination(source, destination):
    original = Path(destination).expanduser()
    if original.is_symlink():
        raise BackupError('Choose a new directory, not a symbolic link.')
    target = original.resolve(); source = Path(source).resolve()
    project = Path(__file__).resolve().parent.parent
    if target == source or target.is_relative_to(source) or target.is_relative_to(project):
        raise BackupError('Choose a new destination outside the source storage and project.')
    if target.exists():
        raise BackupError('Destination already exists. No existing directory is overwritten.')
    target.parent.mkdir(parents=True, exist_ok=True)
    target.mkdir(mode=0o700)
    return target


def create_backup(source, destination):
    source = Path(source).resolve()
    if not source.is_dir():
        raise BackupError('Configured storage directory does not exist.')
    files = [name for name in DATABASES if (source / name).is_file()]
    if not files:
        raise BackupError('No application databases found. Check CONSTRAINT_STORAGE_DIR; no empty backup was created.')
    if any((source / name).is_symlink() for name in files):
        raise BackupError('Database symbolic links are not accepted for this backup.')
    target = new_destination(source, destination)
    try:
        records = []
        for name in files:
            with closing(sqlite3.connect((source / name).as_uri() + '?mode=ro', uri=True)) as incoming:
                with closing(sqlite3.connect(target / name)) as outgoing:
                    incoming.backup(outgoing)
            (target / name).chmod(0o600); check_database(target / name)
            records.append({'name': name, 'bytes': (target / name).stat().st_size, 'sha256': digest(target / name)})
        manifest = {
            'schema': SCHEMA, 'created_at': datetime.now(timezone.utc).isoformat(),
            'consistency': 'Each database is consistent independently. Pause all writes for a coordinated cross-database snapshot.',
            'encryption_secret_included': False,
            'restore_requirement': 'Retain the original PROVIDER_KEY_ENCRYPTION_KEY separately for encrypted provider keys.',
            'missing_databases': [name for name in DATABASES if name not in files], 'databases': records,
        }
        (target / MANIFEST).write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
        (target / MANIFEST).chmod(0o600)
        return manifest
    except BaseException:
        shutil.rmtree(target)  # only this invocation's new directory
        raise


def verify_backup(source):
    source = Path(source).resolve(); path = source / MANIFEST
    if not path.is_file() or path.is_symlink() or path.stat().st_size > 65536:
        raise BackupError('A valid versioned backup manifest is required.')
    try:
        manifest = json.loads(path.read_text(encoding='utf-8'))
    except (ValueError, UnicodeError) as error:
        raise BackupError('Backup manifest is not valid JSON.') from error
    if not isinstance(manifest, dict):
        raise BackupError('Backup manifest must be an object.')
    records = manifest.get('databases')
    if manifest.get('schema') != SCHEMA or not isinstance(records, list) or not 1 <= len(records) <= len(DATABASES):
        raise BackupError('Unsupported or empty backup manifest.')
    seen = set()
    for record in records:
        if not isinstance(record, dict) or record.get('name') not in DATABASES or record['name'] in seen:
            raise BackupError('Manifest contains an unknown or repeated database name.')
        name = record['name']; seen.add(name); file = source / name
        if file.is_symlink() or not file.is_file():
            raise BackupError('Missing or linked database: ' + name)
        if record.get('bytes') != file.stat().st_size or record.get('sha256') != digest(file):
            raise BackupError('Backup checksum mismatch: ' + name)
        check_database(file)
    if any((source / name).is_file() and name not in seen for name in DATABASES):
        raise BackupError('Backup contains an application database omitted from its manifest.')
    return manifest


def restore_backup(source, destination):
    source = Path(source).resolve(); manifest = verify_backup(source)
    target = new_destination(source, destination)
    try:
        for record in manifest['databases']:
            name = record['name']; shutil.copyfile(source / name, target / name)
            (target / name).chmod(0o600)
            if digest(target / name) != record['sha256']:
                raise BackupError('Restored database checksum mismatch: ' + name)
            check_database(target / name)
        return {'restored': [record['name'] for record in manifest['databases']],
                'destination': str(target), 'source_created_at': manifest.get('created_at'),
                'original_encryption_secret_required': True}
    except BaseException:
        shutil.rmtree(target)
        raise
