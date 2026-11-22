"use strict";
/* Campus graph na Galing sa OpenStreetMap */
let N = {}, E = [], adj = {}, PLACES = [], CAMPUS = null; // N: vertex id -> [x,y] in metres (x east, y south of the campus centre)
const dist = (a, b) => Math.hypot(N[a][0] - N[b][0], N[a][1] - N[b][1]);
function setCampus(c) {
  CAMPUS = c; N = c.nodes; E = c.edges; PLACES = c.places; adj = {};
  for (const k in N) adj[k] = [];
  E.forEach(([a, b]) => { const w = dist(a, b); adj[a].push([b, w]); adj[b].push([a, w]) })
}
const placeName = id => (PLACES.find(p => p.node === id) || {}).name;
const defaultFrom = () => (PLACES.find(p => /gate/i.test(p.name)) || PLACES[0] || {}).node || "";
let campusP = null;
function ensureCampus() { return campusP || (campusP = api("/api/campus").then(r => { setCampus(r.campus); state.mapError = ""; if (!state.from || !N[state.from]) state.from = defaultFrom(); if (state.gps && !N[state.gps]) state.gps = null; return loadMapCfg() }).catch(x => { state.mapError = x.message; campusP = null; return false })) }
const placeList = () => '<datalist id="places"></datalist>';
const fillPlaces = () => { const d = $("#places"); if (d) d.innerHTML = PLACES.map(p => `<option value="${esc(p.name)}">`).join("") };

/* Dijkstra and A* */
function search(s, t, useH) {
  const d = { [s]: 0 }, prev = {}, closed = new Set(), order = [], open = [[useH ? dist(s, t) : 0, s]];
  while (open.length) {
    open.sort((a, b) => a[0] - b[0]); const u = open.shift()[1];
    if (closed.has(u)) continue; closed.add(u); order.push(u);
    if (u === t) break;
    for (const [v, w] of adj[u]) {
      const nd = d[u] + w;
      if (nd < (d[v] ?? Infinity)) { d[v] = nd; prev[v] = u; open.push([nd + (useH ? dist(v, t) : 0), v]) }
    }
  }
  if (!(t in d)) return null;
  const path = []; for (let c = t; c; c = prev[c])path.unshift(c);
  return { path, m: Math.round(d[t]), explored: order, visited: order.length }
}

/* Device GPS */
function snapToCampus(lat, lng) {
  const x = (lng - CAMPUS.origin.lng) * 111320 * Math.cos(CAMPUS.origin.lat * Math.PI / 180), y = -(lat - CAMPUS.origin.lat) * 110540;
  let best = null, bd = Infinity;
  for (const k in N) { const h = Math.hypot(N[k][0] - x, N[k][1] - y); if (h < bd) { bd = h; best = k } }
  return { node: best, m: bd, off: bd > 120 }
}

