#!/usr/bin/env python3
"""Run the map on an always-on computer and keep it up to date. Standard library only.

    python scripts/serve.py              everyone on the same network can open it, port 8080
    python scripts/serve.py --local      only this computer
    python scripts/serve.py --port 9000

Once a week it refreshes the data. A copy cloned from a remote pulls the new version with git.
Any other copy reads the official servers itself, and rejected data never replaces good data.
"""
import argparse, datetime, functools, http.server, pathlib, posixpath, socket, subprocess, sys, threading, time, urllib.parse

ROOT = pathlib.Path(__file__).resolve().parent.parent
STAMP = ROOT / '.last-refresh'
WEEK = 7 * 86400
PUBLIC = {'index.html', 'css', 'js', 'lib', 'data'}  # nothing else in the folder is served

class Site(http.server.SimpleHTTPRequestHandler):
    def send_head(self):
        path = posixpath.normpath(urllib.parse.unquote(urllib.parse.urlsplit(self.path).path)).lstrip('/').replace('\\', '/')
        if path not in ('', '.') and path.split('/')[0] not in PUBLIC or (ROOT / path).is_dir() and path not in ('', '.'):
            self.send_error(404); return None
        return super().send_head()
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')  # browsers ask again, so an update shows at once
        super().end_headers()
    def log_message(self, *a): pass

def say(*a): print(datetime.datetime.now().strftime('%Y-%m-%d %H:%M'), *a, flush=True)

def has_remote():
    try: return bool(subprocess.run(['git', 'remote'], cwd=ROOT, capture_output=True, text=True).stdout.strip())
    except OSError: return False

def refresh():
    jobs = [['git', 'pull', '--ff-only']] if has_remote() else [[sys.executable, str(ROOT / 'scripts' / f'update_{n}.py')] for n in ('zoning', 'reserves', 'parcels')]
    for job in jobs:
        name = pathlib.Path(job[-1]).stem if job[0] != 'git' else 'git pull'
        try: code = subprocess.run(job, cwd=ROOT, timeout=3600).returncode
        except (OSError, subprocess.TimeoutExpired) as e: code = type(e).__name__
        say(name, 'done' if code == 0 else f'failed ({code}), the previous data was kept')

def keep_fresh():
    if not STAMP.exists(): STAMP.touch()  # a new copy is already current
    while True:
        if time.time() - STAMP.stat().st_mtime > WEEK: refresh(); STAMP.touch()
        time.sleep(3600)

def address():
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
        try: s.connect(('192.0.2.1', 9)); return s.getsockname()[0]  # picks the network card, sends nothing
        except OSError: return socket.gethostname()

if __name__ == '__main__':
    p = argparse.ArgumentParser(); p.add_argument('--port', type=int, default=8080); p.add_argument('--local', action='store_true'); p.add_argument('--refresh', action='store_true', help='refresh the data now, then stop')
    a = p.parse_args()
    if a.refresh: refresh(); STAMP.touch(); sys.exit()
    server = http.server.ThreadingHTTPServer(('127.0.0.1' if a.local else '0.0.0.0', a.port), functools.partial(Site, directory=str(ROOT)))
    threading.Thread(target=keep_fresh, daemon=True).start()
    say(f'Map on this computer: http://localhost:{a.port}' + ('' if a.local else f'   on the same network: http://{address()}:{a.port}'))
    try: server.serve_forever()
    except KeyboardInterrupt: pass
