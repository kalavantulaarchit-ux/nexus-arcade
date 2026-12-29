// Builds the website for Vercel (Build Output API). Live matches run on the game server, not on Vercel.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

const server = (process.env.GAME_SERVER_URL || '').trim().replace(/\/+$/, '');
if (!/^https?:\/\/[^/]+$/.test(server)) {
  console.error('Set GAME_SERVER_URL to your game server, for example https://nexus-game.onrender.com');
  process.exit(1);
}
const out = '.vercel/output';
rmSync(out, { recursive: true, force: true });
mkdirSync(out + '/static', { recursive: true });
cpSync('public', out + '/static', { recursive: true });
cpSync('shared', out + '/static/shared', { recursive: true });
writeFileSync(out + '/static/config.js', `export const GAME_SERVER = ${JSON.stringify(server)};\n`);
const wsOrigin = server.replace(/^http/, 'ws');
writeFileSync(out + '/config.json', JSON.stringify({
  version: 3,
  routes: [
    { src: '/(.*)', continue: true, headers: {
      'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY',
      'Content-Security-Policy': `default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' ${wsOrigin}`,
    } },
    // /api is proxied so the login cookie belongs to your own site.
    { src: '/api/(.*)', dest: `${server}/api/$1` },
    { handle: 'filesystem' },
  ],
}, null, 2));
console.log('Website built. API and live play go to ' + server);
