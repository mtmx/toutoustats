/* ---------- Carte de répartition par département ----------
   Jointures :
     data/deps.geojson            (properties.INSEE_DEP / departement / NOM_DEP)
   + data/refSCC_dep_icad.csv     (nom_s, departement, pct_pop_tot)
   => pour la race sélectionnée, la part (pct_pop_tot) des chiens du département qui sont de cette race.
   Style repris de histolof/dep_icad.html : échelle de couleurs fixe, légende, transition de 700 ms. */

const GEO_URL = "data/deps.geojson";
const DEP_URL = "data/refSCC_dep_icad.csv";
const MAP_FILL_MS = 700;

// échelle de couleurs de dep_icad.html (valeurs = part de la population canine du département)
const fillScale = d3.scaleLinear()
  .domain([0, 0.001, 0.01, 0.02, 0.06, 0.08, 0.1])
  .range(["#fdfdfd", "#def5e5", "#8ad9b1", "#3fb7ad", "#348fa7", "#37659e", "#423c7b"])
  .clamp(true);
const NO_DATA = "#b3b3b3";

const mapSvg = d3.select("#map");
let geo = null;                        // FeatureCollection
let pctByBreed = new Map();            // race -> Map(clé département -> part)
let mapBreed = null;                   // race actuellement affichée
let mapKey = null, mapMulti = false;   // mapMulti : plusieurs races sélectionnées => carte grisée
let mapPaths = null;
let mapReady = false;

const pctFmt = v => { const p = v * 100;
  return p.toLocaleString("fr-FR", { minimumFractionDigits: 1, maximumFractionDigits: p < 1 ? 2 : 1 }) + " %"; };
// "01" -> "1", "2a" -> "2A" : clé commune entre le CSV et le geojson
const depKey = s => { s = String(s).trim().toUpperCase(); return /^\d+$/.test(s) ? String(+s) : s; };
const featureKeys = f => [f.properties.INSEE_DEP, f.properties.departement]
  .filter(v => v !== undefined && v !== null && v !== "").map(depKey);

function valueFor(f, breedMap) {
  if (!breedMap) return NaN;
  for (const k of featureKeys(f)) if (breedMap.has(k)) return breedMap.get(k);
  return NaN;
}

// Le geojson fourni est en coordonnées projetées (Lambert-93, en mètres) : on le détecte
// et on utilise une projection "identité" (axe Y inversé) ; sinon (lon/lat) projection conique conforme.
function firstCoord(c) { while (Array.isArray(c) && Array.isArray(c[0])) c = c[0]; return c; }
function makeProjection(w, h) {
  const [x0] = firstCoord(geo.features[0].geometry.coordinates);
  const proj = Math.abs(x0) > 1000
    ? d3.geoIdentity().reflectY(true)
    : d3.geoConicConformal().parallels([44, 49]).rotate([-3, 0]);
  return proj.fitExtent([[6, 6], [w - 6, h - 6]], geo);
}

function renderMap() {
  if (!geo) return;
  const wrap = document.getElementById("map-svg-wrap");
  const w = wrap.clientWidth, h = wrap.clientHeight;
  if (w < 20 || h < 20) return;
  mapSvg.attr("width", w).attr("height", h);
  const path = d3.geoPath().projection(makeProjection(w, h));

  mapPaths = mapSvg.selectAll("path.dep").data(geo.features, f => featureKeys(f)[0])
    .join("path").attr("class", "dep").attr("d", path)
    .attr("stroke", "#555e6b").attr("stroke-width", 0.75).attr("stroke-linejoin", "round")
    .on("mouseover click", (ev, f) => showDep(f))   // "click" : fonctionne aussi au toucher
    .on("mouseout", hideDep);
  colorMap(false);
}

function colorMap(animate = true) {
  if (!mapPaths) return;
  const breedMap = pctByBreed.get(mapBreed);
  const fill = f => { const v = valueFor(f, breedMap); return Number.isFinite(v) ? fillScale(v) : NO_DATA; };
  if (animate) mapPaths.interrupt().transition().duration(MAP_FILL_MS).attr("fill", fill);
  else mapPaths.interrupt().attr("fill", fill);
  const msg = document.getElementById("map-msg");
  msg.textContent = mapMulti ? "Carte indisponible lorsque plusieurs races sont comparées."
    : !mapBreed ? "Sélectionnez une race pour afficher sa répartition."
    : !breedMap ? "Pas de données de répartition pour cette race." : "";
}

function showDep(f) {
  const v = valueFor(f, pctByBreed.get(mapBreed));
  document.getElementById("map-dep").textContent = f.properties.NOM_DEP || "";
  document.getElementById("map-val").textContent = Number.isFinite(v) ? pctFmt(v) : "n.d.";
}
function hideDep() {
  document.getElementById("map-dep").textContent = " ";
  document.getElementById("map-val").textContent = " ";
}

// Appelée par app.js quand la race sélectionnée change
function updateMap(name, multi = false) {
  const key = multi ? "\0multi" : (name || "");
  if (key === mapKey) return;
  mapKey = key; mapMulti = multi; mapBreed = multi ? null : (name || null);
  if (mapReady) colorMap(true);
}

// Légende (reprend les seuils de l'échelle)
(function buildLegend() {
  const lg = d3.select("#map-legend");
  lg.selectAll("div").data(fillScale.domain().slice().reverse()).join("div").attr("class", "lg-item").html(d =>
    `<span class="lg-sw" style="background:${fillScale(d)}"></span><span class="lg-tx">${(d * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %</span>`);
})();

const loadText = u => fetch(u).then(r => { if (!r.ok) throw new Error(`${u} : HTTP ${r.status}`); return r; });
Promise.all([
  loadText(GEO_URL).then(r => r.json()),
  loadText(DEP_URL).then(r => r.text())
]).then(([g, csv]) => {
  geo = g;
  d3.csvParse(csv.replace(/^﻿/, "")).forEach(d => {
    const name = (d.nom_s || "").trim(), v = parseFloat(d.pct_pop_tot);   // nombre (pas de toFixed : il renvoie une chaîne et arrondirait 0,025 à "0.0")
    if (!name || !Number.isFinite(v)) return;
    if (!pctByBreed.has(name)) pctByBreed.set(name, new Map());
    pctByBreed.get(name).set(depKey(d.departement), v);
  });
  mapReady = true;
  renderMap();
  new ResizeObserver(() => renderMap()).observe(document.getElementById("map-svg-wrap"));
}).catch(err => {
  document.getElementById("map-msg").textContent = `Carte indisponible (${err.message})`;
});