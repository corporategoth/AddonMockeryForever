#!/usr/bin/env node
// Addon Mockery Forever MCP server (stdio, no dependencies): lets an AI assistant drive a WoW Forever addon
// in the fake game. It starts the live game (addonmock.js --live) and talks to it over the same
// HTTP endpoints the page uses, so whoever has http://127.0.0.1:<port>/ open sees every click
// as it happens. Editing the addon's files reloads it on its own (the live game watches them).
//
// Register it in any MCP client as a stdio server:  node <app folder>/src/mcp.js
const path = require('path');
const { spawn } = require('child_process');

const PORT = Number(process.env.ADDONMOCK_PORT || 8766);
const BASE = `http://127.0.0.1:${PORT}`;
let child = null, loaded = null;

// What an AI client needs to know to use this well. The first part goes out with the connect
// handshake (MCP "instructions", read automatically); the whole text comes from the guide tool.
const GUIDE_SHORT = `Addon Mockery Forever: a fake World of Warcraft Forever client for building addons without the game. You drive it with these tools while the user watches the live page.
How to work: call list_addons to see what's linked, load_addon to start one (it returns the live page link and the screen), then screen to read what's open, and click / type / command / event / escape to act. Every action returns the new screen. Call guide once for the full how-to (reading the screen, what problems and stand-ins mean, tips).`;

const GUIDE = `${GUIDE_SHORT}

WHAT IT IS
- The real addon code runs (Lua 5.3 via fengari) in a fake WoW Forever game. Forever = the modern WoW client with Classic content, level 60 (## Interface: 16001).
- The fake game knows Forever's real API from Blizzard's own docs and UI code. Calls it doesn't implement still answer with the right shape (false, 0, "", tables with the documented fields). Calls that don't exist in Forever are flagged, because they would error in game too.
- With WoW Forever installed, the page shows the game's real art and fonts. Text sizes and wrapping (GetStringWidth, GetStringHeight) use the real font metrics, so layout matches the game closely.

THE LOOP
1. list_addons: addons linked in the app's Addons folder (name, version, test folder or generic).
2. load_addon {addons: ["Name"]} (or addon_folder: a path). Several addons load together. It starts the live game and returns the page link (default http://127.0.0.1:8766/) and the first screen. Tell the user the link so they can watch.
3. screen: every open window with its texts. Things you can click have [ids]; text boxes and check boxes are marked. Then the chat, problems, stand-ins and notes.
4. Act: click {id} or click {text: "Exact button text"} (index picks a later match, right: true right-clicks); type {id, text} (presses Enter unless enter: false); command {line: "/slash args"}; event {name: "BANKFRAME_OPENED"} (also MERCHANT_SHOW, MAIL_SHOW, AUCTION_HOUSE_SHOW...); escape closes the top window.
5. Editing the addon's files reloads it by itself within a second or two; reload forces it. stop ends the game this server started.

READING THE SCREEN
- Problems = Lua errors and failures in the addon: fix these first. They name the file and line.
- "Stood in for X: returns ..." = an API the fake game doesn't implement; it answered with a documented placeholder. Usually fine, but the addon may act differently than in game when it relies on that value.
- "X isn't in Forever's API" = the addon calls something that doesn't exist on Forever. That is a real bug.
- The chat shows what the addon printed.

TIPS
- Don't guess game facts: Forever differs from both retail and vanilla. Check the API in the screen's notes or ask the user.
- The user can Shift+drag windows on the page, pick a background, and take screenshots there; you see their clicks as changes in screen.
- One fake game per port. If load_addon says the port is busy, a game is already running (maybe the user's own); ask before stopping it.
- Only the user's own addons and test folders are touched: the app reads the WoW install, it never changes it, and WoW doesn't need to run.
- Help and chat: the Mortarworks Discord, https://discord.gg/FcyJtQF74K (Addon Mockery Forever has its own #help and #bugs). Bugs can also go to GitHub Issues: https://github.com/Mortarworks/AddonMockeryForever/issues`;

