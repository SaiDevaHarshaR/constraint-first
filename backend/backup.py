"""Online SQLite backups. Treat archives as sensitive and keep them outside the repo."""
import argparse,sqlite3
from pathlib import Path
from contextlib import closing
from dotenv import load_dotenv
load_dotenv(Path(__file__).with_name('.env'))
from release_security import storage_dir
p=argparse.ArgumentParser();p.add_argument('destination',type=Path);a=p.parse_args();source=storage_dir().resolve();dest=a.destination.resolve()
if dest==source or dest.exists():raise SystemExit('Choose a new, non-existing backup directory outside the project.')
if dest.is_relative_to(Path(__file__).resolve().parent.parent):raise SystemExit('Keep backups outside the project.')
dest.mkdir(parents=True,mode=0o700)
for filename in ('accounts.sqlite3','datasets.sqlite3','quota.sqlite3','prices.sqlite3','catalog.sqlite3','research.sqlite3','provider_keys.sqlite3'):
    path=source/filename
    if not path.is_file():continue
    with closing(sqlite3.connect(path)) as src, closing(sqlite3.connect(dest/filename)) as out:
        src.backup(out)
        if out.execute('PRAGMA integrity_check').fetchone()[0]!='ok':raise RuntimeError('Backup integrity check failed')
    print('Backed up',filename)
