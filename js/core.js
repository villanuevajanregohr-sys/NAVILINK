"use strict";
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const $ = s => document.querySelector(s);
const pad = n => String(n).padStart(2, "0");
const state = { role: null, user: null, me: null, token: null, page: "", theme: localStorage.getItem("nav_theme") || "auto", from: "", dest: "", gps: null, mapError: "", route: null, algo: "astar" };
try { Object.assign(state, JSON.parse(sessionStorage.getItem("nav_ui") || "{}")) } catch (e) { }
const saveUi = () => sessionStorage.setItem("nav_ui", JSON.stringify({ from: state.from, dest: state.dest, gps: state.gps, algo: state.algo }));
const isDark = () => state.theme === "dark" || (state.theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
const themeLabel = () => isDark() ? "☀️ Light Mode" : "🌙 Dark Mode";
function applyTheme(v) { state.theme = v; localStorage.setItem("nav_theme", v); if (v === "auto") document.documentElement.removeAttribute("data-theme"); else document.documentElement.setAttribute("data-theme", v); const b = document.getElementById("thm"); if (b) { b.textContent = themeLabel(); b.title = isDark() ? "Switch to light mode" : "Switch to dark mode" } }
applyTheme(state.theme);
const data = { events: [], anns: [], students: [] };
const PAGES = {};
const ROLE_NAME = { admin: "admin", teacher: "teaching personnel", staff: "non-teaching personnel", student: "student", guest: "guest" };
const MENUS = {
    admin: [["home", "🏠", "Dashboard"], ["users", "👥", "User Management"], ["manage", "🎓", "Student Records"], ["nav", "🧭", "GPS & Navigation"], ["events", "📅", "Event Calendar"], ["schedule", "🕘", "Schedule"], ["announce", "📣", "Announcements"], ["logs", "🗒", "System Logs"], ["profile", "👤", "Profile"], ["settings", "⚙️", "Settings"]],
    guest: [["home", "🏠", "Dashboard"], ["nav", "🧭", "GPS & Navigation"], ["events", "📅", "Event Calendar"], ["announce", "📣", "Announcements"], ["settings", "⚙️", "Settings"]],
    teacher: [["home", "🏠", "Home"], ["manage", "🎓", "Student Management"], ["nav", "🧭", "Navigation"], ["events", "📅", "Event Calendar"], ["schedule", "🕘", "Schedule"], ["announce", "📣", "Announcements"], ["profile", "👤", "Profile"], ["settings", "⚙️", "Settings"]],
    staff: [["home", "🏠", "Home"], ["nav", "🧭", "GPS & Navigation"], ["schedule", "🕘", "Schedule"], ["events", "📅", "Event Calendar"], ["announce", "📣", "Announcements"], ["profile", "👤", "Profile"], ["settings", "⚙️", "Settings"]],
    student: [["home", "🏠", "Home"], ["nav", "🧭", "Navigation"], ["events", "📅", "Event Calendar"], ["schedule", "🕘", "Schedule"], ["announce", "📣", "Announcements"], ["profile", "👤", "Profile"], ["settings", "⚙️", "Settings"]]
};
const FILE = { home: "dashboard.html", nav: "navigation.html", events: "events.html", schedule: "schedule.html", manage: "students.html", users: "users.html", announce: "announcements.html", logs: "logs.html", profile: "profile.html", settings: "settings.html" };
const go = p => { location.href = FILE[p] };
const today = () => { const n = new Date(); return n.getFullYear() + "-" + pad(n.getMonth() + 1) + "-" + pad(n.getDate()) };
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const evRow = x => { const d = new Date(x.ts + "T00:00:00"); return `<div class="ev"><div class="date"><small>${MONTHS[d.getMonth()].slice(0, 3).toUpperCase()}</small>${d.getDate()}</div><div><b>${esc(x.title)}</b><small>${esc(x.detail)}</small></div></div>` };
const evHTML = () => data.events.filter(x => x.ts >= today()).slice(0, 5).map(evRow).join("") || '<p class="note">No upcoming events.</p>';
const annHTML = () => data.anns.map(a => `<div class="ann"><span><span class="dot">●</span> ${esc(a.text)}</span><small>${esc(a.date)}</small></div>`).join("") || '<p class="note">No announcements.</p>';
const hour = new Date().getHours(), greet = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
const SCHOOL = `<svg viewBox="0 0 200 110"><g fill="var(--tint2)" stroke="var(--red)" stroke-width="2"><rect x="30" y="50" width="140" height="55"/><rect x="80" y="25" width="40" height="80"/><path d="M75 25l25-18 25 18z"/></g><circle cx="100" cy="40" r="7" fill="#fff" stroke="var(--red)" stroke-width="2"/><g fill="var(--red)"><rect x="42" y="62" width="12" height="12"/><rect x="62" y="62" width="12" height="12"/><rect x="126" y="62" width="12" height="12"/><rect x="146" y="62" width="12" height="12"/><rect x="92" y="78" width="16" height="27"/></g></svg>`;
const LOGO = '<svg viewBox="0 0 30 38" width="26"><path d="M15 0C7 0 1 6 1 14c0 10 14 24 14 24s14-14 14-24C29 6 23 0 15 0z" fill="#fff"/><circle cx="15" cy="14" r="5" fill="#c5222a"/></svg>';

async function api(path, o = {}) {
    const r = await fetch(path, { method: o.method || "GET", headers: { "Content-Type": "application/json", ...(state.token ? { Authorization: "Bearer " + state.token } : {}) }, body: o.body ? JSON.stringify(o.body) : undefined });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { if (r.status === 401 && state.token && path !== "/api/login") logout(true); throw Object.assign(new Error(j.message || "Request failed"), { status: r.status }) }
    return j
}
function logout(expired) {
    const t = state.token; if (t && expired !== true) fetch("/api/logout", { method: "POST", headers: { Authorization: "Bearer " + t }, keepalive: true }).catch(() => { });
    sessionStorage.clear(); location.replace("/" + (expired === true ? "?expired=1" : ""))
}
async function loadNeeds(n) {
    const jobs = [];
    if (n.includes("events")) jobs.push(api("/api/events").then(r => { data.events = r.events }));
    if (n.includes("anns")) jobs.push(api("/api/announcements").then(r => { data.anns = r.announcements }));
    if (n.includes("students")) jobs.push(api("/api/students").then(r => { data.students = r.students }));
    if (n.includes("campus")) jobs.push(ensureCampus());
    await Promise.all(jobs)
}
const showErr = x => $("#view").insertAdjacentHTML("afterbegin", `<div class="card"><p class="err">${esc(x.message)}</p></div>`);
async function render() { const pg = PAGES[state.page]; $("#view").innerHTML = pg(); try { if (pg.after) await pg.after() } catch (x) { showErr(x) } }
async function boot(name, needs = []) {
    let ss = null; try { ss = JSON.parse(sessionStorage.getItem("nav_session")) } catch (e) { }
    if (!ss || !ss.token) { location.replace("/"); return }
    Object.assign(state, { token: ss.token, me: ss.me, role: ss.me.role, user: ss.me.name, page: name });
    const menu = MENUS[state.role] || [];
    if (!menu.some(m => m[0] === name)) { location.replace("dashboard.html"); return }
    $("#app").innerHTML = `<aside><div class="logo">${LOGO}<span>NAVILINK</span></div><div class="tag">Where Campus Life Meets Smart Navigation.</div>${menu.map(m => `<a class="nav" href="${FILE[m[0]]}" ${m[0] === name ? 'aria-current="page"' : ""}><span>${m[1]}</span>${m[2]}</a>`).join("")}<button class="nav" id="lo"><span>🚪</span>Logout</button></aside><main><div class="top"><button class="pill" id="thm" type="button" aria-label="Switch between light and dark mode"></button><div class="pill">👤 ${esc(state.user)} <small style="color:var(--mute)">(${ROLE_NAME[state.role]})</small></div></div><div id="view"><p class="note">Loading…</p></div></main>`;
    $("#lo").onclick = () => logout();
    $("#thm").onclick = () => applyTheme(isDark() ? "light" : "dark"); applyTheme(state.theme);
    try { await loadNeeds(needs) } catch (x) { showErr(x) }
    await render()
}
