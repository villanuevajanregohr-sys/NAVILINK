"use strict";
PAGES.nav = function () {
    const opt = (l, v, sel) => `<option value="${esc(v)}" ${sel ? "selected" : ""}>${esc(l)}</option>`;
    const here = (state.gps && N[state.gps] ? [["📡 My GPS position", state.gps]] : []).concat(PLACES.map(p => [p.name, p.node]));
    const alg = [["astar", "A*"], ["dijkstra", "Dijkstra"], ["both", "Compare both"]].map(([v, l]) => opt(l, v, state.algo === v)).join("");
    const adminTools = state.role === "admin" ? `<div class="adminbar"><span class="note"><b>Admin Map Controls:</b> BCIHS (13.75534°N, 121.05453°E, z=19) · ${Object.keys(N).length} nodes, ${PLACES.length} landmarks</span><button type="button" class="btn ghost" id="refmap">↻ Refresh Campus Map</button></div>` : "";
    return `<div class="card"><h2>🧭 GPS &amp; Navigation</h2>${adminTools}${MAPNOTE()}
 <div class="row"><div style="flex:1;min-width:150px"><label class="note" for="gps">Your location</label><select id="gps">${here.map(([l, v]) => opt(l, v, state.from === v)).join("")}</select></div>
 <div style="flex:1;min-width:150px"><label class="note" for="dst">Destination</label><select id="dst"><option value="">Choose…</option>${PLACES.filter(p => p.node !== state.from).map(p => opt(p.name, p.node, state.dest === p.node)).join("")}</select></div>
 <div style="flex:1;min-width:150px"><label class="note" for="alg">Algorithm</label><select id="alg">${alg}</select></div></div>
 <div class="row" style="margin-top:12px"><button class="btn" id="show">Display path</button><button class="btn ghost" id="loc">📡 Use my GPS</button><button class="btn" id="trk">${state.tracking ? "■ Stop live tracking" : "▶ Live tracking (A*)"}</button></div>
 <div class="res" id="msg" role="status"></div><div id="map"></div></div>`};
PAGES.nav.after = () => {
    drawMap($("#map"), state.route);
    $("#gps").onchange = e => { const x = e.target.value; if (x !== state.gps) { state.gps = null; state.gpsXY = null } state.from = x; state.route = null; saveUi(); render() };
    $("#dst").onchange = e => { state.dest = e.target.value; state.route = null; saveUi() };
    $("#alg").onchange = e => { state.algo = e.target.value; saveUi() };
    $("#show").onclick = () => showRoute(state.from, $("#dst").value, $("#msg"), $("#map"));
    $("#loc").onclick = locate; $("#trk").onclick = toggleTrack;
    const ref = $("#refmap");
    if (ref) ref.onclick = async () => { ref.disabled = true; ref.textContent = "Refreshing…"; try { const r = await api("/api/campus?refresh=1"); setCampus(r.campus); LM = null; render() } catch (x) { $("#msg").textContent = x.message; ref.disabled = false; ref.textContent = "↻ Refresh Campus Map" } }
};
boot("nav", ["campus"]);
