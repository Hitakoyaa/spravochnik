/* Экраны данных. Часть функций — как в «Справочнике экономиста» (../app.js): при правке там поправить и здесь. */
"use strict";

const nf1 = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const nf0 = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
function T(kg) { return nf1.format((kg || 0) / 1000); }                       // тонны
function W(kg) { const a = Math.abs(kg || 0); return a < 1000 ? nf0.format(kg) + " кг" : T(kg) + " т"; }  // кг или т
function N(x) { return nf0.format(x || 0); }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
function low(s) { return String(s || "").toLowerCase().replace(/ё/g, "е"); }
function match(q, ...fields) { if (!q) return true; const t = low(fields.join(" ")); return low(q).split(/\s+/).filter(Boolean).every((w) => t.includes(w)); }
function parseRu(d) { const m = /^(\d{2})\.(\d{2})\.(\d{4})/.exec(d || ""); return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null; }
function daysOld(d) { const x = parseRu(d); if (!x) return 0; const t = new Date(); t.setHours(0, 0, 0, 0); return Math.round((t - x) / 864e5); }
function plural(n, a, b, c) { n = Math.abs(n) % 100; const n1 = n % 10; if (n > 10 && n < 20) return c; if (n1 > 1 && n1 < 5) return b; if (n1 === 1) return a; return c; }
const I = {
  home: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>',
  stock: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7.5 12 3l9 4.5v9L12 21l-9-4.5z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/></svg>',
  ship: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 6h11.5v10H2.5z"/><path d="M14 9h4l3.5 3.5V16H14"/><circle cx="7" cy="17.5" r="1.8"/><circle cx="17.5" cy="17.5" r="1.8"/></svg>',
  staff: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3.2"/><path d="M3 19c.8-3.2 3.2-5 6-5s5.2 1.8 6 5"/><path d="M16 5.2a3 3 0 0 1 0 5.6M18 14.4c1.6.7 2.6 2.3 3 4.6"/></svg>',
  req: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 12h7M9 16h5"/></svg>',
  more: '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><path d="M4 6.5h16M4 12h16M4 17.5h16"/></svg>',
  back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg>',
  search: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true" style="color:var(--muted);flex:none"><circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/></svg>',
  x: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  sun: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/></svg>',
  moon: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>',
  warn: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none;margin-top:1px"><path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4M12 17v.4"/></svg>',
  chev: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none;color:var(--muted)"><path d="M9 5l7 7-7 7"/></svg>',
  upload: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M4 15v4h16v-4"/></svg>'
};

