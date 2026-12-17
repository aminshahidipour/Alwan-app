#!/usr/bin/env node
// Builds the "Projects by Suburb" list, one page per verified suburb,
// the pin/gallery link map and sitemap.xml from data/suburb-projects.json.
//
// Usage (from the repository root):  node scripts/build-suburb-pages.mjs
//
// The data file is a reviewed snapshot of published project records. Only
// add a project to it once its suburb, photos and work type are confirmed.
// Never add coordinates, street names or other private address details.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const data = JSON.parse(readFileSync(join(ROOT, 'data/suburb-projects.json'), 'utf8'));
const SITE = data.site.replace(/\/$/, '');
const MIN = data.dedicated_page_min_projects;
const RESERVED = new Set(['commercial', 'residential', 'ewp', 'roof', 'deck', 'suburb-links.js']);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const img = (url, w, h) => `/.netlify/images?url=${encodeURIComponent(url)}&w=${w}&h=${h}&fit=cover&q=72`;
const plural = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`;
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const word = (n) => WORDS[n] ?? String(n);
const listJoin = (a) => (a.length <= 1 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]);

const GALLERY_NAMES = {
  '/projects/residential/houses.html': 'Residential Painting – Houses',
  '/projects/residential/apartments.html': 'Residential Painting – Apartments',
  '/projects/commercial/shops.html': 'Commercial Painting – Shops',
  '/projects/deck/pool.html': 'Deck Restoration – Pool Decks',
  '/projects/deck/timber.html': 'Deck Restoration – Timber Decks',
  '/projects/deck/outdoor.html': 'Deck Restoration – Outdoor Areas',
  '/projects/ewp/scaffolding.html': 'EWP Access – Scaffolding',
  '/projects/ewp/boom-lift.html': 'EWP Access – Boom Lift',
  '/projects/ewp/scissor-lift.html': 'EWP Access – Scissor Lift',
};
const TAG_TEXT = { exterior: 'exterior painting', interior: 'interior painting', roof: 'roof painting', deck: 'deck painting or restoration', fence: 'fence painting', windows: 'window painting', floor: 'floor coating' };

// ---- group by suburb -------------------------------------------------------
const bySuburb = new Map();
for (const p of data.projects) {
  if (!p.suburb || !p.photos?.length) continue;
  if (!bySuburb.has(p.suburb)) bySuburb.set(p.suburb, []);
  bySuburb.get(p.suburb).push(p);
}
const suburbs = [...bySuburb.keys()].sort((a, b) => a.localeCompare(b, 'en-AU')).map((name) => {
  const projects = bySuburb.get(name).sort((a, b) => (b.description ? 1 : 0) - (a.description ? 1 : 0) || a.record_ids[0] - b.record_ids[0]);
  const slug = slugify(name);
  if (RESERVED.has(slug)) throw new Error(`Suburb slug "${slug}" clashes with an existing projects/ path`);
  const dedicated = projects.length >= MIN;
  const tagCounts = {};
  for (const p of projects) for (const t of p.tags) tagCounts[t] = (tagCounts[t] || 0) + 1;
  const galleryCounts = {};
  for (const p of projects) for (const g of p.galleries) galleryCounts[g] = (galleryCounts[g] || 0) + 1;
  return {
    name, slug, projects, dedicated, tagCounts, galleryCounts,
    anchor: `suburb-${slug}`,
    url: dedicated ? `/projects/${slug}/` : `/project-map.html#suburb-${slug}`,
    photoCount: projects.reduce((n, p) => n + p.photos.length, 0),
    config: data.suburb_pages?.[name] || {},
  };
});

const workSummary = (s) => {
  const order = Object.entries(s.tagCounts).sort((a, b) => b[1] - a[1]);
  return order.map(([t, n]) => `${TAG_TEXT[t]} (${n})`);
};
const shortTypes = (s) => {
  const labels = [...new Set(s.projects.map((p) => p.work_label.split(' – ')[0].toLowerCase()))];
  return labels.slice(0, 3).join(', ');
};

