"use strict";
PAGES.home = function () {
  const s = state.role, admin = s === "admin";
  const quick = MENUS[s].filter(m => m[0] !== "home").slice(0, 5).map(m => `<button class="q" onclick="go('${m[0]}')"><span>${m[1]}</span>${m[2]}</button>`).join("");
  const gpsCard = `<div class="card"><h2>📍 BCIHS GPS &amp; Route Finder</h2><div class="row"><input id="qd" list="places" placeholder="Enter destination…" aria-label="Destination"><button class="btn" id="qf">Find route</button><button class="btn ghost" onclick="go('nav')">Full GPS</button></div>${placeList()}<div id="qm"></div></div>`;
  return `<div class="card hero"><div><div style="color:var(--mute)">${greet},</div><h1>${esc(state.user)}!</h1><p>Let’s make your school day easier with NAVILINK.</p></div>${SCHOOL}</div>
 <div class="grid"><div class="stack">
 ${admin ? '<div class="stats" id="stats"></div>' : ""}
 <div class="card"><h2>⚡ Quick access</h2><div class="quick">${quick}</div></div>
 ${gpsCard}
 ${admin ? '<div class="card"><h2>🕘 Recent activity</h2><div id="act"></div></div>' : ""}
 </div><div class="stack"><div class="card"><h2>📅 Upcoming events</h2>${evHTML()}</div><div class="card"><h2>📣 Announcements</h2>${annHTML()}</div></div></div>`
};
PAGES.home.after = async () => {
  const m = $("#qm"); ensureCampus().then(() => { fillPlaces(); drawMap(m, null) });
  const run = async () => {
    await ensureCampus(); const msg = document.createElement("div"); msg.className = "res"; const map = document.createElement("div"); m.replaceChildren(msg, map);
    const k = PLACES.find(x => x.name.toLowerCase() === $("#qd").value.trim().toLowerCase()); showRoute(state.from, k && k.node, msg, map)
  };
  $("#qf").onclick = run; $("#qd").onkeydown = e => { if (e.key === "Enter") run() };
  if (state.role === "admin") {
    const [s, a] = await Promise.all([api("/api/stats"), api("/api/activity?limit=6")]);
    $("#stats").innerHTML = [["Total users", s.users], ["Upcoming events", s.events], ["Routes created", s.routes], ["Announcements", s.announcements]].map(([l, v]) => `<div class="card"><strong>${v}</strong><small>${l}</small></div>`).join("");
    $("#act").innerHTML = a.activity.map(x => `<div class="ann"><span><span class="dot">●</span> <b>${esc(x.actor || "system")}</b> · ${esc(x.msg)}</span><small>${esc(x.at)}</small></div>`).join("") || '<p class="note">No activity yet.</p>';
  }
};
boot("home", ["events", "anns"]);
