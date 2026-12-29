import { GAMES, CATEGORIES, levelFor, xpForLevel } from '../shared/catalog.js';
import { api, on, send, connect, disconnect } from './net.js';
import { sfx, isMuted, setMuted } from './audio.js';
import { thumb } from './art.js';

const $ = (s, root = document) => root.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const view = $('#view');
let user = null, library = { games: {}, favourites: [], recent: [], mine: {} };
let cleanup = null, summoned = false, party = null, scope = 'global', renderId = 0;
const chats = { global: [], party: [] };

export function toast(message, action, label) {
  const t = document.createElement('div');
  t.className = 'toast';
  t.textContent = message;
  if (action) {
    const b = document.createElement('button');
    b.className = 'btn'; b.textContent = label;
    b.onclick = () => { t.remove(); action(); };
    t.appendChild(b);
  }
  $('#toasts').appendChild(t);
  setTimeout(() => t.remove(), action ? 12000 : 3500);
}
const fail = (e) => toast(e.message);
const avatar = (u) => u.avatar ? `<img class="avatar" src="${esc(u.avatar)}" alt="">` : `<span class="avatar">${esc(u.username[0].toUpperCase())}</span>`;

// ---- session ----
function renderAccount() {
  $('#account').innerHTML = user
    ? `<a href="#/profile">${avatar(user)} <span class="name">${esc(user.username)} · Lv ${user.level}</span></a><button class="chip" id="logout">Sign out</button>`
    : '<button class="btn" id="signin">Sign in</button>';
}
async function setUser(u) {
  user = u;
  renderAccount();
  disconnect();
  chats.party = []; party = null; renderParty();
  if (user) connect();
  await refreshLibrary();
  route();
}
async function refreshLibrary() { try { library = await api('library'); } catch (e) { fail(e); } }
async function ensureUser() {
  if (user) return true;
  try { await setUser((await api('guest', {})).user); toast(`Playing as ${user.username}. Create an account to keep your progress under your own name.`); return true; }
  catch (e) { fail(e); return false; }
}
const dialog = $('#auth');
$('#authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target, action = e.submitter?.value || 'login';
  $('#authError').textContent = '';
  try {
    const r = await api(action, { username: f.username.value, password: f.password.value });
    dialog.close(); f.reset();
    await setUser(r.user);
  } catch (err) { $('#authError').textContent = err.message; }
});
$('#guest').onclick = async () => { dialog.close(); await ensureUser(); };
$('#authClose').onclick = () => dialog.close();
$('#account').addEventListener('click', async (e) => {
  if (e.target.id === 'signin') dialog.showModal();
  if (e.target.id === 'logout') {
    if (user.guest && !confirm('Guest progress cannot be recovered after signing out. Sign out anyway?')) return;
    try { await api('logout', {}); location.hash = '#/'; await setUser(null); } catch (err) { fail(err); }
  }
});

// ---- chrome ----
function renderNav() {
  const hash = location.hash || '#/';
  const link = (h, t) => `<a href="${h}" class="${hash === h ? 'on' : ''}">${t}</a>`;
  $('#side').innerHTML = link('#/', '🏠 Home') + link('#/games', '🎮 All games') + link('#/play/dropzone', '🪂 Battle royale')
    + link('#/games/favourites', '★ Favourites') + link('#/friends', '👥 Friends') + link('#/leaderboard', '🏆 Leaderboards') + link('#/profile', '👤 Profile')
    + '<h4>Categories</h4>' + CATEGORIES.map(c => link('#/games/' + c, c)).join('');
}
$('#menu').onclick = () => $('#side').classList.toggle('open');
$('#side').addEventListener('click', (e) => { if (e.target.closest('a')) $('#side').classList.remove('open'); });
const soundIcon = () => { $('#sound').textContent = isMuted() ? '🔇' : '🔊'; };
$('#sound').onclick = () => { setMuted(!isMuted()); soundIcon(); sfx('beep'); };
soundIcon();
$('#search').addEventListener('input', (e) => {
  const q = e.target.value.trim();
  const next = q ? '#/search/' + encodeURIComponent(q) : '#/games';
  if (location.hash.startsWith('#/search')) { history.replaceState(null, '', next); route(); }
  else location.hash = next;
});