/* Map + routing UI */
const MAPY_BCIHS_URL = "https://mapy.com/en/turisticka?x=121.0545275&y=13.7553417&z=19";
const MAPNOTE = () => state.mapError ? `<p class="err">${esc(state.mapError)}</p>` : [CAMPUS && CAMPUS.estimated ? '<p class="note">OpenStreetMap has no walkways mapped inside this campus yet, so routes use straight-line links between places.</p>' : "", !state.lfOk ? '<p class="note">Couldn’t load the street map (check your internet), so the schematic map is shown.</p>' : !(state.cfg && state.cfg.mapyKey) ? `<p class="note">Showing BCIHS campus map (13.75534°N, 121.05453°E). <a href="${MAPY_BCIHS_URL}" target="_blank" rel="noopener">Open in Mapy.com (Turistická) ↗</a> or switch to the <b>Mapy.com Embed</b> layer on the map.</p>` : ""].join("");
const lbl = id => placeName(id) || (id === state.gps ? "Your location" : null);
function drawSvg(el, r) {
  const xs = Object.values(N).map(p => p[0]), ys = Object.values(N).map(p => p[1]), pad = 20;
  const x0 = Math.min(...xs) - pad, y0 = Math.min(...ys) - pad, w = Math.max(...xs) - x0 + pad, h = Math.max(...ys) - y0 + pad, u = Math.max(w, h) / 100;
  const pts = r ? r.path : [], ex = r ? r.explored : [], gp = state.gpsXY || (state.gps && N[state.gps]) || null;
  el.innerHTML = `<svg class="map" viewBox="${x0} ${y0} ${w} ${h}" role="img" aria-label="BCIHS campus map"><g stroke="var(--tint2)" stroke-width="${u * 1.6}" stroke-linecap="round">${E.map(([a, b]) => `<line x1="${N[a][0]}" y1="${N[a][1]}" x2="${N[b][0]}" y2="${N[b][1]}"/>`).join("")}</g>
 ${ex.map(k => `<circle cx="${N[k][0]}" cy="${N[k][1]}" r="${u * .9}" fill="var(--tint2)" stroke="var(--red)" stroke-width="${u * .25}"/>`).join("")}
 ${pts.length ? `<polyline fill="none" stroke="var(--red)" stroke-width="${u * .9}" stroke-dasharray="${u * 2.4} ${u * 1.8}" stroke-linecap="round" stroke-linejoin="round" points="${pts.map(p => N[p].join(",")).join(" ")}"/>` : ""}
 ${PLACES.map(p => { const on = pts[0] === p.node || pts[pts.length - 1] === p.node; return `<g><circle cx="${N[p.node][0]}" cy="${N[p.node][1]}" r="${on ? u * 1.6 : u * 1.1}" fill="${on ? "var(--red)" : "var(--card)"}" stroke="var(--red)" stroke-width="${u * .4}"/><text x="${N[p.node][0]}" y="${N[p.node][1] + u * 3.6}" text-anchor="middle" font-size="${u * 2.2}" fill="var(--ink)">${esc(p.name)}</text></g>` }).join("")}
 ${gp ? `<circle cx="${gp[0]}" cy="${gp[1]}" r="${u * 1.6}" fill="#2a7bd8" stroke="#fff" stroke-width="${u * .4}"><title>Your GPS position</title></circle>` : ""}</svg>`
}
function showRoute(from, to, msg, mapEl) {
  if (!CAMPUS) { msg.textContent = state.mapError || "The campus map isn’t loaded."; return }
  if (!from || !N[from]) { msg.textContent = "Pick where you are first."; return }
  if (!to || !N[to]) { msg.textContent = "Pick a destination from the list."; return }
  if (from === to) { msg.textContent = "You’re already there."; drawMap(mapEl, null); return }
  const run = h => { const t = performance.now(), r = search(from, to, h); if (r) r.ms = performance.now() - t; return r };
  const A = run(true), D = run(false), main = state.algo === "dijkstra" ? D : A;
  if (!A) { msg.textContent = "No walkable route between those two points on the campus map."; drawMap(mapEl, null); return }
  state.route = main; drawMap(mapEl, main);
  const rows = state.algo === "both" ? [["A*", A], ["Dijkstra", D]] : [[state.algo === "dijkstra" ? "Dijkstra" : "A*", main]];
  const via = main.path.map(lbl).filter((x, i, a) => x && x !== a[i - 1]);
  msg.innerHTML = `<b>${via.map(esc).join(" → ")}</b><br>About ${main.m} m, ${Math.max(1, Math.round(main.m / 80))} min walk.<div class="tblwrap"><table><tr><th>Algorithm</th><th>Distance</th><th>Nodes explored</th><th>Time</th></tr>${rows.map(([n, r]) => `<tr><td>${n}</td><td>${r.m} m</td><td>${r.visited} of ${Object.keys(N).length}</td><td>${r.ms.toFixed(2)} ms</td></tr>`).join("")}</table></div>`;
  api("/api/routes", { method: "POST", body: { src: lbl(from) || from, dst: lbl(to) || to, algo: state.algo, meters: main.m } }).catch(() => { })
}