// ---- shared chrome ---------------------------------------------------------
const GTAG = `<!-- Google tag (gtag.js) -->
<script async src="https://www.googletagmanager.com/gtag/js?id=G-QT8QRK4WZM"></script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
  gtag('config', 'G-QT8QRK4WZM');
</script>`;
const NAV = `<nav class="top" aria-label="Main"><a href="/index.html">HOME</a><a href="/index.html#services">SERVICES</a><a href="/project-map.html">PROJECT MAP</a><a href="/about.html">ABOUT US</a><a href="/contact/">CONTACT</a></nav>`;
const FOOTER = `<footer class="site-footer" style="background:#06182e;color:#dbe4ef;padding:26px 6%;text-align:center;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;margin-top:30px">© Alwan Painting Services Pty Ltd • Melbourne, Victoria<address style="display:block;margin-top:6px;font-style:normal;overflow-wrap:anywhere">Office: <a href="https://www.google.com/maps/dir/?api=1&destination=570+St+Kilda+Road%2C+Melbourne+VIC+3004%2C+Australia" target="_blank" rel="noopener" style="color:#dbe4ef;text-decoration:underline;text-underline-offset:3px">Suite 80, 570 St Kilda Road, Melbourne VIC 3004, Australia</a></address></footer>`;

const PAGE_CSS = `*{box-sizing:border-box}body{margin:0;font-family:Arial,Helvetica,sans-serif;color:#09254a;background:#d8c8b7 url('/site-plaster-background.jpg') center/cover fixed}
.top{background:#071f46;padding:18px 5%;text-align:center}.top a{color:#fff;text-decoration:none;font-weight:800;margin:0 18px}
.wrap{max-width:1160px;margin:auto;padding:28px 5% 40px}.crumbs{font-size:14px;color:#52657e;margin:0 0 18px}.crumbs a{color:#0b4d96;font-weight:700;text-decoration:none}.crumbs a:hover{text-decoration:underline}
.hero{background:rgba(255,255,255,.95);border-radius:22px;box-shadow:0 18px 50px rgba(9,37,74,.14);display:grid;grid-template-columns:1.05fr .95fr;overflow:hidden}
.hero-media{position:relative;min-height:340px;background:#e7edf4}.hero-media img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}.hero-text{padding:38px}.kicker{color:#e66f00;font-weight:800;letter-spacing:.06em;text-transform:uppercase;font-size:13px}
.hero h1{font-size:clamp(30px,4.2vw,46px);line-height:1.12;margin:10px 0 14px}.hero p{font-size:17px;line-height:1.6;color:#41556f;margin:0 0 14px}
.chips{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 22px;padding:0;list-style:none}.chips li{background:#eef3f9;color:#09254a;border-radius:999px;padding:7px 13px;font-size:14px;font-weight:700}
.btn{display:inline-block;background:#e66f00;color:#fff;font-weight:900;text-decoration:none;padding:15px 24px;border-radius:12px;font-size:17px;box-shadow:0 8px 20px rgba(230,111,0,.28)}.btn:hover{background:#c95f00}.btn:focus-visible,.link:focus-visible,a:focus-visible{outline:3px solid #0b4d96;outline-offset:3px}
.btn-row{display:flex;flex-wrap:wrap;gap:14px;align-items:center}.link{color:#0b4d96;font-weight:800;text-decoration:none}.back-row{text-align:center;margin:28px 0 0}.link:hover{text-decoration:underline}
h2.sec{text-align:center;font-size:clamp(26px,3.4vw,34px);margin:44px 0 8px}.sec-lead{text-align:center;color:#52657e;max-width:760px;margin:0 auto 24px;line-height:1.55}
.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:20px}.card{background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 8px 26px rgba(9,37,74,.1);display:flex;flex-direction:column}
.card button{all:unset;cursor:zoom-in;display:block}.card button:focus-visible{outline:3px solid #0b4d96;outline-offset:-3px}.card img{width:100%;aspect-ratio:4/3;object-fit:cover;display:block;background:#e7edf4}
.card .body{padding:16px 18px 18px}.card h3{margin:0 0 6px;font-size:18px}.card p{margin:6px 0 0;color:#52657e;line-height:1.5;font-size:15px}.card .meta{font-size:13px;color:#6b7c90}
.cta{margin:46px 0 0;background:#071f46;color:#fff;border-radius:22px;padding:34px;text-align:center}.cta h2{margin:0 0 10px;font-size:clamp(24px,3vw,32px)}.cta p{margin:0 auto 20px;max-width:640px;color:#dbe4ef;line-height:1.55}
.more{margin:34px 0 0;background:rgba(255,255,255,.92);border-radius:18px;padding:22px}.more h2{margin:0 0 12px;font-size:20px}.more ul{list-style:none;margin:0;padding:0;display:flex;flex-wrap:wrap;gap:10px}.more a{display:inline-block;background:#fff;border:1px solid #d6dee8;border-radius:999px;padding:8px 14px;color:#09254a;font-weight:700;text-decoration:none}.more a:hover{border-color:#e66f00;color:#e66f00}
.lightbox{position:fixed;inset:0;background:#000d;display:none;align-items:center;justify-content:center;z-index:999;padding:24px}.lightbox.open{display:flex}.lightbox img{max-width:94vw;max-height:88vh;object-fit:contain;border-radius:12px}.lightbox button{position:absolute;top:16px;right:18px;background:#fff;border:0;border-radius:999px;width:46px;height:46px;font-size:28px;cursor:pointer}
@media(max-width:900px){.grid{grid-template-columns:repeat(2,minmax(0,1fr))}.hero{grid-template-columns:1fr}.hero-media{min-height:280px}}
@media(max-width:600px){.top a{display:inline-block;margin:7px 8px}.wrap{padding:20px 4% 30px}.hero-text{padding:24px 20px}.grid{grid-template-columns:1fr}.btn{display:block;text-align:center;width:100%}.cta{padding:26px 18px}}`;