const TOOLS = [
  { name: 'guide', description: 'How to use Addon Mockery Forever well: the work loop, reading the screen, what problems and stand-ins mean, tips. Read it once before starting.',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'list_addons', description: 'The addons in AddonMockeryForever\\Addons (name, title, version, linked or copied, test folder or generic).',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'load_addon', description: 'Start the fake WoW Forever game with one or more addons and serve the live page. Addons by name (from AddonMockeryForever\\Addons) or folder path. One addon uses its test folder (given, or from addons.json); several, or one with no test folder, load in the generic fake game, which lists game APIs they were missing. Replaces what this server loaded before.',
    inputSchema: { type: 'object', properties: {
      addons: { type: 'array', items: { type: 'string' }, description: 'Names or folders, e.g. ["WowSimsGearSync"] or ["Tradekeeper", "Scrollkeeper"]' },
      addon_folder: { type: 'string', description: 'One addon (same as addons: [it])' },
      test_folder: { type: 'string', description: 'Optional, one addon only: a test folder with addonmock.json.' } } } },
  { name: 'screen', description: 'What is on the fake screen as text: each open window with its texts, clickable [ids], text boxes and checkboxes, then the chat and any problems (Lua errors, missing APIs).',
    inputSchema: { type: 'object', properties: {} } },
  { name: 'click', description: 'Click something on screen, by its [id] from screen or by its exact text (first match; index picks a later one).',
    inputSchema: { type: 'object', properties: { id: { type: 'number' }, text: { type: 'string' }, index: { type: 'number', description: '0 = first match' },
      right: { type: 'boolean', description: 'Right-click' } } } },
  { name: 'type', description: 'Type into a text box (by [id] from screen) and press Enter.',
    inputSchema: { type: 'object', properties: { id: { type: 'number' }, text: { type: 'string' }, enter: { type: 'boolean', description: 'Press Enter after (default true)' } }, required: ['id', 'text'] } },
  { name: 'command', description: 'Run a slash command the addon registered, e.g. /wsgs finder.',
    inputSchema: { type: 'object', properties: { line: { type: 'string' } }, required: ['line'] } },
  { name: 'event', description: 'Open or close one of the game\'s own windows like a player would (toggle-bank, toggle-vendor, toggle-mail, toggle-auction, toggle-character, toggle-bags, toggle-spellbook, toggle-talents, toggle-questlog, toggle-map, toggle-social, toggle-gamemenu: the real events fire in order), or fire any game event by name (BANKFRAME_OPENED, PLAYER_REGEN_DISABLED...).',
    inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } },
  { name: 'escape', description: 'Press Escape: closes the top window.', inputSchema: { type: 'object', properties: {} } },
  { name: 'reload', description: 'Reload the addon (like /reload). Happens by itself when its files change.', inputSchema: { type: 'object', properties: {} } },
  { name: 'stop', description: 'Stop the fake game this server started.', inputSchema: { type: 'object', properties: {} } },
];

async function http(method, url, body) {
  const r = await fetch(BASE + url, { method, headers: { 'Content-Type': 'application/json' }, body: method === 'POST' ? JSON.stringify(body || {}) : undefined });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return (r.headers.get('content-type') || '').includes('json') ? r.json() : r.text();
}
const screen = () => http('GET', '/text');
async function up() { try { await http('GET', '/state'); return true; } catch (e) { return false; } }