// ---- chat and party ----
function renderChat() {
  const log = $('#log');
  log.innerHTML = chats[scope].map(m => `<li><b>${esc(m.from)}</b> ${esc(m.text)}</li>`).join('')
    || `<li class="muted">${!user ? 'Sign in to chat.' : scope === 'party' && !party ? 'Create or join a party to chat privately.' : 'No messages yet.'}</li>`;
  log.scrollTop = log.scrollHeight;
}
function renderParty() {
  $('#party').innerHTML = party
    ? `<div>Party <span class="code">${esc(party.code)}</span></div><div class="muted">${party.members.map(esc).join(', ')}${party.leader ? ' · you lead: your matchmaking brings everyone' : ''}</div><div class="row"><button class="chip" data-p="leave">Leave party</button></div>`
    : `<div class="row"><button class="chip" data-p="create">Create party</button><input id="partyCode" class="field" maxlength="5" size="7" placeholder="Code"><button class="chip" data-p="join">Join</button></div>`;
}
const openChat = (open) => { $('#chat').hidden = !open; if (open) { $('#unread').hidden = true; renderChat(); renderParty(); } };
$('#chatBtn').onclick = () => openChat($('#chat').hidden);
$('#chatClose').onclick = () => openChat(false);
$('#chat').addEventListener('click', async (e) => {
  const s = e.target.dataset.scope, p = e.target.dataset.p;
  if (s) { scope = s; for (const b of document.querySelectorAll('[data-scope]')) b.classList.toggle('on', b.dataset.scope === s); renderChat(); }
  if (p) {
    const code = $('#partyCode')?.value;
    if (await ensureUser()) send({ t: 'party.' + p, code });
  }
});
$('#chatForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('#chatInput').value.trim();
  if (!text || !await ensureUser()) return;
  send({ t: 'chat', scope, text });
  $('#chatInput').value = '';
});
on('hello', (m) => { chats.global = m.chat; renderChat(); });
on('chat', (m) => { chats[m.scope].push(m); if (chats[m.scope].length > 80) chats[m.scope].shift(); if ($('#chat').hidden) $('#unread').hidden = false; else renderChat(); });
on('party', (m) => { party = m.party; renderParty(); renderChat(); });
on('party.invite', (m) => toast(`${m.from} invited you to a party`, () => { send({ t: 'party.join', code: m.code }); openChat(true); }, 'Join'));
on('br.summon', () => {
  toast('Your party leader started matchmaking');
  // Load the game straight away so the member sees the lobby without pressing Play.
  if (location.hash !== '#/play/dropzone') { summoned = true; location.hash = '#/play/dropzone'; }
  else if (!cleanup) launch(GAMES.find(g => g.id === 'dropzone'));
});
on('toast', (m) => toast(m.message));
on('error', (m) => toast(m.message));
on('friends', () => { if (location.hash === '#/friends') route(); else toast('Friend list updated'); });

// ---- pages ----
const card = (g) => {
  const s = library.games[g.id] || {};
  return `<a class="card" href="#/play/${g.id}"><img src="${thumb(g)}" alt="" loading="lazy" data-thumb="${g.id}"><div><b>${esc(g.title)}</b><small>${g.cats.join(' · ')}<br>${s.votes ? `★ ${s.rating.toFixed(1)} (${s.votes})` : 'Not rated yet'} · ${s.plays || 0} plays</small></div></a>`;
};
const section = (title, list) => list.length ? `<section class="section"><h2>${title}</h2><div class="grid">${list.map(card).join('')}</div></section>` : '';
const stat = (g, k) => library.games[g.id]?.[k] || 0;