const LIGHTBOX = `<div id="lightbox" class="lightbox" aria-hidden="true" role="dialog" aria-label="Project photo"><button type="button" aria-label="Close photo">×</button><img alt=""></div>
<script>(function(){var lb=document.getElementById('lightbox'),im=lb.querySelector('img'),last;function close(){lb.classList.remove('open');lb.setAttribute('aria-hidden','true');im.src='';if(last)last.focus()}document.querySelectorAll('[data-full]').forEach(function(b){b.addEventListener('click',function(){last=b;im.src=b.getAttribute('data-full');im.alt=b.querySelector('img').alt;lb.classList.add('open');lb.setAttribute('aria-hidden','false');lb.querySelector('button').focus()})});lb.querySelector('button').onclick=close;lb.onclick=function(e){if(e.target===lb)close()};document.addEventListener('keydown',function(e){if(e.key==='Escape'&&lb.classList.contains('open'))close()})})();</script>`;

// ---- dedicated suburb pages -----------------------------------------------
function suburbPage(s) {
  const n = s.projects.length;
  const heading = s.config.heading || `Painting Projects in ${s.name}`;
  const title = `${heading} | Alwan Painting`;
  const work = workSummary(s);
  const galleries = Object.entries(s.galleryCounts);
  const meta = s.config.meta || `See ${plural(n, 'completed Alwan Painting project')} in ${s.name}, VIC, with photos from our published project records${work.length ? ' – including ' + listJoin(Object.keys(s.tagCounts).map((t) => TAG_TEXT[t].replace(' or restoration', ''))) : ''}. Request a free painting quote.`;
  const canonical = `${SITE}/projects/${s.slug}/`;
  const cover = s.projects[0].photos[0];
  const onMap = s.projects.filter((p) => p.on_map).length;

  let summary = `Alwan Painting Services has ${word(n)} completed, published ${n === 1 ? 'project' : 'projects'} in ${esc(s.name)}`;
  summary += work.length ? `. The recorded work includes ${esc(listJoin(work))}.` : '.';
  const extra = [];
  if (onMap) extra.push(`${word(onMap)} ${onMap === 1 ? 'is shown as a pin' : 'are shown as pins'} on our Project Map`);
  for (const [g, c] of galleries) extra.push(`${word(c)} ${c === 1 ? 'appears' : 'appear'} in our ${esc(GALLERY_NAMES[g] || 'project')} gallery`);
  const source = n === 1 ? 'that project record' : 'those project records';
  const summary2 = extra.length ? `${n === 1 ? 'It' : 'Of these,'} ${listJoin(n === 1 ? extra.map((e) => e.replace(/^one (is|appears) /, '$1 ')) : extra)}. Every photo below comes from ${source}.` : `Every photo below comes from ${source}.`;

  const chips = [...new Set(s.projects.map((p) => p.work_label.split(' – ')[0]))];
  const cards = s.projects.flatMap((p) => p.photos.map((u, i) => {
    const alt = `${p.work_label} project in ${s.name} by Alwan Painting`;
    const links = [];
    for (const g of p.galleries) links.push(`<a class="link" href="${g}">View in ${esc(GALLERY_NAMES[g] || 'gallery')} gallery →</a>`);
    return `<article class="card"><button type="button" data-full="${esc(u)}" aria-label="Enlarge photo: ${esc(alt)}"><img src="${esc(img(u, 640, 480))}" srcset="${esc(img(u, 640, 480))} 640w, ${esc(img(u, 960, 720))} 960w" sizes="(max-width:600px) 92vw, (max-width:900px) 46vw, 360px" width="640" height="480" loading="lazy" decoding="async" alt="${esc(alt)}"></button><div class="body"><h3>${esc(p.work_label)}${p.photos.length > 1 ? ` <span class="meta">(photo ${i + 1} of ${p.photos.length})</span>` : ''}</h3>${p.description && i === 0 ? `<p>${esc(p.description)}</p>` : ''}<p class="meta">${esc(s.name)}${p.on_map ? ' · Shown on the Project Map' : ''}</p>${links.length && i === 0 ? `<p>${links.join('<br>')}</p>` : ''}</div></article>`;
  })).join('\n');

  const others = suburbs.filter((o) => o.dedicated && o.slug !== s.slug).map((o) => `<li><a href="${o.url}">${esc(o.name)}</a></li>`).join('');
  const breadcrumbLd = { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE}/` },
    { '@type': 'ListItem', position: 2, name: 'Project Map', item: `${SITE}/project-map.html` },
    { '@type': 'ListItem', position: 3, name: s.name, item: canonical },
  ] };

  return `<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(meta)}">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website"><meta property="og:site_name" content="Alwan Painting Services"><meta property="og:title" content="${esc(heading)}"><meta property="og:description" content="${esc(meta)}"><meta property="og:url" content="${canonical}"><meta property="og:image" content="${esc(cover)}">
