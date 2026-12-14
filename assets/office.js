/* Gemini X Toys – back office (venue staff) and admin portal */
(async function () {
  const $ = id => document.getElementById(id);
  const MODE = document.body.dataset.mode || "staff"; // "staff" or "admin"
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let C, ALL, STK;
  try { ({ config: C, products: ALL, stock: STK } = await GX.load()); }
  catch (e) { $("app").innerHTML = '<div class="o-empty">Could not load. Please refresh.</div>'; return; }
  const byId = Object.fromEntries(ALL.map(p => [p.id, p]));
  const venueOf = id => C.venues.find(v => v.id === id) || { id, name: id, retail: id };
  const cur = C.currency || "QAR";
  const money = n => cur + " " + (Math.round(n * 100) / 100).toLocaleString("en-GB");
  const LG = C.logo || C.logoLight;
  if (LG) $("ologo").innerHTML = `<img src="${esc(LG)}" alt="Gemini X">`;

  const STATUS = { new: ["🆕", "New"], preparing: ["🎀", "Preparing"], ready: ["✅", "Ready"], collected: ["🎉", "Collected"], cancelled: ["✖️", "Cancelled"] };
  const PAY = { pending: "Not paid", link_sent: "Link sent", paid: "Paid" };
  const NEXT = { new: ["preparing", "🎀 Start preparing"], preparing: ["ready", "✅ Mark ready"], ready: ["collected", "🎉 Collected"] };

  let pin = sessionStorage.getItem("gx-pin-" + MODE) || "", role = "", orders = [], filter = "open", vf = "", q = "", seen = new Set(), first = true, showBc = {};

  async function api(body) {
    if (!C.ordersApi) throw new Error("The orders connection is not set up yet (ordersApi in data/config.json).");
    const r = await fetch(C.ordersApi, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!j.ok) throw new Error(j.error || "Error");
    return j;
  }

  /* ---------- login ---------- */
  function showLogin(msg) {
    $("app").innerHTML = `<div class="o-login">
      <div class="o-lk">🔒</div>
      <h1>${MODE === "admin" ? "Admin portal" : "Shop back office"}</h1>
      <p>${MODE === "admin" ? "Enter the admin password to see orders from all venues." : "Enter your venue PIN to see your gift orders."}</p>
      <input id="pinIn" class="in-f" type="password" ${MODE === "admin" ? "" : 'inputmode="numeric"'} autocomplete="current-password" placeholder="${MODE === "admin" ? "Password" : "PIN"}">
      <div class="err" id="perr">${msg ? "⚠️ " + esc(msg) : ""}</div>
      <button class="bigbtn" id="pinGo">Open</button></div>`;
    $("pinIn").focus();
    const go = async () => {
      const p = $("pinIn").value.trim(); if (!p) return;
      $("pinGo").disabled = true; $("pinGo").textContent = "Checking…";
      try {
        const j = await api({ action: "login", pin: p });
        if (MODE === "admin" && j.role !== "admin") throw new Error("Wrong password");
        pin = p; role = j.role; sessionStorage.setItem("gx-pin-" + MODE, p); start();
      } catch (e) { showLogin(e.message); }
    };
    $("pinGo").onclick = go; $("pinIn").onkeydown = e => { if (e.key === "Enter") go(); };
  }

  /* ---------- data ---------- */
  async function load(quiet) {
    try {
      const j = await api({ action: "list", pin });
      role = j.role;
      const fresh = j.orders.filter(o => !seen.has(o.ref));
      j.orders.forEach(o => seen.add(o.ref));
      orders = j.orders;
      if (!first && fresh.length) { beep(); flash(fresh.length); }
      first = false;
      $("upd").textContent = "Updated " + new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
      draw();
    } catch (e) {
      if (/PIN/i.test(e.message)) { sessionStorage.removeItem("gx-pin-" + MODE); return showLogin(e.message); }
      if (!quiet) toast("⚠️ " + e.message);
    }
  }
  async function update(ref, patch) {
    const o = orders.find(x => x.ref === ref); if (o) Object.assign(o, patch); draw();
    try { await api(Object.assign({ action: "update", pin, ref }, patch)); toast("Saved ✓"); }
    catch (e) { toast("⚠️ " + e.message); load(true); }
  }

  /* ---------- WhatsApp messages ---------- */
  const niceDate = d => { if (!d) return ""; const x = new Date(d + "T00:00:00"); return isNaN(x) ? d : x.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" }); };
  function itemsText(o) { return o.items.map(([id, n]) => `• ${n} × ${byId[id] ? byId[id].name : id}`).join("\n"); }
  function msg(kind, o, link) {
    const v = venueOf(o.venue), shop = (v.retail || v.name) + " by Gemini X", ar = o.lang === "ar";
    const pay = o.payment === "link" ? (ar ? "سيصلك رابط الدفع على الواتساب" : "You'll receive a secure payment link on WhatsApp") : (ar ? "الدفع نقداً عند الاستلام من متجر الألعاب" : "Cash on arrival at the toy shop");
    if (ar) return {
      confirm: `مرحباً ${o.customer} 👋\nمعك ${shop} 🎁\nوصلنا طلب الهدية ${o.ref} لعيد ميلاد ${o.child}${o.partyDate ? " يوم " + o.partyDate : ""}.\n\n${itemsText(o)}\nالمجموع: ${money(o.total)}\nالتغليف مجاني ✨\n\nالدفع: ${pay}\nشكراً لك!`,
      link: `مرحباً ${o.customer}، هذا رابط الدفع الآمن لطلبك ${o.ref} (${money(o.total)}):\n${link}\nبعد الدفع نجهز الهدية ونغلفها 🎀`,
      ask: `مرحباً ${o.customer}، بخصوص طلب الهدية ${o.ref} (${money(o.total)}): هل تفضل الدفع نقداً عند وصولك إلى المتجر، أم نرسل لك رابط دفع؟`,
      ready: `مرحباً ${o.customer} 🎉 طلبك ${o.ref} مغلف وجاهز في متجر الألعاب في ${v.retail ? v.retail.replace(/ Retail$/, "") : v.name}. نراك في الحفلة!`
    }[kind];
    return {
      confirm: `Hi ${o.customer} 👋\nThis is ${shop} 🎁\nWe received your gift order ${o.ref} for ${o.child}'s birthday${o.partyDate ? " on " + niceDate(o.partyDate) : ""}.\n\n${itemsText(o)}\nTotal: ${money(o.total)}\nFree gift wrap ✨\n\nPayment: ${pay}\nThank you!`,
      link: `Hi ${o.customer}, here is your secure payment link for gift order ${o.ref} (${money(o.total)}):\n${link}\nOnce it's paid we'll prepare and wrap your gift 🎀`,
      ask: `Hi ${o.customer}, about your gift order ${o.ref} (${money(o.total)}): would you like to pay cash when you arrive at the toy shop, or shall we send you a payment link?`,
      ready: `Hi ${o.customer} 🎉 Your gift order ${o.ref} is wrapped and ready at our toy shop in ${v.name}. See you at the party!`
    }[kind];
  }
  const wa = (o, text) => window.open("https://wa.me/" + o.whatsapp + "?text=" + encodeURIComponent(text), "_blank");

  /* ---------- drawing ---------- */
  const fmtPhone = d => (d = String(d || ""), d.startsWith("974") && d.length === 11 ? "+974 " + d.slice(3, 7) + " " + d.slice(7) : "+" + d);
  const isOpen = o => o.status !== "collected" && o.status !== "cancelled";
  const ago = iso => { const m = Math.round((Date.now() - new Date(iso)) / 60000); return m < 1 ? "just now" : m < 60 ? m + " min ago" : m < 1440 ? Math.round(m / 60) + " h ago" : new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" }); };

  function start() {
    const mine = role === "admin" ? null : venueOf(role);
    $("app").innerHTML = `
      <div class="o-bar">
        ${role !== "admin" && mine.logo ? `<img class="o-vlogo" src="${esc(mine.logo)}" alt="">` : ""}<div class="o-title"><b>${role === "admin" ? "Admin portal" : esc(mine.retail || mine.name)}</b><span>${role === "admin" ? "All venues · Gemini X Toys" : "Back office · by Gemini X"}</span></div>
        <div class="o-tools"><span class="o-upd" id="upd"></span><button class="tbtn" id="refresh">🔄 Refresh</button>${role === "admin" ? '<button class="tbtn" id="csv">⬇️ Export</button><button class="tbtn" id="rep">📊 Portal sales</button><button class="tbtn" id="setb">⚙️ Settings</button><button class="tbtn" id="stkb">📦 Venue stock</button>' : ""}<button class="tbtn" id="logout">Log out</button></div>
      </div>
      ${role === "admin" ? '<div class="o-stats" id="stats"></div>' : ""}
      <div class="o-filters">
        <div class="o-tabs" id="tabs"></div>
        ${role === "admin" ? `<select class="in-f o-vsel" id="vsel"><option value="">All venues</option>${C.venues.map(v => `<option value="${v.id}">${esc(v.retail || v.name)}</option>`).join("")}</select>` : ""}
        <input class="in-f o-search" id="search" placeholder="Search name, phone, order no.">
      </div>
      <div id="list" class="o-list"><div class="o-empty">Loading orders…</div></div>`;
    $("refresh").onclick = () => load();
    $("logout").onclick = () => { sessionStorage.removeItem("gx-pin-" + MODE); pin = ""; showLogin(); };
    if ($("csv")) $("csv").onclick = exportCsv;
    if ($("setb")) $("setb").onclick = openSettings;
    if ($("stkb")) $("stkb").onclick = openStock;
    if ($("rep")) $("rep").onclick = () => { setOn = false; repOn = !repOn; $("rep").textContent = repOn ? "← Back to orders" : "📊 Portal sales"; draw(); };
    if ($("vsel")) $("vsel").onchange = () => { vf = $("vsel").value; draw(); };
    $("search").oninput = () => { q = $("search").value.toLowerCase().trim(); draw(); };
    $("tabs").onclick = e => { const b = e.target.closest("[data-f]"); if (b) { filter = b.dataset.f; draw(); } };
    load();
    clearInterval(window.__gxPoll); window.__gxPoll = setInterval(() => load(true), 30000);
  }

  /* ---------- settings: switches the guest menu reads (saved in the orders script) ---------- */
  const SW = [["wrapRibbon", "🎀 Ribbon choice", "Guests choose a ribbon colour"], ["wrapCard", "💌 Name card", "Guests write a name card message"]];
  async function openSettings() {
    setOn = true;
    $("list").innerHTML = `<div class="o-card" style="padding:16px"><b>Loading settings…</b></div>`;
    let cur;
    try { const j = await api({ action: "settings", pin }); cur = Object.assign({}, ...SW.map(([k]) => ({ [k]: C[k] !== false })), j.settings || {}); }
    catch (e) { $("list").innerHTML = `<div class="o-empty">⚠️ ${esc(e.message)}</div>`; return; }
    $("list").innerHTML = `<div class="o-card" style="padding:16px">
      <div style="display:flex;align-items:center;gap:10px"><b style="font-size:1.1em">⚙️ Guest menu settings</b><button class="tbtn" id="setClose" style="margin-left:auto">← Back to orders</button></div>
      <p style="opacity:.7;margin:6px 0 12px">Free gift wrapping (paper) is always on. Changes show on the guest menu within a minute.</p>
      ${SW.map(([k, l, d]) => `<label style="display:flex;align-items:center;gap:12px;padding:12px 0;border-top:1px solid rgba(128,128,128,.25);cursor:pointer">
        <input type="checkbox" data-sw="${k}" ${cur[k] ? "checked" : ""} style="width:22px;height:22px">
        <span><b>${l}</b><br><small style="opacity:.7">${d}</small></span>
        <span style="margin-left:auto;font-weight:800" id="sw-${k}">${cur[k] ? "ON" : "OFF"}</span></label>`).join("")}</div>`;
    $("setClose").onclick = () => { setOn = false; repOn = false; if ($("rep")) $("rep").textContent = "📊 Portal sales"; draw(); };
    $("list").querySelectorAll("[data-sw]").forEach(cb => cb.onchange = async () => {
      const k = cb.dataset.sw, on = cb.checked; cb.disabled = true;
      try { await api({ action: "settings", pin, [k]: on }); C[k] = on; $("sw-" + k).textContent = on ? "ON" : "OFF"; toast("Saved ✓"); }
      catch (e) { cb.checked = !on; toast("⚠️ " + e.message); }
      cb.disabled = false;
    });
  }
  let setOn = false;

  /* ---------- venue stock: hide a toy or lower its quantity per venue (saved in the orders script) ---------- */
  let stkV = "", stkQ = "", stkData = null;
  async function openStock() {
    setOn = true;
    $("list").innerHTML = `<div class="o-card" style="padding:16px"><b>Loading venue stock…</b></div>`;
    try {
      const j = await api({ action: "limits", pin });
      const r = await api({ action: "reserved" });
      stkData = { limits: j.limits || {}, reserved: r.venues || {} };
    } catch (e) { $("list").innerHTML = `<div class="o-empty">⚠️ ${esc(e.message)}</div>`; return; }
    if (!stkV) stkV = (C.venues[0] || {}).id;
    drawStock();
  }
  function drawStock() {
    const base = ((STK && STK.venues) || {})[stkV] || {}, lim = stkData.limits[stkV] || {}, res = stkData.reserved[stkV] || {};
    const ql = stkQ.toLowerCase();
    const ids = Object.keys(base).concat(Object.keys(lim).filter(id => !(id in base)))
      .filter(id => byId[id] && (!ql || (byId[id].name + " " + (byId[id].code || "") + " " + (byId[id].barcode || "")).toLowerCase().includes(ql)))
      .sort((a, b) => ((b in lim) - (a in lim)) || byId[a].name.localeCompare(byId[b].name));
    const shown = ids.slice(0, 80);
    $("list").innerHTML = `<div class="o-card" style="padding:16px">
      <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap"><b style="font-size:1.1em">📦 Venue stock</b>
        <select class="in-f" id="stkVen" style="max-width:240px">${C.venues.map(v => `<option value="${v.id}" ${v.id === stkV ? "selected" : ""}>${esc(v.name)}</option>`).join("")}</select>
        <input class="in-f" id="stkS" placeholder="Search name, code or barcode" value="${esc(stkQ)}" style="max-width:260px">
        <button class="tbtn" id="stkClose" style="margin-left:auto">← Back to orders</button></div>
      <p style="opacity:.7;margin:8px 0">Odoo = last stock update. Type a lower number in <b>Max</b> to show less, or press 🚫 to hide the toy at this venue. ✖ removes your limit. Limits stay until you remove them, also after the next stock update.</p>
      <div style="overflow:auto"><table style="width:100%;border-collapse:collapse">
        <tr style="text-align:left"><th>Toy</th><th style="text-align:right">Odoo</th><th style="text-align:right">Reserved</th><th>Max</th><th style="text-align:right">On menu</th><th></th></tr>
        ${shown.map(id => { const p = byId[id], b = base[id] || 0, l = lim[id], rv = res[id] || 0, on = Math.max(0, Math.min(b, l == null ? b : l) - rv - (Number(C.safetyBuffer) || 0));
          return `<tr style="border-top:1px solid rgba(128,128,128,.25)${l === 0 ? ";opacity:.55" : ""}">
          <td>${esc(p.name)}<br><small style="opacity:.6">${esc(p.code || "")} ${esc(p.barcode || "")}</small></td>
          <td style="text-align:right">${b}</td><td style="text-align:right">${rv}</td>
          <td><input class="in-f" type="number" min="0" data-lim="${id}" value="${l == null ? "" : l}" placeholder="—" style="width:72px;padding:6px"></td>
          <td style="text-align:right"><b>${l === 0 ? "Hidden" : on}</b></td>
          <td style="white-space:nowrap"><button class="tbtn" data-hide="${id}" title="Hide at this venue">🚫</button>${l != null ? `<button class="tbtn" data-clr="${id}" title="Remove limit">✖</button>` : ""}</td></tr>`; }).join("")}
      </table></div>
      ${ids.length > shown.length ? `<p style="opacity:.7">Showing 80 of ${ids.length}. Search to find a toy.</p>` : ""}
      ${!ids.length ? `<div class="o-empty">No toys found.</div>` : ""}</div>`;
    $("stkVen").onchange = () => { stkV = $("stkVen").value; drawStock(); };
    let tq; $("stkS").oninput = () => { clearTimeout(tq); tq = setTimeout(() => { stkQ = $("stkS").value.trim(); drawStock(); $("stkS").focus(); const v = $("stkS").value; $("stkS").setSelectionRange(v.length, v.length); }, 300); };
    $("stkClose").onclick = () => { setOn = false; repOn = false; if ($("rep")) $("rep").textContent = "📊 Portal sales"; draw(); };
    const save = async (id, max) => {
      try { const j = await api({ action: "limits", pin, venue: stkV, id, max }); stkData.limits = j.limits || {}; toast(max == null ? "Limit removed ✓" : max === 0 ? "Hidden ✓" : "Saved ✓"); }
      catch (e) { toast("⚠️ " + e.message); }
      drawStock();
    };
    $("list").querySelectorAll("[data-lim]").forEach(el => el.onchange = () => { const v = el.value.trim(); save(el.dataset.lim, v === "" ? null : Math.max(0, parseInt(v, 10) || 0)); });
    $("list").querySelectorAll("[data-hide]").forEach(el => el.onclick = () => save(el.dataset.hide, 0));
    $("list").querySelectorAll("[data-clr]").forEach(el => el.onclick = () => save(el.dataset.clr, null));
  }

  /* ---------- monthly portal sales (collected orders), to check against the venue's sales report ---------- */
  let repOn = false, repMonth = new Date().toISOString().slice(0, 7);
  const saleDay = o => String(o.partyDate || "").slice(0, 10) || String(o.created || "").slice(0, 10);
  function repRows() {
    const m = {};
    orders.filter(o => o.status === "collected" && saleDay(o).slice(0, 7) === repMonth && (!vf || o.venue === vf)).forEach(o => o.items.forEach(([id, n]) => {
      const k = o.venue + "|" + id, p = byId[id] || { name: id, code: "", price: 0 };
      m[k] = m[k] || { venue: venueOf(o.venue).retail || venueOf(o.venue).name, code: p.code || "", name: p.name, qty: 0, value: 0 };
      m[k].qty += Number(n) || 0; m[k].value += (Number(n) || 0) * (Number(p.price) || 0);
    }));
    return Object.values(m).sort((a, b) => a.venue.localeCompare(b.venue) || b.qty - a.qty);
  }
  function drawReport() {
    const R = repRows(), units = R.reduce((a, r) => a + r.qty, 0), val = R.reduce((a, r) => a + r.value, 0);
    $("list").innerHTML = `<div class="o-card" style="padding:16px">
      <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><b>Collected gifts in</b>
        <input type="month" class="in-f" id="repM" value="${repMonth}" style="max-width:180px">
        <button class="tbtn" id="repCsv">⬇️ Download</button>
        <span style="margin-left:auto"><b>${units}</b> units · <b>${money(val)}</b></span></div>
      <p style="opacity:.7;margin:8px 0">Only orders marked 🎉 Collected, by party date. Compare with the venue's monthly sales report.</p>
      ${R.length ? `<div style="overflow:auto"><table style="width:100%;border-collapse:collapse">
        <tr style="text-align:left"><th>Venue</th><th>Code</th><th>Toy</th><th style="text-align:right">Units</th><th style="text-align:right">Value</th></tr>
        ${R.map(r => `<tr style="border-top:1px solid rgba(128,128,128,.25)"><td>${esc(r.venue)}</td><td>${esc(r.code)}</td><td>${esc(r.name)}</td><td style="text-align:right">${r.qty}</td><td style="text-align:right">${money(r.value)}</td></tr>`).join("")}
      </table></div>` : `<div class="o-empty">No collected gifts in this month.</div>`}</div>`;
    $("repM").onchange = () => { repMonth = $("repM").value || repMonth; drawReport(); };
    $("repCsv").onclick = () => {
      const rows = [["Venue", "Code", "Toy", "Units", "Value"]].concat(R.map(r => [r.venue, r.code, r.name, r.qty, r.value]));
      const csv = rows.map(r => r.map(x => `"${String(x).replace(/"/g, '""')}"`).join(",")).join("\n");
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" }));
      a.download = "portal-sales-" + repMonth + ".csv"; a.click();
    };
  }

  function draw() {
    if (!$("list") || setOn) return;
    if (repOn) { if ($("stats")) drawStats(orders.filter(o => !vf || o.venue === vf)); return drawReport(); }
    let base = orders.filter(o => !vf || o.venue === vf);
    const cnt = f => base.filter(o => f === "all" ? true : f === "open" ? isOpen(o) : f === "unpaid" ? (isOpen(o) && o.paymentStatus !== "paid") : o.status === f).length;
    const tabs = [["open", "Open"], ["new", "🆕 New"], ["preparing", "🎀 Preparing"], ["ready", "✅ Ready"], ["unpaid", "💳 Not paid"], ["collected", "🎉 Collected"], ["cancelled", "Cancelled"], ["all", "All"]];
    $("tabs").innerHTML = tabs.map(([f, l]) => `<button class="pill ${filter === f ? "on" : ""}" data-f="${f}">${l} <b>${cnt(f)}</b></button>`).join("");
    if ($("stats")) drawStats(base);
    let L = base.filter(o => filter === "all" ? true : filter === "open" ? isOpen(o) : filter === "unpaid" ? (isOpen(o) && o.paymentStatus !== "paid") : o.status === filter);
    if (q) L = L.filter(o => [o.ref, o.customer, o.whatsapp, o.child].join(" ").toLowerCase().includes(q));
    document.title = (cnt("new") ? `(${cnt("new")}) ` : "") + (MODE === "admin" ? "Admin portal" : "Back office") + " · Gemini X";
    PP = perPhone();
    $("list").innerHTML = L.length ? L.map(card).join("") : `<div class="o-empty">No orders here yet.</div>`;
  }

  function drawStats(base) {
    const today = new Date().toDateString();
    const sum = a => a.reduce((s, o) => s + (Number(o.total) || 0), 0);
    const tod = base.filter(o => new Date(o.created).toDateString() === today);
    const open = base.filter(isOpen), unpaid = open.filter(o => o.paymentStatus !== "paid"), done = base.filter(o => o.status === "collected");
    const per = C.venues.map(v => { const a = base.filter(o => o.venue === v.id && o.status !== "cancelled"); return `<span>${esc(v.retail || v.name)}: <b>${a.length}</b> · ${money(sum(a))}</span>`; }).join("");
    $("stats").innerHTML = `
      <div class="o-stat"><b>${tod.length}</b><span>orders today</span></div>
      <div class="o-stat"><b>${open.length}</b><span>open orders</span></div>
      <div class="o-stat"><b>${unpaid.length}</b><span>not paid yet · ${money(sum(unpaid))}</span></div>
      <div class="o-stat"><b>${money(sum(done))}</b><span>collected sales</span></div>
      <div class="o-per">${per}</div>`;
  }

  const perPhone = () => orders.reduce((m, x) => (x.status !== "cancelled" && (m[x.whatsapp] = (m[x.whatsapp] || 0) + 1), m), {});
  let PP = {};
  function card(o) {
    const v = venueOf(o.venue), [se, sl] = STATUS[o.status] || ["", o.status], n = PP[o.whatsapp] || 1;
    const items = o.items.map(([id, n]) => { const p = byId[id] || { name: id, price: 0 }; return `<div class="o-it">
        ${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy">` : `<span class="o-noimg">🎁</span>`}
        <div class="o-itn"><b>${n} ×</b> ${esc(p.name)}<small>${p.code ? "Ref " + esc(p.code) + " · " : ""}${money(p.price * n)}</small>
        ${showBc[o.ref] ? `<div class="o-bc">${GX.barcode(p.barcode) || '<small>No barcode</small>'}</div>` : ""}</div></div>`; }).join("");
    const nx = NEXT[o.status];
    const payBtns = o.status === "cancelled" ? "" : (o.paymentStatus === "paid" ? `<button class="obtn ghost" data-act="unpaid">Undo paid</button>` :
      `${o.payment === "link" && o.paymentStatus === "pending" ? `<button class="obtn" data-act="link">📲 Mark link sent</button>` : ""}<button class="obtn green" data-act="paid">💰 Mark paid</button>`);
    return `<article class="o-card s-${esc(o.status)}" data-ref="${esc(o.ref)}">
      <header><div><span class="o-ref">${esc(o.ref)}</span>${role === "admin" ? `<span class="o-ven">${v.logo ? `<img src="${esc(v.logo)}" alt="">` : ""}${esc(v.retail || v.name)}</span>` : ""}<span class="o-ago">${ago(o.created)}</span></div>
        <span class="o-st">${se} ${sl}</span></header>
      <div class="o-grid">
        <div class="o-who">
          <div class="o-name">${esc(o.customer)}${n > 1 ? ` <button class="o-multi" data-act="same" title="Show all orders from this number">🛍️ ${n} orders</button>` : ""}</div>
          <a class="o-phone" href="https://wa.me/${esc(o.whatsapp)}" target="_blank" rel="noopener">🟢 ${esc(fmtPhone(o.whatsapp))}</a>
          <div class="o-party">🎂 ${esc(o.child)}${o.partyDate ? " · " + esc(niceDate(o.partyDate)) : ""}${o.partyTime ? " · " + esc(o.partyTime) : ""}</div>
          <div class="o-pay"><span class="o-pm">${o.payment === "link" ? "📲 Wants payment link" : "💵 Cash on arrival"}</span><span class="o-ps p-${esc(o.paymentStatus)}">${PAY[o.paymentStatus] || esc(o.paymentStatus)}</span></div>
          ${String(o.wrap || "").replace(/[\s\/]/g, "") || o.card ? `<div class="o-wrap">${String(o.wrap || "").replace(/[\s\/]/g, "") ? "🎀 " + esc(o.wrap) : ""}${o.card ? `<br>💌 “${esc(o.card)}”` : ""}</div>` : ""}
        </div>
        <div class="o-items">${items}<div class="o-tot"><span>Total</span><b>${money(o.total)}</b></div>
          <button class="obtn ghost small" data-act="bc">${showBc[o.ref] ? "Hide barcodes" : "▦ Show barcodes"}</button></div>
      </div>
      <div class="o-actions">
        <button class="obtn wa" data-act="confirm">💬 Confirm on WhatsApp</button>
        ${payBtns}
        ${o.status === "ready" ? `<button class="obtn wa" data-act="readymsg">🎁 Tell them it's ready</button>` : ""}
        ${nx ? `<button class="obtn ink" data-act="next" data-to="${nx[0]}">${nx[1]}</button>` : ""}
        ${isOpen(o) ? `<button class="obtn ghost" data-act="cancel">Cancel</button>` : `<button class="obtn ghost" data-act="reopen">Reopen</button>`}
      </div>
      <textarea class="in-f o-notes" data-act="notes" placeholder="Notes for the team (e.g. paid by card, collected by aunt)">${esc(o.notes)}</textarea>
    </article>`;
  }

  $("app").addEventListener("click", e => {
    const b = e.target.closest("[data-act]"); if (!b || b.tagName === "TEXTAREA") return;
    const el = b.closest(".o-card"); if (!el) return;
    const o = orders.find(x => x.ref === el.dataset.ref); if (!o) return;
    const act = b.dataset.act;
    if (act === "confirm") wa(o, msg("confirm", o));
    else if (act === "ask") wa(o, msg("ask", o));
    else if (act === "readymsg") wa(o, msg("ready", o));
    else if (act === "link") update(o.ref, { paymentStatus: "link_sent" });
    else if (act === "paid") update(o.ref, { paymentStatus: "paid" });
    else if (act === "unpaid") update(o.ref, { paymentStatus: "pending" });
    else if (act === "next") update(o.ref, { status: b.dataset.to });
    else if (act === "cancel") { if (confirmBox(el, "Cancel this order?")) update(o.ref, { status: "cancelled" }); }
    else if (act === "reopen") update(o.ref, { status: "new" });
    else if (act === "same") { filter = "all"; q = o.whatsapp; $("search").value = "+" + o.whatsapp; draw(); window.scrollTo({ top: 0, behavior: "smooth" }); }
    else if (act === "bc") { showBc[o.ref] = !showBc[o.ref]; draw(); }
  });
  $("app").addEventListener("change", e => {
    if (e.target.dataset.act !== "notes") return;
    const el = e.target.closest(".o-card"); update(el.dataset.ref, { notes: e.target.value });
  });
  // two-tap confirm without browser dialogs
  function confirmBox(el, text) {
    if (el.dataset.sure === "1") { el.dataset.sure = ""; return true; }
    el.dataset.sure = "1"; toast(text + " Tap Cancel again to confirm."); setTimeout(() => el.dataset.sure = "", 4000); return false;
  }

  function exportCsv() {
    const H = ["ref", "created", "venue", "status", "payment", "paymentStatus", "customer", "whatsapp", "child", "partyDate", "partyTime", "items", "total", "notes"];
    const rows = orders.filter(o => !vf || o.venue === vf).map(o => H.map(h => h === "items" ? o.items.map(([id, n]) => n + "x " + (byId[id] ? byId[id].name : id)).join("; ") : o[h]));
    const csv = [H].concat(rows).map(r => r.map(x => `"${String(x == null ? "" : x).replace(/"/g, '""')}"`).join(",")).join("\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + csv], { type: "text/csv" }));
    a.download = "gift-orders-" + new Date().toISOString().slice(0, 10) + ".csv"; a.click();
  }

  /* ---------- little helpers ---------- */
  let tt;
  function toast(m) { $("toast").textContent = m; $("toast").classList.add("on"); clearTimeout(tt); tt = setTimeout(() => $("toast").classList.remove("on"), 2400); }
  function flash(n) { toast(`🔔 ${n} new order${n > 1 ? "s" : ""}!`); }
  function beep() { try { const a = new (window.AudioContext || window.webkitAudioContext)(); [660, 880].forEach((f, i) => { const o = a.createOscillator(), g = a.createGain(); o.frequency.value = f; o.connect(g); g.connect(a.destination); g.gain.setValueAtTime(.15, a.currentTime + i * .18); g.gain.exponentialRampToValueAtTime(.001, a.currentTime + i * .18 + .16); o.start(a.currentTime + i * .18); o.stop(a.currentTime + i * .18 + .17); }); } catch (e) {} }

  if (pin) { try { const j = await api({ action: "login", pin }); role = j.role; if (MODE === "admin" && role !== "admin") throw 0; start(); } catch (e) { showLogin(); } }
  else showLogin();
})();
