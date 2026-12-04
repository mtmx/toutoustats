const CSV_URL = "data/refSCC_histo_LOF.csv";    // statistiques LOF (nom_s, annee, nb)
const REF_URL = "data/refSCC_descrip.csv";      // descriptif des races (images, liens)
const IMG_BASE = "";                            // les chemins du champ image_hund_loc (ex. "./img_hund/source/X.png")
                                                // sont résolus par rapport à ce préfixe, lui-même relatif à index.html
const DEFAULT_BREED = "Husky de siberie";        // race affichée au chargement
const MAX_COMPARE = 3;                          // nombre maximum de races comparées
const X_DOMAIN = [1970, 2025];                  // axe des abscisses fixe

const COLORS = d3.schemeSet2;
const Y_MIN_MAX = 200;     // le maximum de l'axe Y n'est jamais inférieur à cette valeur
const CURVE_MS = 2000;     // durée de la transition des courbes
const Y_AXIS_MS = 2000;    // durée de la transition de l'axe des ordonnées

let breeds = [];            // liste triée des races
let byBreed = new Map();    // race -> [{annee, nb}]
let selected = [];          // races affichées
let suggestIdx = -1;
let imgByBreed = new Map(); // race -> URL de l'image (si elle existe)
let hundByBreed = new Map(); // race -> page hund.fr
let sccByBreed = new Map();  // race -> fiche Centrale canine

const $ = id => document.getElementById(id);
const norm = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

/* ---------- Chargement ---------- */
const HUND_ROOT = "https://hund.fr/", SCC_ROOT = "https://www.centrale-canine.fr/", ICAD_URL = "https://www.i-cad.fr/";
function parseRef(text) {
  imgByBreed = new Map(); hundByBreed = new Map(); sccByBreed = new Map();
  d3.csvParse(text.replace(/^\uFEFF/, "")).forEach(d => {
    const name = (d.nom_s || "").trim();
    if (!name) return;
    const p = (d.image_hund_loc || "").trim();
    // valeurs vides ou "nok" => pas d'image
    if (/\.(png|jpe?g|webp|gif)$/i.test(p)) imgByBreed.set(name, IMG_BASE + encodeURI(p));
    const h = (d.url_hund || "").trim();
    if (h) hundByBreed.set(name, HUND_ROOT + h.replace(/^\/+/, ""));   // préfixe hund.fr + contenu de url_hund
    const u = (d.url_scc || "").trim();
    if (u) sccByBreed.set(name, u);
  });
}

function ingest(text) {
  const rows = d3.csvParse(text.replace(/^\uFEFF/, ""), d => ({
    nom: (d.nom_s || "").trim(),
    annee: +d.annee,
    nb: +d.nb
  })).filter(d => d.nom && Number.isFinite(d.annee) && Number.isFinite(d.nb));
  if (!rows.length) throw new Error("Aucune ligne valide (colonnes attendues : nom_s,annee,nb)");

  byBreed = d3.group(rows, d => d.nom);
  for (const [k, v] of byBreed) byBreed.set(k, v.sort((a, b) => a.annee - b.annee));
  breeds = [...byBreed.keys()].sort((a, b) => a.localeCompare(b, "fr"));

  $("status").textContent = "";   // le message n'est affiché qu'en cas d'erreur de chargement
  $("app").style.display = "";
  selected = breeds.includes(DEFAULT_BREED) ? [DEFAULT_BREED] : [];
  renderList(); renderChips(); draw();
}

const fetchText = url => fetch(url).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); });

Promise.all([
  fetchText(CSV_URL),
  // le fichier descriptif est facultatif : sans lui, la liste s'affiche simplement sans images
  fetchText(REF_URL).then(parseRef).catch(err => console.warn(`${REF_URL} non chargé (${err.message})`))
]).then(([text]) => ingest(text))
  .catch(err => {
    $("status").textContent = `Erreur : impossible de charger ${CSV_URL} (${err.message})`;
    $("status").style.color = "#b00020";
  });

