// Syncs released content from RayCraft-AI-Plugin into this website.
// Reads only: Cargo.toml (version), website/content.json, website/images.txt
// and the PNG files listed there from docs/. Everything is validated first;
// on any error nothing is written. A second run without changes writes nothing.
//
// Usage: node scripts/sync-from-ai.mjs [source-dir] [--check]
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const checkOnly = args.includes('--check');
const src = path.resolve(args.find((a) => !a.startsWith('--')) || 'source-ai');
const site = process.cwd();
const indexPath = path.join(site, 'index.html');
const LANGS = ['en', 'de'];
const MAX_TEXT = 600;
const MAX_IMAGE = 8 * 1024 * 1024;
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function fail(msg) {
  console.error(`sync-from-ai: ${msg}`);
  process.exit(1);
}

function read(rel) {
  const p = path.join(src, rel);
  if (!fs.existsSync(p)) fail(`missing source file ${rel}`);
  return fs.readFileSync(p);
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function text(v, where) {
  if (typeof v !== 'string') fail(`${where}: text expected`);
  const t = v.trim();
  if (!t) fail(`${where}: empty text`);
  if (t.length > MAX_TEXT) fail(`${where}: text longer than ${MAX_TEXT} characters`);
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(t)) fail(`${where}: control characters are not allowed`);
  return t;
}

function bi(v, where) {
  if (!v || typeof v !== 'object') fail(`${where}: object with en and de expected`);
  return Object.fromEntries(LANGS.map((l) => [l, text(v[l], `${where}.${l}`)]));
}

function list(v, where, min = 1) {
  if (!Array.isArray(v) || v.length < min) fail(`${where}: list with at least ${min} entries expected`);
  return v;
}

function url(v, where) {
  const u = text(v, where);
  let parsed;
  try { parsed = new URL(u); } catch { fail(`${where}: invalid URL`); }
  const okHost = parsed.protocol === 'https:' && !parsed.username && !parsed.password && (
    parsed.hostname === 'hellraicer.github.io' ||
    parsed.hostname === 'discord.gg' ||
    (parsed.hostname === 'github.com' && /^\/hellraicer\/[A-Za-z0-9._-]+(\/|$)/.test(parsed.pathname)));
  if (!okHost) fail(`${where}: URL not allowed (${u})`);
  if (/\/hellraicer\/raycraft-ai-plugin/i.test(parsed.pathname)) fail(`${where}: links to the private plugin repository are not allowed`);
  return parsed.href;
}

// 1. Version from [package] in Cargo.toml
const cargo = read('Cargo.toml').toString('utf8').replace(/\r\n/g, '\n');
const pkg = cargo.match(/^\[package\]\n([\s\S]*?)(?=^\[|(?![\s\S]))/m);
if (!pkg) fail('Cargo.toml: [package] section not found');
const vm = pkg[1].match(/^version\s*=\s*"([^"]*)"\s*$/m);
if (!vm || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+)?$/.test(vm[1])) fail('Cargo.toml: valid package version not found');
const version = vm[1];

// 2. Content
let c;
try { c = JSON.parse(read('website/content.json').toString('utf8')); } catch (e) {
  if (e instanceof SyntaxError) fail(`website/content.json: ${e.message}`);
  throw e;
}
if (c.schema !== 1) fail('website/content.json: schema 1 expected');
const status = { label: bi(c.status?.label, 'status.label'), text: bi(c.status?.text, 'status.text') };
const compat = c.compatibility || fail('compatibility missing');
const cTitle = bi(compat.title, 'compatibility.title');
const cols = {};
for (const l of LANGS) cols[l] = list(compat.columns?.[l], `compatibility.columns.${l}`).map((x, i) => text(x, `compatibility.columns.${l}[${i}]`));
if (cols.en.length !== cols.de.length) fail('compatibility.columns: en and de differ in length');
const rows = list(compat.rows, 'compatibility.rows').map((r, i) => {
  const o = {};
  for (const l of LANGS) {
    o[l] = list(r?.[l], `compatibility.rows[${i}].${l}`).map((x, j) => text(x, `compatibility.rows[${i}].${l}[${j}]`));
    if (o[l].length !== cols.en.length) fail(`compatibility.rows[${i}].${l}: ${cols.en.length} cells expected`);
  }
  return o;
});
const cNote = bi(compat.note, 'compatibility.note');
const features = list(c.features, 'features').map((f, i) => Object.fromEntries(LANGS.map((l) => [l, {
  title: text(f?.[l]?.title, `features[${i}].${l}.title`),
  text: text(f?.[l]?.text, `features[${i}].${l}.text`),
}])));
const news = list(c.news, 'news').map((n, i) => {
  if (typeof n?.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(n.date) || Number.isNaN(Date.parse(n.date))) fail(`news[${i}].date: YYYY-MM-DD expected`);
  return { date: n.date, ...bi(n, `news[${i}]`) };
});
const links = list(c.links, 'links').map((k, i) => {
  if (!['raycraft', 'community'].includes(k?.group)) fail(`links[${i}].group: raycraft or community expected`);
  return { group: k.group, url: url(k.url, `links[${i}].url`), ...bi(k, `links[${i}]`) };
});
for (const g of ['raycraft', 'community']) if (!links.some((k) => k.group === g)) fail(`links: group ${g} missing`);