function products() { return DATA ? DATA.prod : []; }
function razn() { return DATA ? DATA.razn : []; }
function tara() { return DATA ? DATA.tara : []; }
function byKey(list, key) { return list.find((x) => x.key === key); }
const POROG = 15;
function daysCls(d) { if (d == null) return "b-mute"; if (d < 7) return "b-bad"; if (d < POROG) return "b-warn"; return "b-ok"; }
function daysTxt(d) { return d == null ? "нет расхода" : "~" + nf0.format(Math.floor(d)) + " " + plural(Math.floor(d), "день", "дня", "дней"); }
function prodRow(p) {
  let fs;
  if (p.rezerv_kg > 0 && p.svobodno_kg < 0) fs = `<span class="rs bad">не хватает ${W(-p.svobodno_kg)}</span>`;
  else if (p.rezerv_kg > 0) fs = `<span class="rs ok">свободно ${W(p.svobodno_kg)}</span>`;
  else fs = `<span class="rs" style="color:var(--muted)">без резерва</span>`;
  const places = Object.keys(p.po_mestam || {}).join(", ");
  return `<button class="row" data-go="#item/${encodeURIComponent(p.key)}">
    <span class="m"><span class="n">${esc(p.name)}</span><span class="d">${esc(places || "—")}</span></span>
    <span class="r num"><span class="rv">${W(p.ostatok_kg)}</span>${fs}</span></button>`;
}
function taraShort(m, name) {
  const v = m && { "мешок": "Мешки", "пакет": "Пакеты", "этикетка": "Этикетки", "плёнка": "Плёнка" }[m.vid];
  return v && (m.dlya || []).length ? v + " · " + m.dlya[0].replace(/^Мука /, "") : name;
}
function prTxt(m) {
  if (!m.pod_razn_nuzhno) return "";
  const r = m.pod_razn_raznica;
  return `<span class="d num ${r < 0 ? "bad" : "ok"}" style="font-weight:800">под разнарядки: ${r < 0 ? "не хватает " + N(-r) : "излишек " + N(r)} ${esc(m.ed)}</span>`;
}
function taraRow(m) {
  return `<button class="row" data-go="#tara/${encodeURIComponent(m.key)}">
    <span class="m"><span class="n">${esc(m.name)}</span><span class="d num">${esc(m.mesto)} · ${N(m.ostatok)} ${esc(m.ed)}${m.rashod_v_sutki ? " · расход ~" + N(m.rashod_v_sutki) + "/сут" : ""}</span>${prTxt(m)}</span>
    <span class="r"><span class="badge ${daysCls(m.hvatit_dney)} num">${daysTxt(m.hvatit_dney)}</span></span></button>`;
}
const TARA_VID = { "мешок": 0, "пакет": 1, "этикетка": 2, "пломба": 3 };
function taraGroups(list, score) {
  const g = new Map();
  list.forEach((m) => { const k = (m.dlya || [])[0] || "~" + m.name; if (!g.has(k)) g.set(k, []); g.get(k).push(m); });
  const out = [...g.entries()].map(([k, l]) => ({ k, l: l.sort((x, y) => (TARA_VID[x.vid] ?? 9) - (TARA_VID[y.vid] ?? 9)), s: Math.min(...l.map(score)) }));
  out.sort((x, y) => x.s - y.s || x.k.localeCompare(y.k, "ru"));
  return out;
}
function taraPodRazn() {
  const seen = new Set();
  const list = tara().filter((m) => m.pod_razn_nuzhno && match(Q, m.name, m.mesto, (m.dlya || []).join(" "))).filter((m) => {
    const k = (m.pod_razn_vmeste || [m.name]).join("|"); if (seen.has(k)) return false; seen.add(k); return true;
  });
  if (!list.length) return "";
  const bad = list.filter((m) => m.pod_razn_raznica < 0).length;
  const groups = taraGroups(list, (m) => m.pod_razn_raznica);
  const VIDN = { "мешок": "Мешки", "пакет": "Пакеты", "этикетка": "Этикетки" };
  return `<div class="h2">Под разнарядки (надо вытарить)${bad ? " · не хватает: " + groups.filter((g) => g.s < 0).length : ""}</div>` + groups.map(({ k, l }) => {
    const ok = l.every((m) => m.pod_razn_raznica >= 0), short = l.filter((m) => m.pod_razn_raznica < 0).map((m) => ({ "мешок": "мешков", "пакет": "пакетов", "этикетка": "этикеток" }[m.vid] || m.vid));
    return `<div class="card shg"><div class="shh"><span class="m"><span class="n">${esc(k.replace(/^~/, ""))}</span>
        <span class="d num">надо вытарить ${N(l[0].pod_razn_nuzhno)} ${esc(l[0].ed)}</span></span>
        <span class="badge ${ok ? "b-ok" : "b-bad"}" style="align-self:center;white-space:nowrap">${ok ? "✓ хватает" : "не хватает " + esc(short.join(" и "))}</span></div>
    ${l.map((m) => { const r = m.pod_razn_raznica, vm = m.pod_razn_vmeste || [m.name];
      let parts = "";
      if (vm.length > 1) {
        const pre = vm.reduce((p, n) => { let i = 0; while (i < p.length && p[i] === n[i]) i++; return p.slice(0, i); });
        const cut = pre.length > 8 ? pre.length : 0;
        parts = `<span class="d">${vm.map((n) => { const t = byName(n); return esc((n.slice(cut).replace(/[()]/g, "").trim() || n)) + (t ? " — " + N(t.ostatok) : ""); }).join("<br>")}</span>`;
      }
      return `<button class="shr" data-go="#tara/${encodeURIComponent(m.key)}" style="width:100%;text-align:left;align-items:flex-start">
        <span class="m"><span class="n2">${esc(VIDN[m.vid] || m.vid)}: есть ${N(m.pod_razn_ostatok)} ${esc(m.ed)}</span>
        ${vm.length > 1 ? `<span class="d">${vm.length} партии, вместе:</span>` + parts : `<span class="d">${esc(vm[0])}</span>`}</span>
        <span class="badge ${r < 0 ? "b-bad" : "b-ok"} num" style="align-self:center;white-space:nowrap">${r < 0 ? "не хватает " + N(-r) : "хватает, +" + N(r)}</span></button>`; }).join("")}</div>`;
  }).join("") + `<div class="h2">Запас по дням (в работе)</div>`;
}
function byName(n) { return tara().find((x) => x.name === n); }
function taraWork(list) {
  return taraGroups(list, (m) => (m.hvatit_dney == null ? 1e9 : m.hvatit_dney)).map(({ k, l }) =>
    `<div class="card shg"><div class="shh"><span class="m"><span class="n">${esc(k.replace(/^~/, ""))}</span></span></div>
    ${l.map((m) => `<button class="shr" data-go="#tara/${encodeURIComponent(m.key)}" style="width:100%;text-align:left;align-items:flex-start">
      <span class="m"><span class="n2">${esc(m.name)}</span><span class="d num">${N(m.ostatok)} ${esc(m.ed)}${m.rashod_v_sutki ? " · расход ~" + N(m.rashod_v_sutki) + "/сут" : ""}</span></span>
      <span class="badge ${daysCls(m.hvatit_dney)} num" style="align-self:center;white-space:nowrap">${daysTxt(m.hvatit_dney)}</span></button>`).join("")}</div>`).join("");
}
function searchBox(ph) {
  return `<label class="search">${I.search}<input id="q" type="search" aria-label="Поиск" placeholder="${esc(ph)}" value="${esc(Q)}" autocomplete="off"><button class="iconbtn" id="qx" style="width:40px;height:40px;color:var(--muted);${Q ? "" : "display:none"}" aria-label="Очистить поиск" data-act="clearq">${I.x}</button></label>`;
}
function rznRow(x) {
  const k = false;
  const st = x.status === "aktivnaya" ? `<span class="badge b-info">${k ? "к отгрузке" : "активная"}</span>`
    : x.status === "zakryta" ? `<span class="badge b-warn">закрыта с остатком</span>` : `<span class="badge b-ok">${k ? "отгружено" : "выполнена"}</span>`;
  const act = x.status === "aktivnaya";
  const sub = [x.produkt_name, k ? (x.pometka || "потребность").replace(/^Потребность/i, "потребность") : x.nomer ? "№ " + x.nomer : "без номера"].join(" · ");
  const marks = (act ? "" : st) + (!k && x.pometka ? `<span class="badge b-warn">${esc(x.pometka)}</span>` : "");
  const last = act ? `<span class="rv">${T(x.ostatok_kg)} т</span><span class="rs2">${!k && x.vagonov >= 0.1 ? nf1.format(x.vagonov) + " ваг." : "осталось"}</span>`
    : `<span class="rv">${T(x.obem_kg)} т</span><span class="rs2">всего</span>`;
  return `<button class="row rz" data-go="#rz/${encodeURIComponent(x.key)}">
    <span class="rz1"><span class="m"><span class="n">${esc(x.pokupatel)}</span><span class="d">${esc(sub)}</span></span><span class="r num">${last}</span></span>
    <span class="bar"><i style="width:${Math.min(100, x.procent)}%"></i></span>
    <span class="rz2 num"><span>отгружено ${T(x.otgruzheno_kg)} из ${T(x.obem_kg)} т</span><b>${nf0.format(x.procent)}%</b></span>
    ${marks || x.snyata ? `<span class="rz2">${marks}${x.snyata ? `<span>снята из свода ${esc(x.snyata)}</span>` : ""}</span>` : ""}</button>`;
}
function viewRz(key) {
  const x = byKey(razn(), key);
  if (!x) return { top: backbar("Разнарядка", ""), main: `<div class="empty">Нет в текущих данных</div>` };
  const p = byKey(products(), x.produkt);
  const main = `<div style="padding:14px 16px;border-radius:18px;background:var(--accentSoft);display:flex;flex-direction:column;gap:8px">
      <div style="display:flex;justify-content:space-between;font-weight:800;color:var(--accent)"><span>${x.status === "aktivnaya" ? (isK(x) ? "К отгрузке" : "Активная") : x.status === "zakryta" ? "Закрыта с остатком" : (isK(x) ? "Отгружено полностью" : "Выполнена")}</span><span class="num">${nf1.format(x.procent)}%</span></div>
      <div class="bar" style="background:var(--surface)"><i style="width:${Math.min(100, x.procent)}%"></i></div>
      <div class="grid3 num" style="font-size:12px"><span>${isK(x) ? "Потребность" : "Всего"}<br><b>${T(x.obem_kg)} т</b></span><span>Отгружено<br><b>${T(x.otgruzheno_kg)} т</b></span><span>Остаток<br><b>${T(x.ostatok_kg)} т</b></span></div></div>
    <div class="card kv">
      ${isK(x) ? "" : `<div><span>Номер</span><b>${x.nomer ? esc(x.nomer) : "без номера"}</b></div>`}
      <div><span>${isK(x) ? "Хозяйство ТНК" : "Покупатель"}</span><b>${esc(x.pokupatel)}</b></div>
      <div><span>Продукция</span><b>${esc(x.produkt_name)}</b></div>
      ${x.vagonov != null ? `<div><span>Остаток, вагонов</span><b class="num">${nf1.format(x.vagonov)}</b></div>` : ""}
      ${x.pometka ? `<div><span>${isK(x) ? "Период" : "Пометка"}</span><b class="${isK(x) ? "" : "warn"}">${esc(x.pometka)}</b></div>` : ""}
      ${x.snyata ? `<div><span>Убрана из свода</span><b>${esc(x.snyata)}</b></div>
      <div><span>Остаток в последнем своде${x.posl_data ? " (" + esc(x.posl_data) + ")" : ""}</span><b class="num">${T(x.posl_ostatok_kg)} т</b></div>` : ""}
    </div>
    ${x.snyata ? `<div class="note">${x.status === "zakryta" ? "Строку убрали из свода с заметным остатком — возможно, отменили или перенесли." : "Остаток был не больше вагона — считаю отгруженной полностью."}</div>` : ""}
    ${p ? `<div class="h2">Остаток продукции</div>` + prodRow(p) : ""}`;
  return { top: backbar(isK(x) ? "Комбикорм · хозяйство ТНК" : "Разнарядка" + (x.nomer ? " № " + x.nomer : ""), x.pokupatel), main };
}
function viewItem(key) {
  const p = byKey(products(), key);
  if (!p) return { top: backbar("Остатки", "Позиция"), main: `<div class="empty">Позиции нет в текущих данных</div>` };
  const rz = razn().filter((x) => x.produkt === key && x.status === "aktivnaya");
  const bags = tara().filter((m) => (m.dlya || []).includes(p.name));
  const fcls = p.svobodno_kg < 0 ? "bad" : "ok";
  const kb = p.gruppa === "Комбикорм";
  let main = `<div class="card big"><span class="l">Остаток всего</span><span class="v num">${W(p.ostatok_kg)}</span>
      ${p.ostatok_kg >= 67800 ? `<span class="note" style="padding:0">≈ ${nf1.format(p.ostatok_kg / 67800)} ваг. по 67,8 т</span>` : ""}</div>
    <div class="card kv">
      ${Object.entries(p.po_mestam || {}).map(([k, v]) => `<div><span>${esc(k)}</span><b class="num">${W(v)}</b></div>`).join("")}
      <div><span>${kb ? "Под потребность хозяйств" : "Резерв под разнарядки"}</span><b class="num">${W(p.rezerv_kg)}</b></div>
      <div><span>${p.svobodno_kg < 0 ? (kb ? "Не хватает (надо произвести)" : "Не хватает (надо вытарить)") : "Свободный остаток"}</span><b class="num ${fcls}">${W(Math.abs(p.svobodno_kg))}</b></div>
      ${p.fasovka_kg ? `<div><span>Фасовка</span><b class="num">${nf1.format(p.fasovka_kg).replace(",0", "")} кг</b></div>` : ""}
      <div><span>Группа</span><b>${esc(p.gruppa)}</b></div>
    </div>`;
  if (rz.length) main += `<div class="h2">${rz.every(isK) ? "Потребность хозяйств ТНК" : "Активные разнарядки"} · ${rz.length}</div>` + rz.map(rznRow).join("");
  if (bags.length) main += `<div class="h2">Мешкотара и этикетки</div>` + bags.map(taraRow).join("");
  return { top: backbar(p.gruppa, p.name), main };
}
function viewTara(key) {
  const m = byKey(tara(), key);
  if (!m) return { top: backbar("Мешкотара", "Позиция"), main: `<div class="empty">Нет в текущих данных</div>` };
  const prods = products().filter((p) => (m.dlya || []).includes(p.name));
  const main = `<div class="card big"><span class="l">Остаток</span><span class="v num">${N(m.ostatok)} ${esc(m.ed)}</span>
      <span><span class="badge ${daysCls(m.hvatit_dney)} num">${m.hvatit_dney != null ? "хватит на " + daysTxt(m.hvatit_dney) : "расхода нет"}</span></span></div>
    <div class="card kv">
      <div><span>Место</span><b>${esc(m.mesto)}</b></div>
      <div><span>Вид</span><b>${esc(m.vid)}</b></div>
      ${m.vagonov != null ? `<div><span>Хватит на вагонов</span><b class="num">${nf1.format(m.vagonov)}</b></div>` : ""}
      <div><span>Расход в сутки (средний)</span><b class="num">${m.rashod_v_sutki ? "~" + N(m.rashod_v_sutki) + " " + esc(m.ed) : "—"}</b></div>
      <div><span>Расход с начала месяца</span><b class="num">${N(m.rashod_s_nachala_mes)} ${esc(m.ed)}</b></div>
      <div><span>В работе</span><b>${m.v_rabote ? "да" : "нет"}</b></div>
      ${m.pod_razn_nuzhno ? `<div><span>Нужно под разнарядки${m.pod_razn_vmeste ? " (вместе: " + esc(m.pod_razn_vmeste.join(" + ")) + ")" : ""}</span><b class="num">${N(m.pod_razn_nuzhno)} ${esc(m.ed)}</b></div>
      <div><span>${m.pod_razn_raznica < 0 ? "Не хватает" : "Излишек"} под разнарядки</span><b class="num ${m.pod_razn_raznica < 0 ? "bad" : "ok"}">${N(Math.abs(m.pod_razn_raznica))} ${esc(m.ed)}</b></div>` : ""}
    </div>
    ${(m.dlya || []).length ? `<div class="h2">Для продукции</div>` + (prods.length ? prods.map(prodRow).join("") : `<div class="card kv">${m.dlya.map((d) => `<div><span>${esc(d)}</span><b></b></div>`).join("")}</div>`) : ""}
    <div class="note">Расход = средняя выработка этой фасовки за ${DATA.dn} дней (в дни работы) ÷ вес мешка. Это оценка «если линия работает на этом мешке».</div>`;
  return { top: backbar("Мешкотара · " + m.mesto, m.name), main };
}
function isK() { return false; }

