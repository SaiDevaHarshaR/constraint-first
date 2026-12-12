import json
import sqlite3
import tempfile
import unittest
from pathlib import Path
from storage_backup import BackupError, MANIFEST, create_backup, restore_backup, verify_backup


class StorageBackupTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory(); self.root = Path(self.tmp.name)
        self.source = self.root / 'private'; self.source.mkdir()

    def tearDown(self):
        self.tmp.cleanup()

    def seed(self, name='research.sqlite3'):
        with sqlite3.connect(self.source / name) as db:
            db.execute('CREATE TABLE decisions(id TEXT PRIMARY KEY, body TEXT NOT NULL)')
            db.execute('INSERT INTO decisions VALUES(?,?)', ('frozen-record', '{"quality":81}'))
            db.execute("CREATE TRIGGER immutable_decisions BEFORE UPDATE ON decisions BEGIN SELECT RAISE(ABORT,'immutable'); END")

    def test_restores_bytes_records_and_immutability_into_new_directory(self):
        self.seed(); self.seed('accounts.sqlite3')
        manifest = create_backup(self.source, self.root / 'backup')
        self.assertEqual(len(manifest['databases']), 2)
        self.assertFalse(manifest['encryption_secret_included'])
        result = restore_backup(self.root / 'backup', self.root / 'restored')
        self.assertEqual(set(result['restored']), {'research.sqlite3', 'accounts.sqlite3'})
        with sqlite3.connect(self.root / 'restored' / 'research.sqlite3') as db:
            self.assertEqual(db.execute('SELECT body FROM decisions').fetchone()[0], '{"quality":81}')
            with self.assertRaises(sqlite3.IntegrityError): db.execute('UPDATE decisions SET body=?', ('changed',))

    def test_empty_storage_is_not_reported_as_a_successful_backup(self):
        with self.assertRaisesRegex(BackupError, 'No application databases'):
            create_backup(self.source, self.root / 'empty-backup')
        self.assertFalse((self.root / 'empty-backup').exists())

    def test_rejects_tamper_before_creating_restore_target(self):
        self.seed(); create_backup(self.source, self.root / 'backup')
        with sqlite3.connect(self.root / 'backup' / 'research.sqlite3') as db:
            db.execute('INSERT INTO decisions VALUES(?,?)', ('another', '{}'))
        with self.assertRaisesRegex(BackupError, 'checksum'):
            restore_backup(self.root / 'backup', self.root / 'restored')
        self.assertFalse((self.root / 'restored').exists())

    def test_existing_destination_is_never_overwritten(self):
        self.seed(); create_backup(self.source, self.root / 'backup')
        target = self.root / 'existing'; target.mkdir(); (target / 'keep.txt').write_text('preserve')
        with self.assertRaisesRegex(BackupError, 'already exists'):
            restore_backup(self.root / 'backup', target)
        self.assertEqual((target / 'keep.txt').read_text(), 'preserve')

    def test_rejects_path_escape_and_duplicate_manifest_entries(self):
        self.seed(); create_backup(self.source, self.root / 'backup')
        path = self.root / 'backup' / MANIFEST; manifest = json.loads(path.read_text())
        manifest['databases'][0]['name'] = '../accounts.sqlite3'; path.write_text(json.dumps(manifest))
        with self.assertRaises(BackupError): verify_backup(self.root / 'backup')
        manifest['databases'][0]['name'] = 'research.sqlite3'; manifest['databases'] *= 2; path.write_text(json.dumps(manifest))
        with self.assertRaises(BackupError): verify_backup(self.root / 'backup')

    def test_failed_database_integrity_removes_only_its_new_backup(self):
        (self.source / 'research.sqlite3').write_bytes(b'not a database')
        with self.assertRaises(sqlite3.DatabaseError): create_backup(self.source, self.root / 'bad-backup')
        self.assertFalse((self.root / 'bad-backup').exists())
        self.assertEqual((self.source / 'research.sqlite3').read_bytes(), b'not a database')

    def test_source_directory_cannot_be_restore_destination(self):
        self.seed(); create_backup(self.source, self.root / 'backup')
        with self.assertRaises(BackupError): restore_backup(self.root / 'backup', self.root / 'backup' / 'nested')


if __name__ == '__main__': unittest.main()