async function load(args) {
  if (child) { child.kill(); child = null; await new Promise(r => setTimeout(r, 400)); }
  if (await up()) throw new Error(`port ${PORT} already has a fake game running that this server didn't start; stop it first (or set ADDONMOCK_PORT)`);
  const names = (args.addons && args.addons.length ? args.addons : [args.addon_folder]).filter(Boolean);
  if (!names.length) throw new Error('say which addon(s): addons ["Name", ...] or addon_folder');
  const cli = [path.join(__dirname, 'addonmock.js'), ...names];
  if (args.test_folder) cli.push('--test', args.test_folder);
  // --parent: the game stops by itself if this MCP server goes away (and frees its port).
  cli.push('--live', String(PORT), '--strict-port', '--parent', String(process.pid));
  let log = '';
  const launch = () => {
    child = spawn(process.execPath, cli, { stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', d => { log += d; });
    child.stderr.on('data', d => { log += d; });
    // exit code 75 = the page's "Restart Addon Mockery Forever": start it again the same way
    child.on('exit', code => { child = null; if (code === 75) setTimeout(launch, 300); });
  };
  launch();
  for (let i = 0; i < 100; i++) {
    await new Promise(r => setTimeout(r, 200));
    if (await up()) { loaded = args; return `Running. Live page: ${BASE}/\n${log.trim()}\n\n` + await screen(); }
    if (!child) break;
  }
  throw new Error('the fake game did not start:\n' + log);
}

async function findId(text, index) {
  const s = await http('GET', '/state');
  const hits = (s.frames || []).filter(f => f.click && (f.text || '').trim() === text.trim());
  const hit = hits[index || 0];
  if (!hit) {
    const options = [...new Set((s.frames || []).filter(f => f.click && f.text).map(f => f.text.trim()))].slice(0, 60);
    throw new Error(`nothing clickable says "${text}". Clickable texts: ${options.join(' | ')}`);
  }
  return hit.click;
}

async function callTool(name, a) {
  if (name === 'guide') return GUIDE;
  if (name === 'load_addon') return load(a);
  if (name === 'list_addons') {
    const list = require('./addonmock.js').listAddons();
    if (!list.length) return 'No addons in AddonMockeryForever\\Addons yet (node addonmock.js link <addon folder>).';
    return list.map(x => `${x.name}: ${x.title} ${x.version}, ${x.linked ? 'linked' : 'copy'}, ${x.test ? 'test ' + x.test : 'generic'}`).join('\n');
  }
  if (!(await up())) throw new Error('no fake game running: call load_addon first');
  if (name === 'screen') return screen();
  if (name === 'click') {
    const id = a.id != null ? a.id : await findId(String(a.text || ''), a.index);
    await http('POST', '/click', { id, button: a.right ? 'RightButton' : 'LeftButton' });
  } else if (name === 'type') await http('POST', '/type', { id: a.id, text: a.text, enter: a.enter !== false });
  else if (name === 'command') await http('POST', '/cmd', { line: a.line });
  else if (name === 'event') await http('POST', '/event', { name: a.name });
  else if (name === 'escape') await http('POST', '/escape');
  else if (name === 'reload') await http('POST', '/reload', { why: 'reload tool' });
  else if (name === 'stop') { if (child) { child.kill(); child = null; return 'Stopped.'; } return 'This server did not start the running game, so it left it alone.'; }
  else throw new Error('unknown tool ' + name);
  return screen();
}

// JSON-RPC over stdio, one message per line.
const send = m => process.stdout.write(JSON.stringify(m) + '\n');
let buf = '';
process.stdin.on('data', d => {
  buf += d;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
    if (line) handle(line);
  }
});
process.stdin.on('end', () => { if (child) child.kill(); process.exit(0); });
async function handle(line) {
  let m;
  try { m = JSON.parse(line); } catch (e) { return; }
  const reply = result => send({ jsonrpc: '2.0', id: m.id, result });
  if (m.method === 'initialize') return reply({ protocolVersion: m.params && m.params.protocolVersion || '2025-06-18', capabilities: { tools: {} },
    serverInfo: { name: 'addon-mockery', version: '0.4.0' },
    instructions: GUIDE_SHORT });
  if (m.method === 'tools/list') return reply({ tools: TOOLS });
  if (m.method === 'tools/call') {
    try { reply({ content: [{ type: 'text', text: String(await callTool(m.params.name, m.params.arguments || {})) }] }); }
    catch (e) { reply({ content: [{ type: 'text', text: 'Error: ' + e.message }], isError: true }); }
    return;
  }
  if (m.method === 'ping') return reply({});
  if (m.id != null && !String(m.method || '').startsWith('notifications/')) send({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'unknown method ' + m.method } });
}
process.on('exit', () => { if (child) child.kill(); });
