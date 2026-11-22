"use strict";
/* Event calendar */
const cal = { y: new Date().getFullYear(), m: new Date().getMonth(), sel: null };
const dayKey = (y, m, d) => y + "-" + pad(m + 1) + "-" + pad(d);
function showCalendar(box) {
  const first = new Date(cal.y, cal.m, 1).getDay(), total = new Date(cal.y, cal.m + 1, 0).getDate(), tk = today();
  let cells = '<div class="cday empty"></div>'.repeat(first);
  for (let d = 1; d <= total; d++) {
    const k = dayKey(cal.y, cal.m, d), ev = data.events.filter(x => x.ts === k);
    cells += `<button class="cday${k === tk ? " today" : ""}${k === cal.sel ? " sel" : ""}" data-k="${k}"><b>${d}</b>${ev.slice(0, 2).map(x => `<span class="chip">${esc(x.title)}</span>`).join("")}${ev.length > 2 ? `<small>+${ev.length - 2} more</small>` : ""}</button>`
  }
  const list = cal.sel ? data.events.filter(x => x.ts === cal.sel) : data.events.filter(x => x.ts.startsWith(cal.y + "-" + pad(cal.m + 1)));
  box.innerHTML = `<div class="calhead"><button class="cbtn" id="cprev" aria-label="Previous month">‹</button><h2>${MONTHS[cal.m]} ${cal.y}</h2><button class="cbtn" id="ctoday">Today</button><button class="cbtn" id="cnext" aria-label="Next month">›</button></div>
 <div class="cgrid">${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map(d => `<div class="cwk">${d}</div>`).join("")}${cells}</div>
 <h2 style="margin-top:16px">${cal.sel ? "Events on " + cal.sel : "Events this month"}</h2>${list.map(evRow).join("") || '<p class="note">No events.</p>'}`;
  const shift = n => { cal.m += n; if (cal.m < 0) { cal.m = 11; cal.y-- } if (cal.m > 11) { cal.m = 0; cal.y++ } cal.sel = null; showCalendar(box) };
  box.querySelector("#cprev").onclick = () => shift(-1); box.querySelector("#cnext").onclick = () => shift(1);
  box.querySelector("#ctoday").onclick = () => { const n = new Date(); cal.y = n.getFullYear(); cal.m = n.getMonth(); cal.sel = null; showCalendar(box) };
  box.querySelectorAll(".cday[data-k]").forEach(b => b.onclick = () => { cal.sel = cal.sel === b.dataset.k ? null : b.dataset.k; showCalendar(box) })
}
PAGES.events = () => `<div class="card"><h2>📅 Event calendar</h2><div id="calBox"></div></div>${state.role === "admin" ? `<div class="card"><h2>➕ Create event</h2><div class="row"><input id="en" placeholder="Event name" aria-label="Event name"><input id="ed" type="date" aria-label="Date"><input id="et" type="time" aria-label="Time"><input id="ep" placeholder="Location" aria-label="Location"><button class="btn" id="ec">Save event</button></div><p class="err" id="eerr" role="alert"></p></div>` : ""}`;
PAGES.events.after = () => {
  const box = $("#calBox"); showCalendar(box);
  if (state.role !== "admin") return;
  $("#ec").onclick = async () => {
    const t = $("#en").value.trim(), d = $("#ed").value, h = $("#et").value, p = $("#ep").value.trim();
    if (!t || !d || !h || !p) { $("#eerr").textContent = "Fill in the name, date, time and location."; return }
    const [H, M] = h.split(":").map(Number), detail = (H % 12 || 12) + ":" + pad(M) + " " + (H < 12 ? "AM" : "PM") + " · " + p;
    const r = await api("/api/events", { method: "POST", body: { title: t, ts: d, detail } });
    data.events.push(r.event); data.events.sort((a, b) => a.ts < b.ts ? -1 : 1);["#en", "#ed", "#et", "#ep"].forEach(s => $(s).value = ""); $("#eerr").textContent = ""; showCalendar(box)
  }
};

boot("events", ["events"]);
