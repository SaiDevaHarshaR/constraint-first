"""Restore a verified backup to a new directory; never overwrite current data."""
import argparse
from pathlib import Path
from storage_backup import restore_backup


def main():
    parser = argparse.ArgumentParser(description='Verify a V15 backup and restore into a NEW storage path.')
    parser.add_argument('backup', type=Path)
    parser.add_argument('destination', type=Path)
    args = parser.parse_args()
    try:
        result = restore_backup(args.backup, args.destination)
    except Exception as error:
        parser.exit(1, 'Restore failed: ' + str(error) + '\n')
    for name in result['restored']:
        print('Restored', name)
    print('Stop the application before setting CONSTRAINT_STORAGE_DIR to:', result['destination'])
    print('Use the original provider-key encryption secret. Current data has not been overwritten.')


if __name__ == '__main__':
    main()