function home() {
  const hero = GAMES[0];
  view.innerHTML = `<div class="hero"><img src="${thumb(hero)}" alt="" data-thumb="${hero.id}"><div><span class="tag">Featured · Multiplayer</span><h1>${hero.title}</h1><p>${hero.blurb}</p><a class="btn big" href="#/play/dropzone">Drop in</a> <a class="btn big ghost" href="#/games">Browse games</a></div></div>`
    + section('Featured', GAMES.filter(g => g.featured))
    + section('Recently played', library.recent.map(id => GAMES.find(g => g.id === id)).filter(Boolean))
    + section('Trending this week', [...GAMES].sort((a, b) => stat(b, 'trending') - stat(a, 'trending')).slice(0, 4))
    + section('Most popular', [...GAMES].sort((a, b) => stat(b, 'plays') - stat(a, 'plays')).slice(0, 4))
    + section('Recently added', [...GAMES].sort((a, b) => b.added.localeCompare(a.added)).slice(0, 4));
}

function games(filter, query) {
  let list = GAMES, title = 'All games';
  if (query) { list = GAMES.filter(g => (g.title + ' ' + g.cats.join(' ') + ' ' + g.blurb).toLowerCase().includes(query.toLowerCase())); title = `Results for “${esc(query)}”`; }
  else if (filter === 'favourites') { list = GAMES.filter(g => library.favourites.includes(g.id)); title = 'Favourites'; }
  else if (filter) { list = GAMES.filter(g => g.cats.includes(filter)); title = esc(filter); }
  view.innerHTML = `<h1>${title}</h1>` + (list.length ? `<div class="grid">${list.map(card).join('')}</div>`
    : `<p class="muted">${filter === 'favourites' ? 'No favourites yet. Open a game and press “Add to favourites”.' : 'No games match.'}</p>`);
}

async function play(id, mine) {
  const g = GAMES.find(x => x.id === id);
  if (!g) return notFound();
  view.innerHTML = `<h1>${g.title}</h1><p class="muted">${g.blurb}</p><div id="stage"></div>
    <div class="row"><button class="chip" id="fav"></button><span class="stars" aria-label="Rate this game"></span></div>
    <p class="muted"><b>Controls:</b> ${g.controls}</p>`;
  const paint = () => {
    const fav = library.favourites.includes(id);
    $('#fav').textContent = fav ? '★ In favourites' : '☆ Add to favourites';
    $('#fav').classList.toggle('on', fav);
    $('.stars').innerHTML = [1, 2, 3, 4, 5].map(n => `<button data-star="${n}" class="${n <= (library.mine[id] || 0) ? 'on' : ''}" aria-label="${n} stars">★</button>`).join('');
  };
  paint();
  const change = async (path, body) => {
    if (!await ensureUser()) return;
    try { await api(path, body); await refreshLibrary(); if (mine === renderId) paint(); } catch (e) { fail(e); }
  };
  $('#fav').onclick = () => change('favourite', { game: id, on: !library.favourites.includes(id) });
  $('.stars').onclick = (e) => { const n = +e.target.dataset.star; if (n) change('rate', { game: id, stars: n }); };

  if (id === 'dropzone' && summoned) { summoned = false; return launch(g); }
  const stage = $('#stage');
  stage.innerHTML = `<div class="hero"><img src="${thumb(g)}" alt="" data-thumb="${g.id}"><div><button class="btn big" id="start">▶ Play</button></div></div>`;
  $('#start').onclick = async () => {
    $('#start').disabled = true;
    if (!await ensureUser()) return;
    // Signing in as a guest re-renders the page, so pick up the current stage.
    if (location.hash !== '#/play/' + id) return;
    launch(g);
  };
}

async function launch(g) {
  const mine = renderId, stage = $('#stage');
  stage.innerHTML = '<p class="muted">Loading…</p>';
  try {
    const ctx = {
      sfx, id: g.id,
      async submit(score, won) {
        try {
          const r = await api('score', { game: g.id, score: Math.max(0, Math.round(score)), won });
          if (r.earned?.length) toast('Achievement: ' + r.earned.join(', '));
          await refreshUser();
          return `+${r.xp} XP`;
        } catch (e) { return e.message; }
      },
    };
    const module = g.id === 'dropzone' ? await import('./br/client.js') : await import(`./games/${g.id}.js`);
    if (mine !== renderId) return;
    stage.innerHTML = '';
    cleanup = module.default(stage, ctx);
    api('play', { game: g.id }).catch(fail);
  } catch (e) {
    console.error(e);
    stage.innerHTML = `<p class="error">Could not start the game: ${esc(e.message)}</p>`;
  }
}
async function refreshUser() { try { user = (await api('me')).user; renderAccount(); } catch { /* keep old */ } }
on('br.result', refreshUser);
on('trails.result', refreshUser);

