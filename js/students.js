"use strict";
/* Student management */
const STATUS = ["Enrolled", "On leave", "Dropped"];
const PHONE = /^[0-9+()\-\s]{7,20}$/;
PAGES.manage = () => `<div class="card"><h2>🎓 ${state.role === "admin" ? "Student records" : "Student management"}</h2><p class="note" id="smCount"></p>
<div class="row"><input id="sq" placeholder="Search by name, ID, guardian or contact…" aria-label="Search students"><select id="sp" aria-label="Program filter"></select></div>
<h2 style="margin-top:16px" id="sfTitle">Add a student</h2>
<div class="row"><input id="sn" placeholder="Full name" aria-label="Full name" maxlength="100"><input id="sg" placeholder="Program" aria-label="Program" maxlength="40"><input id="sy" placeholder="School year / level (e.g. SY 2026–2027, Grade 7)" aria-label="School year or level" maxlength="40"></div>
<div class="row" style="margin-top:10px"><input id="sd" placeholder="Guardian info (name, relationship)" aria-label="Guardian info" maxlength="120"><input id="sc" type="tel" placeholder="Contact number" aria-label="Contact number" autocomplete="off" maxlength="20"></div>
<div class="row" style="margin-top:10px"><button class="btn" id="sa">Add student</button><button class="btn ghost hide" id="sx">Cancel</button></div><p class="err" id="serr" role="alert"></p>
<div class="tblwrap" style="margin-top:12px"><table><thead><tr><th>ID</th><th>Name</th><th>Program</th><th>School year / level</th><th>Guardian</th><th>Contact</th><th>Status</th><th></th></tr></thead><tbody id="sb"></tbody></table></div></div>`;
PAGES.manage.after = () => {
    const LIMIT = 60; let editing = null;
    const progs = () => { const p = $("#sp"), cur = p.value; p.innerHTML = '<option value="">All programs</option>' + [...new Set(data.students.map(r => r.program))].map(x => `<option>${esc(x)}</option>`).join(""); p.value = cur };
    const draw = () => {
        const q = $("#sq").value.toLowerCase(), p = $("#sp").value;
        const rows = data.students.filter(r => (!p || r.program === p) && [r.id, r.name, r.guardian, r.contact, r.year_level].join(" ").toLowerCase().includes(q));
        $("#sb").innerHTML = rows.slice(0, LIMIT).map(r => `<tr><td>${esc(r.id)}</td><td>${esc(r.name)}</td><td>${esc(r.program)}</td><td>${esc(r.year_level || "—")}</td><td>${esc(r.guardian || "—")}</td><td>${esc(r.contact || "—")}</td><td><select data-id="${esc(r.id)}" aria-label="Status">${STATUS.map(s => `<option ${s === r.status ? "selected" : ""}>${s}</option>`).join("")}</select></td><td style="white-space:nowrap"><button class="btn ghost" data-edit="${esc(r.id)}">Edit</button> <button class="btn ghost" data-del="${esc(r.id)}">Remove</button></td></tr>`).join("") || `<tr><td colspan="8">No students match.</td></tr>`;
        $("#smCount").textContent = Math.min(rows.length, LIMIT) + " of " + rows.length + " matching students shown" + (rows.length > LIMIT ? " — type in the search box to narrow the list." : ".")
    };
    const FIELDS = { name: "#sn", program: "#sg", year_level: "#sy", guardian: "#sd", contact: "#sc" };
    const reset = () => { Object.values(FIELDS).forEach(s => $(s).value = ""); editing = null; $("#sa").textContent = "Add student"; $("#sx").classList.add("hide"); $("#sfTitle").textContent = "Add a student"; $("#serr").textContent = "" };
    $("#sb").onchange = async e => {
        const s = e.target.closest("select[data-id]"); if (!s) return;
        try { await api("/api/students/" + encodeURIComponent(s.dataset.id), { method: "PATCH", body: { status: s.value } }); data.students.find(r => r.id === s.dataset.id).status = s.value }
        catch (x) { $("#serr").textContent = x.message; draw() }
    };
    $("#sb").onclick = async e => {
        const ed = e.target.closest("[data-edit]");
        if (ed) {
            const r = data.students.find(x => x.id === ed.dataset.edit); if (!r) return;
            for (const k in FIELDS) $(FIELDS[k]).value = r[k] || "";
            editing = r.id; $("#sa").textContent = "Save changes"; $("#sx").classList.remove("hide"); $("#sfTitle").textContent = "Edit student " + r.id; $("#serr").textContent = "";
            $("#sfTitle").scrollIntoView({ behavior: "smooth" }); $("#sn").focus(); return
        }
        const b = e.target.closest("[data-del]"); if (!b) return;
        if (b.textContent !== "Sure?") { b.textContent = "Sure?"; return }
        try { await api("/api/students/" + encodeURIComponent(b.dataset.del), { method: "DELETE" }) } catch (x) { $("#serr").textContent = x.message; return }
        if (editing === b.dataset.del) reset();
        data.students = data.students.filter(r => r.id !== b.dataset.del); progs(); draw()
    };
    let t; $("#sq").oninput = () => { clearTimeout(t); t = setTimeout(draw, 150) }; $("#sp").onchange = draw;
    $("#sx").onclick = reset;
    $("#sa").onclick = async () => {
        const f = {}; for (const k in FIELDS) f[k] = $(FIELDS[k]).value.trim(); const err = $("#serr"); err.textContent = "";
        if (!f.name || !f.program) { err.textContent = "Enter the student’s name and program."; return }
        if (f.contact && !PHONE.test(f.contact)) { err.textContent = "Contact number can only use digits, spaces, +, - and parentheses."; return }
        try {
            if (editing) { await api("/api/students/" + encodeURIComponent(editing), { method: "PATCH", body: f }); Object.assign(data.students.find(r => r.id === editing), f) }
            else data.students.push((await api("/api/students", { method: "POST", body: f })).student);
            reset(); progs(); draw()
        }
        catch (x) { err.textContent = x.message }
    };
    progs(); draw()
};
boot("manage", ["students"]);
