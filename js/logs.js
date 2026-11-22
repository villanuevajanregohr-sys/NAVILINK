"use strict";
/* System logs */
PAGES.logs = () => `<div class="card"><h2>🗒 System logs</h2><p class="note" id="lc"></p><div class="row"><input id="lq" placeholder="Search by user, role or action…" aria-label="Search logs"><select id="lr" aria-label="Role filter"><option value="">All roles</option><option value="admin">Admin</option><option value="teacher">Teaching</option><option value="staff">Non-Teaching</option><option value="student">Student</option><option value="guest">Guest</option></select></div><div id="lg" style="margin-top:12px"></div></div>`;
PAGES.logs.after = async () => {
    const { activity } = await api("/api/activity?limit=500");
    const draw = () => {
        const q = $("#lq").value.trim().toLowerCase(), r = $("#lr").value;
        const rows = activity.filter(x => (!r || x.role === r) && ((x.actor || "system") + " " + x.role + " " + x.msg).toLowerCase().includes(q));
        $("#lg").innerHTML = rows.map(x => `<div class="ann"><span><span class="dot">●</span> <b>${esc(x.actor || "system")}</b>${x.role ? ` <small>(${esc(ROLE_NAME[x.role] || x.role)})</small>` : ""} — ${esc(x.msg)}</span><small>${esc(x.at)}</small></div>`).join("") || '<p class="note">No matching activity.</p>';
        $("#lc").textContent = rows.length + " of the latest " + activity.length + " actions shown."
    };
    let tm; $("#lq").oninput = () => { clearTimeout(tm); tm = setTimeout(draw, 150) }; $("#lr").onchange = draw; draw()
};
boot("logs");
