"""Checksummed SQLite-set backup to a new private directory outside the repo."""
import argparse
from pathlib import Path
from dotenv import load_dotenv
from storage_backup import create_backup


def main():
    load_dotenv(Path(__file__).with_name('.env'))
    parser = argparse.ArgumentParser(description='Pause writes, then create a checksummed SQLite backup. Keep the encryption secret separately.')
    parser.add_argument('destination', type=Path)
    parser.add_argument('--source', type=Path, help='Explicit existing private storage directory, useful before upgrading. Defaults to CONSTRAINT_STORAGE_DIR.')
    args = parser.parse_args()
    try:
        if args.source is None:
            from release_security import storage_dir
            source = storage_dir()
        else:
            source = args.source
        manifest = create_backup(source, args.destination)
    except Exception as error:
        parser.exit(1, 'Backup failed: ' + str(error) + '\n')
    for record in manifest['databases']:
        print('Backed up', record['name'], '— integrity and SHA-256 verified')
    print('Backup manifest saved. Preserve the original provider-key encryption secret separately.')


if __name__ == '__main__':
    main()