const needUser = () => { view.innerHTML = '<h1>Sign in required</h1><p class="muted">Sign in or play as a guest to see this page.</p><button class="btn" id="need">Sign in</button>'; $('#need').onclick = () => dialog.showModal(); };
const notFound = () => { view.innerHTML = '<h1>Page not found</h1><a class="btn" href="#/">Home</a>'; };

async function profile(mine) {
  if (!user) return needUser();
  const p = await api('profile');
  if (mine !== renderId) return;
  const u = p.user, lo = xpForLevel(u.level), hi = xpForLevel(u.level + 1);
  view.innerHTML = `<div class="panel"><div class="row">${avatar(u)}<h1>${esc(u.username)}</h1></div>
    <p>Level ${levelFor(u.xp)} · ${u.xp} XP</p><div class="progress"><i style="width:${(u.xp - lo) / (hi - lo) * 100}%"></i></div>
    <div class="row"><label class="btn ghost">Change picture<input type="file" id="pic" accept="image/*" hidden></label>${u.avatar ? '<button class="btn ghost" id="nopic">Remove picture</button>' : ''}${u.guest ? '<button class="btn" id="upgrade">Save account</button>' : ''}</div>
    <p>${p.stats.games} games · ${p.stats.br} battle royale matches · ${p.stats.brWins} wins · ${p.stats.kills} eliminations</p></div>
    <div class="cols section"><div class="panel"><h2>Daily challenges</h2>${p.challenges.map(c => `<p>${c.name} <span class="muted">${c.progress}/${c.goal} · ${c.xp} XP</span></p><div class="progress"><i style="width:${c.progress / c.goal * 100}%"></i></div>`).join('')}</div>
    <div class="panel"><h2>Achievements</h2>${p.achievements.map(a => `<p class="ach ${a.earned ? 'got' : ''}">${a.earned ? '🏅' : '🔒'} <b>${a.name}</b> — ${a.desc}</p>`).join('')}</div></div>
    <div class="panel section table-wrap"><h2>Match history</h2><table><tr><th>Game</th><th>Result</th><th>Elims</th><th>Score</th><th>When</th></tr>
    ${p.history.map(m => `<tr><td>${esc(GAMES.find(g => g.id === m.game)?.title || m.game)}</td><td>${m.won ? 'Win' : m.placement ? `#${m.placement} of ${m.players}` : 'Finished'}</td><td>${m.game === 'dropzone' ? m.kills : '—'}</td><td>${m.score || '—'}</td><td>${new Date(m.ts).toLocaleString()}</td></tr>`).join('') || '<tr><td colspan="5" class="muted">Play something to fill this in.</td></tr>'}</table></div>`;
  const save = async (data) => { try { await api('avatar', { avatar: data }); await refreshUser(); route(); } catch (e) { fail(e); } };
  $('#pic').onchange = async (e) => {
    try {
      const img = await createImageBitmap(e.target.files[0]);
      const c = document.createElement('canvas'); c.width = c.height = 96;
      const s = Math.min(img.width, img.height);
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 96, 96);
      await save(c.toDataURL('image/jpeg', 0.85));
    } catch { toast('That file is not a readable image'); }
  };
  if ($('#nopic')) $('#nopic').onclick = () => save(null);
  if ($('#upgrade')) $('#upgrade').onclick = () => dialog.showModal();
}

