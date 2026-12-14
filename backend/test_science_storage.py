import unittest, os
from unittest.mock import patch
from release_security import assert_storage_configuration
class ScienceStorageTests(unittest.TestCase):
    def test_ephemeral_rejected_if_required(self):
        for path in ('','/tmp/constraint-data','/var/tmp/data','/dev/shm/data'):
            with patch.dict(os.environ,{'CONSTRAINT_REQUIRE_PERSISTENT_STORAGE':'1','CONSTRAINT_STORAGE_DIR':path}):
                with self.assertRaises(RuntimeError):assert_storage_configuration()
    def test_optional_or_explicit_path(self):
        with patch.dict(os.environ,{'CONSTRAINT_REQUIRE_PERSISTENT_STORAGE':'0','CONSTRAINT_STORAGE_DIR':'/tmp/data'}):assert_storage_configuration()
        with patch.dict(os.environ,{'CONSTRAINT_REQUIRE_PERSISTENT_STORAGE':'1','CONSTRAINT_STORAGE_DIR':'/var/data/constraint'}):assert_storage_configuration()
