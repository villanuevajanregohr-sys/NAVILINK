"use strict";
/* User management (add remove accounts) */

/* Page layout */
PAGES.users = () => `<div class="card"><h2>➕ Add account</h2>
<div class="row"><input id="an" placeholder="Full name" aria-label="Full name" maxlength="100"><input id="au" placeholder="Username (e.g. teacher17)" aria-label="Username" maxlength="30" autocomplete="off"><input id="ap" type="password" placeholder="Password (8+ characters)" aria-label="Password" maxlength="64" autocomplete="new-password"></div>
<div class="row" style="margin-top:10px"><select id="ar" aria-label="Role"><option value="student">Student</option><option value="teacher">Teaching</option><option value="staff">Non-Teaching</option><option value="admin">Admin</option></select><span id="ax" style="display:contents"></span></div>
<div class="row" style="margin-top:10px"><button class="btn" id="aadd">Add account</button></div><p class="err" id="aerr" role="alert"></p></div>
<div class="card"><h2>👥 User management</h2><p class="note" id="uc"></p><div class="row"><input id="us" placeholder="Search by name, username or ID" aria-label="Search users"><select id="ur" aria-label="Role filter"><option value="">All roles</option><option value="admin">Admin</option><option value="teacher">Teaching</option><option value="staff">Non-Teaching</option><option value="student">Student</option></select></div><p class="err" id="uerr" role="alert"></p><div class="tblwrap"><table><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Details</th><th></th></tr></thead><tbody id="ub"></tbody></table></div></div>`;

PAGES.users.after = async () => {
    const { users } = await api("/api/users");
    const ME = state.me.username;
    const EXTRA = { student: [["program", "Program / Grade (e.g. G7)"]], teacher: [["dept", "Department"]], staff: [["post", "Post"], ["spot", "Duty location"]], admin: [] };

    /* Table */
    const action = u => u.username === ME ? '<small class="note">(you)</small>' : u.role === "admin" ? '<small class="note">Protected</small>' : `<button class="btn ghost" data-del="${esc(u.username)}">Delete</button>`;
    const draw = () => {
        const q = $("#us").value.trim().toLowerCase(), r = $("#ur").value;
        const rows = users.filter(u => (!r || u.role === r) && (u.name + " " + u.username + " " + Object.values(u.details).join(" ")).toLowerCase().includes(q));
        $("#ub").innerHTML = rows.slice(0, 100).map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.username)}</td><td>${esc(ROLE_NAME[u.role] || u.role)}</td><td>${esc(Object.values(u.details).join(" · "))}</td><td style="white-space:nowrap">${action(u)}</td></tr>`).join("") || `<tr><td colspan="5">No users match.</td></tr>`;
        $("#uc").textContent = Math.min(rows.length, 100) + " of " + rows.length + " matching accounts shown (" + users.length + " total)."
    };
    let tm; $("#us").oninput = () => { clearTimeout(tm); tm = setTimeout(draw, 150) }; $("#ur").onchange = draw;

    /* Delete (click twice) */
    $("#ub").onclick = async e => {
        const b = e.target.closest("[data-del]"); if (!b) return;
        if (b.textContent !== "Sure?") { b.textContent = "Sure?"; return }
        try {
            await api("/api/users/" + encodeURIComponent(b.dataset.del), { method: "DELETE" });
            users.splice(users.findIndex(u => u.username === b.dataset.del), 1); $("#uerr").textContent = ""; draw()
        }
        catch (x) { $("#uerr").textContent = x.message; b.textContent = "Delete" }
    };

    /* Add account */
    const extras = () => { $("#ax").innerHTML = EXTRA[$("#ar").value].map(([k, l]) => `<input data-k="${k}" placeholder="${l}" aria-label="${l}" maxlength="40">`).join("") };
    $("#ar").onchange = extras; extras();
    $("#aadd").onclick = async () => {
        const err = $("#aerr"); err.textContent = "";
        const b = { name: $("#an").value.trim(), username: $("#au").value.trim(), password: $("#ap").value, role: $("#ar").value };
        document.querySelectorAll("#ax [data-k]").forEach(i => b[i.dataset.k] = i.value.trim());
        if (!b.name || !b.username || !b.password) { err.textContent = "Enter the name, username and password."; return }
        if (b.password.length < 8) { err.textContent = "Password must be at least 8 characters."; return }
        try {
            const r = await api("/api/users", { method: "POST", body: b });
            users.push(r.user);["#an", "#au", "#ap"].forEach(s => $(s).value = ""); extras(); draw();
            err.textContent = ""; err.style.color = "var(--mute)"; err.textContent = "Account created: " + r.user.username; setTimeout(() => { err.textContent = ""; err.style.color = "" }, 4000)
        }
        catch (x) { err.style.color = ""; err.textContent = x.message }
    };
    draw()
};
boot("users");