/* Map layer: Leaflet centered BCIHS + Mapy.com integration*/
const BCIHS = { lat: 13.7553417, lng: 121.0545275, zoom: 19 };
const LEAFLET = "https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/";
let LM = null;
const KX = () => 111320 * Math.cos(CAMPUS.origin.lat * Math.PI / 180);
const toXY = (lat, lng) => [(lng - CAMPUS.origin.lng) * KX(), -(lat - CAMPUS.origin.lat) * 110540];
const toLL = p => ({ lat: CAMPUS.origin.lat - p[1] / 110540, lng: CAMPUS.origin.lng + p[0] / KX() });
function nearest(p) {
  let best = null, bd = Infinity;
  for (const k in N) { const h = Math.hypot(N[k][0] - p[0], N[k][1] - p[1]); if (h < bd) { bd = h; best = k } }
  return { node: best, m: bd, off: bd > 120 }
}
function loadLeaflet() {
  if (window.L) return Promise.resolve(true);
  return new Promise(res => {
    const css = document.createElement("link"); css.rel = "stylesheet"; css.href = LEAFLET + "leaflet.css"; document.head.appendChild(css);
    const s = document.createElement("script"); s.src = LEAFLET + "leaflet.js"; s.async = true;
    s.onload = () => res(!!window.L); s.onerror = () => res(false); document.head.appendChild(s); setTimeout(() => res(!!window.L), 12000)
  })
}
async function loadMapCfg() {
  if (state.cfg) return true;
  try { state.cfg = (await api("/api/config")).config } catch (e) { state.cfg = {} }
  state.lfOk = await loadLeaflet(); return true
}
function drawMap(el, r) {
  if (!CAMPUS) { el.innerHTML = ""; return }
  if (state.lfOk && window.L) drawLeaflet(el, r); else drawSvg(el, r)
}
function baseLayers(map, div) {
  const key = state.cfg && state.cfg.mapyKey;
  const Logo = L.Control.extend({
    options: { position: "bottomleft" }, onAdd: () => {
      const a = L.DomUtil.create("a"); a.href = MAPY_BCIHS_URL; a.target = "_blank"; a.rel = "noopener"; a.title = "Open BCIHS in Mapy.com";
      a.innerHTML = '<img src="https://api.mapy.com/img/api/logo.svg" alt="Mapy.com" width="80">'; return a
    }
  });
  new Logo().addTo(map);
  if (!key) {
    const osm = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 20, maxNativeZoom: 19, attribution: "&copy; OpenStreetMap contributors · BCIHS" });
    const sat = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 20, maxNativeZoom: 19, attribution: "&copy; Esri" });
    osm.addTo(map);
    L.control.layers({ "Campus Street (OSM)": osm, "Aerial / Satellite": sat }, null, { collapsed: true }).addTo(map);
    map.on("baselayerchange", e => div.classList.toggle("aerial", e.name === "Aerial / Satellite"));
    return
  }
  const tiles = (set, native) => L.tileLayer("https://api.mapy.com/v1/maptiles/" + set + "/256/{z}/{x}/{y}?apikey=" + encodeURIComponent(key),
    { maxZoom: 20, maxNativeZoom: native, attribution: "&copy; Seznam.cz a.s. and others, &copy; OpenStreetMap contributors" });
  const set = { "Outdoor (Turistická)": tiles("outdoor", 19), "Basic": tiles("basic", 19), "Aerial": tiles("aerial", 18) };
  set["Outdoor (Turistická)"].addTo(map); L.control.layers(set, null, { collapsed: true }).addTo(map);
  map.on("baselayerchange", e => div.classList.toggle("aerial", e.name === "Aerial"))
}
function drawLeaflet(el, r) {
  if (!LM || LM.el !== el || !el.firstChild) {
    if (LM) LM.map.remove();
    el.innerHTML = `<div class="mapwrap"><div class="maptabs"><button type="button" class="mtab active" data-mode="interactive">🧭 Interactive Routing Map</button><button type="button" class="mtab" data-mode="mapy">🗺️ Mapy.com Turistická (BCIHS)</button><a class="mtab" href="${MAPY_BCIHS_URL}" target="_blank" rel="noopener">↗ Open Mapy.com</a></div><div class="gmap lmap"></div><iframe class="gmap hide" title="Mapy.com BCIHS Map" src="${MAPY_BCIHS_URL}" loading="lazy" referrerpolicy="no-referrer-when-downgrade"></iframe></div>`;
    const wrap = el.firstChild, div = wrap.querySelector(".lmap"), ifr = wrap.querySelector("iframe");
    wrap.querySelectorAll("button.mtab").forEach(btn => btn.onclick = () => {
      wrap.querySelectorAll("button.mtab").forEach(b => b.classList.toggle("active", b === btn));
      const isMapy = btn.dataset.mode === "mapy";
      div.classList.toggle("hide", isMapy); ifr.classList.toggle("hide", !isMapy);
      if (!isMapy) setTimeout(() => map.invalidateSize(), 50)
    });
    const map = L.map(div, { center: [BCIHS.lat, BCIHS.lng], zoom: BCIHS.zoom, maxZoom: 20 });
    baseLayers(map, div);
    L.marker([BCIHS.lat, BCIHS.lng]).bindPopup("<b>Batangas City Integrated High School (BCIHS)</b><br>13.75534°N, 121.05453°E").addTo(map);
    const ll = id => toLL(N[id]), pts = PLACES.map(p => ll(p.node));
    if (E.length) L.polyline(E.map(([a, c]) => [ll(a), ll(c)]), { color: "#c5222a", weight: 3, opacity: .35, interactive: false }).addTo(map);
    PLACES.forEach((p, i) => L.circleMarker(pts[i], { radius: 7, color: "#c5222a", weight: 3, fillColor: "#fff", fillOpacity: 1 })
      .bindTooltip(p.name, { permanent: true, direction: "top", offset: [0, -6], className: "plabel" }).addTo(map));
    map.setView([BCIHS.lat, BCIHS.lng], BCIHS.zoom);
    LM = {
      el, map, route: L.polyline([], { color: "#c5222a", weight: 6 }).addTo(map),
      dot: L.circleMarker([0, 0], { radius: 9, color: "#fff", weight: 3, fillColor: "#2a7bd8", fillOpacity: 1 })
    }
  }
  LM.route.setLatLngs(r ? r.path.map(id => toLL(N[id])) : []);
  const gp = state.gpsXY || (state.gps && N[state.gps]);
  if (gp) { LM.dot.setLatLng(toLL(gp)); LM.dot.addTo(LM.map) } else LM.dot.remove();
  if (state.tracking && gp) LM.map.panTo(toLL(gp));
  else if (r) LM.map.fitBounds(LM.route.getBounds(), { maxZoom: 19, padding: [40, 40] })
}

