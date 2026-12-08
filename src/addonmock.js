#!/usr/bin/env node
// Addon Mockery Forever: runs a WoW addon in a fake game client (fengari Lua in node).
//
// Test run:  node addonmock.js <addon folder> <test folder> [--out preview.html] [--chat]
//            plays the scenario, prints problems, writes ui-preview.html (scenes to look at).
// Live:      node addonmock.js <addon folder> <test folder> --live [port]
//            keeps the fake game running and serves a page at http://127.0.0.1:<port>/ where you
//            click, type and run slash commands yourself; the real addon code answers.
// Code:      require('<app folder>/src/addonmock.js').run({ addon, test }) / .live({ addon, test, port })
//
// The test folder holds addonmock.json:
//   { "mocks": ["base.lua", "gear.lua"],   fake game files, run first (in order)
//     "scenario": "scenario.lua",          plays the session (default scenario.lua)
//     "live": "live.lua",                  live mode's start (log in, a few things to look at)
//     "liveEvents": [["Open bank", "BANKFRAME_OPENED"], ...],   buttons on the live page
//     "env": false,                        true: each addon file runs in ns.env (setfenv style)
//     "title": "WoWSims Gear Sync",        name on the page (default: the toc's Title)
//     "logo": "../images/logo.png" }       shown in window portraits
// Shared helpers (preview.lua) load after the mocks: Snap, ShownWindows, Problem, and the Live* calls.
const path = require('path'), fs = require('fs');

// Lua (fengari 0.1.5, MIT) comes with Addon Mockery Forever: src\node_modules (see src\package.json).
function loadFengari() {
  return require(path.join(__dirname, 'node_modules', 'fengari'));
}

