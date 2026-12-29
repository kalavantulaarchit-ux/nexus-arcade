// Thumbnails: a real screenshot if one exists in /thumbs, otherwise generated art.
const cache = new Map();
export const hasShot = new Set();

function generate(g) {
  const [a, b, kind] = g.art;
  const c = document.createElement('canvas'); c.width = 480; c.height = 300;
  const x = c.getContext('2d');
  const grad = x.createLinearGradient(0, 0, 480, 300);
  grad.addColorStop(0, a); grad.addColorStop(1, b);
  x.fillStyle = grad; x.fillRect(0, 0, 480, 300);
  x.fillStyle = '#0008';
  for (let i = 0; i < 26; i++) {
    const px = (i * 97) % 480, py = (i * 61) % 300;
    x.beginPath();
    if (kind === 'trails' || kind === 'grid' || kind === 'tiles') x.rect(px, py, 36, kind === 'trails' ? 6 : 36);
    else x.arc(px, py, 6 + (i % 5) * 7, 0, 7);
    x.fill();
  }
  x.fillStyle = '#fff'; x.font = '900 40px system-ui'; x.textAlign = 'center';
  x.shadowColor = '#000'; x.shadowBlur = 16;
  x.fillText(g.title.split(':')[0].toUpperCase(), 240, 165);
  return c.toDataURL('image/jpeg', 0.85);
}
export function thumb(g) {
  if (!cache.has(g.id)) cache.set(g.id, generate(g));
  return cache.get(g.id);
}
// Swap in screenshots when they load.
export function upgradeThumbs(root) {
  for (const img of root.querySelectorAll('img[data-thumb]')) {
    if (img.dataset.done) continue;
    img.dataset.done = '1';
    const probe = new Image();
    probe.onload = () => { img.src = probe.src; };
    probe.src = `/thumbs/${img.dataset.thumb}.jpg`;
  }
}
new MutationObserver(() => upgradeThumbs(document.body)).observe(document.documentElement, { childList: true, subtree: true });
