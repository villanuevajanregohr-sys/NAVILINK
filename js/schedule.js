"use strict";
/* Schedule */
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const mins = t => { const [h, m] = t.split(":").map(Number); return h * 60 + m };
const t12 = t => { const [h, m] = t.split(":").map(Number); return (h % 12 || 12) + ":" + pad(m) + " " + (h < 12 ? "AM" : "PM") };
const b64 = u => { let s = ""; u.forEach(x => s += String.fromCharCode(x)); return btoa(s) };
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
async function makeKey(pass, salt) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(pass), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, k, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"])
}
async function encryptText(text, pass) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
  const c = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await makeKey(pass, salt), new TextEncoder().encode(text));
  return { salt: b64(salt), iv: b64(iv), c: b64(new Uint8Array(c)) }
}
async function decryptText(o, pass) { const p = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(o.iv) }, await makeKey(pass, unb64(o.salt)), unb64(o.c)); return new TextDecoder().decode(p) }
PAGES.schedule = () => `<div class="card"><h2>🕘 My schedule</h2><div class="tblwrap"><table><thead><tr><th>Day</th><th>Time</th><th>Subject / Activity</th><th>Place</th><th></th></tr></thead><tbody id="stab"></tbody></table></div></div>
<div class="card"><h2>➕ Add to schedule</h2><div class="row"><select id="sd" aria-label="Day">${DAYS.map(d => `<option>${d}</option>`).join("")}</select><input id="sf" type="time" value="08:00" aria-label="Start time"><input id="se" type="time" value="09:00" aria-label="End time"></div>
<div class="row" style="margin-top:10px"><input id="ss" placeholder="Subject or activity" aria-label="Subject or activity"><input id="sr" list="places" placeholder="Place" aria-label="Place"><button class="btn" id="sadd">Add</button></div>${placeList()}<p class="err" id="serr" role="alert"></p></div>
<div class="card"><h2>🖼 Schedule image</h2><input id="simg" type="file" accept="image/*" aria-label="Import schedule image"><div id="sbox" style="margin-top:12px"></div></div>`;
PAGES.schedule.after = async () => {
  ensureCampus().then(fillPlaces);
  const S = { rows: (await api("/api/schedule")).rows, img: null }, box = $("#sbox");
  const v = (await api("/api/vault/load")).vault; if (v) S.img = { enc: v };
  const save = () => api("/api/schedule", { method: "PUT", body: { rows: S.rows } }).catch(x => { $("#serr").textContent = x.message });
  const drawRows = () => {
    S.rows.sort((a, b) => DAYS.indexOf(a[0]) - DAYS.indexOf(b[0]) || (a[4] || 0) - (b[4] || 0));
    $("#stab").innerHTML = S.rows.map((r, i) => `<tr>${r.slice(0, 4).map(c => `<td>${esc(c)}</td>`).join("")}<td><button class="btn ghost" data-i="${i}">Remove</button></td></tr>`).join("") || `<tr><td colspan="5">Nothing scheduled yet.</td></tr>`;
    document.querySelectorAll("#stab [data-i]").forEach(b => b.onclick = () => { S.rows.splice(+b.dataset.i, 1); drawRows(); save() })
  };
  const drawImg = msg => {
    const im = S.img;
    box.innerHTML = (!im ? `<p class="note">No image yet. Pick a photo or screenshot of your schedule above.</p>` : im.enc ? `<p>🔒 This image is encrypted and stored on the server.</p>` : `<img src="${esc(im.data)}" alt="Imported schedule" style="max-width:100%;border-radius:14px">`) +
      (im ? `<div class="row" style="margin-top:10px"><input id="spw" type="password" placeholder="Passphrase (6+ characters)" autocomplete="off" aria-label="Passphrase"><button class="btn" id="sgo">${im.enc ? "Decrypt" : "Encrypt & save"}</button><button class="btn ghost" id="srm">Remove image</button></div>` : "") + `<p class="err" id="smsg" role="status">${msg || ""}</p>`;
    if (!im) return;
    $("#srm").onclick = async () => { await api("/api/vault", { method: "DELETE" }).catch(() => { }); S.img = null; drawImg() };
    $("#sgo").onclick = async () => {
      const pw = $("#spw").value; if (pw.length < 6) { $("#smsg").textContent = "Use a passphrase of at least 6 characters."; return }
      try {
        if (im.enc) { S.img = { data: await decryptText(im.enc, pw), plain: true } }
        else { const enc = await encryptText(im.data, pw); await api("/api/vault/save", { method: "POST", body: enc }); S.img = { enc } }
        drawImg()
      }
      catch (e) { $("#smsg").textContent = im.enc ? "Wrong passphrase. The image stays locked." : (e.status ? e.message : "Encryption is not available in this browser.") }
    }
  };
  $("#sadd").onclick = () => {
    const s = $("#ss").value.trim(), f = $("#sf").value, e = $("#se").value;
    if (!s || !f || !e) { $("#serr").textContent = "Fill in the subject and both times."; return }
    if (e <= f) { $("#serr").textContent = "End time must be after the start time."; return }
    $("#serr").textContent = ""; S.rows.push([$("#sd").value, t12(f) + "–" + t12(e), s, $("#sr").value.trim() || "—", mins(f)]); $("#ss").value = ""; drawRows(); save()
  };
  $("#simg").onchange = e => {
    const f = e.target.files[0]; if (!f) return;
    if (!f.type.startsWith("image/") || f.size > 5e6) { drawImg("Choose an image file under 5 MB."); return }
    const r = new FileReader(); r.onload = () => { S.img = { data: r.result }; drawImg() }; r.readAsDataURL(f)
  };
  drawRows(); drawImg()
};

boot("schedule");
