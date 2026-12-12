"""Build a portable archive from the tagged runtime and a fixed set of source files."""
import hashlib
import io
from pathlib import Path
import sys
import tarfile
import time
import urllib.request
import zipfile

ROOT = Path(__file__).resolve().parents[1]
VERSION = '24.24.0'
# nodejs.org/dist/v24.24.0/SHASUMS256.txt
TARGETS = {
    'windows-x64': ('win-x64.zip', '97cde0e6f2bfc44422cdb37ea507ca06f257b8bd70852ee532d44684e46561fc'),
    'macos-arm64': ('darwin-arm64.tar.gz', 'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14'),
    'linux-x64': ('linux-x64.tar.xz', 'e18f625c59096773a08eabc889e41a9b44a265478ca3ad36441b66f8216dde17'),
    'linux-arm64': ('linux-arm64.tar.xz', '1d72b6c0f94bed300f455af7a57c373b1b899cf6768c51176b336a200db5de31'),
}
FILES = (
    'board.mjs', 'LICENSE', 'README.md', 'docs/mark.svg', 'docs/board.png',
    'lib/brief.mjs', 'lib/cli.mjs',
    'lib/daily.mjs', 'lib/projects.mjs', 'lib/server.mjs', 'lib/sources.mjs',
    'lib/state.mjs', 'lib/text.mjs', 'web/board.css', 'web/board.js',
    'web/index.html', 'web/layout.mjs', 'web/setup.mjs',
)


def runtime(target):
    """Verify the official download before reading the binary and bundled notices."""
    suffix, expected = TARGETS[target]
    name = f'node-v{VERSION}-{suffix}'
    base = name.split('.tar.')[0].removesuffix('.zip')
    for attempt in range(3):
        try:
            url = f'https://nodejs.org/dist/v{VERSION}/{name}'
            with urllib.request.urlopen(url, timeout=90) as response:
                raw = response.read()
            break
        except OSError:
            if attempt == 2:
                raise
            time.sleep(3)
    if hashlib.sha256(raw).hexdigest() != expected:
        raise ValueError('Runtime checksum mismatch')
    if name.endswith('.zip'):
        with zipfile.ZipFile(io.BytesIO(raw)) as source:
            return source.read(f'{base}/node.exe'), source.read(f'{base}/LICENSE')
    with tarfile.open(fileobj=io.BytesIO(raw)) as source:
        return tuple(source.extractfile(f'{base}/{part}').read()
                     for part in ('bin/node', 'LICENSE'))


def bundle(target):
    exe, license_text = runtime(target)
    windows = target.startswith('windows')
    linux = target.startswith('linux')
    binary = 'runtime/node.exe' if windows else 'runtime/node'
    launcher = 'Open Whiteboard.cmd' if windows else (
        'whiteboard' if linux else 'Open Whiteboard.command')
    files = {name: (ROOT / name).read_bytes() for name in FILES}
    files[binary] = exe
    files['runtime/LICENSE'] = license_text
    files[launcher] = (ROOT / (launcher if windows else 'scripts/launch.sh')).read_bytes()
    output = ROOT / 'dist' / ('Whiteboard-' + target + ('.tar.gz' if linux else '.zip'))
    output.parent.mkdir(exist_ok=True)
    # Construct fresh metadata so no host paths, ownership, or local state is shipped.
    if linux:
        with tarfile.open(output, 'w:gz', compresslevel=6) as archive:
            for name, data in files.items():
                entry = tarfile.TarInfo('Whiteboard/' + name)
                entry.mode = 0o755 if name in (binary, launcher) else 0o644
                entry.size = len(data)
                archive.addfile(entry, io.BytesIO(data))
    else:
        with zipfile.ZipFile(output, 'w') as archive:
            for name, data in files.items():
                entry = zipfile.ZipInfo('Whiteboard/' + name)
                entry.create_system = 3
                entry.external_attr = (0o100755 if name in (binary, launcher) else 0o100644) << 16
                archive.writestr(entry, data, compress_type=zipfile.ZIP_DEFLATED)
    print(hashlib.sha256(output.read_bytes()).hexdigest(), output.name)
    return output


if __name__ == '__main__':
    bundle(sys.argv[1])
