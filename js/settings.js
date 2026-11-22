"use strict";
PAGES.settings = function () {
  const opts = [["light", "☀️ Light Mode"], ["dark", "🌙 Dark Mode"], ["auto", "🖥 Match System"]];
  return `<div class="card"><h2>⚙️ Settings</h2>
 <div class="note" style="margin-bottom:4px"><b>Appearance &amp; Theme</b> — Choose between Light Mode, Dark Mode, or match your device settings.</div>
 <div class="seg" role="group" aria-label="Appearance">${opts.map(([v, l]) => `<button type="button" data-t="${v}" aria-pressed="${state.theme === v}">${l}</button>`).join("")}</div>
 <p class="note" id="thminfo" style="margin-top:12px">Active mode: <b>${isDark() ? "Dark Mode" : "Light Mode"}</b> (${state.theme === "auto" ? "following system preference" : "manual selection"})</p>
 </div>`};
PAGES.settings.after = () => {
  const all = document.querySelectorAll(".seg button");
  all.forEach(b => b.onclick = () => {
    applyTheme(b.dataset.t);
    all.forEach(x => x.setAttribute("aria-pressed", x === b));
    $("#thminfo").innerHTML = `Active mode: <b>${isDark() ? "Dark Mode" : "Light Mode"}</b> (${state.theme === "auto" ? "following system preference" : "manual selection"})`
  })
};
boot("settings");