<script type="application/ld+json">${JSON.stringify(breadcrumbLd)}</script>
<style>${PAGE_CSS}</style>${GTAG}
</head><body>
${NAV}
<main class="wrap">
<nav class="crumbs" aria-label="Breadcrumb"><a href="/index.html">Home</a> › <a href="/project-map.html">Project Map</a> › <a href="/project-map.html#projects-by-suburb">Projects by Suburb</a> › <span aria-current="page">${esc(s.name)}</span></nav>
<section class="hero"><div class="hero-text"><div class="kicker">Completed projects · ${esc(s.name)}, VIC</div><h1>${esc(heading)}</h1><p>${summary}</p><p>${summary2}</p><ul class="chips" aria-label="Types of work recorded">${chips.map((c) => `<li>${esc(c)}</li>`).join('')}</ul><div class="btn-row"><a class="btn" href="/contact/">Request a Quote</a><a class="link" href="/project-map.html#projects-by-suburb">← Back to Projects by Suburb</a></div></div><div class="hero-media"><img src="${esc(img(cover, 900, 700))}" width="900" height="700" alt="${esc(s.projects[0].work_label + ' project in ' + s.name + ' by Alwan Painting')}" fetchpriority="high"></div></section>
<h2 class="sec">Project photos from ${esc(s.name)}</h2><p class="sec-lead">${plural(s.photoCount, 'photo')} from ${plural(n, 'project')}. Tap a photo to enlarge it. Street addresses are kept private.</p>
<section class="grid" aria-label="${esc(s.name)} project photos">
${cards}
</section>
<section class="cta"><h2>Planning painting work in ${esc(s.name)}?</h2><p>Tell us about your project and Alwan Painting will get back to you with a free quote.</p><a class="btn" href="/contact/">Request a Quote</a></section>
<p class="back-row"><a class="link" href="/project-map.html#projects-by-suburb">← Back to Projects by Suburb</a></p>
${others ? `<section class="more"><h2>More suburbs with completed projects</h2><ul>${others}<li><a href="/project-map.html#projects-by-suburb">Back to Projects by Suburb</a></li></ul></section>` : ''}
</main>
${FOOTER}
${LIGHTBOX}
</body></html>
`;
}

// ---- directory (Project Map page) ----------------------------------------
function directoryHtml() {
  const az = suburbs.map((s) => `<li><a href="${s.url}">${esc(s.name)}</a></li>`).join('');
  return `<!-- SUBURB-DIRECTORY:START (generated by scripts/build-suburb-pages.mjs — do not edit by hand) -->