// The Addons folder: addon folders linked (junctions) or copied in, like the game's Interface\AddOns.
// addons.json next to it says which test folder an addon uses ({ "MyAddon": "C:/path/to/MyAddon/test" }, see addons.example.json);
// an addon without one loads in the generic fake game.
// AddonMockeryForever\ holds what you use (Addon Mockery Forever.exe, Addons\, addons.json); this code is in AddonMockeryForever\src.
const HOME = path.join(__dirname, '..');
const ADDONS = path.join(HOME, 'Addons');
const GENERIC = path.join(__dirname, 'generic');
function addonTests() {
  try { return JSON.parse(fs.readFileSync(path.join(HOME, 'addons.json'), 'utf8')); } catch (e) { return {}; }
}
// "WowSimsGearSync" (a folder in Addons) or a path -> the folder.
function findAddon(nameOrPath) {
  if (fs.existsSync(path.join(nameOrPath, '.')) && fs.readdirSync(nameOrPath).some(f => /\.toc$/i.test(f))) return path.resolve(nameOrPath);
  const inAddons = path.join(ADDONS, nameOrPath);
  if (fs.existsSync(inAddons)) return inAddons;
  const want = String(nameOrPath).toLowerCase();
  const known = listAddons().find(a => a.name.toLowerCase() === want);
  if (known) return known.dir;
  // also the game's own AddOns folder, like the page's addon list
  const installed = allAddons().find(a => a.name.toLowerCase() === want);
  if (installed) return installed.dir;
  throw new Error(`no addon "${nameOrPath}" (not a folder with a .toc, and not in ${ADDONS})`);
}
// Your settings (settings.json next to the app, not in git): background, editor...
function readSettings() { try { return JSON.parse(fs.readFileSync(path.join(HOME, 'settings.json'), 'utf8')); } catch (e) { return {}; } }
function writeSettings(s) { fs.writeFileSync(path.join(HOME, 'settings.json'), JSON.stringify(s, null, 2)); }
// Code editors on this PC, for "open this file at this line" links: [{ id, name, exe, args(file, line) }].
function findEditors() {
  const out = [];
  const env = k => process.env[k] || '';
  const which = cmd => { try { return require('child_process').execSync(`where ${cmd}`, { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\r?\n/)[0].trim() || null; } catch (e) { return null; } };
  const first = list => list.find(p => p && fs.existsSync(p)) || null;
  const goto = (f, l) => ['-g', `${f}:${l || 1}`];
  const add = (id, name, exe, args) => { if (exe) out.push({ id, name, exe, args }); };
  if (process.platform === 'win32') {
    add('vscode', 'VS Code', first([which('code.cmd'), path.join(env('LOCALAPPDATA'), 'Programs', 'Microsoft VS Code', 'bin', 'code.cmd'), path.join(env('ProgramFiles'), 'Microsoft VS Code', 'bin', 'code.cmd')]), goto);
    add('cursor', 'Cursor', first([which('cursor.cmd'), path.join(env('LOCALAPPDATA'), 'Programs', 'cursor', 'resources', 'app', 'bin', 'cursor.cmd')]), goto);
    add('windsurf', 'Windsurf', first([which('windsurf.cmd'), path.join(env('LOCALAPPDATA'), 'Programs', 'Windsurf', 'bin', 'windsurf.cmd')]), goto);
    add('vscodium', 'VSCodium', first([which('codium.cmd'), path.join(env('LOCALAPPDATA'), 'Programs', 'VSCodium', 'bin', 'codium.cmd')]), goto);
    add('sublime', 'Sublime Text', first([path.join(env('ProgramFiles'), 'Sublime Text', 'subl.exe'), path.join(env('ProgramFiles'), 'Sublime Text 3', 'subl.exe')]), (f, l) => [`${f}:${l || 1}`]);
    add('notepadpp', 'Notepad++', first([path.join(env('ProgramFiles'), 'Notepad++', 'notepad++.exe'), path.join(env('ProgramFiles(x86)'), 'Notepad++', 'notepad++.exe')]), (f, l) => [`-n${l || 1}`, f]);
  }
  out.push({ id: 'default', name: 'Windows default app', exe: null, args: null });
  return out;
}
function openInEditor(editor, file, line) {
  const cp = require('child_process');
  if (!editor || !editor.exe) {
    if (process.platform === 'win32') cp.spawn('cmd', ['/c', 'start', '', file], { detached: true, stdio: 'ignore' }).unref();
    else cp.spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [file], { detached: true, stdio: 'ignore' }).unref();
    return;
  }
  const args = editor.args(file, line);
  // .cmd launchers go through cmd; real programs start directly.
  if (/\.cmd$/i.test(editor.exe)) cp.spawn('cmd', ['/c', editor.exe, ...args], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  else cp.spawn(editor.exe, args, { detached: true, stdio: 'ignore' }).unref();
}
// The .toc Forever would load from an addon folder that ships several (Questie_Forever.toc,
// BetterBags_Vanilla.toc...): one whose ## Interface lists Forever's 16xxx first, then the
// Forever / Camelot flavor names, then the plain <Folder>.toc, then the Classic ones.
function pickToc(dir) {
  let tocs = [];
  try { tocs = fs.readdirSync(dir).filter(f => /\.toc$/i.test(f)); } catch (e) { return null; }
  if (tocs.length <= 1) return tocs[0] || null;
  const folder = path.basename(dir).toLowerCase();
  const score = f => {
    const name = f.replace(/\.toc$/i, '').toLowerCase();
    let s = 0, text = '';
    try { text = fs.readFileSync(path.join(dir, f), 'utf8'); } catch (e) {}
    const iface = (/^## Interface:\s*(.+)$/mi.exec(text) || [])[1] || '';
    if (/\b16\d{3}\b/.test(iface)) s += 100;
    if (/[-_](forever|camelot)$/.test(name)) s += 50;
    if (name === folder) s += 20;
    if (/[-_](vanilla|classic)$/.test(name)) s += 10;
    if (/[-_](mainline|tbc|bcc|wrath|cata|mists)$/.test(name)) s -= 10;
    return s;
  };
  return tocs.map(f => [f, score(f)]).sort((a, b) => b[1] - a[1])[0][0];
}
module.exports.pickToc = pickToc;
// Every addon you could load: the app's Addons folder, plus every addon installed in the game
// (Forever's Interface\AddOns, Blizzard's own left out): { name, dir, title, version, where }.
function allAddons(hintDirs = []) {
  const out = [], seen = new Set();
  const addOne = (dir, name, where) => {
    let real = dir;
    try { real = fs.realpathSync(dir).toLowerCase(); } catch (e) {}
    if (seen.has(real)) return;
    let toc;
    try { toc = pickToc(dir); } catch (e) { return; }
    if (!toc) return;
    seen.add(real);
    const text = fs.readFileSync(path.join(dir, toc), 'utf8');
    const meta = k => ((text.match(new RegExp('^## ' + k + ':\\s*(.+)$', 'm')) || [])[1] || '').trim();
    out.push({ name, dir, title: meta('Title').replace(/\|c[0-9a-f]{8}|\|r|\|T[^|]*\|t/gi, '').trim() || name, version: meta('Version') || '', where });
  };
  for (const a of listAddons()) addOne(a.dir, a.name, 'Addons folder');
  let root = null;
  try { root = require('./apidocs.js').gameRoot(hintDirs.length ? hintDirs : listAddons().map(a => a.dir)); } catch (e) {}
  const gameDir = root && path.join(root, '_forever_', 'Interface', 'AddOns');
  if (gameDir && fs.existsSync(gameDir)) {
    for (const name of fs.readdirSync(gameDir)) if (!/^Blizzard_/i.test(name)) addOne(path.join(gameDir, name), name, 'WoW Forever');
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}
// Every addon in the Addons folder: { name, dir, title, version, test, linked }.
function listAddons() {
  if (!fs.existsSync(ADDONS)) return [];
  const tests = addonTests();
  return fs.readdirSync(ADDONS).map(name => {
    const dir = path.join(ADDONS, name);
    let toc;
    try { toc = pickToc(dir); } catch (e) { return null; }
    if (!toc) return null;
    const text = fs.readFileSync(path.join(dir, toc), 'utf8');
    const meta = k => ((text.match(new RegExp('^## ' + k + ':\\s*(.+)$', 'm')) || [])[1] || '').trim();
    let linked = false;
    try { linked = fs.lstatSync(dir).isSymbolicLink() || fs.realpathSync(dir) !== dir; } catch (e) {}
    return { name, dir, title: meta('Title').replace(/\|c[0-9a-f]{8}|\|r/gi, '') || name, version: meta('Version') || '?', test: tests[name] || null, linked };
  }).filter(Boolean);
}

// Load the fake game and the addon(s). Returns what the run and live modes need.
// One addon: its test folder (from opts.test or addons.json), or the generic game. Several: the
// generic game, each addon with its own namespace, loaded in the order given.
let FONT_LUA = null, GS_LUA = null, GC_LUA = null;
// Blizzard's shared UI files the generic fake game runs, in load order (paths under
// apidocs\ui\Interface\AddOns, downloaded by apidocs.js).
const BLIZZARD_UI = [
  'Blizzard_FrameXMLBase/Constants.lua', 'Blizzard_FrameXMLBase/Shared/Constants.lua', 'Blizzard_FrameXMLBase/Camelot/Constants.lua',
  'Blizzard_SharedXMLBase/Mixin.lua', 'Blizzard_SharedXMLBase/TableUtil.lua', 'Blizzard_SharedXMLBase/FunctionUtil.lua',
  'Blizzard_SharedXMLBase/MathUtil.lua', 'Blizzard_SharedXMLBase/Flags.lua', 'Blizzard_SharedXMLBase/EnumUtil.lua',
  'Blizzard_SharedXMLBase/Color.lua', 'Blizzard_SharedXMLBase/CallbackRegistry.lua', 'Blizzard_SharedXMLBase/CallbackRegistrant.lua',
  'Blizzard_SharedXMLBase/GlobalCallbackRegistry.lua', 'Blizzard_SharedXMLBase/SecureTypes.lua', 'Blizzard_SharedXMLBase/FrameUtil.lua', 'Blizzard_SharedXMLBase/ProxyUtil.lua', 'Blizzard_SharedXMLBase/Pools.lua',
  'Blizzard_SharedXMLBase/AnchorUtil.lua', 'Blizzard_SharedXMLBase/TextureUtil.lua', 'Blizzard_SharedXMLBase/Rectangle.lua',
  'Blizzard_SharedXMLBase/Event.lua', 'Blizzard_SharedXMLBase/TimerUtil.lua', 'Blizzard_SharedXMLBase/TimedCallback.lua',
  'Blizzard_SharedXMLBase/ObjectUpdater.lua', 'Blizzard_SharedXMLBase/LocaleUtil.lua', 'Blizzard_SharedXMLBase/ErrorUtil.lua',
  'Blizzard_SharedXMLBase/AddOnUtil.lua', 'Blizzard_SharedXMLBase/FrameFactory.lua', 'Blizzard_SharedXMLBase/TaggableObject.lua',
  'Blizzard_SharedXMLBase/ButtonStateBehavior.lua', 'Blizzard_SharedXMLBase/RegionLayoutManager.lua',
  'Blizzard_SharedXML/Mainline/SoundKitConstants.lua', 'Blizzard_SharedXML/Mainline/Sound.lua', // SOUNDKIT, PlaySound = C_Sound.PlaySound
  'Blizzard_SharedXML/TimeUtil.lua', 'Blizzard_SharedXML/FormattingUtil.lua', 'Blizzard_SharedXML/NineSlice.lua',
  'Blizzard_SharedXML/Mainline/NineSliceLayouts.lua', 'Blizzard_SharedXML/SharedTooltipTemplates.lua',
  'Blizzard_SharedXML/Mainline/UIDropDownMenu.lua', '@dropdown-lists.lua', 'Blizzard_SharedXML/EventUtil.lua',
  // The modern menu system (Menu, MenuUtil.CreateContextMenu...), as Blizzard_Menu.toc loads it on Forever.
  'Blizzard_Menu/MenuConstants.lua', 'Blizzard_Menu/Mainline/MenuConstants.lua', 'Blizzard_Menu/MenuVariants.lua',
  'Blizzard_Menu/Mainline/MenuVariants.lua', 'Blizzard_Menu/Compositor.lua', 'Blizzard_Menu/Menu.lua',
  'Blizzard_Menu/DropdownButton.lua', 'Blizzard_Menu/MenuTemplates.lua', 'Blizzard_Menu/Mainline/MenuTemplates.lua',
  'Blizzard_Menu/MenuUtil.lua',
  // The ScrollBox system (CreateScrollBoxListLinearView, CreateDataProvider, ScrollUtil, scroll bars)
  // in Blizzard_SharedXML.toc order, then stand-ins for its XML templates (generic\scrollbox.lua).
  'Blizzard_SharedXMLBase/TemplateInfoCache.lua', 'Blizzard_SharedXML/Mainline/InputUtil.lua', 'Blizzard_SharedXML/InputUtil.lua',
  'Blizzard_SharedXML/Shared/Frame/EventFrame.lua', 'Blizzard_SharedXML/Shared/Frame/EventButton.lua',
  'Blizzard_SharedXML/DataProvider.lua', 'Blizzard_SharedXML/IndexRangeDataProvider.lua', 'Blizzard_SharedXML/TreeListDataProvider.lua',
  'Blizzard_SharedXML/Interpolator.lua',
  'Blizzard_SharedXML/Shared/Scroll/ScrollUtil.lua', 'Blizzard_SharedXML/Shared/Scroll/ScrollController.lua',
  'Blizzard_SharedXML/Shared/Scroll/ScrollBoxPadding.lua', 'Blizzard_SharedXML/Shared/Scroll/ScrollBoxViewUtil.lua',
  'Blizzard_SharedXML/Shared/Scroll/ScrollBoxStride.lua', 'Blizzard_SharedXML/Shared/Scroll/ScrollBoxView.lua',
  'Blizzard_SharedXML/Shared/Scroll/ScrollBoxListView.lua', 'Blizzard_SharedXML/Shared/Scroll/ScrollBoxLinearView.lua',
  'Blizzard_SharedXML/Shared/Scroll/ScrollBoxBiaxalView.lua', 'Blizzard_SharedXML/Shared/Scroll/ScrollBoxTreeView.lua',
  'Blizzard_SharedXML/Shared/Scroll/ScrollBoxSequenceView.lua', 'Blizzard_SharedXML/Shared/Scroll/ScrollBoxGridView.lua',
  'Blizzard_SharedXML/Shared/Scroll/ScrollBox.lua', 'Blizzard_SharedXML/Shared/Scroll/ScrollBar.lua',
  'Blizzard_SharedXML/Shared/Scroll/ScrollTemplates.lua', 'Blizzard_SharedXML/Shared/Scroll/TrimScrollBar.lua',
  'Blizzard_SharedXML/Shared/Scroll/MinimalScrollBar.lua', '@scrollbox.lua',
  // Item buttons (ItemButtonMixin, SetItemButtonTexture...) and the icon selector's SelectorMixin,
  // for the template stand-ins in generic	emplates.lua.
  'Blizzard_ItemButton/Shared/ItemButtonTemplate.lua', 'Blizzard_ItemButton/Mainline/ItemButtonTemplate.lua',
  'Blizzard_SharedXML/Shared/Selector/Blizzard_SelectorUI.lua', 'Blizzard_SharedXML/Shared/Selector/Blizzard_ScrollBoxSelector.lua',
  // ChatFrameUtil (InsertLink, OpenChat...), as Blizzard_ChatFrameBase.toc loads it on Forever.
  'Blizzard_ChatFrameBase/Shared/ChatFrameConstants.lua', 'Blizzard_ChatFrameBase/Shared/ChatFrameUtil.lua',
  'Blizzard_ChatFrameBase/Mainline/ChatFrameUtilOverrides.lua', 'Blizzard_ChatFrameBase/Camelot/ChatFrameUtilOverrides.lua',
  // ItemLocation (ItemLocation:CreateFromBagAndSlot...), from Blizzard_ObjectAPI.
  'Blizzard_ObjectAPI/Mainline/ItemLocation.lua',
  // The money input boxes' mixins (LargeMoneyInputFrameMixin...), from Blizzard_MoneyFrame.
  'Blizzard_MoneyFrame/Shared/MoneyInputFrame.lua', 'Blizzard_MoneyFrame/Mainline/MoneyInputFrame.lua',
  // The Settings API (Options > AddOns) on a small stand-in for the panel itself.
  '@settings-panel.lua',
  'Blizzard_Settings_Shared/Blizzard_Category.lua', 'Blizzard_Settings_Shared/Blizzard_Setting.lua',
  'Blizzard_Settings_Shared/Blizzard_SettingsLayouts.lua', 'Blizzard_Settings_Shared/Blizzard_Settings.lua',
  'Blizzard_Settings_Shared/Blizzard_SettingsInbound.lua', 'Blizzard_Settings_Shared/Blizzard_SettingsRegistrar.lua',
  // The game's own windows (bags, spellbook and talents, map and quest log, Friends, game menu) as
  // stand-ins, with Blizzard's Escape handling, the map's data provider base (MapCanvasDataProviderMixin)
  // and PlayerSpellsUtil running on them.
  'Blizzard_GameMenuEsc/Blizzard_GameMenuEsc.lua', 'Blizzard_MapCanvas/MapCanvas_DataProviderBase.lua', '@game-panels.lua', 'Blizzard_FrameXMLUtil/Mainline/PlayerSpellsUtil.lua',
  // The windows you open at an NPC (bank, vendor, mailbox, Auction House) and the character
  // window, opened through Blizzard's PlayerInteractionFrameManager like in game.
  'Blizzard_UIPanels_Game/Shared/PlayerInteractionFrameManager.lua', '@game-windows.lua',
];
const xmlui = require('./xmlui.js');
const tocRules = require('./toc-rules.js');
// WoW's Lua 5.1 reads an unknown escape in a quoted string ("[\(", "\x") as the letter itself;
// fengari's 5.3 refuses to load the file. Only files that have one are rewritten.
function lua51Escapes(src) {
  if (!/\\[^abfnrtv\\"'\r\n0-9]/.test(src)) return src;
  let out = '', i = 0, changed = false;
  const n = src.length;
  const longEnd = j => { const m = /^\[(=*)\[/.exec(src.slice(j, j + 64)); if (!m) return -1; const e = src.indexOf(']' + m[1] + ']', j); return e < 0 ? n : e + m[1].length + 2; };
  while (i < n) {
    const c = src[i];
    if (c === '-' && src[i + 1] === '-') {
      let j = longEnd(i + 2);
      if (j < 0) { j = src.indexOf('\n', i); if (j < 0) j = n; }
      out += src.slice(i, j); i = j; continue;
    }
    if (c === '[') { const j = longEnd(i); if (j > 0) { out += src.slice(i, j); i = j; continue; } }
    if (c === '"' || c === "'") {
      let j = i + 1, s = c;
      while (j < n && src[j] !== c && src[j] !== '\n') {
        if (src[j] === '\\' && j + 1 < n) {
          const d = src[j + 1];
          if (/[abfnrtv\\"'\r\n0-9]/.test(d)) s += '\\' + d; else { s += d; changed = true; }
          j += 2; continue;
        }
        s += src[j++];
      }
      out += s + (j < n ? src[j] : ''); i = j + 1; continue;
    }
    out += c; i++;
  }
  return changed ? out : src;
}
// Every "## Key: value" line of a .toc (X-... keys too), for GetAddOnMetadata, as Lua table fields.
const tocMeta = toc => [...toc.matchAll(/^##[ \t]*([\w-]+)[ \t]*:[ \t]*([^\r\n]*?)[ \t\r]*$/gm)]
  .filter(m => m[1] !== 'Version' && m[1] !== 'Title').map(m => `[${JSON.stringify(m[1])}] = ${JSON.stringify(m[2])}, `).join('');
function boot(opts) {
  const { lua, lauxlib, lualib, to_luastring } = loadFengari();
  let dirs = (opts.addons || [opts.addon]).map(findAddon);
  const depProblems = [];
  const testDir0 = dirs.length === 1 ? (opts.test || addonTests()[path.basename(dirs[0])] || GENERIC) : GENERIC;
  // Like the game: an addon's required dependencies (## Dependencies / ## RequiredDeps / ## Dep...)
  // load before it, found among the installed addons; missing ones are reported. Not for addons
  // with their own test folder (those bring their own fakes).
  if (testDir0 === GENERIC) {
    let known = null;
    const out = [], seen = new Set();
    const add = (dir, chain) => {
      const key = dir.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      const tocName = pickToc(dir);
      const text = tocName ? fs.readFileSync(path.join(dir, tocName), 'utf8') : '';
      const deps = [];
      // [ \t] not \s: an empty "## RequiredDeps:" must not take the next line as its value
      for (const m of text.matchAll(/^##[ \t]*(?:Dependencies|RequiredDeps|Dep\w*)[ \t]*:[ \t]*(.+)$/gmi)) deps.push(...m[1].split(',').map(s => s.trim()).filter(Boolean));
      for (const d of deps) {
        if (/^Blizzard_/i.test(d)) continue;
        known = known || allAddons(dirs);
        const hit = known.find(k => k.name.toLowerCase() === d.toLowerCase());
        if (hit) add(hit.dir, chain.concat(path.basename(dir)));
        else depProblems.push(`${path.basename(dir)} needs ${d}, which isn't installed (install it, or check its .toc's dependencies)`);
      }
      // ## OptionalDeps that are loading too go first, like in game (Questie after QuestieDB)
      for (const m of text.matchAll(/^##[ \t]*OptionalDeps[ \t]*:[ \t]*(.+)$/gmi)) {
        for (const d of m[1].split(',').map(s => s.trim().toLowerCase()).filter(Boolean)) {
          const hit = dirs.find(x => path.basename(x).toLowerCase() === d);
          if (hit) add(hit, chain.concat(path.basename(dir)));
        }
      }
      out.push(dir);
    };
    for (const d of dirs) add(d, []);
    dirs = out;
  }
  const single = dirs.length === 1;
  const testDir = single ? testDir0 : GENERIC;
  const config = Object.assign({ mocks: [], scenario: 'scenario.lua', env: false },
    JSON.parse(fs.readFileSync(path.join(testDir, 'addonmock.json'), 'utf8')), opts.config || {});
  const addons = dirs.map(dir => {
    const tocName = pickToc(dir);
    if (!tocName) throw new Error('no .toc in ' + dir);
    const toc = fs.readFileSync(path.join(dir, tocName), 'utf8');
    const meta = k => ((toc.match(new RegExp('^## ' + k + ':\\s*(.+)$', 'm')) || [])[1] || '').trim();
    // The game names an addon by its folder (Questie, even when it loads Questie_Forever.toc).
    const name = (single && config.addon) || path.basename(dir);
    return { dir, toc, name, version: meta('Version') || '?', title: meta('Title').replace(/\|c[0-9a-f]{8}|\|r/gi, '') || name };
  });
  const version = single ? addons[0].version : addons.map(a => `${a.name} ${a.version}`).join(', ');
  const title = single ? (config.title || addons[0].title) : addons.map(a => a.title).join(' + ');

  const L = lauxlib.luaL_newstate(); lualib.luaL_openlibs(L);
  // The game gives addons no files, processes or modules. fengari does (os.execute runs a real shell command), so
  // take those away before anything is loaded: addons from other people run here.
  if (lauxlib.luaL_dostring(L, to_luastring(
    'os = { time = os.time, date = os.date, difftime = os.difftime, clock = os.clock } ' +
    'io, package, require, dofile, loadfile = nil, nil, nil, nil, nil')) !== 0) {
    throw new Error('could not close the host access: ' + lua.lua_tojsstring(L, -1));
  }
  // C_EncodingUtil's compression (generic\encoding.lua): node's zlib, like the game's.
  // MOCK_ZLIB(true|false, data, method 0 deflate / 1 zlib / 2 gzip, level 0 default / 1 speed / 2 size)
  lua.lua_pushjsfunction(L, L => {
    const pack = lua.lua_toboolean(L, 1), src = Buffer.from(lauxlib.luaL_checklstring(L, 2));
    const method = lauxlib.luaL_optinteger(L, 3, 0), level = lauxlib.luaL_optinteger(L, 4, 0);
    const zlib = require('zlib');
    const opt = { level: level === 1 ? 1 : level === 2 ? 9 : -1 };
    let out;
    try {
      out = pack ? (method === 1 ? zlib.deflateSync(src, opt) : method === 2 ? zlib.gzipSync(src, opt) : zlib.deflateRawSync(src, opt))
        : (method === 1 ? zlib.inflateSync(src) : method === 2 ? zlib.gunzipSync(src) : zlib.inflateRawSync(src));
    } catch (e) { return lauxlib.luaL_error(L, to_luastring('Failed to ' + (pack ? 'compress' : 'decompress') + ' string: ' + e.message)); }
    lua.lua_pushlstring(L, new Uint8Array(out), out.length);
    return 1;
  });
  lua.lua_setglobal(L, to_luastring('MOCK_ZLIB'));
  const exec = (code, name) => {
    const fail = () => { const msg = lua.lua_tojsstring(L, -1); lua.lua_pop(L, 1); throw new Error(msg); };
    if (lauxlib.luaL_loadbuffer(L, to_luastring(code), null, to_luastring('@' + name)) !== 0) fail();
    if (lua.lua_pcall(L, 0, 0, 0) !== 0) fail();
  };
  // Test scripts (scenario, live start) run with their own globals table on top of the game's:
  // there ALL is the fake game's frame list (addons still see Blizzard's ALL = "All"); anything a
  // test script sets still lands in the game's globals.
  const execTest = (code, name) => {
    exec('__TEST_ENV = setmetatable({ ALL = rawget(_G, "MOCK_FRAMES") or rawget(_G, "ALL"), debug = rawget(_G, "MOCK_DEBUG") or rawget(_G, "debug") }, { __newindex = function(_, k, v) for _, e in ipairs(rawget(_G, "MOCK_ENVS") or {}) do if rawget(e, k) ~= nil then rawset(e, k, v) return end end _G[k] = v end, __index = function(_, k) for _, e in ipairs(rawget(_G, "MOCK_ENVS") or {}) do local v = rawget(e, k) if v ~= nil then return v end end return _G[k] end })', 'test env');
    // test scripts' chunk names: an EditBox SetText called straight from one counts as typing (frames.lua)
    exec(`MOCK_TEST_CHUNKS = MOCK_TEST_CHUNKS or {}; MOCK_TEST_CHUNKS[${JSON.stringify('@' + name)}] = true`, 'test chunks');
    const fail = () => { const msg = lua.lua_tojsstring(L, -1); lua.lua_pop(L, 1); throw new Error(msg); };
    if (lauxlib.luaL_loadbuffer(L, to_luastring(code), null, to_luastring('@' + name)) !== 0) fail();
    lua.lua_getglobal(L, to_luastring('__TEST_ENV'));
    lua.lua_setupvalue(L, -2, 1);
    if (lua.lua_pcall(L, 0, 0, 0) !== 0) fail();
  };
  const setString = (name, value) => { lua.lua_pushstring(L, to_luastring(String(value))); lua.lua_setglobal(L, to_luastring(name)); };
  const getString = name => { lua.lua_getglobal(L, to_luastring(name)); const s = lua.lua_isstring(L, -1) ? lua.lua_tojsstring(L, -1) : ''; lua.lua_pop(L, 1); return s; };

  setString('TOC_VERSION', addons[0].version);
  exec('MOCK_RUN = ' + (opts.run && opts.run.length ? '{ ' + opts.run.map(c => JSON.stringify(c)).join(', ') + ' }' : 'nil'), 'run');
  setString('TOC_TITLE', addons[0].title);
  setString('ADDON_NAME', addons[0].name);
  exec(`LOADED_ADDONS = { ${addons.map(a => JSON.stringify(a.name)).join(', ')} }
ADDON_META = { ${addons.map(a => `[${JSON.stringify(a.name)}] = { ${tocMeta(a.toc)}Version = ${JSON.stringify(a.version)}, Title = ${JSON.stringify(a.title)} }`).join(', ')} }`, 'addons');
  // The generic game knows Forever's API from its docs (apidocs.js), when they've been downloaded.
  let apiBuild = null;
  if (config.learnMissing) {
    const idx = require('./apidocs.js').indexFile();
    if (idx) {
      try {
        exec(fs.readFileSync(idx, 'utf8'), 'forever-api.lua');
        exec('MOCK_API_BUILD = MOCK_API and MOCK_API.build or ""', 'build');
        apiBuild = getString('MOCK_API_BUILD') || null;
      } catch (e) { console.log('API docs not loaded: ' + e.message); }
    }
  }
  // The game fonts' real letter widths (from your install), so text measures and wraps like the
  // page draws it. Read once per run.
  if (opts.art !== false) {
    if (FONT_LUA === null) {
      try { FONT_LUA = new (require('./gameart.js').GameArt)(dirs).fontWidthsLua(); } catch (e) { FONT_LUA = 'MOCK_FONT_WIDTHS = nil'; }
    }
    exec(FONT_LUA, 'font-widths');
  }
  // Blizzard's global strings (27,000+, from the install's GlobalStrings table), so addons that use
  // ITEM_QUALITY0_DESC, BAG_NAME_BACKPACK and the like get the real text.
  if (GS_LUA === null) {
    try { GS_LUA = new (require('./gameart.js').GameArt)(dirs).globalStringsLua(); } catch (e) { GS_LUA = ''; }
  }
  if (GS_LUA) { try { exec(GS_LUA, 'globalstrings.lua'); } catch (e) { console.log('global strings not loaded: ' + e.message); } }
  // Blizzard's named UI colors (TOOLTIP_DEFAULT_COLOR...) from the install's GlobalColor table:
  // C_UIColor.GetColors answers them and Blizzard's Color.lua makes the globals, like in game.
  if (GC_LUA === null) {
    try { GC_LUA = new (require('./gameart.js').GameArt)(dirs).globalColorsLua(); } catch (e) { GC_LUA = ''; }
  }
  if (GC_LUA) { try { exec(GC_LUA, 'globalcolors.lua'); } catch (e) { console.log('UI colors not loaded: ' + e.message); } }
  // What a test folder's own mocks set (a PlaySound that counts sounds...) wins over Blizzard's code below.
  exec('__MOCK_PRE = {} for k, v in pairs(_G) do __MOCK_PRE[k] = v end', 'pre-mocks');
  for (const m of config.mocks) exec(fs.readFileSync(path.join(testDir, m), 'utf8'), m);
  // (only a real test folder: the generic game's own mocks are meant to give way to Blizzard's code)
  exec(testDir === GENERIC ? '__MOCK_OWN = {} __MOCK_PRE = nil' : '__MOCK_OWN = {} for k, v in pairs(_G) do if __MOCK_PRE[k] ~= v and k ~= "__MOCK_PRE" then __MOCK_OWN[k] = v end end __MOCK_PRE = nil', 'test mocks');
  // The generic game also runs Blizzard's own shared UI code (downloaded with the API docs), so
  // addons get the real Mixin, pools, callback registries, formatters, NineSlice, dropdowns...
  // Each file runs on its own (one failing can't stop the rest); the fake game's own versions of
  // CreateFrame and the like are kept.
  let blizzardUi = 0;
  if (config.learnMissing) {
    const ui = path.join(HOME, 'apidocs', 'ui', 'Interface', 'AddOns');
    const keep = 'local __keep = { CreateFrame = CreateFrame, Rect = Rect, print = print, GameTooltip = GameTooltip, UIParent = UIParent } for k, v in pairs(__MOCK_OWN or {}) do __keep[k] = v end';
    const restore = 'for k, v in pairs(__keep) do _G[k] = v end';
    for (const f of BLIZZARD_UI) {
      const file = f.startsWith('@') ? path.join(__dirname, 'generic', f.slice(1)) : path.join(ui, ...f.split('/'));
      if (!fs.existsSync(file)) continue;
      setString('__SRC', fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
      const run = `local fn, err = load(__SRC, "@Blizzard/${f}")
local ok = fn ~= nil
if fn then ok, err = pcall(fn, "${f.split('/')[0]}", {}) end
if not ok then MOCK_UI_FAILED = (MOCK_UI_FAILED or "") .. ${JSON.stringify(f)} .. ": " .. tostring(err) .. "\\n" end`;
      // Our own '@' files are part of the fake game: what they set (fire, ShowUIPanel...) is kept
      // over later Blizzard files, like the test mocks.
      const mine = f.startsWith('@');
      const before = 'local __pre = {} for k, v in pairs(_G) do __pre[k] = v end';
      const own = '__MOCK_OWN = __MOCK_OWN or {} for k, v in pairs(_G) do if __pre[k] ~= v then __MOCK_OWN[k] = v end end';
      try { exec(`${keep}\n${mine ? before : ''}\n${run}\n${mine ? own : restore}`, 'Blizzard UI'); blizzardUi++; } catch (e) {}
    }
    // ADDONMOCK_DEBUG_UI=1 lists the Blizzard files that failed to run (they're skipped quietly).
    if (process.env.ADDONMOCK_DEBUG_UI) { const failed = getString('MOCK_UI_FAILED'); console.log(failed ? 'Blizzard UI files that failed:\n' + failed : 'Blizzard UI files: all ran'); }
    // What the Forever client itself sets up next: project and expansion constants, colors, fonts.
    try { exec(fs.readFileSync(path.join(__dirname, 'generic', 'after-ui.lua'), 'utf8'), 'after-ui.lua'); } catch (e) { console.log('after-ui.lua: ' + e.message); }
    // What the game does at startup with that code: EventRegistry takes any event name.
    try { exec('if EventRegistry and rawget(EventRegistry, "OnLoad") and not rawget(EventRegistry, "frameEventFrame") then pcall(EventRegistry.OnLoad, EventRegistry) end', 'ui start'); } catch (e) {}
    // Stand-ins Blizzard's code needed aren't the addon's: the lists start after them.
    try { exec('MOCK_MISSING_SKIP = MOCK_MISSING_ORDER and #MOCK_MISSING_ORDER or 0', 'skip'); } catch (e) {}
  }
  exec(fs.readFileSync(path.join(__dirname, 'preview.lua'), 'utf8'), 'preview.lua');
  // Like WoW, addons don't get Lua's debug library (only debugstack and the like); the fake game's
  // files keep their own reference and test scripts get it through their environment.
  exec('MOCK_DEBUG = MOCK_DEBUG or debug; debug = nil', 'no debug');

  const problems = [...depProblems], files = [];
  for (const addon of addons) {
    // This addon's name and namespace: NS (and ns, ns.env for setfenv-style addons). Each addon
    // gets its own; the last one loaded stays as NS for scenarios (one addon = its own).
    setString('ADDON_NAME', addon.name);
    setString('TOC_VERSION', addon.version);
    setString('TOC_TITLE', addon.title);
    exec(single ? `NS = NS or {}; ns = NS; ns.env = ns.env or setmetatable({ ADDON = ADDON_NAME, ns = ns }, { __index = _G })`
      : `NS = {}; ns = NS; ns.env = setmetatable({ ADDON = ADDON_NAME, ns = ns }, { __index = _G }); ADDON_NS = ADDON_NS or {}; ADDON_NS[ADDON_NAME] = NS`, 'ns');
    // .lua files, and the Script files of .xml files (libraries run global), in toc order.
    const list = [];
    // An xml file, in order: its <Script file="..."/> files, inline <Script> code, <Include file="..."/>
    // xml files, and its frames, templates and fonts (built by generic\xml.lua).
    const addXml = (file, depth) => {
      if (depth > 8 || !fs.existsSync(path.join(addon.dir, file))) return;
      const ui = xmlui.parseXml(fs.readFileSync(path.join(addon.dir, file), 'utf8'));
      let group = null;
      for (const n of ui.c) {
        if ((n.t === 'Script' || n.t === 'Include') && n.a.file) {
          group = null;
          const sub = path.posix.join(path.posix.dirname(file), n.a.file.replace(/\\/g, '/'));
          // <Include> usually names another xml file, but the game also runs a .lua named there.
          if (n.t === 'Include' && !/\.lua$/i.test(sub)) addXml(sub, depth + 1);
          else list.push({ file: sub, global: true });
        } else if (n.t === 'Script') { group = null; if (n.x && n.x.trim()) list.push({ file, global: true, code: n.x }); }
        else if (n.t !== 'Include') {
          if (!group) { group = { file, xml: [] }; list.push(group); }
          group.xml.push(n);
        }
      }
    };
    for (const line of addon.toc.split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'))) {
      // Like the game: a file line may end in [AllowLoadGameType a, b] / [ExcludeLoadGameType a, b] /
      // [AllowLoad Game|Glue|Both] directives (toc-rules.js: Forever is "camelot" and "mainline").
      const { file, load } = tocRules.tocLine(line);
      if (!load || !file) continue;
      if (file.endsWith('.lua')) list.push({ file, global: false });
      else if (file.endsWith('.xml')) addXml(file, 0);
    }
    for (const { file, global, code, xml } of list) {
      const label = single ? file : `${addon.name}/${file}`;
      // An xml file's frames and templates (only in the generic game, which has generic\xml.lua).
      if (xml) {
        setString('__XML', 'return ' + xmlui.toLua({ c: xml }));
        try { exec(`if MockXmlLoad then local fn = assert(load(__XML, "@${label}")); MockXmlLoad(fn(), "${label}") end`, label); }
        catch (e) { problems.push(label + ': ' + e.message); }
        continue;
      }
      files.push({ file: label, global });
      // Like the game: a listed file that isn't there is reported and skipped; a UTF-8 byte-order
      // mark at the start (some editors add one) is dropped before Lua sees it.
      let src;
      try { src = code !== undefined ? code : fs.readFileSync(path.join(addon.dir, file), 'utf8'); }
      catch (e) { problems.push(`${label}: listed in the .toc but the file isn't there`); continue; }
      setString('__SRC', lua51Escapes(src.replace(/^﻿/, '')));
      // An explicit nil env would leave the chunk with no globals at all, so plain files get none.
      const loader = global || !config.env ? `load(__SRC, "@${label}")` : `load(__SRC, "@${label}", "t", ns.env)`;
      // learnMissing: a missing game API gets stubbed and the file runs again (generic\missing.lua).
      const runIt = config.learnMissing ? `local ok, e = MockCall("${label}", fn, ADDON_NAME, NS); if not ok then error(e, 0) end` : `fn(ADDON_NAME, NS)`;
      try { exec(`local fn, err = ${loader}; if not fn then error(err, 0) end; ${runIt}`, label); }
      catch (e) { problems.push(label + ': ' + (e.message == null || e.message === 'null' ? 'an error with no message (error(nil) or a table)' : e.message)); }
    }
  }
  let logo = null;
  if (config.logo) {
    const logoPath = path.resolve(testDir, config.logo);
    if (fs.existsSync(logoPath)) logo = `data:image/${/\.jpe?g$/i.test(logoPath) ? 'jpeg' : 'png'};base64,` + fs.readFileSync(logoPath).toString('base64');
  }
  const libs = files.filter(f => f.global).length;
  return { exec, execTest, setString, getString, config, files, libs, problems, title, version, logo, testDir, dirs, generic: testDir === GENERIC, apiBuild };
}

// The stand-ins, as { name, how: documented | unknown | nodocs, info }.
function missingLines(g) {
  try { g.exec('MISSING_LINES = MockMissingLines and MockMissingLines() or ""', 'missing'); } catch (e) { return []; }
  return g.getString('MISSING_LINES').split('\n').filter(Boolean).map(l => { const [name, how, info] = l.split('|'); return { name, how, info }; });
}

function page(data) {
  return fs.readFileSync(path.join(__dirname, 'preview-template.html'), 'utf8')
    .replace('/*DATA*/null', JSON.stringify(data).replace(/</g, '\\u003c'));
}

function run(opts) {
  const g = boot(opts);
  const problems = g.problems;
  try { g.execTest(fs.readFileSync(path.join(g.testDir, g.config.scenario), 'utf8'), g.config.scenario); }
  catch (e) { problems.push('scenario: ' + e.message); }
  for (const p of g.getString('OUTPUT_PROBLEMS').split('\n')) if (p) problems.push(p);
  g.exec('MISSING_OUT = MockMissingText and MockMissingText() or ""', 'missing');
  const missing = g.getString('MISSING_OUT');
  g.exec('PREVIEW_OUT = PreviewJSON()', 'out');
  const out = JSON.parse(g.getString('PREVIEW_OUT') || '{"scenes":[],"problems":[]}');
  out.problems = problems.concat(out.problems || []);
  out.version = g.version; out.title = g.title; out.logo = g.logo;
  // The real game art from the player's own install, put inside the page (it's a file on their PC).
  if (opts.art !== false) {
    const art = new (require('./gameart.js').GameArt)(g.dirs);
    for (const s of out.scenes) art.annotate(s.frames);
    const tpl = art.templateArt(), screen = art.screenArt(), frame = art.frameArt();
    const frameKeys = Object.values(frame).map(v => typeof v === 'string' ? v : v.key);
    const inl = art.inline(out.scenes, [...Object.values(tpl), ...Object.values(screen), ...frameKeys]);
    if (Object.keys(inl.images).length || Object.keys(inl.fonts).length) out.art = { tpl, screen, frame, bg: art.background(false), real: art.available(), ...inl };
    console.log(art.describe());
  }

  console.log(`${g.title} ${g.version}: ${g.files.length - g.libs} files${g.libs ? ` (+${g.libs} library)` : ''}, ${out.scenes.length} scenes`);
  if (opts.chat) console.log(g.getString('OUTPUT_CHAT'));
  for (const p of out.problems) console.log('PROBLEM ' + p);
  if (missing) {
    const lines = missingLines(g);
    const unknown = lines.filter(m => m.how === 'unknown');
    const docs = lines.filter(m => m.how === 'documented').length, ui = lines.filter(m => m.how === 'ui').length;
    console.log(g.apiBuild
      ? `Stand-ins: ${lines.length} (Forever ${g.apiBuild}: ${docs} in the API docs, ${ui} from Blizzard's UI code, ${unknown.length} not in Forever)`
      : `Stand-ins: ${lines.length} (Forever's API docs aren't downloaded yet: node src/addonmock.js update-docs)`);
    for (const m of unknown) console.log(`NOT IN FOREVER'S API: ${m.name}${m.info ? ' (' + m.info + ')' : ''}`);
    out.missing = missing;
  }
  console.log(`problems: ${out.problems.length}`);
  // The generic fake game is shared, so its page goes next to the addon's name in the current folder.
  const outFile = opts.out || (!g.generic ? path.join(g.testDir, 'ui-preview.html') : path.resolve(`${g.dirs.map(d => path.basename(d)).join('+')}-preview.html`));
  if (out.scenes.length) {
    fs.writeFileSync(outFile, page(out));
    console.log('wrote ' + outFile);
  }
  return out;
}

// Live: one fake game kept running; the page sends what you do and gets the new screen back.
// Watches the addon's folder: a changed file reloads the addon (like /reload), so the page shows
// the new code within a couple of seconds. POST /reload does the same by hand.
function live(opts) {
  const http = require('http');
  let g, loadedAt = 0, reloads = 0, lastChange = '', pageStamp = Date.now(), restartSelf = () => {}, watchAddons = () => {};
  const liveNotes = []; // shown in the page's Log
  const note = text => { liveNotes.push({ at: Date.now(), text }); if (liveNotes.length > 50) liveNotes.shift(); console.log(text); };
  const iconCache = new Map(), iconMissing = new Set();
  const ICONS = path.join(HOME, 'icons');
  const start = () => {
    g = boot(opts);
    if (g.config.live) {
      try { g.execTest(fs.readFileSync(path.join(g.testDir, g.config.live), 'utf8'), g.config.live); }
      catch (e) { g.problems.push('live start: ' + e.message); }
    }
    loadedAt = Date.now();
    for (const p of g.problems) console.log('PROBLEM ' + p);
  };
  const reload = why => {
    try { start(); } catch (e) { console.log('reload failed: ' + e.message); return; }
    reloads++;
    lastChange = why || 'by hand';
    g.exec(`CHAT[#CHAT + 1] = "|cffffd100[Addon Mockery Forever]|r Reloaded (${String(lastChange).replace(/["\\]/g, '')})"`, 'note');
    console.log(`reloaded (${lastChange})`);
  };
  start();
  // Forever's API docs (generic game only): downloaded if missing, checked for updates every 6
  // hours, and right away when the installed game is a different build than the docs. A change
  // reloads the game with the new docs.
  const checkDocs = async () => {
    if (!g.generic) return;
    const ad = require('./apidocs.js');
    const st = ad.readState();
    const game = ad.gameBuild(g.dirs), docs = ad.docsVersion(st.build);
    const differs = !!(game && docs && game !== docs);
    if (differs) note(`Your Forever is ${game}, the API docs are ${docs}: looking for newer docs`);
    const due = !ad.indexFile() || !st.checkedAt || Date.now() - st.checkedAt > 6 * 3600e3 || differs;
    if (!due) { note(`API docs: Forever ${st.build}${game ? (differs ? '' : ', same as your game') : ''}`); return; }
    if (!ad.indexFile()) note('Downloading Forever\'s API docs (once, a few MB)...');
    try {
      const r = await ad.update({});
      note(`API docs: Forever ${r.build}, ${r.status}${r.changed ? ` (${r.changed} files)` : ''}${game ? (ad.docsVersion(r.build) === game ? ', same as your game' : `; your game is ${game}`) : ''}`);
      if (r.changed) reload('Forever API docs updated');
    } catch (e) { note('Could not check the API docs: ' + e.message); }
  };
  if (opts.docs !== false) setTimeout(() => checkDocs(), 500);
  // The real game art and fonts, read from the player's own install as the page asks for them.
  const art = new (require('./gameart.js').GameArt)(opts.art === false ? [] : g.dirs);
  if (opts.art === false) art.root = null;
  note(art.describe());
  const startedAt = Date.now();
  // Get the first screen's art ready before the page shows it: the game screen, frames, buttons,
  // fonts, the atlas list, the background and the open windows' textures. The page shows a
  // loading bar until it's done; the terminal says how far along it is.
  let warming = { done: 0, total: 0, ready: !art.available() };
  if (art.available()) {
    setImmediate(() => {
      let frames = [];
      try { g.exec('LIVE_OUT = LiveState()', 'state'); frames = art.annotate(JSON.parse(g.getString('LIVE_OUT') || '{"frames":[]}').frames); } catch (e) {}
      art.fonts(); art.classicLoadingScreens();
      const keys = art.firstScreenKeys(frames);
      const bg = art.backgroundChoice();
      if (bg && bg.startsWith('classic:')) keys.push('c' + bg.slice(8));
      warming = { done: 0, total: keys.length, ready: false };
      console.log(`Getting your game's art ready (${keys.length} pictures)...`);
      let shown = 0;
      art.warm(keys, p => {
        warming = { ...p, ready: false };
        if (p.done - shown >= 20) { shown = p.done; console.log(`  ${p.done} of ${p.total}`); }
      }, () => { warming = { done: keys.length, total: keys.length, ready: true }; console.log('Game art ready.'); });
    });
  }
  const state = () => {
    g.exec('LIVE_OUT = LiveState()', 'state');
    const s = JSON.parse(g.getString('LIVE_OUT') || '{"frames":[]}');
    g.exec('MISSING_OUT = MockMissingText and MockMissingText() or ""', 'missing');
    const missing = g.getString('MISSING_OUT');
    // Missing APIs aren't problems: the fake game stood in for them. The page lists them apart.
    s.problems = g.problems.concat(s.problems || []);
    s.missing = missing ? missingLines(g) : [];
    art.annotate(s.frames);
    s.notes = liveNotes; s.apiBuild = g.apiBuild;
    s.warming = warming;
    // A screenshot taken since the game started (and not the background yet): the page offers it.
    const shot = art.available() ? art.newestScreenshot() : null;
    s.newShot = shot && shot.at > startedAt && art.backgroundChoice() !== 'shot:' + shot.name ? { id: 'shot:' + shot.name, name: shot.name } : null;
    s.bgIsShot = String(art.backgroundChoice() || '').startsWith('shot:');
    s.reloads = reloads; s.loadedAt = loadedAt; s.lastChange = lastChange; s.pageStamp = pageStamp;
    return s;
  };
  const call = (fn, args) => {
    args.forEach((a, i) => g.setString('__A' + (i + 1), a == null ? '' : a));
    const list = args.map((_, i) => '__A' + (i + 1)).join(', ');
    try { g.exec(`${fn}(${list})`, fn); } catch (e) { g.problems.push(fn + ': ' + e.message); }
  };
  // The loaded addons' folders: a changed file reloads (a linked addon is watched where it really
  // is). Addons loaded later from the page's list get watched then; ones no longer loaded are ignored.
  const watched = new Set();
  let timer = null;
  watchAddons = dirs => {
    if (opts.watch === false) return;
    for (const dir of dirs) {
      let real; try { real = fs.realpathSync(dir); } catch (e) { continue; }
      if (watched.has(real.toLowerCase())) continue;
      watched.add(real.toLowerCase());
      try {
        fs.watch(real, { recursive: true }, (_, file) => {
          if (!file || !/\.(lua|xml|toc)$/i.test(file)) return;
          if (!g.dirs.some(d => { try { return fs.realpathSync(d).toLowerCase() === real.toLowerCase(); } catch (e) { return false; } })) return;
          clearTimeout(timer);
          timer = setTimeout(() => reload(`${path.basename(dir)}/${String(file).replace(/\\/g, '/')} changed`), 300);
        });
      } catch (e) { console.log(`not watching ${dir}: ${e.message}`); }
    }
  };
  watchAddons(g.dirs);
  if (opts.watch !== false) {
    // Addon Mockery Forever itself: a changed page makes open pages reload (pageStamp), a changed fake-game
    // Lua file (preview.lua, generic\, the test folder's mocks) restarts the game.
    let selfTimer = null;
    const watchSelf = (folder, label) => {
      try {
        fs.watch(folder, { recursive: true }, (_, file) => {
          if (!file || /node_modules|launcher/i.test(file)) return;
          const name = String(file).replace(/\\/g, '/');
          if (/\.html$/i.test(name)) { pageStamp = Date.now(); console.log(`page changed (${name}); open pages reload`); return; }
          if (!/\.(lua|json)$/i.test(name)) return;
          clearTimeout(selfTimer);
          selfTimer = setTimeout(() => reload(`${label}/${name} changed`), 300);
        });
      } catch (e) { console.log(`not watching ${folder}: ${e.message}`); }
    };
    watchSelf(__dirname, 'Addon Mockery Forever');
    if (g.testDir !== GENERIC) watchSelf(g.testDir, 'test');
  }
  const data = { live: true, title: g.title, version: g.version, logo: g.logo, events: g.config.liveEvents || [], pageStamp,
    art: { tpl: art.templateArt(), screen: art.screenArt(), frame: art.frameArt(), real: art.available(), fonts: Object.fromEntries(art.fonts().map(n => [n, `/font/${n}.ttf`])) } };
  // The background is read per page load, so picking another one shows on the next reload.
  data.mcp = { script: path.join(__dirname, 'mcp.js').replace(/\\/g, '/') };
  const editorList = findEditors();
  const pageData = () => ({ ...data, pageStamp, editors: { list: editorList.map(e => ({ id: e.id, name: e.name })), current: (editorList.find(e => e.id === readSettings().editor) || editorList[0]).id }, art: { ...data.art, bg: art.background(true), bgs: art.backgrounds(), bgId: art.backgroundChoice() } });
  // Remote mode (--remote): everything needs the secret key, given once in the link (?key=...)
  // and then kept in a cookie. Meant for opening the page on your phone through a tunnel.
  const KEY = opts.remote ? require('crypto').randomBytes(18).toString('base64url') : null;
  const server = http.createServer((req, res) => {
    const send = (code, type, body) => { res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
    if (KEY) {
      const u = new URL(req.url, 'http://x');
      const cookie = /(?:^|;\s*)amkey=([^;]+)/.exec(req.headers.cookie || '');
      if (u.searchParams.get('key') === KEY) {
        u.searchParams.delete('key');
        res.writeHead(302, { 'Set-Cookie': `amkey=${KEY}; Path=/; HttpOnly; SameSite=Strict; Max-Age=86400`, Location: u.pathname + (u.search || ''), 'Cache-Control': 'no-store' });
        return res.end();
      }
      if (!cookie || cookie[1] !== KEY) return send(401, 'text/plain; charset=utf-8', 'Addon Mockery Forever is locked. Open the link with its key (it was printed when the remote mode started).');
    }
    if (req.method === 'GET' && (req.url === '/' || req.url.startsWith('/?'))) return send(200, 'text/html; charset=utf-8', page(pageData()));
    // The addons you could load (the page's Addons list), the loaded ones marked.
    if (req.method === 'GET' && req.url === '/addons') {
      const loaded = new Set(g.dirs.map(d => { try { return fs.realpathSync(d).toLowerCase(); } catch (e) { return d.toLowerCase(); } }));
      const list = allAddons(g.dirs).map(a => { let r = a.dir; try { r = fs.realpathSync(a.dir).toLowerCase(); } catch (e) {} return { ...a, loaded: loaded.has(r) }; });
      return send(200, 'application/json', JSON.stringify(list));
    }
    // One of your Forever screenshots, as the fake screen's background (only files in that folder).
    const shot = req.method === 'GET' && /^\/bgshot\/([^/]+)$/.exec(req.url);
    if (shot) {
      const file = art.screenshotFile(decodeURIComponent(shot[1]));
      if (!file) return send(404, 'text/plain', 'no screenshot');
      res.writeHead(200, { 'Content-Type': /png$/i.test(file) ? 'image/png' : 'image/jpeg', 'Cache-Control': 'max-age=604800' });
      return res.end(fs.readFileSync(file));
    }
    if (req.method === 'GET' && req.url === '/state') return send(200, 'application/json', JSON.stringify(state()));
    if (req.method === 'GET' && req.url === '/text') {
      // What's on screen as text: windows, clickable [ids], text boxes, checkboxes; then chat and problems.
      g.exec('LIVE_TEXT = LiveText()', 'text');
      const s = state();
      const body = [g.title + ' ' + g.version + (reloads ? ` (reloaded ${reloads}x, last: ${lastChange})` : ''), '',
        g.getString('LIVE_TEXT') || '(no windows open)', '', 'Chat:', ...(s.chat || []).map(c => '  ' + String(c).replace(/\|c[0-9a-f]{8}|\|r|\|H[^|]*\|h|\|h|\|T[^|]*\|t/gi, '')),
        '', 'Problems: ' + ((s.problems || []).length ? '' : 'none'), ...(s.problems || []).map(p => '  ' + p),
        ...((s.missing || []).length ? ['', `Game APIs the fake game stood in for (${s.missing.length}):`, ...s.missing.map(m => `  ${m.name}${m.how === 'unknown' ? " (NOT in Forever's API)" : ''}${m.info ? ': ' + m.info : ''}`)] : []),
        ...((s.notes || []).length ? ['', 'Notes:', ...s.notes.slice(-8).map(n => '  ' + n.text)] : [])].join('\n');
      return send(200, 'text/plain; charset=utf-8', body);
    }
    // Icons through here: same origin, so the page may put them in a screenshot. Each one is
    // fetched from Wowhead's icon CDN once and kept in AddonMockeryForever\icons (then in memory), so they
    // load fast and work offline after that.
    // Real game art (from the player's install, converted and cached in AddonMockeryForever\gameart).
    const tex = req.method === 'GET' && /^\/tex\/([A-Za-z0-9_-]+)\.png$/.exec(req.url);
    if (tex) {
      const buf = art.png(tex[1]);
      if (!buf) return send(404, 'text/plain', 'no texture');
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=604800' }); return res.end(buf);
    }
    const font = req.method === 'GET' && /^\/font\/([a-z]+)\.ttf$/.exec(req.url);
    if (font) {
      const buf = art.font(font[1]);
      if (!buf) return send(404, 'text/plain', 'no font');
      res.writeHead(200, { 'Content-Type': 'font/ttf', 'Cache-Control': 'max-age=604800' }); return res.end(buf);
    }
    const icon = req.method === 'GET' && /^\/icon\/([a-z0-9_]+)\.jpg$/i.exec(req.url);
    if (icon) {
      const name = icon[1].toLowerCase();
      const file = path.join(ICONS, name + '.jpg');
      const serve = buf => { res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=604800' }); res.end(buf); };
      if (iconCache.has(name)) return serve(iconCache.get(name));
      // The player's own install first (works offline, always this game version's icon).
      const own = art.key('Interface\\Icons\\' + name), ownPng = own && art.png(own);
      if (ownPng) { iconCache.set(name, ownPng); res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=604800' }); return res.end(ownPng); }
      if (fs.existsSync(file)) { const buf = fs.readFileSync(file); iconCache.set(name, buf); return serve(buf); }
      if (iconMissing.has(name)) return send(404, 'text/plain', 'no icon');
      fetch(`https://wow.zamimg.com/images/wow/icons/large/${name}.jpg`)
        .then(r => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
        .then(b => {
          const buf = Buffer.from(b);
          iconCache.set(name, buf);
          try { fs.mkdirSync(ICONS, { recursive: true }); fs.writeFileSync(file, buf); } catch (e) {}
          serve(buf);
        })
        .catch(() => { iconMissing.add(name); send(404, 'text/plain', 'no icon'); });
      return;
    }
    if (req.method !== 'POST') return send(404, 'text/plain', 'not found');
    let body = '';
    const limit = req.url === '/shot' ? 40e6 : 1e5;
    req.on('data', c => { body += c; if (body.length > limit) req.destroy(); });
    req.on('end', () => {
      let a = {};
      try { a = JSON.parse(body || '{}'); } catch (e) {}
      // A screenshot from the page: saved as AddonMockeryForever\screenshots\<addon>-<date>-<time>.png.
      if (req.url === '/shot') {
        const m = /^data:image\/png;base64,(.+)$/.exec(a.png || '');
        if (!m) return send(400, 'application/json', JSON.stringify({ error: 'no png' }));
        const dir = path.join(HOME, 'screenshots');
        fs.mkdirSync(dir, { recursive: true });
        const d = new Date(), pad = n => String(n).padStart(2, '0');
        const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
        const file = path.join(dir, `${g.dirs.map(x => path.basename(x)).join('+')}-${stamp}.png`);
        fs.writeFileSync(file, Buffer.from(m[1], 'base64'));
        console.log('screenshot: ' + file);
        return send(200, 'application/json', JSON.stringify({ file }));
      }
      // Open a file of the loaded addons (an error's file:line) or an addon's folder in your editor.
      if (req.url === '/open') {
        const editors = findEditors();
        const pick = editors.find(e => e.id === readSettings().editor) || editors[0];
        const roots = g.dirs.map(d => { try { return fs.realpathSync(d); } catch (e) { return d; } });
        if (a.folder) { openInEditor(pick.exe ? pick : null, roots[0] || g.dirs[0], 0); return send(200, 'application/json', '{"ok":true}'); }
        // Error labels look like "Source/x.lua", "Bagnon/../BagBrother/core/core.lua" or "...ther/core/core.lua".
        const rel = String(a.file || '').replace(/^\.\.\./, '').replace(/\\/g, '/');
        let found = null;
        for (const r of roots) {
          for (const base of [r, path.dirname(r)]) {
            const p = path.resolve(base, rel);
            if (fs.existsSync(p) && roots.some(x => p.toLowerCase().startsWith(path.dirname(x).toLowerCase()))) { found = p; break; }
          }
          if (found) break;
        }
        if (!found) {
          // A shortened path: find a file of the loaded addons that ends with it.
          const tail = rel.replace(/^[^/]*\//, '');
          const walk = d => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { const r = walk(p); if (r) return r; } else if (p.replace(/\\/g, '/').toLowerCase().endsWith(tail.toLowerCase())) return p; } return null; };
          for (const r of roots) { try { found = walk(r); } catch (e) {} if (found) break; }
        }
        if (!found) return send(404, 'application/json', JSON.stringify({ error: 'file not found: ' + rel }));
        openInEditor(pick.exe ? pick : null, found, Number(a.line) || 1);
        return send(200, 'application/json', JSON.stringify({ ok: true, file: found, editor: pick.name }));
      }
      if (req.url === '/editor') { const s = readSettings(); s.editor = a.id; writeSettings(s); return send(200, 'application/json', '{"ok":true}'); }
      // Load other addons (the page's Addons list): only folders from that list, then like /reload.
      if (req.url === '/load') {
        const known = allAddons(g.dirs);
        const dirs = (a.dirs || []).map(d => known.find(k => k.dir === d)).filter(Boolean).map(k => k.dir);
        if (!dirs.length) return send(400, 'application/json', '{"error":"pick at least one addon"}');
        const before = { addons: opts.addons, addon: opts.addon, test: opts.test };
        opts.addons = dirs; delete opts.addon; delete opts.test;
        try { start(); } catch (e) { Object.assign(opts, before); start(); return send(400, 'application/json', JSON.stringify({ error: e.message })); }
        art.addons = new Map(g.dirs.map(d => { let r = d; try { r = fs.realpathSync(d); } catch (e) {} return [path.basename(d).toLowerCase(), r]; }));
        art.keys.clear();
        watchAddons(g.dirs);
        reloads++; lastChange = 'loaded ' + dirs.map(d => path.basename(d)).join(', ');
        data.title = g.title; data.version = g.version; data.logo = g.logo; data.events = g.config.liveEvents || [];
        pageStamp = Date.now();
        note(`Loaded ${dirs.map(d => path.basename(d)).join(', ')}`);
        return send(200, 'application/json', JSON.stringify({ ok: true, pageStamp }));
      }
      // Pick the fake screen's background (see gameart.js backgrounds()); open pages reload.
      if (req.url === '/bg') {
        if (a.id !== 'plain' && !art.backgrounds().some(b => b.id === a.id)) return send(400, 'application/json', '{"error":"unknown background"}');
        art.setBackground(a.id); pageStamp = Date.now();
        return send(200, 'application/json', JSON.stringify({ ok: true, pageStamp }));
      }
      if (req.url === '/click') call('LiveClick', [a.id, a.button || 'LeftButton']);
      else if (req.url === '/type') call('LiveType', [a.id, a.text || '', a.enter ? '1' : '']);
      else if (req.url === '/cmd') call('LiveCommand', [a.line || '']);
      else if (req.url === '/escape') call('LiveEscape', []);
      else if (req.url === '/move') call('LiveMove', [a.id, Math.round(a.dx || 0), Math.round(a.dy || 0)]);
      else if (req.url === '/event') call('LiveEvent', [a.name || '']);
      else if (req.url === '/tick') call('LiveEvent', ['']);
      else if (req.url === '/reload') reload(a.why || 'by hand');
      else if (req.url === '/restart') { send(200, 'application/json', '{"restarting":true}'); return setTimeout(() => restartSelf(), 100); }
      else return send(404, 'text/plain', 'not found');
      send(200, 'application/json', JSON.stringify(state()));
    });
  });
  // The port: the one asked for, or (it's taken, and --strict-port isn't on) the next free one, up
  // to 20 further. The line "is running: <url>" says which; the launcher reads it.
  const first = opts.port || 8766;
  let port = first;
  const tryListen = () => server.listen(port, '127.0.0.1');
  server.on('error', e => {
    if (e.code === 'EADDRINUSE' && !opts.strictPort && port < first + 20) {
      console.log(`port ${port} is taken, trying ${port + 1}`);
      port++;
      return setTimeout(tryListen, 50);
    }
    console.log(e.code === 'EADDRINUSE' ? `port ${port} is in use (another live game running?)` : e.message);
    process.exit(1);
  });
  server.on('listening', () => {
    const url = `http://127.0.0.1:${port}/`;
    console.log(`${g.title} ${g.version} is running: ${url}  (Ctrl+C stops it)`);
    if (KEY) {
      console.log(`Remote mode: open ${url}?key=${KEY} (the key is needed everywhere, this PC too)`);
      startTunnel(port);
    }
    if (opts.open) openPage(KEY ? `${url}?key=${KEY}` : url);
  });
  // Remote mode: a Cloudflare quick tunnel (cloudflared, if it's in tools\ or on the PATH) gives a
  // public https link to this page without any port forwarding. The key still guards it.
  let tunnel = null;
  const startTunnel = async p => {
    const local = path.join(HOME, 'tools', 'cloudflared.exe');
    // First time: fetch Cloudflare's own cloudflared (from its GitHub releases) into tools\.
    if (!fs.existsSync(local) && process.platform === 'win32') {
      try {
        console.log('Getting cloudflared for the phone link (once, about 60 MB, from github.com/cloudflare/cloudflared)...');
        const r = await fetch('https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe');
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const buf = Buffer.from(await r.arrayBuffer());
        if (buf.length < 1e6 || buf.toString('latin1', 0, 2) !== 'MZ') throw new Error('that was not a program');
        fs.mkdirSync(path.dirname(local), { recursive: true });
        fs.writeFileSync(local, buf);
      } catch (e) { console.log(`Could not get cloudflared (${e.message}); trying one on the PATH.`); }
    }
    const exe = fs.existsSync(local) ? local : 'cloudflared';
    try {
      tunnel = require('child_process').spawn(exe, ['tunnel', '--no-autoupdate', '--url', `http://127.0.0.1:${p}`], { stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (e) { console.log('No tunnel (cloudflared not found): the key link works on this PC only.'); return; }
    let said = false;
    const look = d => {
      const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i.exec(String(d));
      if (m && !said) { said = true; console.log(`Phone link: ${m[0]}/?key=${KEY}`); note(`Phone link ready (see the terminal)`); }
    };
    tunnel.stdout.on('data', look); tunnel.stderr.on('data', look);
    tunnel.on('error', () => console.log('No tunnel (cloudflared not found): the key link works on this PC only.'));
    tunnel.on('exit', code => { if (!closing) console.log(`The tunnel stopped (${code}).`); tunnel = null; });
  };
  tryListen();

  // Always let go of the port: Ctrl+C, being stopped, the window closing, or the launcher that
  // started us going away (--parent).
  let closing = false;
  const shutdown = (why, code = 0) => {
    if (closing) return;
    closing = true;
    console.log(`stopping (${why}), freeing port ${port}`);
    if (tunnel) { try { tunnel.kill(); } catch (e) {} }
    server.close();
    if (server.closeAllConnections) server.closeAllConnections();
    setTimeout(() => process.exit(code), 300).unref();
  };
  // Restart Addon Mockery Forever (the page's button): exit code 75 means "start me again". Addon Mockery Forever.exe and
  // the MCP server (both pass --parent) do that. Run by hand, it starts its own replacement on the
  // same port once the port is free (without opening another browser tab).
  restartSelf = () => {
    if (closing) return;
    if (opts.parent) return shutdown('restart', 75);
    closing = true;
    console.log('restarting');
    server.close(() => {
      // its own process (detached), so it lives on after this one exits; its output goes to
      // AddonMockeryForever\addonmock-live.log
      const { spawn } = require('child_process');
      const args = process.argv.slice(1).filter(a => a !== '--open');
      const logFile = path.join(HOME, 'addonmock-live.log');
      const out = fs.openSync(logFile, 'a');
      const child = spawn(process.execPath, args, { detached: true, stdio: ['ignore', out, out], windowsHide: true });
      child.unref();
      console.log(`restarted as process ${child.pid} (its output: ${logFile})`);
      setTimeout(() => process.exit(0), 200);
    });
    if (server.closeAllConnections) server.closeAllConnections();
  };
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGBREAK', 'SIGHUP']) { try { process.on(sig, () => shutdown(sig)); } catch (e) {} }
  if (opts.parent) {
    setInterval(() => {
      try { process.kill(opts.parent, 0); } catch (e) { shutdown('the launcher closed'); }
    }, 1000).unref();
  }
  server.stop = shutdown;
  return server;
}

// The page in the default browser.
function openPage(url) {
  const { spawn } = require('child_process');
  if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
  else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
}

// Put an addon in the Addons folder: a link (directory junction) to where it is, or a copy.
// The original is never moved.
function linkAddon(from, copy) {
  const src = path.resolve(from);
  if (!fs.existsSync(src) || !fs.readdirSync(src).some(f => /\.toc$/i.test(f))) throw new Error(`${src} isn't an addon folder (no .toc)`);
  fs.mkdirSync(ADDONS, { recursive: true });
  const dest = path.join(ADDONS, path.basename(src));
  if (fs.existsSync(dest)) throw new Error(`${path.basename(src)} is already in ${ADDONS}`);
  if (copy) fs.cpSync(src, dest, { recursive: true, filter: s => !/[\\/]\.git([\\/]|$)/.test(s) });
  else fs.symlinkSync(src, dest, 'junction');
  return dest;
}

module.exports = { run, live, boot, listAddons, allAddons, linkAddon, findAddon, ADDONS };

// Command line:
//   addonmock list                          the addons in the Addons folder
//   addonmock link <addon folder> [--copy]  put one in the Addons folder (a link; --copy copies it)
//   addonmock <addon...> [--test folder] [flags]
//     addons by name (in Addons) or path; several load together in the generic fake game.
//     The old form "<addon folder> <test folder>" still works.
//   --test <folder>  the addon's test folder (default: addons.json, else the generic fake game)
//   --out <file>     where the preview page goes (test run)
//   --chat           print the chat after the run
//   --live [port]    run live instead (port defaults to 8766)
//   --open           live: open the page in the browser
//   --no-watch       live: don't reload when the addon's files change
//   --parent <pid>   live: stop (and free the port) when that process is gone (the launcher passes its own)
//   --strict-port    live: fail if the port is taken instead of using the next free one
//   --no-art         don't use the game's own art and fonts from your install (plain look)
//   --remote         live, locked with a secret key, plus a Cloudflare quick tunnel for a phone link
//   --run "/cmd"     generic test run: after logging in, run this slash command and snap what's open (repeatable;
//                    "event:toggle-bank" fires an event or sidebar action instead)
function parseArgs(argv) {
  const opts = { folders: [], chat: false, live: false, port: 8766, out: undefined, watch: true, open: false, copy: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out') { opts.out = argv[++i]; if (!opts.out) throw new Error('--out needs a file name'); }
    else if (a === '--test') { opts.test = argv[++i]; if (!opts.test) throw new Error('--test needs a folder'); }
    else if (a === '--chat') opts.chat = true;
    else if (a === '--no-watch') opts.watch = false;
    else if (a === '--no-art') opts.art = false;
    else if (a === '--remote') { opts.remote = true; opts.live = true; }
    else if (a === '--open') opts.open = true;
    else if (a === '--copy') opts.copy = true;
    else if (a === '--live') { opts.live = true; if (/^\d+$/.test(argv[i + 1] || '')) opts.port = Number(argv[++i]); }
    else if (a === '--parent') { opts.parent = Number(argv[++i]); if (!opts.parent) throw new Error('--parent needs a process id'); }
    else if (a === '--strict-port') opts.strictPort = true;
    else if (a === '--run') { const c = argv[++i]; if (!c) throw new Error('--run needs a slash command'); (opts.run = opts.run || []).push(c); }
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a.startsWith('--')) throw new Error('unknown option ' + a);
    else opts.folders.push(a);
  }
  // "<addon> <test folder>": a second folder with addonmock.json and no .toc is a test folder.
  if (!opts.test && opts.folders.length === 2) {
    const second = opts.folders[1];
    try {
      if (fs.existsSync(path.join(second, 'addonmock.json')) && !fs.readdirSync(second).some(f => /\.toc$/i.test(f))) opts.test = opts.folders.pop();
    } catch (e) {}
  }
  return opts;
}

module.exports.parseArgs = parseArgs;

if (require.main === module) {
  const usage = [
    'usage: addonmock list',
    '       addonmock link <addon folder> [--copy]',
    '       addonmock <addon...> [--test folder] [--out page.html] [--chat] [--live [port]] [--open] [--no-watch] [--no-art] [--run "/cmd"]...',
    '  addons by name (from the Addons folder) or by path; without a test folder the generic fake game loads',
    '  them from their .toc and lists the game APIs they were missing'].join('\n');
  let opts;
  try { opts = parseArgs(process.argv.slice(2)); } catch (e) { console.log(e.message + '\n' + usage); process.exit(2); }
  const [first, ...rest] = opts.folders;
  if (opts.help) { console.log(usage); process.exit(0); }
  if (first === 'list') {
    const list = listAddons();
    if (!list.length) console.log(`No addons in ${ADDONS} yet. Add one: addonmock link <addon folder>`);
    for (const a of list) console.log(`${a.name.padEnd(24)} ${a.title} ${a.version}${a.linked ? '  (linked)' : '  (copy)'}${a.test ? '  test: ' + a.test : '  generic'}`);
    process.exit(0);
  }
  if (first === 'update-docs') {
    // Forever's API docs: fetch what changed (or everything with --force via apidocs.js).
    const ad = require('./apidocs.js');
    ad.update({ force: process.argv.includes('--force'), log: m => process.stdout.write('\r' + m + '   ') })
      .then(r => console.log(`\nForever API docs: ${r.status} (${r.build})${r.changed ? `, ${r.changed} files` : ''}. Your game: ${ad.gameBuild(listAddons().map(a => a.dir)) || 'not found'}`))
      .catch(e => { console.log('\nCould not update the API docs: ' + e.message); process.exitCode = 1; });
    return;
  }
  if (first === 'link') {
    try { for (const f of rest) console.log('added ' + linkAddon(f, opts.copy)); } catch (e) { console.log(e.message); process.exit(1); }
    process.exit(0);
  }
  if (!first) { console.log(usage); process.exit(2); }
  let where;
  try { where = { addons: opts.folders.map(findAddon), test: opts.test && path.resolve(opts.test) }; }
  catch (e) { console.log(e.message); process.exit(2); }
  if (opts.live) live({ ...where, port: opts.port, watch: opts.watch, open: opts.open, parent: opts.parent, strictPort: opts.strictPort, art: opts.art, remote: opts.remote });
  else {
    const result = run({ ...where, out: opts.out && path.resolve(opts.out), chat: opts.chat || !!process.env.SHOW_CHAT, art: opts.art, run: opts.run });
    process.exitCode = result.problems.length ? 1 : 0;
  }
}