/* Device GPS and live tracking (Nag uupdate si A* constantly everytime na nagalaw)  */
const geoErr = m => e => { m.textContent = e.code === 1 ? "Location is blocked. Allow it for this site (phones need HTTPS; computers can use localhost)." : "Couldn’t get your location." };
const viaText = r => r.path.map(lbl).filter((x, i, a) => x && x !== a[i - 1]).map(esc).join(" → ");
function locate() {
  const m = $("#msg");
  if (!navigator.geolocation) { m.textContent = "This browser has no GPS support."; return }
  if (!CAMPUS) { m.textContent = "The campus map isn’t loaded."; return }
  m.textContent = "Locating…";
  navigator.geolocation.getCurrentPosition(p => {
    const xy = toXY(p.coords.latitude, p.coords.longitude), s = nearest(xy);
    if (s.off) { m.textContent = "You appear to be about " + Math.round(s.m) + " m from the nearest mapped campus path. Pick your location from the list instead."; return }
    Object.assign(state, { gps: s.node, gpsXY: xy, from: s.node, route: null }); saveUi(); render()
  }, geoErr(m), { enableHighAccuracy: true, timeout: 10000 })
}
function stopTrack() {
  if (state.watch != null && navigator.geolocation) navigator.geolocation.clearWatch(state.watch);
  state.watch = null; state.tracking = false;
  const b = $("#trk"); if (b) b.textContent = "▶ Live tracking (A*)"
}
function toggleTrack() {
  if (state.tracking) { stopTrack(); return }
  const m = $("#msg");
  if (!navigator.geolocation) { m.textContent = "This browser has no GPS support."; return }
  if (!CAMPUS) { m.textContent = "The campus map isn’t loaded."; return }
  if (!state.dest) { m.textContent = "Choose a destination first."; return }
  state.route = null; state.tracking = true; $("#trk").textContent = "■ Stop live tracking"; m.textContent = "Locating…";
  api("/api/routes", { method: "POST", body: { src: "live GPS", dst: placeName(state.dest) || state.dest, algo: "astar-live", meters: 0 } }).catch(() => { });
  state.watch = navigator.geolocation.watchPosition(onFix, e => { geoErr(m)(e); if (e.code === 1) stopTrack() }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 20000 })
}
function onFix(p) {
  const m = $("#msg"); if (!m || !CAMPUS) { stopTrack(); return }
  const acc = Math.round(p.coords.accuracy);
  if (acc > 60) { m.textContent = "Waiting for a better GPS signal (±" + acc + " m)…"; return }
  const xy = toXY(p.coords.latitude, p.coords.longitude), s = nearest(xy);
  state.gpsXY = xy;
  if (s.off) { state.gps = null; m.textContent = "You’re about " + Math.round(s.m) + " m from the mapped campus paths. Still tracking…"; drawMap($("#map"), state.route); return }
  if (s.node !== state.gps || !state.route) { state.gps = s.node; state.from = s.node; state.route = search(s.node, state.dest, true) }
  const r = state.route;
  if (!r) { m.textContent = "No walkable route from here."; drawMap($("#map"), null); return }
  const left = r.m + Math.round(s.m);
  if (s.node === state.dest || left <= 10) { m.innerHTML = "✅ You’ve arrived at <b>" + esc(placeName(state.dest) || "your destination") + "</b>."; drawMap($("#map"), null); stopTrack(); return }
  m.innerHTML = `<b>${viaText(r)}</b><br>📍 Live: about ${left} m left, ${Math.max(1, Math.round(left / 80))} min walk. A* explored ${r.visited} of ${Object.keys(N).length} points.`;
  drawMap($("#map"), r)
}