/* ---------- Libellés de la liste (mini-vignette + nom) ---------- */
function breedItem(li, name) {
  const url = imgByBreed.get(name);
  const ph = () => { const d = document.createElement("span"); d.className = "thumb ph"; return d; };
  let thumb;
  if (url) {
    thumb = document.createElement("img");
    thumb.className = "thumb"; thumb.src = url; thumb.alt = ""; thumb.loading = "lazy";
    thumb.onerror = () => thumb.replaceWith(ph());   // fichier absent : on garde l'alignement
  } else thumb = ph();
  const label = document.createElement("span");
  label.className = "name"; label.textContent = name;
  li.append(thumb, label);
}

/* ---------- Crédits (sources) ---------- */
// 1 race : "Source : site" avec lien vers sa page ; plusieurs : "Source : site (1, 2, 3)", un lien par race
function creditHTML(label, rootUrl, names, urlMap) {
  const a = (url, txt, title) => `<a href="${url}" target="_blank" rel="noopener"${title ? ` title="${title}"` : ""}>${txt}</a>`;
  if (names.length <= 1) return `Source : ${a(urlMap.get(names[0]) || rootUrl, label)}`;
  return `Source : ${label} (` + names.map((n, i) => urlMap.has(n) ? a(urlMap.get(n), i + 1, n) : `${i + 1}`).join(", ") + ")";
}

/* ---------- En-tête : nom(s) et image(s) des races ---------- */
let cardKey = null;
function updateBreedCard() {
  const key = selected.join("|");
  if (key === cardKey) return;                    // inchangé (ex. simple redimensionnement)
  cardKey = key;

  // titre : noms des races sélectionnées, concaténés
  const bt = $("breed-title");
  bt.textContent = selected.length ? selected.join(" · ") : "Sélectionnez une race";
  bt.classList.toggle("placeholder", !selected.length);
  bt.classList.toggle("multi", selected.length > 1);

  // carte de répartition : grisée si plusieurs races
  if (typeof updateMap === "function") updateMap(selected.length === 1 ? selected[0] : null, selected.length > 1);

  // images côte à côte (celles qui existent) ; conteneur vide sinon
  const card = $("breed-card"), withImg = selected.filter(n => imgByBreed.has(n));
  card.replaceChildren();
  card.classList.toggle("empty", !withImg.length);
  card.dataset.n = withImg.length;
  withImg.forEach(n => {
    const box = document.createElement("div");           // boîte de taille fixe : l'image y tient en entier
    box.className = "pic";
    const img = document.createElement("img");
    img.src = imgByBreed.get(n); img.alt = n; img.title = n;
    img.onerror = () => { box.remove(); card.classList.toggle("empty", !card.children.length); };   // fichier absent
    box.appendChild(img); card.appendChild(box);
  });

  // crédits : sous l'image (hund.fr) et sous le graphique (centrale-canine.fr)
  $("credit-hund").innerHTML = withImg.length ? creditHTML("hund.fr", HUND_ROOT, withImg, hundByBreed) : "";
  $("credit-scc").innerHTML = creditHTML("centrale-canine.fr", SCC_ROOT, selected.length ? selected : [""], sccByBreed);
}

/* ---------- Sélection ---------- */
function select(name) {
  if ($("compare").checked) {
    if (selected.includes(name)) selected = selected.filter(n => n !== name);
    else if (selected.length < MAX_COMPARE) selected.push(name);
    else return;                                    // maximum atteint
  } else {
    selected = [name];
  }
  renderList(); renderChips(); draw();
}
function color(name) { return COLORS[selected.indexOf(name) % COLORS.length]; }

function renderChips() {
  const el = $("chips"); el.innerHTML = "";
  selected.forEach(n => {
    const c = document.createElement("span");
    c.className = "chip"; c.style.background = color(n);
    c.textContent = n;
    const b = document.createElement("button"); b.textContent = "×"; b.title = "Retirer";
    b.onclick = () => { selected = selected.filter(x => x !== n); renderList(); renderChips(); draw(); };
    c.appendChild(b); el.appendChild(c);
  });
}

function filtered() {
  const q = norm($("q").value.trim());
  return q ? breeds.filter(b => norm(b).includes(q)) : breeds;
}

