"use strict";
PAGES.profile = function () {
  const a = state.me.details, rows = state.role === "student" ? [["Student ID", a.id], ["Program", a.program]] : state.role === "teacher" ? [["Department", a.dept]] : state.role === "staff" ? [["Post", a.post], ["Duty location", a.spot]] : [];
  return `<div class="card"><h2>👤 Profile</h2><div class="tblwrap"><table><tr><th>Name</th><td>${esc(state.user)}</td></tr><tr><th>Role</th><td>${ROLE_NAME[state.role]}</td></tr>${rows.map(r => `<tr><th>${r[0]}</th><td>${esc(r[1])}</td></tr>`).join("")}<tr><th>Username</th><td>${esc(state.me.username)}</td></tr><tr><th>Email</th><td>${esc(state.me.username)}@navilink.edu</td></tr></table></div></div>${state.role === "admin" ? `<div class="card"><h2>⚠️ Delete my account</h2><p class="note">This permanently removes your admin account. You cannot undo it. The last remaining admin cannot be deleted.</p><div class="row"><input id="dpw" type="password" placeholder="Enter your password to confirm" aria-label="Password" autocomplete="current-password"><button class="btn" id="dme">Delete my account</button></div><p class="err" id="derr" role="alert"></p></div>` : ""}`
};
/*  Admin: delete my own account */
PAGES.profile.after = () => {
  const b = $("#dme"); if (!b) return;
  b.onclick = async () => {
    const e = $("#derr"); e.textContent = "";
    if (!$("#dpw").value) { e.textContent = "Enter your password first."; return }
    if (b.textContent !== "Sure? Click again") { b.textContent = "Sure? Click again"; return }
    try { await api("/api/account", { method: "DELETE", body: { password: $("#dpw").value } }); sessionStorage.clear(); location.replace("/") }
    catch (x) { e.textContent = x.message; b.textContent = "Delete my account" }
  }
};
boot("profile");
