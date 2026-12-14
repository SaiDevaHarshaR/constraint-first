"""Authenticated encrypted backup; bounded size; no in-place restores.
Pause all writes before snapshotting. Keep encryption keys independently.
"""
import argparse
import io
import os
import tempfile
import zipfile
from pathlib import Path
from cryptography.fernet import Fernet, InvalidToken
from storage_backup import create_backup, restore_backup, verify_backup, DATABASES, MANIFEST, BackupError

LIMIT=128*1024*1024

def cipher(key):
    try:return Fernet(key.encode('ascii'))
    except (AttributeError,ValueError,UnicodeError):raise BackupError('A valid independent BACKUP_ENCRYPTION_KEY is required.') from None

def encrypt(source,destination,key):
    f=cipher(key);target=Path(destination).expanduser();src=Path(source).resolve()
    if target.resolve().is_relative_to(src) or target.exists() or target.is_symlink():raise BackupError('Choose a new encrypted file outside source storage.')
    with tempfile.TemporaryDirectory(prefix='constraint-backup-') as tmp:
        root=Path(tmp)/'snapshot';manifest=create_backup(src,root);buffer=io.BytesIO()
        if sum(x['bytes'] for x in manifest['databases'])>LIMIT:raise BackupError('Backup exceeds the bounded encryption size.')
        with zipfile.ZipFile(buffer,'w',compression=zipfile.ZIP_STORED) as z:
            for name in [MANIFEST]+[x['name'] for x in manifest['databases']]:z.write(root/name,name)
        if buffer.tell()>LIMIT:raise BackupError('Backup exceeds the bounded encryption size.')
        data=f.encrypt(buffer.getvalue());target.parent.mkdir(parents=True,exist_ok=True)
        fd=os.open(target,os.O_WRONLY|os.O_CREAT|os.O_EXCL,0o600)
        try:
            with os.fdopen(fd,'wb') as out:out.write(data);out.flush();os.fsync(out.fileno())
        except BaseException:target.unlink(missing_ok=True);raise
    return {'encrypted':True,'databases':len(manifest['databases']),'source_created_at':manifest['created_at']}

def decrypt(source,destination,key):
    f=cipher(key);source=Path(source)
    if source.is_symlink() or source.stat().st_size>2*LIMIT:raise BackupError('Unexpected encrypted backup size or link.')
    try:raw=f.decrypt(source.read_bytes())
    except InvalidToken:raise BackupError('Backup authentication failed.') from None
    if len(raw)>LIMIT:raise BackupError('Oversized archive.')
    with tempfile.TemporaryDirectory(prefix='constraint-restore-') as tmp:
        root=Path(tmp)/'snapshot';root.mkdir(mode=0o700)
        try:
            with zipfile.ZipFile(io.BytesIO(raw)) as z:
                members=z.infolist();names=[x.filename for x in members]
                if len(names)!=len(set(names)) or not 2<=len(names)<=len(DATABASES)+1 or MANIFEST not in names or any(n not in (*DATABASES,MANIFEST) for n in names) or sum(m.file_size for m in members)>LIMIT:raise BackupError('Unexpected archive members.')
                for m in members:
                    if m.compress_type!=zipfile.ZIP_STORED:raise BackupError('Unsupported compressed member.')
                    (root/m.filename).write_bytes(z.read(m));(root/m.filename).chmod(0o600)
        except zipfile.BadZipFile:raise BackupError('Invalid backup archive.') from None
        verify_backup(root);return restore_backup(root,destination)

def main():
    p=argparse.ArgumentParser(description='Offline authenticated backup/restore; stop writes before backup. Never overwrite existing storage.')
    p.add_argument('action',choices=['backup','restore']);p.add_argument('source');p.add_argument('destination');a=p.parse_args()
    try:print((encrypt if a.action=='backup' else decrypt)(a.source,a.destination,os.getenv('BACKUP_ENCRYPTION_KEY','')))
    except (BackupError,OSError) as e:p.exit(1,str(e)+'\n')
if __name__=='__main__':main()