function renderList() {
  const items = filtered();
  $("count").textContent = `${items.length} race${items.length > 1 ? "s" : ""}`;
  const ul = $("list"); ul.innerHTML = "";
  const frag = document.createDocumentFragment();
  items.forEach(b => {
    const li = document.createElement("li");
    breedItem(li, b);
    if (selected.includes(b)) li.className = "sel";
    li.onclick = () => select(b);
    frag.appendChild(li);
  });
  ul.appendChild(frag);
}

/* ---------- Autocomplétion ---------- */
function renderSuggest() {
  const ul = $("suggest");
  const q = $("q").value.trim();
  if (!q) { ul.style.display = "none"; return; }
  const items = filtered().slice(0, 12);
  ul.innerHTML = "";
  items.forEach((b, i) => {
    const li = document.createElement("li");
    breedItem(li, b);
    if (i === suggestIdx) li.className = "active";
    li.onmousedown = e => { e.preventDefault(); pick(b); };
    ul.appendChild(li);
  });
  ul.style.display = items.length ? "block" : "none";
}
function pick(name) {
  select(name);
  $("q").value = ""; suggestIdx = -1;
  $("suggest").style.display = "none";
  renderList();
}
$("q").addEventListener("input", () => { suggestIdx = -1; renderSuggest(); renderList(); });
$("q").addEventListener("blur", () => { $("suggest").style.display = "none"; });
$("q").addEventListener("focus", renderSuggest);
$("q").addEventListener("keydown", e => {
  const items = filtered().slice(0, 12);
  if (e.key === "ArrowDown") { suggestIdx = Math.min(suggestIdx + 1, items.length - 1); renderSuggest(); e.preventDefault(); }
  else if (e.key === "ArrowUp") { suggestIdx = Math.max(suggestIdx - 1, 0); renderSuggest(); e.preventDefault(); }
  else if (e.key === "Enter") {
    const target = items[suggestIdx >= 0 ? suggestIdx : 0];
    if (target) pick(target);
  } else if (e.key === "Escape") { $("suggest").style.display = "none"; }
});
["compare"].forEach(id => $(id).addEventListener("change", () => {
  if (id === "compare" && !$("compare").checked && selected.length > 1) { selected = selected.slice(0, 1); renderChips(); renderList(); }
  draw();
}));

/* ---------- Graphique D3 ---------- */
const svg = d3.select("#chart");
const tip = $("tip");
const M = { top: 30, right: 28, bottom: 44, left: 62 };   // ajustées dans draw() selon la largeur
const isNarrow = W => W < 560;

// Calques persistants (pour permettre les transitions entre deux affichages)
svg.append("text").attr("x", 14).attr("y", 18).attr("fill", "#6b7785").attr("font-size", 12).text("Nombre d'inscriptions LOF");
const clip = svg.append("defs").append("clipPath").attr("id", "plot-clip").append("rect");
const g = svg.append("g").attr("transform", `translate(${M.left},${M.top})`);
const gGrid = g.append("g").attr("class", "grid");
const gY = g.append("g").attr("class", "axis myYaxis");
const gX = g.append("g").attr("class", "axis myXaxis");
const gSeries = g.append("g").attr("clip-path", "url(#plot-clip)");
const gHover = g.append("g");
const rule = gHover.append("line").attr("stroke", "#9aa5b1").attr("stroke-dasharray", "3 3").style("display", "none");
const dots = gHover.append("g");
const overlay = gHover.append("rect").attr("fill", "none").attr("pointer-events", "all");

const curve = d3.curveMonotoneX;    // interpolation lissée qui ne dépasse jamais les points (pas de valeur < 0)
const fmtY = d => d.toLocaleString("fr-FR");
let prevMax = null;     // maximum de l'axe Y actuellement affiché
let view = null;        // état courant, utilisé par le survol

