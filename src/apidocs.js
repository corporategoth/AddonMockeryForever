// Addon Mockery Forever: World of Warcraft Forever's official API documentation, kept up to date.
//
// Blizzard ships machine-readable docs for the game's API (Blizzard_APIDocumentationGenerated:
// every C_ function's arguments and returns, the structures and enums, the frame methods). The
// public mirror github.com/Gethe/wow-ui-source keeps them per game version; Forever is the
// "forever" branch. This file:
//   update()     downloads them (plain HTTPS, no git), only the files that changed since last
//                time, into <app>\apidocs\files, then builds <app>\apidocs\forever-api.lua
//   gameBuild()  finds the installed Forever build (from the linked addons' game folder, the
//                registry, or common install folders) so a newer game shows up as "docs behind"
//   indexFile()  the generated Lua lookup the generic fake game loads (MOCK_API)
// The docs are Blizzard's text: they're downloaded on each PC and never committed.
const fs = require('fs'), path = require('path');

const HOME = path.join(__dirname, '..');
const DOCS = path.join(HOME, 'apidocs');
const FILES = path.join(DOCS, 'files');
const UI = path.join(DOCS, 'ui');
const STATE = path.join(DOCS, 'state.json');
const INDEX = path.join(DOCS, 'forever-api.lua');
const REPO = 'Gethe/wow-ui-source', BRANCH = 'forever';
const FOLDER = 'Interface/AddOns/Blizzard_APIDocumentationGenerated';
const HEADERS = { 'User-Agent': 'addon-mockery-forever', 'Accept': 'application/vnd.github+json' };

const readState = () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (e) { return { files: {} }; } };
// Bumped when buildIndex reads more out of the docs: an older index is rebuilt from the docs on disk.
const INDEX_FORMAT = 5;
const indexFile = () => {
  if (!fs.existsSync(INDEX)) return null;
  try {
    const head = fs.readFileSync(INDEX, 'utf8').slice(0, 300);
    if (!head.includes(`format ${INDEX_FORMAT}`) && fs.existsSync(FILES)) buildIndex(readState().build || '');
  } catch (e) {}
  return INDEX;
};

