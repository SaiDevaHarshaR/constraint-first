"""Serve only the calculator's public files on localhost (Python standard library)."""
import argparse
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent
PUBLIC_FILES = {
    'index.html', 'interface-v8.css', 'lab-v8.css', 'app.js', 'playground.js',
    'workspace-v8.js', 'constraint-v8-design-preview.html', 'favicon.ico',
}
PUBLIC_FOLDERS = {'engine', 'data', 'assets', 'examples'}
PUBLIC_SUFFIXES = {'.js', '.json', '.css', '.svg', '.png', '.webp', '.jpg', '.jpeg', '.ico', '.woff', '.woff2'}


class FrontendHandler(SimpleHTTPRequestHandler):
    def allowed_path(self):
        path = unquote(urlsplit(self.path).path).replace('\\', '/')
        candidate = (ROOT / path.lstrip('/')).resolve()
        try:
            relative = candidate.relative_to(ROOT)
        except ValueError:
            return False
        if candidate == ROOT:
            return True
        if any(part.startswith('.') for part in relative.parts):
            return False
        if relative.as_posix() in PUBLIC_FILES:
            return candidate.is_file()
        return bool(relative.parts and relative.parts[0] in PUBLIC_FOLDERS
                    and candidate.is_file() and candidate.suffix.lower() in PUBLIC_SUFFIXES)

    def do_GET(self):
        if not self.allowed_path():
            self.send_error(404, 'Only frontend files are served here.')
            return
        super().do_GET()

    def do_HEAD(self):
        if not self.allowed_path():
            self.send_error(404, 'Only frontend files are served here.')
            return
        super().do_HEAD()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        self.send_header('X-Content-Type-Options', 'nosniff')
        super().end_headers()

    def list_directory(self, path):
        self.send_error(404, 'Directory listings are disabled.')
        return None


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=5500)
    args = parser.parse_args()
    missing = [name for name in ('engine/index.js', 'data/models.json') if not (ROOT / name).is_file()]
    if missing:
        parser.error('Merge this upgrade into your existing project first. Missing: ' + ', '.join(missing))
    handler = partial(FrontendHandler, directory=str(ROOT))
    try:
        server = ThreadingHTTPServer(('127.0.0.1', args.port), handler)
    except OSError as error:
        parser.error(f'Cannot start port {args.port}. Stop the old frontend server first. {error}')
    print(f'Constraint First V8: http://localhost:{args.port}')
    print('Keep the backend running on port 8000. Press Ctrl+C to stop this server.')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nFrontend stopped.')
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