async function friends(mine) {
  if (!user) return needUser();
  const f = await api('friends');
  if (mine !== renderId) return;
  view.innerHTML = `<h1>Friends</h1><p class="muted">Your username: <b>${esc(user.username)}</b></p>
    <form class="row" id="add"><input class="field" name="name" placeholder="Friend's username" required><button class="btn">Send request</button></form>
    <div class="cols"><div class="panel"><h2>Your friends</h2>${f.friends.map(x => `<div class="row between"><span>${avatar(x)} <b>${esc(x.username)}</b> <span class="muted">Lv ${x.level} · ${x.status === 'offline' ? '⚫' : '🟢'} ${x.status}</span></span><span>${x.status !== 'offline' ? `<button class="chip" data-invite="${x.id}">Invite to party</button> ` : ''}<button class="chip" data-remove="${x.id}">Remove</button></span></div>`).join('') || '<p class="muted">No friends yet.</p>'}</div>
    <div class="panel"><h2>Requests</h2>${f.incoming.map(x => `<div class="row between"><b>${esc(x.username)}</b><span><button class="chip" data-accept="${x.id}">Accept</button> <button class="chip" data-remove="${x.id}">Decline</button></span></div>`).join('')}
    ${f.outgoing.map(x => `<div class="row between"><span>${esc(x.username)} <span class="muted">pending</span></span><button class="chip" data-remove="${x.id}">Cancel</button></div>`).join('') || (f.incoming.length ? '' : '<p class="muted">No pending requests.</p>')}</div></div>
    <div class="row"><button class="btn ghost" id="refresh">Refresh status</button></div>`;
  const change = async (body) => { try { await api('friends', body); route(); } catch (e) { fail(e); } };
  $('#add').onsubmit = (e) => { e.preventDefault(); change({ action: 'add', username: e.target.elements.name.value }); };
  $('#refresh').onclick = () => route();
  for (const b of view.querySelectorAll('[data-invite]')) b.onclick = () => send({ t: 'party.invite', id: +b.dataset.invite });
  for (const b of view.querySelectorAll('[data-accept]')) b.onclick = () => change({ action: 'accept', id: +b.dataset.accept });
  for (const b of view.querySelectorAll('[data-remove]')) b.onclick = () => change({ action: 'remove', id: +b.dataset.remove });
}

async function leaderboard(game, mine) {
  const r = await api('leaderboard' + (game ? '?game=' + encodeURIComponent(game) : ''));
  if (mine !== renderId) return;
  const cols = !game ? [['level', 'Level'], ['xp', 'XP']] : game === 'dropzone' ? [['wins', 'Wins'], ['kills', 'Elims'], ['games', 'Matches']] : [['score', 'Best score'], ['wins', 'Wins']];
  view.innerHTML = `<h1>Leaderboards</h1><div class="row"><a class="chip ${game ? '' : 'on'}" href="#/leaderboard">Overall XP</a>${GAMES.map(g => `<a class="chip ${game === g.id ? 'on' : ''}" href="#/leaderboard/${g.id}">${g.title.split(':')[0]}</a>`).join('')}</div>
    <div class="panel table-wrap"><table><tr><th>#</th><th>Player</th>${cols.map(c => `<th>${c[1]}</th>`).join('')}</tr>
    ${r.rows.map((x, i) => `<tr><td>${i + 1}</td><td>${avatar(x)} ${esc(x.username)}</td>${cols.map(c => `<td>${x[c[0]]}</td>`).join('')}</tr>`).join('') || `<tr><td colspan="5" class="muted">No results yet. Be the first.</td></tr>`}</table></div>`;
}

async function route() {
  const mine = ++renderId;
  try { cleanup?.(); } catch (e) { console.error(e); }
  cleanup = null;
  const [page = '', arg] = location.hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  renderNav();
  view.style.animation = 'none'; void view.offsetWidth; view.style.animation = '';
  try {
    if (!page) home();
    else if (page === 'games') games(arg);
    else if (page === 'search') games(null, arg);
    else if (page === 'play') await play(arg, mine);
    else if (page === 'profile') await profile(mine);
    else if (page === 'friends') await friends(mine);
    else if (page === 'leaderboard') await leaderboard(arg, mine);
    else notFound();
  } catch (e) {
    if (mine === renderId) view.innerHTML = `<h1>Something went wrong</h1><p class="error">${esc(e.message)}</p>`;
  }
}
addEventListener('hashchange', () => { scrollTo(0, 0); route(); });

(async () => {
  try { await setUser((await api('me')).user); }
  catch (e) { route(); fail(e); }
})();
