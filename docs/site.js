// Only offer an exact download for known desktop targets. Keep every link in the HTML.
function recommend() {
  const ua = navigator.userAgent;
  if (/Mobile|Android|iPhone|iPad/.test(ua) || navigator.maxTouchPoints > 1 && /Macintosh/.test(ua)) return;
  if (/Windows/.test(ua) && /Win64|x64/.test(ua)) return ['win', 'Windows', 'x64'];
  if (/Macintosh/.test(ua)) return ['mac', 'Mac', 'Apple silicon only'];
  if (/Linux/.test(ua) && /x86_64/.test(ua)) return ['linux', 'Linux', 'x64 · glibc'];
  if (/Linux/.test(ua) && /aarch64|arm64/i.test(ua)) return ['arm', 'Linux', 'ARM64 · glibc'];
}

const platform = recommend();
if (platform) {
  const [id, name, target] = platform;
  const button = document.getElementById('download');
  button.href = document.getElementById(id).href;
  button.querySelector('span').textContent = 'Download for ' + name;
  document.getElementById('hint').textContent = target + '  /  Node.js included';
}
