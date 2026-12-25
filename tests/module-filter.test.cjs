// Module filter and order on #modules: running first, the All / Running / Installed / Not installed filter,
// the shelf of apps to add with its kinds, and a list
// that does not move while the page polls.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const html = fs.readFileSync('app/src/main/assets/dashboard.html', 'utf8');
const script = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>'));
const slice = script.slice(script.indexOf('// ---- Modules'), script.indexOf('const findMod ='));

function setup() {
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) {
      elements.set(id, {value: '', classList: {hidden: false, toggle(_, hidden) { this.hidden = !!hidden; }}});
    }
    return elements.get(id);
  };
  const buttons = ['all', 'running', 'installed', 'new'].map(filter => ({
    dataset: {filter}, pressed: null, setAttribute(_, v) { this.pressed = v; },
  }));
  const data = {
    core: [
      {id: 'ssh', name: 'SSH', installed: true, enabled: false, state: 'stopped'},
      {id: 'wol', name: 'Wake on LAN', installed: true, enabled: true, state: 'ready'},
    ],
    apps: [
      {id: 'aria2', name: 'aria2', installed: false, enabled: true, state: 'stopped'},
      {id: 'filex', name: 'filex', installed: true, enabled: false, state: 'stopped'},
      {id: 'jellyfin', name: 'Jellyfin', installed: true, enabled: true, state: 'running'},
      {id: 'n8n', name: 'n8n', installed: true, enabled: true, state: 'backoff'},
    ],
    job: {running: false},
  };
  const ctx = vm.createContext({
    $: element, $$: () => buttons, node: null, esc: String,
    api: async () => structuredClone(data), renderJob() {},
    setHTML(el, markup) { el.html = markup; },
  });
  vm.runInContext(slice + `
    modCard = x => x.id + ' '; modTile = x => x.id + '? ';
    renderModAppsActsMarkup = () => '';
    this.api_ = {renderModules, drawModuleList, setModFilter, MOD_KINDS, setKind: k => { modKind = k; drawModuleList(); }, open: id => { modOpen.add(id); drawModuleList(); }, setNode: n => { node = n; }};`, ctx);
  const ids = selector => (element(selector).html || '').trim().split(' ').filter(Boolean);
  const hidden = selector => element(selector).classList.hidden;
  return {...ctx.api_, data, buttons, element, ids, hidden};
}

test('running modules come first, then installed, then the rest', async () => {
  const d = setup();
  await d.renderModules();
  assert.deepEqual(d.ids('#modCore'), ['wol', 'ssh']);
  assert.deepEqual(d.ids('#modApps'), ['jellyfin', 'n8n', 'filex']);
  assert.deepEqual(d.ids('#modShelf'), ['aria2?'], 'an app to add is a small tile in its own list');
});

test('Running and Installed filter the list and mark the pressed button', async () => {
  const d = setup();
  await d.renderModules();
  d.setModFilter('running');
  assert.deepEqual(d.ids('#modCore'), ['wol']);
  assert.deepEqual(d.ids('#modApps'), ['jellyfin', 'n8n']);
  assert.deepEqual(d.buttons.map(b => b.pressed), ['false', 'true', 'false', 'false']);
  assert.equal(d.hidden('#modShowAll'), true);
  d.setModFilter('installed');
  assert.deepEqual(d.ids('#modApps'), ['jellyfin', 'n8n', 'filex']);
  assert.equal(d.hidden('#modShelfHeading'), true);
  d.setModFilter('new');
  assert.deepEqual([d.ids('#modCore'), d.ids('#modApps'), d.ids('#modShelf')], [[], [], ['aria2?']]);
  assert.equal(d.hidden('#modCoreHeading'), true); assert.equal(d.hidden('#modAppsHeading'), true);
  d.setModFilter('nonsense'); // a damaged or old saved value
  assert.deepEqual([...d.ids('#modApps'), ...d.ids('#modShelf')], ['jellyfin', 'n8n', 'filex', 'aria2?']);
  assert.deepEqual(d.buttons.map(b => b.pressed), ['true', 'false', 'false', 'false']);
});