/* ───────── шапка, списки ───────── */
let THEME = "auto"; try { THEME = localStorage.getItem("ost_theme") || "auto"; } catch (e) { /* */ }
function applyTheme() {
  const dark = THEME === "dark" || (THEME === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = dark ? "#0F1210" : "#F3F1EA";
}
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", applyTheme);
const REFR = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/></svg>';
const BAG = '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 3h10l-1 4c2 2 3 5 3 8 0 4-2 6-7 6s-7-2-7-6c0-3 1-6 3-8z"/><path d="M8 7h8"/></svg>';
const p2 = (x) => String(x).padStart(2, "0");
function clock(ms) { const d = new Date(ms), t = new Date(); return (d.toDateString() === t.toDateString() ? "" : p2(d.getDate()) + "." + p2(d.getMonth() + 1) + " ") + "в " + p2(d.getHours()) + ":" + p2(d.getMinutes()); }
function header(title, ph) {
  const old = daysOld(DATA.d), cls = old > 3 ? "vold" : old >= 1 ? "old" : "";
  return `<header><div class="hrow"><div style="flex:1;min-width:0"><h1 class="htitle">${title}</h1>
      <div class="hfresh num ${cls}"><i></i>${msg || "данные на " + esc(DATA.d.slice(0, 5)) + (old >= 1 ? ` · ${old} ${plural(old, "день", "дня", "дней")} назад` : " · отправлено " + clock(ST.box.at))}</div></div>
      <button class="iconbtn boxed" aria-label="Сменить тему" data-theme-btn>${document.documentElement.dataset.theme === "dark" ? I.sun : I.moon}</button>
      <button class="iconbtn boxed" aria-label="Обновить" data-a="sync">${REFR}</button></div>
    ${searchBox(ph)}</header>`;
}
function backbar(kind, title) {
  return `<div class="backbar"><button class="iconbtn" style="width:48px;height:48px" aria-label="Назад" data-act="back">${I.back}</button>
    <div style="flex:1;min-width:0"><div class="t1">${esc(kind)} · на ${esc(DATA.d)}</div><div class="t2">${esc(title)}</div></div></div>`;
}
function offNote() {
  const left = deadline() - Date.now();
  if (left > 864e5 || Date.now() - ST.ok < 36e5) return "";
  return `<div class="alert"><span class="warn">${I.warn}</span><span><span class="a1">Подключитесь к интернету</span><span class="a2 num">Без связи данные сотрутся с телефона ${clock(deadline())}</span></span></div>`;
}
const RZF = [["active", "Активные"], ["done", "Выполненные"], ["all", "Все"]];
function chips(root, list, cur) { return `<div class="chips scroll">${list.map(([k, l]) => `<button class="chip num ${k === cur ? "on" : ""}" data-go="#${root}/${k}">${l}</button>`).join("")}</div>`; }
const NOTHING = `<div class="empty">Ничего не найдено</div>`;

function viewRazn(f) {
  f = RZF.some((z) => z[0] === f) ? f : "active";
  const list = razn().filter((x) => (f === "all" || (f === "active") === (x.status === "aktivnaya")) && match(Q, x.pokupatel, x.produkt_name, x.nomer, x.pometka));
  const s = (k) => list.reduce((a, x) => a + (x[k] || 0), 0);
  const tot = s("obem_kg"), done = s("otgruzheno_kg"), rest = list.reduce((a, x) => a + (x.status === "zakryta" ? 0 : x.ostatok_kg), 0), pct = tot ? done / tot * 100 : 0;
  return { top: header("Разнарядки", "Покупатель, продукция, номер"), main: offNote() + chips("razn", RZF, f) +
    (list.length ? `<div class="rsum"><div class="rsh"><span>${list.length} ${plural(list.length, "строка", "строки", "строк")}</span><span class="num">${nf1.format(pct)}%</span></div>
    <div class="bar" style="background:var(--surface)"><i style="width:${Math.min(100, pct)}%"></i></div>
    <div class="grid3 num" style="font-size:12px"><span>Всего<br><b>${T(tot)} т</b></span><span>Отгружено<br><b>${T(done)} т</b></span><span>Остаток<br><b>${T(rest)} т</b></span></div></div>` + list.map(rznRow).join("") : NOTHING) };
}
const GR = [["muka", "Мука", "Мука"], ["korm", "Кормовая и отруби", "Кормовая мука и отруби"], ["krupa", "Крупа", "Крупа"]];
function viewProd(f) {
  const short = products().filter((p) => p.svobodno_kg < 0);
  const ch = [["all", "Вся"], ["short", "Не хватает · " + short.length], ...GR];
  f = ch.some((c) => c[0] === f) ? f : "all";
  const need = short.reduce((a, p) => a - p.svobodno_kg, 0);
  let body = need && !Q && (f === "all" || f === "short") ? `<div class="total" style="background:var(--badSoft);color:var(--bad)"><span>Надо вытарить под разнарядки</span><b class="num">${T(need)} т</b></div>` : "";
  let any = false;
  for (const [id, , g] of GR) {
    if (f !== "all" && f !== "short" && f !== id) continue;
    const l = products().filter((p) => p.gruppa === g && match(Q, p.name) && (f !== "short" || p.svobodno_kg < 0));
    if (!l.length) continue;
    any = true;
    body += `<div class="h2" style="display:flex;justify-content:space-between"><span>${g}</span><span class="num">${T(l.reduce((a, p) => a + p.ostatok_kg, 0))} т</span></div>` + l.map(prodRowN).join("");
  }
  return { top: header("Продукция", "Поиск по продукции"), main: offNote() + chips("prod", ch, f) + (any ? body : f === "short" && !Q ? `<div class="empty">Всего хватает</div>` : NOTHING) };
}
/* строка продукции: вместо мест хранения — потребность */
function prodRowN(p) { return prodRow(p).replace(/<span class="d">.*?<\/span>/, `<span class="d num">${p.rezerv_kg > 0 ? "нужно под разнарядки " + W(p.rezerv_kg) : "разнарядок нет"}</span>`); }
function viewTaraList() {
  const f = (m) => match(Q, m.name, m.mesto, (m.dlya || []).join(" "));
  const work = tara().filter((m) => m.v_rabote && f(m)), rest = tara().filter((m) => !m.v_rabote && f(m));
  return { top: header("Мешкотара", "Мешок, этикетка, продукция"), main: offNote() + (taraPodRazn() || (work.length ? `<div class="h2">Запас по дням (в работе)</div>` : "")) + taraWork(work) +
    (rest.length ? `<div class="h2">Остальные остатки · ${rest.length}</div>` + rest.map((m) => `<button class="row" data-go="#tara/${encodeURIComponent(m.key)}"><span class="m"><span class="n">${esc(m.name)}</span><span class="d">${esc(m.mesto)}</span></span><span class="r num"><span class="rv">${N(m.ostatok)} ${esc(m.ed)}</span></span></button>`).join("") : "") + (work.length + rest.length ? "" : NOTHING) };
}

/* ───────── навигация: вкладки историю не копят, карточки — копят ───────── */
const TABS = [["razn", "Разнарядки", I.ship, ["razn", "rz"]], ["prod", "Продукция", I.stock, ["prod", "item"]], ["meshki", "Мешкотара", BAG, ["meshki", "tara"]]];
const ROOT = ["razn", "prod", "meshki"], SAVED = {};
let lastR = "", after = null;
function depth() { return (history.state && history.state.d) || 0; }
function route() { let h = location.hash.replace(/^#\/?/, ""); try { h = decodeURIComponent(h); } catch (e) { /* */ } const [a, ...b] = h.split("/"); return { a: TABS.some((t) => t[3].includes(a)) ? a : "razn", b: b.join("/") }; }
function keep() { SAVED[location.hash] = [document.getElementById("main").scrollTop, Q]; }
function open(h) { Q = ""; render(); document.getElementById("main").scrollTop = 0; }
function go(h) {
  const root = ROOT.includes(h.slice(1).split("/")[0]);
  if (h === location.hash) { document.getElementById("main").scrollTo({ top: 0 }); return; }
  keep();
  if (!root) { history.pushState({ d: depth() + 1 }, "", h); open(); return; }
  if (depth()) { after = h; history.go(-depth()); return; }
  const same = route().a === h.slice(1).split("/")[0], q = Q;
  history.replaceState({ d: 0 }, "", h); open(); if (same && q) { Q = q; render(); }
}
window.addEventListener("popstate", () => {
  if (after) { history.replaceState({ d: 0 }, "", after); after = null; open(); return; }
  const s = SAVED[location.hash] || [0, ""]; Q = s[1]; render(); document.getElementById("main").scrollTop = s[0];
});

function render(mainOnly) {
  if (!READY) return;
  const top = document.getElementById("top"), main = document.getElementById("main"), nav = document.getElementById("nav");
  const gate = !DATA || !!ST.inv;
  document.getElementById("app").classList.toggle("gate", gate);
  if (gate) {
    const el = document.getElementById("code") || document.getElementById("lnk"), val = el && el.value, id = el && el.id, foc = el && document.activeElement === el;
    top.innerHTML = nav.innerHTML = ""; main.innerHTML = viewGate();
    const n = id && document.getElementById(id); if (n && val) n.value = val; if (n && foc) n.focus();
    return;
  }
  const r = route(), q0 = document.getElementById("q"), foc = q0 && document.activeElement === q0 ? q0.selectionStart : null;
  const v = r.a === "razn" ? viewRazn(r.b) : r.a === "prod" ? viewProd(r.b) : r.a === "meshki" ? viewTaraList() : r.a === "rz" ? viewRz(r.b) : r.a === "item" ? viewItem(r.b) : viewTara(r.b);
  main.innerHTML = v.main;
  if (mainOnly) return;
  top.innerHTML = v.top;
  nav.innerHTML = TABS.map((t) => `<button class="${t[3].includes(r.a) ? "on" : ""}" ${t[3].includes(r.a) ? 'aria-current="page"' : ""} data-go="#${t[0]}${t[0] === "razn" ? "/active" : ""}"><span class="pill">${t[2]}</span><span class="lbl">${t[1]}</span></button>`).join("");
  const q = document.getElementById("q"); if (q && foc != null) { q.focus(); try { q.setSelectionRange(foc, foc); } catch (e) { /* */ } }
}
let toastT;
function toast(t) {
  let el = document.querySelector(".toast");
  if (!el) { el = document.createElement("div"); el.className = "toast"; el.setAttribute("role", "status"); document.body.appendChild(el); }
  el.textContent = t; el.style.display = "block"; clearTimeout(toastT); toastT = setTimeout(() => { el.style.display = "none"; }, 3500);
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-go],[data-act],[data-theme-btn]"); if (!b) return;
  if (b.dataset.go) go(b.dataset.go);
  else if (b.dataset.act === "back") { if (depth()) history.back(); else go("#razn/active"); }
  else if (b.dataset.act === "clearq") { Q = ""; render(); document.getElementById("q").focus(); }
  else { THEME = document.documentElement.dataset.theme === "dark" ? "light" : "dark"; try { localStorage.setItem("ost_theme", THEME); } catch (x) { /* */ } applyTheme(); render(); }
});
document.addEventListener("input", (e) => {
  if (e.target.id !== "q") return;
  Q = e.target.value; render(true);
  const x = document.getElementById("qx"); if (x) x.style.display = Q ? "" : "none";
});
