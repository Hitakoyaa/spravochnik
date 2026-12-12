/* Справочник экономиста — Заявки: журнал заявок с 2022 г., статусы, история цен по 1С.
   Данные выкладывает «Рабочая среда» на ПК (отдельный Apps Script), зашифрованы тем же PIN, что архив.
   Отметки «согласована / оплачена» уходят на ПК командами; пока ПК не применил — «ждёт ПК». */
"use strict";

const LS_ZS = "spr_zsync_v1", LS_ZQ = "spr_zq_v1";
function zls(k, def) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
function zlsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* */ } }
let ZS = zls(LS_ZS, null);          // {u, k, ek?, mk?, dataVer, stVer, pc}
let ZQ = zls(LS_ZQ, []);            // команды, ещё не применённые на ПК: [{id, c, at, sent}]
let ZD = null, ZST = null;            // журнал и статусы (из памяти телефона)
let zBusy = false, zMsg = "", zLast = 0, zLimit = 60, zKind = "Все", zState = "Все", zMode = null, zSup = "Все";
const zOpen = new Set();
function zSave() { zlsSet(LS_ZS, ZS); zlsSet(LS_ZQ, ZQ); }

/* ───────── память телефона (IndexedDB — журнал большой для localStorage) ───────── */
let zdbP = null;     // база открывается один раз
function zdb() {
  if (zdbP) return zdbP;
  zdbP = new Promise((res, rej) => {
    const r = indexedDB.open("spr", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => { const db = r.result; db.onclose = () => { zdbP = null; }; res(db); };
    r.onerror = () => { zdbP = null; rej(r.error); };
  });
  return zdbP;
}
async function idbGet(k) { const db = await zdb(); return new Promise((res) => { const q = db.transaction("kv").objectStore("kv").get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); }
async function idbSet(k, v) { const db = await zdb(); return new Promise((res) => { const t = db.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = () => res(true); t.onerror = () => res(false); }); }

/* ───────── поиск: как на ПК (регистр, ё, латиница-двойники, знаки) ───────── */
const ZLAT = { a: "а", b: "в", c: "с", e: "е", h: "н", k: "к", m: "м", o: "о", p: "р", t: "т", x: "х", y: "у" };
function zkey(s) {
  return String(s || "").toLowerCase().replace(/ё/g, "е").replace(/[abcehkmoptxy]/g, (c) => ZLAT[c])
    .replace(/[^\p{L}\p{N}%]+/gu, " ").trim();
}
function zwords(q) { return zkey(q).split(" ").filter(Boolean); }
function zhas(k, ws) { return ws.every((w) => k.includes(w)); }

/* ───────── данные ───────── */
const ZT = { "Оплата": "Оплата ДС", "ГСМ": "ГСМ", "Закуп": "Закуп ТМЦ", "Технопарк": "Технопарк" };
function zPrepare(raw) {
  if (!raw) return null;
  const S = raw.str;
  const recs = raw.recs.map((a) => {
    const r = { id: a[0], n: a[1], d: a[2], t: a[3], who: a[4], what: a[5], sum: a[6], cur: a[7], bank: a[8], isp: a[9], items: a[10], form: a[11], note: a[12], src: a[13] };
    r.k = zkey([r.n, zRu(r.d), r.who, r.what, r.bank, r.isp, r.note].join(" "));
    return r;
  });
  const posts = raw.posts.map((a) => ({ d: a[0], sup: S[a[1]], name: S[a[2]], tbl: a[3], unit: S[a[4]], q: a[5], p: a[6], s: a[7], g: S[a[8]], doc: a[9], mark: a[10] }));
  posts.forEach((x) => { x.k = zkey(x.name); x.ks = zkey(x.sup); });
  const byId = {}; recs.forEach((r) => { byId[r.id] = r; });
  const groups = {}; posts.forEach((x) => { (groups[x.g] = groups[x.g] || []).push(x); });
  return { made: raw.made, recs, posts, byId, groups, gkeys: Object.keys(groups) };
}
async function zInit() {
  try {
    ZD = zPrepare(await idbGet("zdata"));
    ZST = await idbGet("zst");
    const r = route();
    if (["req", "rq", "prg"].includes(r.a)) render();
  } catch (e) { /* */ }
}

/* ───────── статусы: с ПК + свои неприменённые отметки ───────── */
function zStatus(r) {
  const past = ZST ? r.d < ZST.start : true, pay = r.t === "Оплата" || r.t === "ГСМ";
  const s = { agr: past, agrD: "", pay: pay ? past : null, payD: "", hist: [], wait: false };
  const x = ZST && ZST.z ? ZST.z[r.id] : null;
  if (x) {
    if ("согл" in x) s.agr = x["согл"]; if (x["согл_д"]) s.agrD = x["согл_д"];
    if (pay && "опл" in x) s.pay = x["опл"]; if (x["опл_д"]) s.payD = x["опл_д"];
    s.hist = x["ист"] || [];
  }
  ZQ.forEach((c) => {
    if (c.c.t !== "status" || c.c.id !== r.id) return;
    if (c.c.f === "согл") { s.agr = !!c.c.v; s.agrD = c.c.v ? c.c.when : ""; }
    else if (pay) { s.pay = !!c.c.v; s.payD = c.c.v ? c.c.when : ""; }
    s.wait = true;
  });
  return s;
}

/* ───────── шифрование (тот же ключ, что у архива) ───────── */
function zKeys() {
  if (ZS && ZS.ek) return { ek: ZS.ek, mk: ZS.mk };
  if (typeof SYNC !== "undefined" && SYNC && SYNC.ek) return { ek: SYNC.ek, mk: SYNC.mk };
  return null;
}
async function zOpenBox(p, k) {
  const iv = b64(p.iv), ct = b64(p.ct);
  const mk = await crypto.subtle.importKey("raw", b64(k.mk), { name: "HMAC", hash: "SHA-256" }, false, ["verify"]);
  const msg = new Uint8Array(iv.length + ct.length); msg.set(iv); msg.set(ct, iv.length);
  if (!(await crypto.subtle.verify("HMAC", mk, b64(p.mac), msg))) return null;
  const ak = await crypto.subtle.importKey("raw", b64(k.ek), "AES-CTR", false, ["decrypt"]);
  let raw = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-CTR", counter: iv, length: 128 }, ak, ct));
  if (p.z) raw = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream("deflate"))).arrayBuffer());
  return JSON.parse(new TextDecoder().decode(raw));
}
async function zSeal(obj, k) {
  const iv = crypto.getRandomValues(new Uint8Array(16));
  const ak = await crypto.subtle.importKey("raw", b64(k.ek), "AES-CTR", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CTR", counter: iv, length: 128 }, ak, new TextEncoder().encode(JSON.stringify(obj))));
  const mk = await crypto.subtle.importKey("raw", b64(k.mk), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const msg = new Uint8Array(iv.length + ct.length); msg.set(iv); msg.set(ct, iv.length);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", mk, msg));
  return JSON.stringify({ v: 1, iv: bytesB64(iv), ct: bytesB64(ct), mac: bytesB64(mac) });
}

/* ───────── обмен со скриптом ───────── */
async function zGet(a, extra) {
  const r = await fetchT(ZS.u + (ZS.u.includes("?") ? "&" : "?") + "k=" + encodeURIComponent(ZS.k) + "&a=" + a + (extra || ""), { cache: "no-store" }, a === "data" ? 90000 : 25000);
  const t = await r.text();
  if (t.trim().startsWith("<")) throw new Error("скрипт заявок не отвечает");
  if (t.startsWith("ERR")) throw new Error("скрипт: " + t);
  return t;
}
async function zPost(body) {
  const r = await fetchT(ZS.u, { method: "POST", body: JSON.stringify(Object.assign({ k: ZS.k }, body)), headers: { "Content-Type": "text/plain;charset=utf-8" } });
  const t = (await r.text()).trim();
  if (t !== "OK") throw new Error("скрипт: " + t.slice(0, 80));
}
async function zSync(quiet) {
  if (!ZS || zBusy) return;
  const k = zKeys();
  if (!k) return;
  if (!navigator.onLine) { if (!quiet) toast("Нет интернета — заявки на " + (ZD ? ZD.made : "—")); return; }
  zBusy = true; zLast = Date.now();
  let changed = false;
  try {
    for (const c of ZQ.filter((c) => !c.sent)) { await zPost({ t: "cmd", id: c.id, c: await zSeal(c.c, k) }); c.sent = true; zSave(); changed = true; }
    const meta = JSON.parse(await zGet("meta") || "{}");
    ZS.pc = meta.pc || ZS.pc; ZS.q = meta.q || 0;
    if (meta.data && meta.data !== ZS.dataVer) {
      zMsg = "загружаю журнал…"; if (!quiet) render();
      const t = await zGet("data");
      const raw = await zOpenBox(JSON.parse(t.slice(3)), k);
      if (!raw) throw new Error("не расшифровалось — PIN на ПК сменился?");
      await idbSet("zdata", raw); ZD = zPrepare(raw); ZS.dataVer = meta.data; changed = true;
    }
    if (meta.st && meta.st !== ZS.stVer) {
      const t = await zGet("st");
      const st = await zOpenBox(JSON.parse(t.slice(3)), k);
      if (st) { await idbSet("zst", st); ZST = st; ZS.stVer = meta.st; changed = true; }
    }
    if (ZST && ZST.done) {
      const done = new Set(ZST.done), before = ZQ.length;
      const gone = ZQ.filter((c) => done.has(c.id)).map((c) => c.id);
      if (gone.length) {
        const res = JSON.parse(await zGet("res", "&ids=" + gone.join(",")) || "{}");
        gone.forEach((id) => { if (res[id] && !res[id].ok) toast("ПК не выполнил: " + res[id].msg); });
      }
      ZQ = ZQ.filter((c) => !done.has(c.id));
      if (ZQ.length !== before) changed = true;
    }
    zSave();
    zMsg = "";
  } catch (e) {
    zMsg = "ошибка: " + e.message;
    if (!quiet) toast("Заявки: " + e.message);
  } finally {
    zBusy = false;
    const r = route();
    if ((changed || !quiet) && ["req", "rq", "prg"].includes(r.a)) render(true);
  }
}

/* ссылка из Telegram: …/#zsetup=<base64> */
function zTakeSetup() {
  const m = /^#zsetup=([A-Za-z0-9_\-]+)/.exec(location.hash);
  if (!m) return false;
  try {
    const c = JSON.parse(atob(b64u(m[1])));
    ZS = Object.assign(ZS || {}, { u: c.u, k: c.k, dataVer: null, stVer: null });
    zSave();
  } catch (e) { /* */ }
  history.replaceState(null, "", "#req");
  setTimeout(() => zSync(false), 50);
  return true;
}

/* ───────── отметка статуса ───────── */
function zMark(id, f, v) {
  const today = new Date(); const when = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
  ZQ = ZQ.filter((c) => !(c.c.t === "status" && c.c.id === id && c.c.f === f && !c.sent));
  ZQ.push({ id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), c: { t: "status", id, f, v: !!v, when }, at: Date.now(), sent: false });
  zSave();
  render(true);
  zSync(true);
}

/* ───────── формат ───────── */
function zRu(iso) { return iso ? iso.slice(8, 10) + "." + iso.slice(5, 7) + "." + iso.slice(0, 4) : ""; }
const nf2 = new Intl.NumberFormat("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const nf3 = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 3 });
function zMoney(v, cur) { return v == null || v === "" ? "" : nf0.format(v) + (cur && cur !== "KZT" ? " " + cur : ""); }
function zPrice(v) { return v == null ? "—" : Math.abs(v) < 1000 ? nf2.format(v) : nf0.format(v); }
function zQty(q) { return q == null || q === "" ? "" : typeof q === "number" ? nf3.format(q) : String(q); }
const ZMON = ["янв", "фев", "мар", "апр", "май", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"];
function zMonth(ym) { return ZMON[+ym.slice(5, 7) - 1] + " " + ym.slice(0, 4); }
function zAgo(iso) {
  if (!iso) return "ещё не выходил на связь";
  const m = Math.round((Date.now() - new Date(iso)) / 6e4);
  return m < 2 ? "только что" : m < 60 ? m + " мин назад" : m < 1440 ? Math.round(m / 60) + " ч назад" : Math.round(m / 1440) + " дн назад";
}

/* ───────── экраны ───────── */
function zSetupCard() {
  if (!ZS) return `<div class="card big" style="gap:8px"><div style="font-size:17px;font-weight:800">Заявки не подключены</div>
    <div class="note" style="padding:0">На ПК: «Рабочая среда» → «Заявки» → «📱 Телефон». Там один раз подключается скрипт, потом бот пришлёт в Telegram ссылку «Подключить заявки» — откройте её на этом телефоне.</div></div>`;
  if (!zKeys()) return `<div class="card big lock"><div style="font-weight:800">Введите PIN</div>
    <div class="note" style="padding:0">Тот же PIN, что для зарплаты и автообновления. Нужен один раз.</div>
    <input id="zpin" type="password" inputmode="numeric" autocomplete="off" maxlength="6" placeholder="PIN" aria-label="PIN-код">
    <button class="btn" data-z="pin">Подключить</button><div id="zpinerr" class="bad" style="font-weight:700;min-height:18px"></div></div>`;
  if (!ZD) return `<div class="card big" style="gap:8px"><div style="font-weight:800">${zBusy ? "Загружаю журнал…" : "Журнала пока нет"}</div>
    <div class="note" style="padding:0">${esc(zMsg || "ПК выкладывает журнал, когда открыта «Рабочая среда». Проверка — при открытии раздела.")}</div>
    <button class="btn sec" data-z="sync">Проверить</button></div>`;
  return "";
}

function zSyncLine() {
  const wait = ZQ.length;
  return `<div class="note" style="display:flex;gap:8px;align-items:center">
    <span style="flex:1">ПК: ${esc(zAgo(ZS && ZS.pc))}${ZD ? " · журнал от " + esc(ZD.made) : ""}${wait ? ` · <b class="warn">ждут ПК: ${wait}</b>` : ""}${zMsg ? " · " + esc(zMsg) : ""}</span>
    <button class="badge b-ok" data-z="sync" style="height:28px">${zBusy ? "…" : "Обновить"}</button></div>`;
}

function viewReq(b) {
  const prices = b === "prices";
  const top = header("Заявки", prices ? "Наименование или поставщик из 1С" : "№, получатель, товар, банк…");
  const set = zSetupCard();
  const seg = `<div class="seg"><button class="${prices ? "" : "on"}" data-go="#req">Журнал</button><button class="${prices ? "on" : ""}" data-go="#req/prices">История цен</button></div>`;
  if (set) return { top, main: seg + set };
  return { top, main: seg + zSyncLine() + (prices ? zPricesList() : zJournal()) };
}

function zJournal() {
  const ws = zwords(Q);
  const rows = ZD.recs.filter((r) => {
    if (zKind !== "Все" && r.t !== zKind) return false;
    if (ws.length && !zhas(r.k, ws)) return false;
    if (zState !== "Все") {
      const s = zStatus(r);
      if (zState === "agr" && s.agr) return false;
      if (zState === "pay" && (s.pay == null || s.pay || !s.agr)) return false;
    }
    return true;
  });
  const chips = (list, cur, attr) => `<div class="chips scroll">${list.map(([v, l]) => `<button class="chip ${cur === v ? "on" : ""}" data-z="${attr}" data-v="${v}">${l}</button>`).join("")}</div>`;
  const nWait = ZD.recs.filter((r) => !zStatus(r).agr).length;
  const sum = rows.reduce((s, r) => s + (r.cur === "KZT" ? r.sum || 0 : 0), 0);
  const today = new Date();
  let h = chips([["Все", "Все"], ["Оплата", "Оплата ДС"], ["ГСМ", "ГСМ"], ["Закуп", "Закуп ТМЦ"], ["Технопарк", "Технопарк"]], zKind, "kind")
    + chips([["Все", "Все статусы"], ["agr", `Ждут согласования${nWait ? " · " + nWait : ""}`], ["pay", "Ждут оплаты"]], zState, "state")
    + `<div class="note"><b>Найдено: ${N(rows.length)}</b>${sum ? " · на " + N(sum) + " ₸" : ""}</div>`;
  h += rows.slice(0, zLimit).map((r) => {
    const s = zStatus(r);
    const late = !s.agr && (today - new Date(r.d)) / 864e5 > 7;
    const badge = !s.agr ? `<span class="badge ${late ? "b-bad" : "b-warn"}">ждёт согл.</span>`
      : s.pay === false ? `<span class="badge b-info">ждёт оплаты</span>` : `<span class="badge b-ok">${s.pay ? "оплачена" : "согласована"}</span>`;
    const txt = r.who + (r.who && r.what ? " — " : "") + r.what;
    return `<button class="row" data-go="#rq/${encodeURIComponent(r.id)}">
      <span class="m"><span class="d">№ ${r.n} · ${zRu(r.d)} · ${ZT[r.t] || r.t}${s.wait ? " · ⏳" : ""}</span>
      <span class="n" style="font-weight:700;font-size:14px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden">${esc(txt)}</span></span>
      <span class="r">${r.sum ? `<span class="rv num">${zMoney(r.sum, r.cur)}</span>` : ""}${badge}</span></button>`;
  }).join("");
  if (rows.length > zLimit) h += `<button class="btn sec" data-z="more">Показать ещё (${N(rows.length - zLimit)})</button>`;
  if (!rows.length) h += `<div class="card empty">Ничего не найдено</div>`;
  return h;
}

function viewRq(id) {
  const r = ZD && ZD.byId[id];
  if (!r) return { top: backbar("Заявка", "не найдена"), main: zSetupCard() || `<div class="card empty">Заявки нет в журнале</div>` };
  const s = zStatus(r);
  const kv = [["Тип", ZT[r.t] || r.t], [r.t === "Оплата" ? "Получатель" : "Для чего", r.who], ["Сумма", r.sum ? zMoney(r.sum, r.cur) + " ₸" : ""],
    ["Банк", r.bank], ["Форма оплаты", r.form], ["Исполнитель", r.isp], ["Примечание", r.note], ["Файл", r.src]].filter((x) => x[1]);
  const stBtn = (f, on, d, title) => `<div class="row" style="cursor:default"><span class="m"><span class="n">${on ? "✓ " + title : "✕ Не " + title.toLowerCase()}</span>
      <span class="d">${on && d ? zRu(d) : on ? "" : "ещё нет отметки"}</span></span>
      <button class="badge ${on ? "b-mute" : "b-ok"}" style="height:34px;padding:0 14px" data-z="mark" data-id="${esc(r.id)}" data-f="${f}" data-v="${on ? 0 : 1}">${on ? "Снять" : "Отметить"}</button></div>`;
  let h = `<div class="card kv">${kv.map(([a, b]) => `<div><span>${esc(a)}</span><b style="white-space:normal">${esc(b)}</b></div>`).join("")}</div>`;
  h += `<div class="h2">Статус</div>` + stBtn("согл", s.agr, s.agrD, "Согласована") + (s.pay != null ? stBtn("опл", s.pay, s.payD, "Оплачена") : "");
  if (s.wait) h += `<div class="note">⏳ Отметка ждёт ПК — применится, когда «Рабочая среда» выйдет на связь.</div>`;
  else if (s.hist.length) h += `<div class="note">История: ${s.hist.slice(-4).map((x) => esc(x[0] + " — " + x[1])).join(" · ")}</div>`;
  else if (ZST && r.d < ZST.start) h += `<div class="note">Заявка до ${zRu(ZST.start)} — отмечена автоматически.</div>`;
  h += `<div class="h2">Строки заявки</div><div class="card kv">` + r.items.map((it) => {
    if (r.t === "Оплата") return `<div><span style="color:var(--text);white-space:pre-line">${esc(it[0])}</span><b class="num">${zMoney(it[1])}</b></div>`;
    if (r.t === "ГСМ") return `<div><span style="color:var(--text)">${esc(it[0])}</span><b>${esc(it[1])}</b></div>`;
    return `<div><span style="color:var(--text)">${esc(it[0])}${it[1] ? `<br><small style="color:var(--muted)">${esc(it[1])}</small>` : ""}${it[4] ? `<br><small style="color:var(--muted)">${esc(it[4])}</small>` : ""}</span><b>${esc([it[3], it[2]].filter(Boolean).join(" "))}</b></div>`;
  }).join("") + `</div>`;
  const rel = zRelated(r);
  if (rel.length) h += `<div class="h2">Похожие поступления по 1С</div>` + rel.map((x) => `<div class="row" style="cursor:default"><span class="m"><span class="d">${zRu(x.d)} · ${esc(x.sup)}</span><span class="n" style="font-size:13.5px">${esc(x.name)}</span></span>
      <span class="r"><span class="rv num" style="font-size:14px">${zPrice(x.p)}</span><span class="d" style="font-size:11.5px;color:var(--muted)">${zQty(x.q)} ${esc(x.unit)}</span></span></div>`).join("");
  return { top: backbar("Заявка · " + (ZT[r.t] || r.t), "№ " + r.n + " от " + zRu(r.d)), main: h };
}

function zRelated(r) {
  const names = r.items.map((it) => it[0]).slice(0, 6);
  const d1 = new Date(r.d); d1.setDate(d1.getDate() + 120);
  const lim = d1.toISOString().slice(0, 10), out = new Map();
  names.forEach((nm) => {
    const ws = zwords(nm).filter((w) => w.length > 3 && !/^\d+$/.test(w)).slice(0, 2);
    if (!ws.length) return;
    ZD.posts.forEach((x) => { if (x.d >= r.d && x.d <= lim && zhas(x.k, ws)) out.set(x.doc + x.name, x); });
  });
  return [...out.values()].sort((a, b) => (a.d < b.d ? -1 : 1)).slice(0, 8);
}

/* ───────── история цен ───────── */
function zPricesList() {
  const ws = zwords(Q);
  if (!ws.length) return `<div class="card empty">Введите, что ищем: «дизтопливо», «цемент», «электроэнергия», «мешки 50»…</div>`;
  const byName = new Set(), bySup = new Set();
  ZD.posts.forEach((x) => { if (zhas(x.k, ws)) byName.add(x.g); else if (zhas(x.ks, ws)) bySup.add(x.g); });
  const gs = [...byName, ...[...bySup].filter((g) => !byName.has(g))].map((g) => {
    const rows = ZD.groups[g], names = {};
    rows.forEach((x) => { names[x.name] = (names[x.name] || 0) + 1; });
    const main = Object.keys(names).sort((a, b) => names[b] - names[a])[0], other = Object.keys(names).length - 1;
    // если за месяц платят нескольким компаниям (электроэнергия) — показываем тариф последнего месяца
    const m0 = rows[0].d.slice(0, 7), multi = new Set(rows.filter((x) => x.d.slice(0, 7) === m0).map((x) => x.sup)).size > 1;
    const price = multi ? zMonths(rows.filter((x) => x.d.slice(0, 7) === m0))[0].p : rows[0].p;
    return { g, title: main, other, n: rows.length, last: rows[0], price, multi, name: byName.has(g) };
  }).sort((a, b) => (b.name - a.name) || (b.n - a.n));
  return `<div class="note"><b>Наименований: ${gs.length}</b></div>` + gs.slice(0, 80).map((x) => `<button class="row" data-go="#prg/${ZD.gkeys.indexOf(x.g)}">
    <span class="m"><span class="n" style="font-size:14px">${esc(x.title)}</span><span class="d">${x.other ? "+ " + x.other + " " + plural(x.other, "название", "названия", "названий") + " · " : ""}${x.n} ${plural(x.n, "поступление", "поступления", "поступлений")} · последнее ${zRu(x.last.d)}</span></span>
    <span class="r"><span class="rv num" style="font-size:14px">${zPrice(x.price)}</span>${x.multi ? `<span class="d" style="font-size:11px;color:var(--muted)">тариф ${zMonth(x.last.d.slice(0, 7))}</span>` : ""}</span></button>`).join("");
}

function zMedian(v) { v = [...v].sort((a, b) => a - b); const n = v.length; return n ? (n % 2 ? v[n >> 1] : (v[n / 2 - 1] + v[n / 2]) / 2) : null; }
function zTypical(rows, get) { if (rows.length < 3) return rows; const m = zMedian(rows.map(get)); return rows.filter((x) => get(x) >= m / 5 && get(x) <= m * 5); }
function zMonths(rows) {
  const by = {};
  rows.forEach((r) => { (by[r.d.slice(0, 7)] = by[r.d.slice(0, 7)] || []).push(r); });
  return Object.keys(by).sort().reverse().map((m) => {
    const rs = by[m], s = rs.reduce((a, r) => a + (r.s || 0), 0);
    const qGoods = rs.filter((r) => r.tbl !== "У").reduce((a, r) => a + (r.q || 0), 0), qLine = Math.max(...rs.map((r) => r.q || 0));
    const q = Math.max(qGoods, qLine);
    return { m, q, s, p: q ? s / q : null, rows: rs, unit: (rs.find((r) => r.tbl !== "У" && r.unit) || rs[0]).unit };
  });
}

function viewPrg(gi) {
  const g = ZD && ZD.gkeys[+gi];
  if (!g) return { top: backbar("История цен", ""), main: zSetupCard() || `<div class="card empty">Нет данных</div>` };
  const all = ZD.groups[g];
  const names = [...new Set(all.map((x) => x.name))];
  const sups = [...new Set(all.map((x) => x.sup))].sort();
  if (zMode == null || zMode.g !== g) {
    const months = {}; all.forEach((r) => { (months[r.d.slice(0, 7)] = months[r.d.slice(0, 7)] || new Set()).add(r.sup); });
    const multi = Object.values(months).filter((v) => v.size > 1).length;
    zMode = { g, m: multi >= Math.max(2, Object.keys(months).length / 3) ? "month" : "one" }; zSup = "Все"; zOpen.clear();
  }
  const rows = all.filter((x) => zSup === "Все" || x.sup === zSup);
  const month = zMode.m === "month";
  let pts, list;
  if (month) {
    const ms = zMonths(rows);
    pts = zTypical(ms.filter((x) => x.p), (x) => x.p).map((x) => ({ d: x.m + "-15", v: x.p, t: zMonth(x.m) + ": " + zPrice(x.p) + " за " + (x.unit || "ед.") }));
    list = ms.map((x, i) => {
      const open = zOpen.has(x.m);
      const parts = {}; x.rows.forEach((r) => { const k = r.sup + "|" + r.name; parts[k] = (parts[k] || 0) + (r.s || 0); });
      const det = open ? `<div class="kv" style="margin-top:8px;border-top:1px solid var(--line)">${Object.entries(parts).sort((a, b) => b[1] - a[1]).map(([k, v]) => {
        const [sup, nm] = k.split("|");
        return `<div><span style="font-size:12.5px">${esc(sup)}<br><small>${esc(nm)}</small></span><b class="num">${x.q ? zPrice(v / x.q) : "—"}</b></div>`;
      }).join("")}<div><span><b>Итого: ${N(x.s)} ₸ ÷ ${zQty(x.q)}</b></span><b class="num">${zPrice(x.p)}</b></div></div>` : "";
      return `<button class="row" style="flex-direction:column;align-items:stretch" data-z="month" data-v="${x.m}">
        <span style="display:flex;gap:10px;align-items:center"><span class="m"><span class="n">${zMonth(x.m)}</span><span class="d">${N(x.s)} ₸ · объём ${zQty(x.q)} ${esc(x.unit)} · ${x.rows.length} ${plural(x.rows.length, "счёт", "счёта", "счетов")}</span></span>
        <span class="r"><span class="rv num">${zPrice(x.p)}</span><span class="d" style="font-size:11px;color:var(--muted)">${open ? "свернуть" : "из чего ▸"}</span></span></span>${det}</button>`;
    }).join("");
  } else {
    pts = zTypical(rows.filter((x) => x.p), (x) => x.p).map((x) => ({ d: x.d, v: x.p, t: zRu(x.d) + ": " + zPrice(x.p) + " · " + x.sup.slice(0, 28) }));
    list = rows.map((x) => `<div class="row" style="cursor:default"><span class="m"><span class="d">${zRu(x.d)} · ${esc(x.doc)}</span><span class="n" style="font-size:13.5px">${esc(x.sup)}</span>${x.mark ? `<span class="d">${esc(x.mark)}</span>` : ""}</span>
      <span class="r"><span class="rv num">${zPrice(x.p)}</span><span class="d" style="font-size:11.5px;color:var(--muted)">${zQty(x.q)} ${esc(x.unit)} · ${N(x.s)} ₸</span></span></div>`).join("");
  }
  pts.sort((a, b) => (a.d < b.d ? -1 : 1));
  let sum = "";
  if (pts.length) {
    const last = pts[pts.length - 1], lo = pts.reduce((a, b) => (b.v < a.v ? b : a)), hi = pts.reduce((a, b) => (b.v > a.v ? b : a));
    const yr = {}; pts.forEach((p) => { (yr[p.d.slice(0, 4)] = yr[p.d.slice(0, 4)] || []).push(p.v); });
    const lbl = (p) => month ? zMonth(p.d.slice(0, 7)) : zRu(p.d);
    sum = `<div class="card kv"><div><span>Последняя</span><b class="num">${zPrice(last.v)} · ${lbl(last)}</b></div>
      <div><span>Мин. / макс.</span><b class="num">${zPrice(lo.v)} · ${zPrice(hi.v)}</b></div>
      <div><span>Обычная по годам</span><b class="num" style="white-space:normal">${Object.keys(yr).sort().map((y) => y + ": " + zPrice(zMedian(yr[y]))).join(" · ")}</b></div></div>`;
  }
  const top = backbar(names.length > 1 ? "История цен · " + names.length + " " + plural(names.length, "название", "названия", "названий") : "История цен", names.sort((a, b) => all.filter((x) => x.name === b).length - all.filter((x) => x.name === a).length)[0]);
  const supSel = sups.length > 1 ? `<div class="pp" style="display:flex"><select data-z="sup" style="flex:1;height:42px;border-radius:12px;border:1px solid var(--line);background:var(--surface);color:var(--text);font:inherit;font-weight:700;padding:0 8px">
      <option value="Все">Все поставщики (${sups.length})</option>${sups.map((s) => `<option ${s === zSup ? "selected" : ""} value="${esc(s)}">${esc(s)}</option>`).join("")}</select></div>` : "";
  const main = `<div class="seg"><button class="${month ? "" : "on"}" data-z="mode" data-v="one">Каждое поступление</button><button class="${month ? "on" : ""}" data-z="mode" data-v="month">По месяцам</button></div>`
    + supSel + sum + zChart(pts)
    + (month ? `<div class="note">Тариф = все платежи месяца ÷ объём. Передачу и сети выставляют на тот же объём — он считается один раз. Нажмите месяц — из чего складывается.</div>` : `<div class="note">Цены с НДС. Нажмите точку на графике — увидите цену.</div>`)
    + list;
  return { top, main };
}

function zChart(pts) {
  if (pts.length < 2) return "";
  const W = 340, H = 150, L = 4, R = 4, T = 10, B = 20;
  const t0 = +new Date(pts[0].d), t1 = +new Date(pts[pts.length - 1].d), span = Math.max(1, t1 - t0);
  let y0 = Math.min(...pts.map((p) => p.v)), y1 = Math.max(...pts.map((p) => p.v));
  if (y1 === y0) { y0 *= 0.9; y1 = y1 * 1.1 || 1; }
  const pad = (y1 - y0) * 0.1; y0 -= pad; y1 += pad;
  const X = (d) => L + (+new Date(d) - t0) / span * (W - L - R), Y = (v) => T + (1 - (v - y0) / (y1 - y0)) * (H - T - B);
  const line = pts.map((p) => X(p.d).toFixed(1) + "," + Y(p.v).toFixed(1)).join(" ");
  let years = "";
  for (let y = new Date(pts[0].d).getFullYear(); y <= new Date(pts[pts.length - 1].d).getFullYear(); y++) {
    const x = Math.max(L, X(y + "-01-01"));
    years += `<line x1="${x}" x2="${x}" y1="${T}" y2="${H - B}" stroke="var(--line)" stroke-dasharray="2 3"/><text x="${x + 2}" y="${H - 6}" font-size="10" fill="var(--muted)">${y}</text>`;
  }
  const dots = pts.map((p, i) => `<circle cx="${X(p.d).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="3" fill="var(--accent)"/><circle data-z="pt" data-v="${i}" cx="${X(p.d).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="12" fill="transparent"/>`).join("");
  zChart.pts = pts;
  return `<div class="card" style="padding:12px 10px 6px;position:relative"><div class="note" style="margin-bottom:4px">мин ${zPrice(y0 + pad)} · макс ${zPrice(y1 - pad)}</div>
    <svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="График цены">${years}<polyline points="${line}" fill="none" stroke="var(--accent)" stroke-width="2"/>${dots}</svg>
    <div id="ztip" class="note" style="min-height:20px;font-weight:800;color:var(--text);text-align:center">Нажмите на точку</div></div>`;
}

/* ───────── нажатия ───────── */
document.addEventListener("click", async (e) => {
  const b = e.target.closest("[data-z]");
  if (!b || b.tagName === "SELECT") return;
  e.stopPropagation();
  const a = b.dataset.z, v = b.dataset.v;
  if (a === "kind") { zKind = v; zLimit = 60; render(true); }
  else if (a === "state") { zState = v; zLimit = 60; render(true); }
  else if (a === "more") { zLimit += 100; render(true); }
  else if (a === "sync") { await zSync(false); }
  else if (a === "mark") { zMark(b.dataset.id, b.dataset.f, b.dataset.v === "1"); toast("Отмечено — уйдёт на ПК"); }
  else if (a === "mode") { zMode.m = v; render(true); }
  else if (a === "month") { if (zOpen.has(v)) zOpen.delete(v); else zOpen.add(v); render(true); }
  else if (a === "pt") {
    const p = zChart.pts && zChart.pts[+v], tip = document.getElementById("ztip");
    if (p && tip) tip.textContent = p.t;
    document.querySelectorAll('circle[data-z="pt"]').forEach((c) => c.setAttribute("stroke", "none"));
    b.setAttribute("stroke", "var(--accent)"); b.setAttribute("stroke-width", "2");
  }
  else if (a === "pin") {
    const pin = (document.getElementById("zpin").value || "").trim(), err = document.getElementById("zpinerr");
    if (!/^\d{4,6}$/.test(pin)) { err.textContent = "Нужно 4–6 цифр"; return; }
    err.textContent = "Проверяю…";
    try {
      const meta = JSON.parse(await zGet("meta") || "{}");
      if (!meta.salt) { err.textContent = "ПК ещё не выложил журнал — откройте «Рабочую среду» и подождите минуту"; return; }
      const k = await syncDerive(pin, meta);
      const t = await zGet("st");
      const ok = t.startsWith("OK:") && t.length > 3 && (await zOpenBox(JSON.parse(t.slice(3)), k).catch(() => null));
      if (!ok) { err.textContent = "Неверный PIN"; return; }
      Object.assign(ZS, k); zSave();
      await zSync(false); render();
    } catch (x) { err.textContent = "Не получилось: " + x.message; }
  }
}, true);
document.addEventListener("change", (e) => {
  if (e.target.dataset && e.target.dataset.z === "sup") { zSup = e.target.value; render(true); }
});
document.addEventListener("visibilitychange", () => { if (!document.hidden && Date.now() - zLast > 30000) zSync(true); });
window.addEventListener("online", () => zSync(true));
setInterval(() => { if (!document.hidden && ZQ.length) zSync(true); }, 45000);
