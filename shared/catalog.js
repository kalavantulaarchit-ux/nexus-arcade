// Game catalogue and progression rules.
export const CATEGORIES = ['Action', 'FPS', 'Racing', 'Horror', 'Survival', 'Multiplayer', 'Strategy', 'Puzzle', 'Platformer'];

export const GAMES = [
  { id: 'dropzone', title: 'Dropzone: Last Light', cats: ['Action', 'Multiplayer', 'Survival'], added: '2026-12-24', featured: true, online: true,
    blurb: 'Drop in, loot up, build fast and outlast the storm. Up to 24 players in solo, duos or squads.',
    controls: 'WASD move · Mouse aim/fire · Right click hold to scope · Shift sprint · C crouch · Space jump · E pick up · R reload · 1-6 weapons · Q wall, F floor, V ramp · T material · G drop · Enter chat', art: ['#0ff0c8', '#5b2bff', 'island'] },
  { id: 'trails', title: 'Light Trails', cats: ['Multiplayer', 'Action', 'Strategy'], added: '2026-12-23', featured: true, online: true,
    blurb: 'Real-time online arena. Box your rivals in before they box you.', controls: 'Arrows / WASD or swipe to steer', art: ['#ff2bd6', '#2bd6ff', 'trails'] },
  { id: 'neonstrike', title: 'Neon Strike', cats: ['FPS', 'Action'], added: '2026-12-20', featured: true,
    blurb: 'A fast first-person arena shooter. Clear wave after wave of rogue drones.', controls: 'WASD move · Mouse or arrows turn · Click / Space shoot · R reload', art: ['#ff5a36', '#ffb000', 'cross'] },
  { id: 'hollow', title: 'Hollow Halls', cats: ['Horror', 'Survival'], added: '2026-12-18',
    blurb: 'Find five keys in the dark. Something else is looking for you.', controls: 'WASD move · Mouse or arrows turn', art: ['#8a0f1e', '#12060a', 'eyes'] },
  { id: 'drift', title: 'Apex Drift', cats: ['Racing'], added: '2026-12-15', featured: true,
    blurb: 'Three laps against three rivals. Keep it off the grass.', controls: 'Up/W accelerate · Down/S brake · Left/Right steer', art: ['#ffdd00', '#ff3d77', 'road'] },
  { id: 'skyhop', title: 'Sky Hopper', cats: ['Platformer', 'Action'], added: '2026-12-12',
    blurb: 'Leap across floating ruins, grab shards and stomp crawlers.', controls: 'Arrows / A D move · Space / Up jump', art: ['#37e1ff', '#7b5cff', 'hop'] },
  { id: 'ember', title: 'Last Ember', cats: ['Survival', 'Strategy'], added: '2026-12-10',
    blurb: 'Gather by day. Keep the fire alive by night.', controls: 'WASD move · Space chop / attack · E feed fire', art: ['#ff7a18', '#3a0d00', 'fire'] },
  { id: 'bastion', title: 'Bastion Line', cats: ['Strategy'], added: '2026-12-08',
    blurb: 'Place towers, upgrade them and hold the line.', controls: 'Click a tile to build or upgrade · 1-3 choose tower', art: ['#3dff8b', '#0b5d4a', 'towers'] },
  { id: 'merge', title: 'Core Merge', cats: ['Puzzle', 'Strategy'], added: '2026-12-05',
    blurb: 'Slide and fuse energy cores all the way to 2048.', controls: 'Arrows / WASD or swipe', art: ['#c77dff', '#3a0ca3', 'tiles'] },
  { id: 'circuit', title: 'Circuit Break', cats: ['Puzzle'], added: '2026-12-03',
    blurb: 'Switch off every node. Each tap flips its neighbours.', controls: 'Click or tap a node', art: ['#00f5d4', '#004e64', 'grid'] },
  { id: 'meteor', title: 'Meteor Run', cats: ['Action'], added: '2026-12-01',
    blurb: 'Thrust, rotate and blast through an endless asteroid field.', controls: 'Left/Right rotate · Up thrust · Space fire', art: ['#8ecaff', '#10173a', 'space'] },
  { id: 'sweeper', title: 'Signal Sweep', cats: ['Puzzle', 'Strategy'], added: '2026-11-28',
    blurb: 'Map a minefield using logic. One wrong step ends it.', controls: 'Click reveal · Right-click or long-press flag', art: ['#ffd166', '#264653', 'radar'] },
];

export const GAME_IDS = new Set(GAMES.map(g => g.id));
export const levelFor = (xp) => Math.floor(Math.sqrt(xp / 100)) + 1;
export const xpForLevel = (level) => (level - 1) ** 2 * 100;

export const ACHIEVEMENTS = {
  first_game: { name: 'Boot Sequence', desc: 'Finish your first game' },
  first_blood: { name: 'First Contact', desc: 'Get a battle royale elimination' },
  victory: { name: 'Last Light', desc: 'Win a battle royale match' },
  hunter: { name: 'Hunter', desc: '5 eliminations in one match' },
  explorer: { name: 'Explorer', desc: 'Play 5 different games' },
  veteran: { name: 'Veteran', desc: 'Play 25 games' },
  level5: { name: 'Rising Star', desc: 'Reach level 5' },
};

export const CHALLENGES = [
  { key: 'play3', name: 'Play 3 games', goal: 3, xp: 150, add: () => 1 },
  { key: 'elim3', name: 'Get 3 battle royale eliminations', goal: 3, xp: 200, add: r => r.game === 'dropzone' ? r.kills : 0 },
  { key: 'online2', name: 'Finish 2 online matches', goal: 2, xp: 150, add: r => (r.game === 'dropzone' || r.game === 'trails') ? 1 : 0 },
];
