"""Exercise the shipped runtime, launcher and local API with an isolated profile."""
import json
import os
from pathlib import Path
import platform
import shutil
import socket
import subprocess
import sys
import tempfile
import time
import urllib.request

from pack import ROOT


def check(archive):
    windows = sys.platform == 'win32'
    mac = sys.platform == 'darwin'
    runtime = 'runtime/node.exe' if windows else 'runtime/node'
    with tempfile.TemporaryDirectory() as tmp:
        home = Path(tmp) / 'empty profile'
        home.mkdir()
        dest = Path(tmp) / 'test folder'
        shutil.unpack_archive(archive, dest)
        app = dest / 'Whiteboard'
        launcher = app / ('Open Whiteboard.cmd' if windows else
                          'Open Whiteboard.command' if mac else 'whiteboard')
        if mac:  # Python zip extraction ignores Unix permissions. Check the stored mode first.
            import zipfile
            with zipfile.ZipFile(archive) as z:
                for path in [launcher.name, runtime]:
                    mode = z.getinfo('Whiteboard/' + path).external_attr >> 16
                    assert mode & 0o111
                    (app / path).chmod(mode & 0o777)
        env = dict(os.environ, HOME=str(home), USERPROFILE=str(home),
                   APPDATA=str(home / 'roaming'), LOCALAPPDATA=str(home / 'local'),
                   CODEX_HOME=str(home / '.codex'), XDG_CONFIG_HOME=str(home / 'config'))
        with socket.socket() as sock:
            sock.bind(('127.0.0.1', 0))
            port = sock.getsockname()[1]
        env['WHITEBOARD_PORT'] = str(port)
        node = str(app / runtime)
        print(platform.system(), platform.machine(), archive)
        subprocess.run([node, '--test'], cwd=ROOT, env=env, check=True)
        result = subprocess.check_output([str(launcher), '--check'], cwd=app, env=env, timeout=30)
        assert json.loads(result)['cards'] == []
        assert not (app / 'data').exists()
        server = subprocess.Popen([node, 'board.mjs'], cwd=app, env=env)

        def api(path, body=None):
            url = f'http://127.0.0.1:{port}/api/{path}'
            data = json.dumps(body).encode() if body else None
            req = urllib.request.Request(url, data, {'x-whiteboard': '1'})
            with urllib.request.urlopen(req, timeout=4) as response:
                return json.load(response)

        try:
            for attempt in range(50):
                try:
                    initial = api('board')
                    break
                except urllib.error.URLError:
                    if attempt == 49 or server.poll() is not None:
                        raise
                    time.sleep(0.1)
            assert initial['projects'] == []
            for name in ('', 'board.css', 'board.js', 'layout.mjs', 'setup.mjs'):
                with urllib.request.urlopen(f'http://127.0.0.1:{port}/{name}', timeout=4) as asset:
                    assert asset.read() == (app / 'web' / (name or 'index.html')).read_bytes()
            assert api('setup')['runtime'] == './' + runtime
            assert api('state', {'rev': 0, 'note': {'example': 'Hello'}})['rev'] == 1
            assert api('board')['state']['note']['example'] == 'Hello'
        finally:
            server.terminate()
            server.wait(timeout=10)
        print('Portable launcher and state round trip passed')


if __name__ == '__main__':
    check(next((ROOT / 'dist').glob('Whiteboard-' + sys.argv[1] + '.*')))
