"use strict";
/* Announcements */
const annAdminHTML = () => data.anns.map(a => `<div class="ann"><span><span class="dot">●</span> ${esc(a.text)}</span><span style="white-space:nowrap"><small>${esc(a.date)}</small> <button class="btn ghost" data-del="${a.id}">Delete</button></span></div>`).join("") || '<p class="note">No announcements.</p>';
PAGES.announce = function () {
  /* Everyone except admin gets a read-only list; the post/delete controls are admin-only */
  if (state.role !== "admin") return `<div class="card"><h2>📣 Announcements</h2><div style="margin-top:6px">${annHTML()}</div></div>`;
  return `<div class="card"><h2>📣 Make announcements</h2><div class="row"><input id="at" placeholder="Write an announcement…" aria-label="Announcement"><button class="btn" id="aa">Post announcement</button></div><p class="err" id="aerr" role="alert"></p><div style="margin-top:6px" id="al">${annAdminHTML()}</div></div>`
};
PAGES.announce.after = () => {
  if (state.role !== "admin") return;
  /* Post  */
  $("#aa").onclick = async () => {
    const t = $("#at").value.trim(); if (!t) { $("#at").focus(); return }
    data.anns = (await api("/api/announcements", { method: "POST", body: { text: t } })).announcements; $("#at").value = ""; $("#al").innerHTML = annAdminHTML()
  };
  /* Delete */
  $("#al").onclick = async e => {
    const b = e.target.closest("[data-del]"); if (!b) return;
    if (b.textContent !== "Sure?") { b.textContent = "Sure?"; return }
    try { data.anns = (await api("/api/announcements/" + b.dataset.del, { method: "DELETE" })).announcements; $("#aerr").textContent = ""; $("#al").innerHTML = annAdminHTML() }
    catch (x) { $("#aerr").textContent = x.message; b.textContent = "Delete" }
  }
};

boot("announce", ["anns"]);