async function getJson(url) {
  const r = await fetch(url, { headers: HEADERS });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}${r.status === 403 ? ' (GitHub limits how often this can be asked; try again in an hour)' : ''}`);
  return r.json();
}

// Fetch Forever's docs if they changed (or force). Returns { status, build, changed }.
async function update(opts = {}) {
  const log = opts.log || (() => {});
  const state = readState();
  const head = await getJson(`https://api.github.com/repos/${REPO}/commits/${BRANCH}`);
  const build = String(head.commit && head.commit.message || '').split('\n')[0].trim();
  state.checkedAt = Date.now();
  // (Blizzard's .toc files came later: an install without them fetches them once)
  if (!opts.force && state.commit === head.sha && indexFile() && state.ui && Object.keys(state.ui).some(p => /\.toc$/i.test(p))) {
    fs.writeFileSync(STATE, JSON.stringify(state, null, 1));
    return { status: 'up to date', build: state.build, changed: 0 };
  }
  const list = await getJson(`https://api.github.com/repos/${REPO}/contents/${FOLDER}?ref=${head.sha}`);
  fs.mkdirSync(FILES, { recursive: true });
  const want = list.filter(x => x.type === 'file' && /\.lua$/i.test(x.name));
  let changed = 0;
  // a few at a time
  for (let i = 0; i < want.length; i += 8) {
    await Promise.all(want.slice(i, i + 8).map(async x => {
      if (!opts.force && state.files[x.name] === x.sha && fs.existsSync(path.join(FILES, x.name))) return;
      const r = await fetch(x.download_url, { headers: { 'User-Agent': HEADERS['User-Agent'] } });
      if (!r.ok) throw new Error(`${x.name}: HTTP ${r.status}`);
      fs.writeFileSync(path.join(FILES, x.name), Buffer.from(await r.arrayBuffer()));
      state.files[x.name] = x.sha;
      changed++;
    }));
    log(`API docs: ${Math.min(i + 8, want.length)}/${want.length}`);
  }
  // files Blizzard removed
  const names = new Set(want.map(x => x.name));
  for (const n of Object.keys(state.files)) if (!names.has(n)) { delete state.files[n]; try { fs.unlinkSync(path.join(FILES, n)); } catch (e) {} changed++; }
  // Blizzard's UI code (FrameXML and the rest): what it defines (SetBackdrop, StaticPopup_Show,
  // mixin methods...) is part of Forever too, just not of the C API the docs above describe.
  // One listing of the whole branch, then only the Lua (and .toc) files that changed. The tocs say
  // which files Forever loads: only those count as Forever's (buildIndex).
  const tree = await getJson(`https://api.github.com/repos/${REPO}/git/trees/${head.sha}?recursive=1`);
  const uiFiles = (tree.tree || []).filter(x => x.type === 'blob' && /\.(lua|toc)$/i.test(x.path) && x.path.startsWith('Interface/') && !x.path.includes('APIDocumentationGenerated'));
  state.ui = state.ui || {};
  let uiChanged = 0;
  for (let i = 0; i < uiFiles.length; i += 16) {
    await Promise.all(uiFiles.slice(i, i + 16).map(async x => {
      const dest = path.join(UI, ...x.path.split('/'));
      if (!opts.force && state.ui[x.path] === x.sha && fs.existsSync(dest)) return;
      const r = await fetch(`https://raw.githubusercontent.com/${REPO}/${head.sha}/${x.path}`, { headers: { 'User-Agent': HEADERS['User-Agent'] } });
      if (!r.ok) throw new Error(`${x.path}: HTTP ${r.status}`);
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
      state.ui[x.path] = x.sha;
      uiChanged++;
    }));
    if (i % 160 === 0) log(`Blizzard UI code: ${Math.min(i + 16, uiFiles.length)}/${uiFiles.length}`);
  }
  const uiNames = new Set(uiFiles.map(x => x.path));
  for (const p of Object.keys(state.ui)) if (!uiNames.has(p)) { delete state.ui[p]; try { fs.unlinkSync(path.join(UI, ...p.split('/'))); } catch (e) {} uiChanged++; }
  changed += uiChanged;
  state.commit = head.sha; state.build = build; state.updatedAt = Date.now();
  buildIndex(build);
  fs.writeFileSync(STATE, JSON.stringify(state, null, 1));
  return { status: changed ? 'updated' : 'up to date', build, changed };
}

// Lua value -> Lua source text.
function toLua(v) {
  if (v === null || v === undefined) return 'nil';
  if (typeof v === 'boolean' || typeof v === 'number') return String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (Array.isArray(v)) return '{' + v.map(toLua).join(',') + '}';
  return '{' + Object.keys(v).map(k => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(k) ? k : `[${JSON.stringify(k)}]`) + '=' + toLua(v[k])).join(',') + '}';
}