// Échantillonne la courbe lissée de `values` en n points régulièrement répartis en x
const SAMPLES = 160;
const probe = svg.append("path").attr("fill", "none").attr("stroke", "none").style("visibility", "hidden").node();
function resample(values, line, x, n) {
  if (values.length < 2) { const p = [x(values[0].annee), line.y()(values[0])]; return Array.from({ length: n }, () => p); }
  probe.setAttribute("d", line(values));
  const total = probe.getTotalLength();
  const xa = x(values[0].annee), xb = x(values[values.length - 1].annee), out = [];
  for (let i = 0; i < n; i++) {
    const tx = xa + (xb - xa) * i / (n - 1);
    let lo = 0, hi = total;
    for (let k = 0; k < 14; k++) { const mid = (lo + hi) / 2; if (probe.getPointAtLength(mid).x < tx) lo = mid; else hi = mid; }
    out.push([tx, probe.getPointAtLength(hi).y]);
  }
  return out;
}

// Les années à 0 inscription sont considérées comme des erreurs de saisie : on les ignore,
// la courbe est donc interpolée entre les années restantes.
// Avant la première année renseignée, le nombre d'inscriptions est considéré comme nul
// et après la dernière année renseignée, jusqu'à X_DOMAIN[1] (points "synthétiques" à 0).
function cleanValues(name) {
  const v = byBreed.get(name).filter(d => d.nb > 0);
  if (!v.length) return v;
  const first = v[0].annee, last = v[v.length - 1].annee, out = [];
  const [x0, x1] = X_DOMAIN;
  // avant la première année renseignée : 0
  if (first > x0) out.push({ annee: x0, nb: 0, synthetic: true });
  if (first - 1 > x0) out.push({ annee: first - 1, nb: 0, synthetic: true });
  out.push(...v);
  // après la dernière année renseignée, jusqu'à la fin de l'axe : 0
  if (last + 1 < x1) out.push({ annee: last + 1, nb: 0, synthetic: true });
  if (last < x1) out.push({ annee: x1, nb: 0, synthetic: true });
  return out;
}

function draw(animate = true) {
  updateBreedCard();
  const W = $("chart-wrap").clientWidth, H = $("chart-wrap").clientHeight;
  svg.attr("width", W).attr("height", H);
  $("empty").style.display = selected.length ? "none" : "flex";
  tip.style.display = "none";

  Object.assign(M, isNarrow(W) ? { top: 28, right: 14, bottom: 38, left: 46 } : { top: 30, right: 28, bottom: 44, left: 62 });
  g.attr("transform", `translate(${M.left},${M.top})`);
  const iw = Math.max(W - M.left - M.right, 10), ih = Math.max(H - M.top - M.bottom, 10);
  clip.attr("x", -6).attr("y", -6).attr("width", iw + 12).attr("height", ih + 12);
  const series = selected.map(name => ({ name, values: cleanValues(name) }));
  const all = series.flatMap(s => s.values);
  view = null;

  if (!all.length) {
    gSeries.selectAll("*").remove();
    gX.selectAll("*").remove(); gY.selectAll("*").remove(); gGrid.selectAll("*").remove();
    prevMax = null;
    return;
  }

  const x = d3.scaleLinear().domain(X_DOMAIN).range([0, iw]);
  const y = d3.scaleLinear()
    .domain([0, Math.max(Y_MIN_MAX, d3.max(all, d => d.nb) * 1.1)]).nice()
    .range([ih, 0]);

  const first = prevMax === null;
  const instant = !animate || first;
  const tCurve = d3.transition().duration(instant ? 0 : CURVE_MS);
  const tAxis = d3.transition().duration(instant ? 0 : Y_AXIS_MS);

  /* --- Axes : comme dans histolof, l'axe Y est transitionné en place --- */
  gX.attr("transform", `translate(0,${ih})`)
    .call(d3.axisBottom(x).ticks(Math.max(4, Math.floor(iw / 70))).tickFormat(d3.format("d")));
  const yAxis = d3.axisLeft(y).ticks(6).tickFormat(fmtY);
  const yGrid = d3.axisLeft(y).ticks(6).tickSize(-iw).tickFormat("");
  gY.interrupt().transition(tAxis).call(yAxis);
  gGrid.interrupt().transition(tAxis).call(yGrid);
  prevMax = y.domain()[1];

  /* --- Courbes : trait épais, aire pleine de la même couleur (une seule race) ---
     Chaque courbe est rééchantillonnée en N points : le passage d'une race à l'autre
     est alors une interpolation point à point (la courbe "se déforme", comme dans histolof). */
  const line = d3.line().x(d => x(d.annee)).y(d => y(d.nb)).curve(curve);
  const y0 = y(0);
  const color = name => COLORS[selected.indexOf(name) % COLORS.length];
  const paths = s => {
    const pts = resample(s.values, line, x, SAMPLES);
    const L = "M" + pts.map(p => p[0].toFixed(1) + "," + p[1].toFixed(1)).join("L");
    const first = pts[0], last = pts[pts.length - 1];
    return { line: L, area: `${L}L${last[0].toFixed(1)},${y0.toFixed(1)}L${first[0].toFixed(1)},${y0.toFixed(1)}Z` };
  };

  // clé = position dans la sélection : la courbe n°i d'une race se transforme en la courbe n°i de la suivante
  const sel = gSeries.selectAll("g.serie").data(series, (d, i) => i);
  sel.exit().interrupt().transition(tCurve).style("opacity", 0).remove();
  const enter = sel.enter().append("g").attr("class", "serie").style("opacity", instant ? 1 : 0);
  enter.append("path").attr("class", "area");
  enter.append("path").attr("class", "line").attr("fill", "none").attr("stroke-width", 4)
    .attr("stroke-linejoin", "round").attr("stroke-linecap", "round");
  enter.transition(tCurve).style("opacity", 1);

  enter.merge(sel).each(function (s) {
    const el = d3.select(this), c = color(s.name), pd = paths(s);
    const a = el.select("path.area").attr("fill", c).style("display", series.length === 1 ? null : "none");
    const l = el.select("path.line").attr("stroke", c);
    const isNew = a.attr("d") == null;
    for (const [p, d] of [[a, pd.area], [l, pd.line]]) {
      if (isNew || instant) p.interrupt().attr("d", d);
      else p.interrupt().transition(tCurve).attr("d", d);
    }
  });

  /* --- Survol --- */
  view = { x, y, series, color, iw, ih, W };
  rule.attr("y1", 0).attr("y2", ih);
  overlay.attr("width", iw).attr("height", ih);
}