<style>.sbd{max-width:1200px;margin:46px auto 0;scroll-margin-top:16px}.sbd h2{text-align:center;font-size:36px;margin:0 0 8px}.sbd-lead{text-align:center;color:#52657e;max-width:780px;margin:0 auto 20px;line-height:1.55}.sbd-az{list-style:none;padding:0;margin:0 auto;display:flex;flex-wrap:wrap;justify-content:center;gap:8px;max-width:1000px}.sbd-az a{display:inline-block;background:rgba(255,255,255,.95);border:1px solid #d6dee8;border-radius:999px;padding:7px 13px;color:#09254a;font-weight:700;text-decoration:none;font-size:14px}.sbd-az a:hover{border-color:#e66f00;color:#e66f00}.sbd a:focus-visible{outline:3px solid #0b4d96;outline-offset:2px}@media(max-width:800px){.sbd h2{font-size:30px}}@media(max-width:600px){.sbd-az{gap:6px}.sbd-az a{padding:8px 12px}}</style>
<section class="sbd" id="projects-by-suburb" aria-labelledby="projects-by-suburb-title">
<h2 id="projects-by-suburb-title">Projects by Suburb</h2>
<p class="sbd-lead">Every suburb listed here has at least one completed project in our published project records — listed alphabetically. Choose a suburb to see its projects and photos.</p>
<ul class="sbd-az" aria-label="Suburbs with completed projects">${az}</ul>
</section>
<!-- SUBURB-DIRECTORY:END -->`;
}

// ---- homepage teaser -----------------------------------------------------
function homepageHtml() {
  const links = suburbs.map((s) => `<li><a href="${s.url}">${esc(s.name)}</a></li>`).join('');
  return `<!-- SUBURB-TEASER:START (generated by scripts/build-suburb-pages.mjs — do not edit by hand) -->
<style>.sbd-home{max-width:1100px;margin:22px auto 0;background:rgba(255,255,255,.95);border-radius:18px;padding:22px;box-shadow:0 12px 30px rgba(0,0,0,.1);text-align:center}.sbd-home h3{margin:0 0 6px;font-size:24px;color:#09254a}.sbd-home p{margin:0 0 14px;color:#52657e}.sbd-home ul{list-style:none;margin:0 0 16px;padding:0;display:flex;flex-wrap:wrap;justify-content:center;gap:8px}.sbd-home li a{display:inline-block;border:1px solid #d6dee8;border-radius:999px;padding:6px 12px;color:#09254a;font-weight:700;font-size:14px;text-decoration:none;background:#fff}.sbd-home li a:hover{border-color:#e66f00;color:#e66f00}@media(max-width:600px){.sbd-home{padding:18px 14px}.sbd-home ul{gap:6px}.sbd-home li a{font-size:13px;padding:5px 10px}}.sbd-home .sbd-home-btn{display:inline-block;background:#e66f00;color:#fff;font-weight:800;padding:12px 20px;border-radius:10px;text-decoration:none}</style>
<div class="sbd-home"><h3>Projects by Suburb</h3><p>See completed Alwan Painting projects in ${suburbs.length} suburbs — find yours below.</p><ul aria-label="Suburbs with completed projects">${links}</ul><a class="sbd-home-btn" href="/project-map.html#projects-by-suburb">Browse Projects by Suburb</a></div>
<!-- SUBURB-TEASER:END -->`;
}

// ---- link map for map pins + galleries -----------------------------------
function linksJs() {
  const map = {};
  for (const s of suburbs) for (const p of s.projects) for (const id of p.record_ids) map[id] = [s.name, s.url];
  return `/* Generated by scripts/build-suburb-pages.mjs — do not edit by hand.
   Maps verified project record ids to their suburb page / directory entry. */
window.ALWAN_SUBURB_LINKS=${JSON.stringify(map)};
window.alwanSuburbLink=function(id,style){var l=window.ALWAN_SUBURB_LINKS[id];if(!l)return'';var e=function(s){return String(s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})};return'<a class="suburb-link" href="'+e(l[1])+'" style="'+(style||'display:inline-block;margin-top:6px;color:#e66f00;font-weight:800;text-decoration:none')+'">More projects in '+e(l[0])+' →</a>'};
`;
}

// ---- write everything ----------------------------------------------------
function inject(file, start, end, html, anchorAfter) {
  const path = join(ROOT, file);
  let src = readFileSync(path, 'utf8');
  const a = src.indexOf(start), b = src.indexOf(end);
  if (a !== -1 && b !== -1) {
    src = src.slice(0, a) + html + src.slice(b + end.length);
  } else {
    const i = src.indexOf(anchorAfter);
    if (i === -1) throw new Error(`Anchor not found in ${file}`);
    src = src.slice(0, i + anchorAfter.length) + '\n' + html + src.slice(i + anchorAfter.length);
  }
  writeFileSync(path, src);
}

// remove dedicated pages that no longer qualify
for (const d of readdirSync(join(ROOT, 'projects'), { withFileTypes: true })) {
  if (!d.isDirectory() || RESERVED.has(d.name)) continue;
  const f = join(ROOT, 'projects', d.name, 'index.html');
  if (existsSync(f) && readFileSync(f, 'utf8').includes('<link rel="canonical" href="' + SITE + '/projects/') && !suburbs.some((s) => s.dedicated && s.slug === d.name)) rmSync(join(ROOT, 'projects', d.name), { recursive: true });
}
for (const s of suburbs.filter((x) => x.dedicated)) {
  mkdirSync(join(ROOT, 'projects', s.slug), { recursive: true });
  writeFileSync(join(ROOT, 'projects', s.slug, 'index.html'), suburbPage(s));
}
const MAP_ANCHOR = '<div class="note" id="projectLoadStatus">Loading published projects…</div>';
inject('project-map.html', '<!-- SUBURB-DIRECTORY:START', '<!-- SUBURB-DIRECTORY:END -->', directoryHtml(), MAP_ANCHOR);
inject('index.html', '<!-- SUBURB-TEASER:START', '<!-- SUBURB-TEASER:END -->', homepageHtml(), '<div class="map-note" id="projectLoadStatus">Loading published projects…</div>');
writeFileSync(join(ROOT, 'projects/suburb-links.js'), linksJs());

// sitemap: keep every existing URL, add the Project Map and suburb pages
const smPath = join(ROOT, 'sitemap.xml');
const existing = [...readFileSync(smPath, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
const managed = new Set([`${SITE}/project-map.html`, ...suburbs.filter((s) => s.dedicated).map((s) => `${SITE}/projects/${s.slug}/`)]);
const keep = existing.filter((u) => !/\/projects\/[a-z0-9-]+\/$/.test(u) || managed.has(u));
const all = [...new Set([...keep, ...managed])];
writeFileSync(smPath, `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${all.map((u) => `  <url>\n    <loc>${u}</loc>\n  </url>`).join('\n')}\n</urlset>\n`);

console.log(`${suburbs.length} suburbs, ${suburbs.filter((s) => s.dedicated).length} dedicated pages:`);
for (const s of suburbs) console.log(`  ${s.name.padEnd(14)} ${String(s.projects.length).padStart(2)} projects  ${s.url}`);