// Read every doc file (they're Lua: tables handed to APIDocumentation:AddDocumentationTable) and
// write the compact lookup the fake game loads:
//   MOCK_API.fn["C_Item.CanBeRefunded"] = { r = {{"canBeRefunded","bool",false}}, s = "Item" }
//   MOCK_API.methods["SetAtlas"]       = { r = {...}, o = "SimpleTextureAPI" }   (frame methods)
//   MOCK_API.types["ItemLocation"]     = { k = "Structure", f = {{name,type,nilable}, ...} }
//   MOCK_API.enums["ItemQuality"]      = { Poor = 0, Common = 1, ... }
function buildIndex(build) {
  const fengari = require(path.join(__dirname, 'node_modules', 'fengari'));
  const { lua, lauxlib, lualib, to_luastring } = fengari;
  const L = lauxlib.luaL_newstate(); lualib.luaL_openlibs(L);
  const run = (code, name) => {
    if (lauxlib.luaL_loadbuffer(L, to_luastring(code), null, to_luastring('@' + name)) !== 0 || lua.lua_pcall(L, 0, 0, 0) !== 0) {
      const msg = lua.lua_tojsstring(L, -1); lua.lua_pop(L, 1); throw new Error(msg);
    }
  };
  // The doc files read Enum.* (e.g. SecretAspect); a forgiving Enum lets them load.
  run(`DOCS = {}
    APIDocumentation = { AddDocumentationTable = function(self, t) DOCS[#DOCS + 1] = t end }
    local function any() return setmetatable({}, { __index = function(t, k) local v = any(); rawset(t, k, v); return v end }) end
    Enum = any(); Constants = any()
    -- C-side counts some Constants tables read (Forever's containers: bags 1-4, reagent bag 5,
    -- CharacterBankTab 6-14, AccountBankTab 15-23)
    NUM_BAG_SLOTS, NUM_REAGENTBAG_SLOTS, NUM_CHARACTERBANK_SLOTS, NUM_ACCOUNTBANK_SLOTS = 4, 1, 9, 9`, 'setup');
  const files = fs.existsSync(FILES) ? fs.readdirSync(FILES).filter(f => /\.lua$/i.test(f)) : [];
  for (const f of files) {
    const src = fs.readFileSync(path.join(FILES, f), 'utf8');
    lua.lua_pushstring(L, to_luastring(src)); lua.lua_setglobal(L, to_luastring('__SRC'));
    try { run(`local fn = load(__SRC, "@${f}"); if fn then pcall(fn) end`, f); } catch (e) {}
  }
  // Pull the tables out as JSON (a small encoder in Lua).
  run(`local function S(s) return '"' .. s:gsub('[%c"\\\\]', function(c) return string.format("\\\\u%04x", c:byte()) end) .. '"' end
    local function J(v)
      local t = type(v)
      if t == "table" then
        if #v > 0 or next(v) == nil then local p = {} for i = 1, #v do p[i] = J(v[i]) end return "[" .. table.concat(p, ",") .. "]" end
        local p = {} for k, x in pairs(v) do if type(k) == "string" and type(x) ~= "function" then p[#p + 1] = S(k) .. ":" .. J(x) end end
        return "{" .. table.concat(p, ",") .. "}"
      elseif t == "string" then return S(v)
      elseif t == "number" then return (v ~= v or v == math.huge or v == -math.huge) and "0" or tostring(v)
      elseif t == "boolean" then return tostring(v) end
      return "null"
    end
    DOCS_JSON = J(DOCS)`, 'json');
  lua.lua_getglobal(L, to_luastring('DOCS_JSON'));
  let docs = [];
  try { docs = JSON.parse(lua.lua_tojsstring(L, -1)); } catch (e) { docs = []; }

  const out = { build: build || readState().build || '?', fn: {}, methods: {}, types: {}, enums: {}, consts: {}, events: {} };
  const ret = list => (list || []).map(r => [r.Name || '', r.Type || '', !!r.Nilable]);
  for (const d of docs) {
    for (const t of d.Tables || []) {
      if (t.Type === 'Enumeration') {
        const e = {}; for (const fld of t.Fields || []) if (fld.Name != null) e[fld.Name] = typeof fld.EnumValue === 'number' ? fld.EnumValue : 0;
        out.enums[t.Name] = e;
      } else if (t.Type === 'Constants') {
        // Constants.InventoryConstants.NumBagSlots and the like (values that are plain numbers/strings)
        // A flavor's table (QuestLogConstsMainlineCamelot) is what the game shows as QuestLogConsts.
        const names = [t.Name, t.Name.replace(/(_?(Mainline|Camelot|Shared))+$/, '')];
        for (const n of new Set(names)) {
          const c = out.consts[n] = out.consts[n] || {};
          for (const v of t.Values || []) if (v.Name != null && ['number', 'string', 'boolean'].includes(typeof v.Value)) c[v.Name] = v.Value;
        }
      } else if (t.Type === 'Structure') {
        out.types[t.Name] = { k: 'Structure', f: (t.Fields || []).map(fl => [fl.Name || '', fl.Type || '', !!fl.Nilable]) };
      }
    }
    for (const fn of d.Functions || []) {
      if (!fn.Name) continue;
      if (d.Type === 'ScriptObject') {
        if (!out.methods[fn.Name]) out.methods[fn.Name] = { r: ret(fn.Returns), o: d.Name };
      } else {
        const full = d.Namespace ? `${d.Namespace}.${fn.Name}` : fn.Name;
        out.fn[full] = { r: ret(fn.Returns), s: d.Name || '' };
      }
    }
    for (const ev of d.Events || []) if (ev.LiteralName) out.events[ev.LiteralName] = true;
  }
  // What Blizzard's UI code defines: global functions and methods (X:Name / X.Name).
  // Only files Forever loads count: a Blizzard toc that leaves a file out on Forever (toc-rules.js)
  // keeps its names out; a file no toc lists counts (we can't tell).
  out.ui = { fn: {}, methods: {}, called: {}, alias: {}, ccalled: {} };
  const tocRules = require('./toc-rules.js');
  const listed = new Map(); // lower-case full path -> loaded on Forever by any toc
  const tocs = dir => {
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of list) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) tocs(p);
      else if (/\.toc$/i.test(e.name)) {
        const text = fs.readFileSync(p, 'utf8'), all = tocRules.tocLoads(text);
        for (const line of text.split(/\r?\n/)) {
          const { file, load } = tocRules.tocLine(line);
          if (!file || !/\.lua$/i.test(file)) continue;
          const key = path.join(dir, ...file.split('/')).toLowerCase();
          listed.set(key, (listed.get(key) || false) || (all && load));
        }
      }
    }
  };
  tocs(UI);
  const walk = dir => {
    let list = [];
    try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return; }
    for (const e of list) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.lua$/i.test(e.name)) {
        if (listed.get(p.toLowerCase()) === false) continue;
        const src = fs.readFileSync(p, 'utf8');
        for (const m of src.matchAll(/^function\s+([A-Za-z_]\w*)\s*\(/gm)) out.ui.fn[m[1]] = 1;
        for (const m of src.matchAll(/^([A-Za-z_]\w*)\s*=\s*function\b/gm)) out.ui.fn[m[1]] = 1;
        // Old names that just hand over to a C_ function (Deprecated_*.lua: "function GetAutoCompleteRealms()
        // return C_AutoComplete.GetAutoCompleteRealms() end", "PlaySound = C_Sound.PlaySound"): the stand-in calls that.
        for (const m of src.matchAll(/^function\s+([A-Za-z_]\w*)\s*\(([^)]*)\)\s*\r?\n\s*return\s+(C_\w+\.\w+)\s*\(\s*([^)]*?)\s*\)\s*;?\s*\r?\n\s*end\b/gm))
          if (m[2].replace(/\s/g, '') === m[4].replace(/\s/g, '')) out.ui.alias[m[1]] = m[3];
        for (const m of src.matchAll(/^([A-Za-z_]\w*)\s*=\s*(C_\w+\.\w+)\s*;?\s*$/gm)) { out.ui.alias[m[1]] = m[2]; out.ui.fn[m[1]] = 1; }
        for (const m of src.matchAll(/^function\s+[A-Za-z_][\w.]*[:.]([A-Za-z_]\w*)\s*\(/gm)) out.ui.methods[m[1]] = 1;
        // methods hung on frames at runtime: "self.SetFrameRef = SecureHandlerMethod_SetFrameRef"
        // (only when the right side is a function defined in this file)
        const fns = new Set([...src.matchAll(/^(?:local\s+)?function\s+([A-Za-z_]\w*)\s*\(/gm)].map(m => m[1]));
        for (const m of src.matchAll(/\b[A-Za-z_]\w*\.([A-Z]\w*)\s*=\s*([A-Za-z_]\w*)\s*;?\s*$/gm)) if (fns.has(m[2])) out.ui.methods[m[1]] = 1;
        // What Blizzard's own UI calls is real in Forever even when the API docs leave it out
        // (GetProfessions, tooltip:IsOwned): global calls (not this file's locals) and method calls.
        const locals = new Set([...src.matchAll(/\blocal\s+function\s+([A-Za-z_]\w*)/g)].map(m => m[1]));
        for (const m of src.matchAll(/(?<![\w.:])([A-Z][A-Za-z0-9_]*)\s*\(/g)) if (!locals.has(m[1])) out.ui.called[m[1]] = 1;
        for (const m of src.matchAll(/:([A-Z][A-Za-z0-9_]*)\s*\(/g)) out.ui.methods[m[1]] = 1;
        // and the C_ functions it calls (C_PetJournal.GetPetInfoBySpeciesID), docs or not
        for (const m of src.matchAll(/(?<![\w.:])(C_[A-Za-z0-9_]+\.[A-Za-z_]\w*)\s*\(/g)) out.ui.ccalled[m[1]] = 1;
      }
    }
  };
  walk(UI);
  fs.mkdirSync(DOCS, { recursive: true });
  fs.writeFileSync(INDEX, `-- Generated by Addon Mockery Forever from Blizzard's API docs (${out.build}), format ${INDEX_FORMAT}. Don't edit.\nMOCK_API = ${toLua(out)}\n`);
  return { functions: Object.keys(out.fn).length, methods: Object.keys(out.methods).length, enums: Object.keys(out.enums).length,
    structures: Object.keys(out.types).length, uiFunctions: Object.keys(out.ui.fn).length, uiMethods: Object.keys(out.ui.methods).length };
}

// The installed Forever build ("1.60.1.71139"), or null. Looks next to the linked addons first
// (…\_forever_\Interface\AddOns\X -> the game's .build.info), then the registry, then common folders.
function gameBuild(addonDirs = []) {
  const root = gameRoot(addonDirs);
  if (!root) return null;
  const lines = fs.readFileSync(path.join(root, '.build.info'), 'utf8').split(/\r?\n/).filter(Boolean);
  const head = lines[0].split('|').map(h => h.split('!')[0]);
  const vi = head.indexOf('Version'), pi = head.indexOf('Product');
  for (const line of lines.slice(1)) { const c = line.split('|'); if (c[pi] === 'wowf') return c[vi]; }
  return null;
}

// The WoW install folder (the one with .build.info and Data) that has Forever, or null.
function gameRoot(addonDirs = []) {
  const roots = [];
  // A folder you name wins: WOW_DIR, or "wowDir" in settings.json. Needed where there is no registry (Linux) and
  // the addon is a link into your own source tree.
  if (process.env.WOW_DIR) roots.push(process.env.WOW_DIR);
  try {
    const set = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'settings.json'), 'utf8')).wowDir;
    if (set) roots.push(set);
  } catch (e) {}
  for (const d of addonDirs) {
    // The path as given first: a link inside Interface\AddOns resolves to somewhere outside the game.
    for (const dir of [() => path.resolve(d), () => fs.realpathSync(d)]) {
      try {
        const m = /^(.*?)[\\/]_[a-z]+_[\\/]Interface[\\/]AddOns[\\/]/i.exec(dir() + path.sep);
        if (m) roots.push(m[1]);
      } catch (e) {}
    }
  }
  if (process.platform === 'win32') {
    try {
      const out = require('child_process').execSync('reg query "HKLM\\SOFTWARE\\WOW6432Node\\Blizzard Entertainment\\World of Warcraft" /v InstallPath', { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
      const m = /InstallPath\s+REG_SZ\s+(.+)/i.exec(out);
      if (m) roots.push(path.dirname(m[1].trim().replace(/[\\/]+$/, '')));
    } catch (e) {}
    for (const p of ['C:\\Program Files (x86)\\World of Warcraft', 'C:\\Program Files\\World of Warcraft', 'D:\\World of Warcraft', 'D:\\Games\\World of Warcraft']) roots.push(p);
  } else {
    roots.push('/Applications/World of Warcraft');
  }
  for (const root of roots) {
    try {
      const lines = fs.readFileSync(path.join(root, '.build.info'), 'utf8').split(/\r?\n/).filter(Boolean);
      const head = lines[0].split('|').map(h => h.split('!')[0]);
      const vi = head.indexOf('Version'), pi = head.indexOf('Product');
      for (const line of lines.slice(1)) {
        const c = line.split('|');
        if (c[pi] === 'wowf' && c[vi]) return root;
      }
    } catch (e) {}
  }
  return null;
}

// "1.60.1 (71139)" -> "1.60.1.71139"
const docsVersion = build => { const m = /^(\d+(?:\.\d+)+)\s*\((\d+)\)/.exec(build || ''); return m ? `${m[1]}.${m[2]}` : null; };

module.exports = { update, buildIndex, gameBuild, gameRoot, indexFile, readState, docsVersion, DOCS };

if (require.main === module) {
  const force = process.argv.includes('--force');
  update({ force, log: m => process.stdout.write('\r' + m + '   ') })
    .then(r => { console.log(`\nForever API docs: ${r.status} (${r.build}), ${r.changed} files changed. Your game: ${gameBuild() || 'not found'}`); })
    .catch(e => { console.log('\nCould not update the API docs: ' + e.message); process.exitCode = 1; });
}