const bis = d3.bisector(d => d.annee).center;
overlay
  .on("pointermove pointerdown", ev => {
    if (!view) return;
    const { x, y, series, color, W } = view;
    const [mx] = d3.pointer(ev);
    const yr = x.invert(mx);
    const hits = series.filter(s => s.values.length)
      .map(s => ({ s, d: s.values[bis(s.values, yr)] }));
    const ref = hits.reduce((a, b) => Math.abs(a.d.annee - yr) <= Math.abs(b.d.annee - yr) ? a : b).d.annee;
    rule.style("display", null).attr("x1", x(ref)).attr("x2", x(ref));
    dots.selectAll("circle").data(hits).join("circle")
      .attr("cx", h => x(h.d.annee)).attr("cy", h => y(h.d.nb)).attr("r", 5)
      .attr("fill", h => color(h.s.name)).attr("stroke", "#fff").attr("stroke-width", 2);
    tip.innerHTML = hits.map(h =>
      `<div><span style="color:${color(h.s.name)}">●</span> ${series.length > 1 ? h.s.name + " · " : ""}${h.d.annee} : <strong>${h.d.nb.toLocaleString("fr-FR")}</strong></div>`).join("");
    tip.style.display = "block";
    const px = M.left + x(ref), py = M.top + d3.mean(hits, h => y(h.d.nb));
    const tw = tip.offsetWidth;
    tip.style.left = (px + 14 + tw > W ? px - tw - 14 : px + 14) + "px";
    tip.style.top = Math.max(4, py - 20) + "px";
  })
  .on("pointerleave", ev => { if (ev.pointerType === "touch") return;   // au doigt, l'infobulle reste affichée
    rule.style("display", "none"); dots.selectAll("*").remove(); tip.style.display = "none"; });

// Redimensionnement : redessin immédiat (sans animation)
new ResizeObserver(() => draw(false)).observe($("chart-wrap"));