test('a poll keeps the order and membership; a filter or phone change rebuilds', async () => {
  const d = setup();
  d.setModFilter('running');
  await d.renderModules();
  assert.deepEqual(d.ids('#modApps'), ['jellyfin', 'n8n']);
  d.data.apps.find(a => a.id === 'jellyfin').enabled = false; // turned off under the pointer
  d.data.apps.find(a => a.id === 'filex').enabled = true;
  d.data.apps.find(a => a.id === 'filex').state = 'starting';
  await d.renderModules();
  assert.deepEqual(d.ids('#modApps'), ['jellyfin', 'n8n', 'filex'], 'kept, with the new match at the end');
  d.setModFilter('running');
  assert.deepEqual(d.ids('#modApps'), ['filex', 'n8n']);
  d.setModFilter('all');
  d.data.apps.find(a => a.id === 'n8n').enabled = false;
  await d.renderModules();
  assert.deepEqual(d.ids('#modApps'), ['filex', 'n8n', 'jellyfin']);
  d.setNode('phone-2');
  await d.renderModules();
  assert.deepEqual(d.ids('#modApps'), ['filex', 'jellyfin', 'n8n']);
});

test('an app stays where it is while it installs, and moves up when the page is opened again', async () => {
  const d = setup();
  await d.renderModules();
  d.open('aria2'); assert.deepEqual(d.ids('#modShelf'), ['aria2'], 'Details opens the full card in place');
  Object.assign(d.data.apps[0], {installed: true, state: 'running'});
  await d.renderModules();
  assert.deepEqual([d.ids('#modApps'), d.ids('#modShelf')], [['jellyfin', 'n8n', 'filex'], ['aria2']]);
  d.setModFilter('all');
  assert.deepEqual([d.ids('#modApps'), d.ids('#modShelf')], [['aria2', 'jellyfin', 'n8n', 'filex'], []]);
});

test('kinds narrow the apps to add, search looks past them, and every app has one', async () => {
  const d = setup();
  d.data.apps.push({id: 'gitea', name: 'Gitea', installed: false}, {id: 'mine', name: 'Mine', installed: false, custom: true});
  await d.renderModules();
  assert.deepEqual(d.ids('#modShelf'), ['aria2?', 'gitea?', 'mine?']);
  assert.equal(d.element('#modCats').html.match(/data-act="modKind"/g).length, 3, 'All and the two kinds there are');
  d.setKind('build'); assert.deepEqual(d.ids('#modShelf'), ['gitea?']);
  assert.deepEqual(d.ids('#modApps'), ['jellyfin', 'n8n', 'filex'], 'what is installed stays');
  d.element('#modSearch').value = 'aria'; d.drawModuleList(); assert.deepEqual(d.ids('#modShelf'), ['aria2?']);
  d.element('#modSearch').value = ''; d.setKind('media'); assert.deepEqual(d.ids('#modShelf'), ['aria2?', 'gitea?', 'mine?'], 'a kind with nothing left falls back to All');
  const kinds = Object.values(d.MOD_KINDS).flatMap(([, ids]) => [...ids]);
  assert.equal(new Set(kinds).size, kinds.length);
  const known = [...JSON.parse(fs.readFileSync('app/src/main/assets/apps.json', 'utf8')), ...JSON.parse(fs.readFileSync('app/src/main/assets/store.json', 'utf8')).modules].map(x => x.id);
  assert.deepEqual([...kinds].sort(), [...known].sort());
});

test('empty results explain themselves and offer the whole list', async () => {
  const d = setup();
  d.data.core = d.data.core.filter(m => m.id === 'ssh');
  d.data.apps = d.data.apps.filter(a => a.id === 'filex');
  await d.renderModules();
  d.setModFilter('running');
  assert.equal(d.hidden('#modNoneRunning'), false);
  assert.equal(d.hidden('#modShowAll'), false);
  assert.equal(d.hidden('#modNoMatches'), true);
  assert.equal(d.hidden('#modCoreHeading'), true);
  assert.equal(d.hidden('#modAppsHeading'), true);
  d.element('#modSearch').value = 'file';
  d.drawModuleList();
  assert.equal(d.hidden('#modNoneRunning'), true);
  assert.equal(d.hidden('#modNoMatches'), false);
  assert.equal(d.hidden('#modShowAll'), false);
  d.setModFilter('all');
  assert.deepEqual(d.ids('#modApps'), ['filex']);
  assert.equal(d.hidden('#modShowAll'), true);
  assert.equal(d.hidden('#modNoMatches'), true);
});

test('the choice is stored, restored at start and open to viewers', () => {
  assert.match(script, /setModFilter\(stored\('hd\.modFilter'\)\);/);
  assert.match(script, /store\('hd\.modFilter', b\.dataset\.filter\)/);
  assert.match(script, /VIEWER_ACTS = new Set\(\['modFilter'/);
  assert.match(html, /role="group" aria-label="Show modules"/);
  // Show all hides itself, so keyboard focus moves to the All button.
  assert.match(script, /b\.id === 'modShowAll'\) \$\('#modFilter \[data-filter="all"\]'\)\.focus\(\)/);
});