// 3. Released images
const names = read('website/images.txt').toString('utf8').split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
if (!names.length) fail('website/images.txt: no images listed');
if (new Set(names).size !== names.length) fail('website/images.txt: duplicate entries');
const images = names.map((n) => {
  if (!/^[a-z0-9][a-z0-9-]*\.png$/.test(n)) fail(`website/images.txt: invalid name ${n}`);
  const data = read(path.join('docs', n));
  if (data.length > MAX_IMAGE) fail(`docs/${n}: larger than ${MAX_IMAGE} bytes`);
  if (!data.subarray(0, 8).equals(PNG_SIG)) fail(`docs/${n}: not a PNG file`);
  return { name: n, data };
});

// Download link of the plugin package (released .dfplugin link) for the hero and header buttons
const dl = links.find((k) => k.group === 'raycraft' && /^https:\/\/github\.com\/hellraicer\/[A-Za-z0-9._-]+\/releases\/download\/[^/]+\/[A-Za-z0-9._-]+\.dfplugin$/.test(k.url));
if (!dl) fail('links: no .dfplugin download link found');
const dlHero = { en: `Download RayCraft AI ${version}`, de: `RayCraft AI ${version} herunterladen` };
const dlNav = { en: `Download AI ${version}`, de: `KI ${version} laden` };

// 4. Render
const span = (v, tag = 'span', cls = '') => LANGS.map((l) => `<${tag}${cls ? ` class="${cls}"` : ''} data-lang="${l}">${esc(v[l])}</${tag}>`).join('');
const blocks = {
  'hero-dl': `<div class="dl-item"><a class="btn btn-primary btn-lg" href="${esc(dl.url)}" rel="noopener">${span(dlHero)}</a><small>Windows x64</small></div>`,
  'nav-dl': `<a class="btn btn-primary nav-dl" href="${esc(dl.url)}" rel="noopener">${span(dlNav)}</a>`,
  'status-pill': `<span class="status-pill">${span(status.label)}</span>`,
  status: `<p><span class="status-pill">${span(status.label)}</span></p><p>${span(status.text)}</p>`,
  features: `<div class="grid-3">${features.map((f) => `<div class="card">${LANGS.map((l) => `<div data-lang="${l}"><h3>${esc(f[l].title)}</h3><p>${esc(f[l].text)}</p></div>`).join('')}</div>`).join('')}</div>`,
  news: `<ul class="news">${news.map((n) => `<li><time datetime="${n.date}">${n.date}</time>${span(n)}</li>`).join('')}</ul>`,
  compat: `<div class="section-header"><h2>${span(cTitle)}</h2></div><div class="table-wrap"><table><thead><tr>${cols.en.map((_, i) => `<th>${span({ en: cols.en[i], de: cols.de[i] })}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.en.map((_, i) => `<td>${span({ en: r.en[i], de: r.de[i] })}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="note">${span(cNote)}</p>`,
  links: ['raycraft', 'community'].map((g) => `<div class="link-row">${links.filter((k) => k.group === g).map((k) => `<a class="btn ${g === 'community' ? 'btn-discord' : 'btn-secondary'}" href="${esc(k.url)}" target="_blank" rel="noopener">${span(k)}</a>`).join('')}</div>`).join(''),
};

if (!fs.existsSync(indexPath)) fail('index.html not found');
const before = fs.readFileSync(indexPath, 'utf8');
let html = before;
for (const [key, body] of Object.entries(blocks)) {
  const open = `<!-- sync:${key} -->`;
  const close = `<!-- /sync:${key} -->`;
  const a = html.split(open).length - 1;
  const b = html.split(close).length - 1;
  if (a !== 1 || b !== 1) fail(`index.html: marker ${key} must appear exactly once`);
  const i = html.indexOf(open) + open.length;
  const j = html.indexOf(close);
  if (j < i) fail(`index.html: marker ${key} out of order`);
  html = html.slice(0, i) + body + html.slice(j);
}
const vTag = /(data-sync="version">)[^<]*(<)/g;
if ((html.match(vTag) || []).length < 1) fail('index.html: no data-sync="version" element');
html = html.replace(vTag, `$1v${version}$2`);
const tTag = /(<title>[^<]*\()v[^)<]*(\)<\/title>)/;
if (!tTag.test(html)) fail('index.html: version in <title> not found');
html = html.replace(tTag, `$1v${version}$2`);

// 5. Write only what changed
const changes = [];
if (html !== before) changes.push(['index.html', html]);
for (const img of images) {
  const dest = path.join(site, 'docs', img.name);
  if (!fs.existsSync(dest) || !fs.readFileSync(dest).equals(img.data)) changes.push([`docs/${img.name}`, img.data]);
}
console.log(`Version ${version}, ${features.length} features, ${news.length} news, ${links.length} links, ${images.length} images released.`);
if (!changes.length) { console.log('Everything is up to date.'); process.exit(0); }
for (const [rel] of changes) console.log(`${checkOnly ? 'would update' : 'update'} ${rel}`);
if (checkOnly) process.exit(0);
fs.mkdirSync(path.join(site, 'docs'), { recursive: true });
for (const [rel, data] of changes) fs.writeFileSync(path.join(site, rel), data);
