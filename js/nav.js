"use strict";
PAGES.nav = function () {
    const opt = (l, v, sel) => `<option value="${esc(v)}" ${sel ? "selected" : ""}>${esc(l)}</option>`;
    const here = (state.gps && N[state.gps] ? [["📡 My GPS position", state.gps]] : []).concat(PLACES.map(p => [p.name, p.node]));
    const alg = [["astar", "A*"], ["dijkstra", "Dijkstra"], ["both", "Compare both"]].map(([v, l]) => opt(l, v, state.algo === v)).join("");
    const adminTools = state.role === "admin" ? `<div class="adminbar"><span class="note"><b>Admin Map Controls:</b> BCIHS (${fmt10(BCIHS.lat)}°N, ${fmt10(BCIHS.lng)}°E, z=${BCIHS.zoom}) · ${Object.keys(N).length} nodes, ${PLACES.length} landmarks</span><button type="button" class="btn ghost" id="refmap">↻ Refresh Campus Map</button></div>
        <div class="adminbar" style="margin-top:8px">${state.draw ? `<button type="button" class="btn" id="wsave">✔ Save walkway</button><button type="button" class="btn ghost" id="wundo">↶ Undo point</button><button type="button" class="btn ghost" id="wcancel">✖ Cancel</button><span class="note">Tap the map to trace a walkway. Tap near a path or point to connect to it.</span>` : `<button type="button" class="btn ghost" id="wdraw">✏️ Draw walkway</button><button type="button" class="btn ghost" id="wdel">🗑 Remove last walkway</button><span class="note">Walkways you draw show in green and are used for routing.</span>`}</div>` : "";
    return `<div class="card"><h2>🧭 GPS &amp; Navigation</h2>${adminTools}${MAPNOTE()}
 <div class="row"><div style="flex:1;min-width:150px"><label class="note" for="gps">Your location</label><select id="gps">${here.map(([l, v]) => opt(l, v, state.from === v)).join("")}</select></div>
 <div style="flex:1;min-width:150px"><label class="note" for="dst">Destination</label><select id="dst"><option value="">Choose…</option>${PLACES.filter(p => p.node !== state.from).map(p => opt(p.name, p.node, state.dest === p.node)).join("")}</select></div>
 <div style="flex:1;min-width:150px"><label class="note" for="alg">Algorithm</label><select id="alg">${alg}</select></div></div>
 <div class="row" style="margin-top:12px"><button class="btn" id="show">Display path</button><button class="btn ghost" id="loc">📡 Use my GPS</button><button class="btn" id="trk">${state.tracking ? "■ Stop live tracking" : "▶ Live tracking (A*)"}</button></div>
 <div class="res" id="msg" role="status"></div><div id="map"></div></div>`};
PAGES.nav.after = () => {
    drawMap($("#map"), state.route);
    $("#gps").onchange = e => { const x = e.target.value; if (x !== state.gps) { state.gps = null; state.gpsLL = null; state.gpsAcc = null } state.from = x; state.route = null; saveUi(); render() };
    $("#dst").onchange = e => { state.dest = e.target.value; state.route = null; saveUi(); if (state.tracking && state.lastF) updateTrack(state.lastF) };
    $("#alg").onchange = e => { state.algo = e.target.value; saveUi() };
    $("#show").onclick = () => showRoute(state.from, $("#dst").value, $("#msg"), $("#map"));
    $("#loc").onclick = locate; $("#trk").onclick = toggleTrack;
    const on = (id, f) => { const b = $(id); if (b) b.onclick = f };
    on("#wdraw", () => { state.draw = { pts: [] }; render() });
    on("#wundo", () => { state.draw.pts.pop(); drawDraft() });
    on("#wcancel", () => { state.draw = null; render() });
    on("#wsave", saveWalkway); on("#wdel", removeLastWalkway);
    const ref = $("#refmap");
    if (ref) ref.onclick = async () => { ref.disabled = true; ref.textContent = "Refreshing…"; try { const r = await api("/api/campus?refresh=1"); setCampus(r.campus); LM = null; render() } catch (x) { $("#msg").textContent = x.message; ref.disabled = false; ref.textContent = "↻ Refresh Campus Map" } }
};
boot("nav", ["campus"]);
