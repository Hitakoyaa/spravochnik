/* Справочник экономиста — Заявки: журнал заявок с 2022 г., статусы, история цен по 1С.
   Данные выкладывает «Рабочая среда» на ПК (отдельный Apps Script), зашифрованы тем же PIN, что архив.
   Отметки «согласована / оплачена» уходят на ПК командами; пока ПК не применил — «ждёт ПК». */
"use strict";

const LS_ZS = "spr_zsync_v1", LS_ZQ = "spr_zq_v1";
function zls(k, def) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; } }
function zlsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* */ } }
let ZS = zls(LS_ZS, null);          // {u, k, ek?, mk?, dataVer, stVer, pc}
let ZQ = zls(LS_ZQ, []);
const LS_ZDEL = "spr_zdel_v1";
let ZDEL = zls(LS_ZDEL, {});          // удалены на ПК, а журнал на телефоне ещё старый: {id: когда}
const LS_ZMY = "spr_zmy_v1", LS_ZF = "spr_zform_v1";
let ZMY = zls(LS_ZMY, []);            // заявки с телефона: [{id, kind, title, out, at, state, num, msg, file}]
let ZF = zls(LS_ZF, null);            // черновик формы новой заявки            // команды, ещё не применённые на ПК: [{id, c, at, sent}]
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
const ZT = { "Оплата": "Оплата ДС", "ГСМ": "ГСМ", "Закуп": "Закуп ТМЦ", "Ремонт": "Ремонт техники", "Технопарк": "Технопарк", "Акт": "Акт" };
const TECH_F = ["marka", "gos", "hoz", "god", "voditel", "zatraty"];   // заявка на ТМЦ для текущих ремонтов
function zPrepare(raw) {
  if (!raw) return null;
  const S = raw.str;
  const recs = raw.recs.map((a) => {
    const r = { id: a[0], n: a[1], d: a[2], t: a[3], who: a[4], what: a[5], sum: a[6], cur: a[7], bank: a[8], isp: a[9], items: a[10], form: a[11], note: a[12], src: a[13], tech: a[14] || null };
    r.k = zkey([r.n, zRu(r.d), r.who, r.what, r.bank, r.isp, r.note].join(" "));
    return r;
  });
  const posts = raw.posts.map((a) => ({ d: a[0], sup: S[a[1]], name: S[a[2]], tbl: a[3], unit: S[a[4]], q: a[5], p: a[6], s: a[7], g: S[a[8]], doc: a[9], mark: a[10] }));
  posts.forEach((x) => { x.k = zkey(x.name); x.ks = zkey(x.sup); });
  const byId = {}; recs.forEach((r) => { byId[r.id] = r; });
  Object.keys(ZDEL).forEach((id) => { if (!byId[id] || Date.now() - ZDEL[id] > 864e5) delete ZDEL[id]; });
  zlsSet(LS_ZDEL, ZDEL);
  const groups = {}; posts.forEach((x) => { (groups[x.g] = groups[x.g] || []).push(x); });
  // справочники формы: с ПК; если ПК их ещё не прислал (старая версия программы) — из прошлых заявок
  const L = raw.lists || {}, uq = (a) => [...new Set(a.filter(Boolean))];
  const lists = {
    banks: (L.banks && L.banks.length) ? L.banks : uq(recs.filter((r) => r.t === "Оплата").map((r) => r.bank.replace(/^комиссия\s*/i, ""))).sort(),
    units: (L.units && L.units.length) ? L.units : ["Шт.", "Кг.", "т", "м", "М2", "л", "компл.", "пара", "упак.", "рулон"],
    isp: L.isp || [],
    signers: L.signers || {},
    tech: L.tech || [],
    akty: L.akty || null
  };
  return { made: raw.made, recs, posts, byId, groups, gkeys: Object.keys(groups), lists };
}
async function zInit() {
  try {
    ZD = zPrepare(await idbGet("zdata"));
    ZST = await idbGet("zst");
    const r = route();
    if (["req", "rq", "prg", "akt", "aktf", "aktp", "akth", "akthc", "rprv"].includes(r.a)) render();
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
        for (const id of gone) {
          const x = res[id], my = ZMY.find((m) => m.id === id), cq = ZQ.find((c) => c.id === id);
          // ответ ещё не дошёл (старая версия ПК отправляла его позже) — подождать до 5 минут
          if (!x && my && cq && Date.now() - cq.at < 300000) { done.delete(id); continue; }
          if (x && !x.ok) toast("ПК не выполнил: " + x.msg);
          if (x && x.ok && cq && cq.c.t === "delete") { toast(x.msg); ZDEL[cq.c.id] = Date.now(); zlsSet(LS_ZDEL, ZDEL); }
          if (my) {
            my.state = x ? (x.ok ? "done" : "err") : "err"; my.msg = x ? x.msg : "ПК не прислал ответ — проверьте журнал заявок на ПК"; if (x && x.num) my.num = x.num;
            if (x && x.file) { await idbSet("zf:" + id, x.file); my.file = true; }
            if (x && x.prev) my.prev = x.prev;
            if (x && x.ok) toast(x.msg);
          }
        }
        zlsSet(LS_ZMY, ZMY);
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
    const fresh = ZQ.some((c) => ["create", "update", "reprint", "delete", "act", "actfile"].includes(c.c.t) && Date.now() - c.at < 180000);
    if (fresh && !document.hidden) { clearTimeout(zSync.t); zSync.t = setTimeout(() => zSync(true), 3000); }
    const r = route();
    if ((changed || !quiet) && ["req", "rq", "prg", "akt", "akthc", "aktp", "rprv"].includes(r.a)) render(true);
    else if (changed && ["aktf", "rnew"].includes(r.a)) { const b = document.getElementById("prvbanner"), k = r.a === "rnew" ? "z" : "a:" + r.b; if (b) b.outerHTML = prvBanner(k); }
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

function zSyncLine(acts) {
  // «ждут ПК» — только свои команды раздела: в Актах — акты, в Заявках — всё остальное
  const isAct = (c) => c.c.t === "act" || c.c.t === "actfile";
  const wait = ZQ.filter((c) => (acts ? isAct(c) : !isAct(c))).length;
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
  const add = prices ? "" : `<button class="btn" data-go="#rnew">＋ Новая заявка</button>` + zMyBlock();
  return { top, main: seg + zSyncLine() + (prices ? "" : prvBanner("z", true)) + add + (prices ? zPricesList() : zJournal()) };
}

function zJournal() {
  const ws = zwords(Q);
  const del = new Set(ZQ.filter((c) => c.c.t === "delete").map((c) => c.c.id).concat(Object.keys(ZDEL)));
  const rows = ZD.recs.filter((r) => {
    if (del.has(r.id)) return false;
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
  const tc = r.tech, techRows = tc ? [["Техника", [tc.marka, tc.gos && "гос. № " + tc.gos, tc.hoz && "хоз. № " + tc.hoz, tc.god && tc.god + " г."].filter(Boolean).join(", ")],
    ["Водитель", tc.voditel], ["Затраты по запчастям", (tc.zatraty ? zTg(tc.zatraty) : "0") + " ₸" + (tc.zatraty_po ? " (по " + tc.zatraty_po + ")" : "")]] : [];
  const kv = [["Тип", tc ? "Ремонт техники" : (ZT[r.t] || r.t)], [r.t === "Оплата" ? "Получатель" : "Для чего", r.who], ...techRows, ["Сумма", r.sum ? zMoney(r.sum, r.cur) + " ₸" : ""],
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
  const cy = new Date().getFullYear(), canEdit = +r.d.slice(0, 4) >= cy - 1 && !/\.doc$/i.test(r.src || "");
  const my = ZMY.filter((m) => m.c && m.c.t === "reprint" && m.c.id === r.id && Date.now() - m.at < 3 * 864e5).slice(-1)[0];
  let again = `<div style="display:flex;gap:8px"><button class="btn sec" style="flex:1;height:46px" data-zr="print" data-v="${esc(r.id)}">🖨 Ещё раз на ПК</button>
    <button class="btn sec" style="flex:1;height:46px" data-zr="word" data-v="${esc(r.id)}">📄 Word на телефон</button></div>`;
  if (my) again += `<div class="card" style="padding:12px 14px;display:flex;flex-direction:column;gap:8px">${my.state === "wait" ? `<span class="badge b-warn">⏳ ждёт ПК — ${my.out === "print" ? "печать" : "файл Word"}</span>`
      : my.state === "err" ? `<span class="badge b-bad">ошибка</span><span class="note" style="padding:0">${esc(my.msg || "")}</span>` : `<span class="badge b-ok">✓ ${esc(my.msg || "готово")}</span>`}
      ${my.file ? `<button class="btn sec" style="height:42px" data-z="share" data-v="${my.id}">📤 Отправить Word (WhatsApp, почта)</button>` : ""}</div>`;
  const pendEd = ZQ.some((c) => c.c.t === "update" && c.c.id === r.id);
  h = again + (pendEd ? `<div class="note">⏳ Изменение заявки ждёт ПК.</div>` : canEdit ? `<button class="btn sec" data-go="#rnew/${encodeURIComponent("e:" + r.id)}">✎ Изменить (номер прежний)</button>` : "")
    + `<button class="btn sec" data-go="#rnew/${encodeURIComponent(r.id)}">↻ Повторить — новая заявка</button>` + h;
  if (+r.d.slice(0, 4) === new Date().getFullYear()) {
    const pend = ZQ.some((c) => c.c.t === "delete" && c.c.id === r.id);
    h += pend ? `<div class="note">⏳ Удаление ждёт ПК.</div>`
      : `<button class="btn sec" style="background:var(--surface2);color:var(--bad)" data-z="rdel" data-v="${esc(r.id)}">🗑 Удалить заявку</button>`;
  }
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
  const months = zMonthRange(all);
  const per = perPicker("pr", months);
  const selM = new Set(per.sel);
  const rows = all.filter((x) => (zSup === "Все" || x.sup === zSup) && selM.has(x.d.slice(0, 7)));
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
    + supSel + zPerBlock(per, rows, months) + sum + zChart(pts)
    + (month ? `<div class="note">Тариф = все платежи месяца ÷ объём. Передачу и сети выставляют на тот же объём — он считается один раз. Нажмите месяц — из чего складывается.</div>` : `<div class="note">Цены с НДС. Нажмите точку на графике — увидите цену.</div>`)
    + list;
  return { top, main };
}

function zChart(pts) {
  if (pts.length < 2) return "";
  const W = 340, H = 150, L = 4, R = 4, T = 10, B = 20;
  const t0 = +new Date(pts[0].d), t1 = +new Date(pts[pts.length - 1].d), span = Math.max(1, t1 - t0);
  const lo = Math.min(...pts.map((p) => p.v)), hi = Math.max(...pts.map((p) => p.v));
  let y0 = lo, y1 = hi;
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
  return `<div class="card" style="padding:12px 10px 6px;position:relative"><div class="note" style="margin-bottom:4px">мин ${zPrice(lo)} · макс ${zPrice(hi)}</div>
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

/* ───────── история цен: период и итоги ───────── */
PER.pr = { k: "c" };                  // по умолчанию — всё время
function zMonthRange(rows) {
  if (!rows.length) return [];
  const a = rows[rows.length - 1].d.slice(0, 7), now = new Date();
  const b = [rows[0].d.slice(0, 7), now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0")].sort()[1];
  const out = [];
  let [y, m] = a.split("-").map(Number);
  while (true) { const k = y + "-" + String(m).padStart(2, "0"); out.push(k); if (k >= b) break; m++; if (m > 12) { m = 1; y++; } }
  return out;
}
function zPerBlock(per, rows, months) {
  const all = PER.pr.k === "c" && !PER.pr.a && !PER.pr.b;
  const ms = zMonths(rows);
  const s = rows.reduce((a, r) => a + (r.s || 0), 0), q = ms.reduce((a, x) => a + (x.q || 0), 0);
  const unit = ms.length ? ms[0].unit : "";
  const bySup = {}; rows.forEach((r) => { bySup[r.sup] = (bySup[r.sup] || 0) + (r.s || 0); });
  const sups = Object.entries(bySup).sort((a, b) => b[1] - a[1]);
  return `<button class="chip ${all ? "on" : ""}" data-z="perall" style="align-self:flex-start">Всё время</button>` + per.html
    + `<div class="card kv"><div><span>Период</span><b>${all ? "всё время" : esc(perText(per.sel))}</b></div>
      <div><span>Заплачено, с НДС</span><b class="num">${N(s)} ₸</b></div>
      <div><span>Количество</span><b class="num">${zQty(q)} ${esc(unit)}</b></div>
      <div><span>Средняя цена</span><b class="num">${q ? zPrice(s / q) : "—"}</b></div>
      <div><span>Поступлений</span><b class="num">${rows.length}</b></div>
      ${sups.length > 1 ? sups.slice(0, 5).map(([k, v]) => `<div><span style="font-size:12.5px">${esc(k)}</span><b class="num">${N(v)} ₸</b></div>`).join("") : ""}</div>`;
}

/* ───────── новая заявка с телефона ───────── */
function zEmptyItem(kind) { return kind === "Оплата" ? { name: "", sum: "" } : kind === "ГСМ" ? { name: "", qty: "" } : { name: "", char: "", unit: "", qty: "", note: kind === "Ремонт" ? "Замена" : "" }; }
function zNewForm(kind) {
  const f = { kind, recipient: "", note: "", bank: "", accounts: 1, form: "Безналичный", purpose: "", isp: "", items: [zEmptyItem(kind)], out: "print", from: "" };
  TECH_F.forEach((k) => { f[k] = ""; });
  return f;
}
function zTg(v) { return Number(v).toLocaleString("ru-RU", { maximumFractionDigits: 2 }); }
function zTechLabel(t) { return t.marka + (t.gos ? " · гос. № " + t.gos : ""); }
function zTechFill(f, t, own) {   // техника → поля формы; затраты — из самой свежей заявки по этой машине
  ["marka", "gos", "hoz", "god", "voditel"].forEach((k) => { f[k] = t[k] || ""; });
  const last = (ZD.lists.tech || []).find((x) => x.marka === t.marka && (x.gos || "") === (t.gos || "")) || t;
  f.zatraty = last.zatraty ? zTg(last.zatraty) : "0";
  f.techFrom = last.zatraty_po ? "по " + last.zatraty_po : "";
  if (!own && last.isp && !f.isp) f.isp = last.isp;
}
function zQuotes(t) { return String(t || "").replace(/[“"]\s*([^”"“]+?)\s*[”"]/g, "«$1»").replace(/[ \t]+/g, " ").trim(); }
function zFormFrom(r) {
  const f = zNewForm(r.t);
  f.from = "по № " + r.n + " от " + zRu(r.d);
  if (r.tech) {
    const t = zNewForm("Ремонт"); t.from = f.from; Object.assign(f, t);
    zTechFill(f, r.tech, true); f.isp = r.isp || "";
  }
  if (r.t === "Оплата") {
    let its = r.items.map((it) => ({ name: zQuotes(it[0]), sum: it[1] == null ? "" : String(it[1]) }));
    if (its.length > 1 && !its[0].sum) its = its.slice(1);
    f.recipient = zQuotes(r.who);
    // «ТОО «Универсал» - предоплата 50%» → получатель и пометка отдельно, как на ПК
    const mm = /^(.*?[»"”](?:\s*\((?:ИИН|БИН)[^)]*\))?)\s*[-–—]\s*(.+)$/.exec(f.recipient);
    if (mm) { f.recipient = mm[1].trim(); f.note = mm[2].trim(); }
    its.forEach((it) => { if (f.recipient && it.name.startsWith(f.recipient)) it.name = it.name.slice(f.recipient.length).replace(/^[\s\-–—:,;]+/, ""); });
    f.items = its.length ? its : [zEmptyItem("Оплата")];
    const bk = ZD.lists.banks.find((b) => zkey(b).replace(/ /g, "") === zkey(r.bank).replace(/ /g, ""));
    f.bank = bk || r.bank || ""; f.form = /нал/i.test(r.form) && !/безнал/i.test(r.form) ? "Наличный" : "Безналичный";
  } else if (r.t === "ГСМ") {
    f.items = r.items.map((it) => ({ name: zQuotes(it[0]), qty: String(it[1] || "") }));
  } else {
    if (!r.tech) f.purpose = zQuotes(r.who).replace(/[ ,.]+$/, ""); f.isp = r.isp || "";
    const unit = (u) => ZD.lists.units.find((x) => zkey(x) === zkey(u)) || u || "";
    f.items = r.items.map((it) => ({ name: zQuotes(it[0]), char: zQuotes(it[1]), unit: unit(it[2]), qty: String(it[3] || ""), note: it[4] || "" }));
  }
  if (!f.items.length) f.items = [zEmptyItem(f.kind)];
  return f;
}
function zSaveForm() { zlsSet(LS_ZF, ZF); }
function zNum(x) { const v = String(x || "").replace(/\s/g, "").replace(",", "."); return v === "" ? null : Number(v); }

function viewRnew(b) {
  const top = backbar("Заявки", ZF && ZF.edit ? "Изменение заявки" : "Новая заявка");
  const set = zSetupCard();
  if (set) return { top, main: set };
  if (b) {
    const ed = b.startsWith("e:"), r = ZD.byId[ed ? b.slice(2) : b];
    if (r) {
      ZF = zFormFrom(r);
      if (ed) {                         // изменение: номер и дата прежние, ПК перепишет эту же заявку
        ZF.edit = { id: r.id, n: r.n, d: r.d }; ZF.from = "";
        if (ZF.kind === "Оплата") ZF.accounts = "";      // пусто — как было в заявке
        if (r.tech) { ZF.zatraty = r.tech.zatraty ? zTg(r.tech.zatraty) : "0"; ZF.techFrom = ""; }
      }
      zSaveForm(); prvDrop("z"); navReplace("#rnew");
    }
  }
  if (!ZF) { ZF = zNewForm("Оплата"); zSaveForm(); }
  const f = ZF, k = f.kind, L = ZD.lists;
  const inp = (fld, ph, v, extra) => `<input class="zin" data-zf="${fld}" value="${esc(v)}" placeholder="${esc(ph)}" ${extra || ""}>`;
  const uniq = (arr) => [...new Set(arr.filter(Boolean))];
  const lists = `<datalist id="zl-rec">${uniq(ZD.recs.filter((r) => r.t === "Оплата").map((r) => r.who)).slice(0, 500).map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
    <datalist id="zl-pur">${uniq(ZD.recs.filter((r) => r.t === "Закуп" || r.t === "Технопарк").map((r) => r.who)).slice(0, 300).map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
    <datalist id="zl-isp">${uniq(L.isp.concat(ZD.recs.map((r) => r.isp))).slice(0, 200).map((x) => `<option value="${esc(x)}">`).join("")}</datalist>
    <datalist id="zl-tech">${(L.tech || []).map((t) => `<option value="${esc(zTechLabel(t))}">`).join("")}</datalist>
    <datalist id="zl-unit">${L.units.map((x) => `<option value="${esc(x)}">`).join("")}</datalist>`;
  const ed = f.edit;
  let h = ed ? `<div class="card" style="padding:12px 14px;gap:8px;display:flex;flex-direction:column;background:var(--warn-soft, #FFF4D6);border:1px solid #D9A62E">
      <b style="color:#9A6700">✎ Изменение заявки № ${esc(ed.n)} от ${zRu(ed.d)} (${esc(ZT[k] || k)})</b>
      <span class="note" style="padding:0;color:#9A6700">Номер и дата останутся прежними. ПК перепишет эту заявку в Word и в реестре.</span>
      <button class="btn sec" style="height:40px;background:var(--surface2);color:var(--muted)" data-z="fcancel">✕ Отменить изменение</button></div>`
    : `<div class="seg zkinds">${["Оплата", "ГСМ", "Закуп", "Ремонт", "Технопарк"].map((x) => `<button class="${k === x ? "on" : ""}" data-z="fkind" data-v="${x}">${x}</button>`).join("")}</div>`;
  if (f.from) h += `<div class="note">Заполнено ${esc(f.from)} — проверьте суммы и количество.</div>`;
  h += `<div class="card zform">`;
  if (k === "Оплата") {
    h += `<label>Получатель${inp("recipient", "ТОО «…» — начните печатать", f.recipient, 'list="zl-rec"')}</label>
      <label>Пометка после получателя${inp("note", "необязательно: предоплата 50%", f.note)}</label>
      <label>Банк получателя<select class="zin" data-zf="bank"><option value="">—</option>${L.banks.map((x) => `<option ${x === f.bank ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
      <div style="display:flex;gap:8px"><label style="flex:1">Счетов${inp("accounts", ed ? "как было" : "1", f.accounts, 'inputmode="numeric"')}</label>
      <label style="flex:2">Форма оплаты<select class="zin" data-zf="form">${["Безналичный", "Наличный"].map((x) => `<option ${x === f.form ? "selected" : ""}>${x}</option>`).join("")}</select></label></div>`;
  } else if (k === "Ремонт") {
    h += `<label>Техника (марка)${inp("marka", "начните печатать: погрузчик, ПАЗ…", f.marka, 'list="zl-tech" data-ztech="1"')}</label>
      <div style="display:flex;gap:8px"><label style="flex:3">Гос. №${inp("gos", "", f.gos)}</label><label style="flex:2">Хоз. №${inp("hoz", "", f.hoz)}</label><label style="flex:2">Год${inp("god", "", f.god, 'inputmode="numeric"')}</label></div>
      <label>Ф.И.О. водителя${inp("voditel", "Фамилия И. О.", f.voditel)}</label>
      <label>Затраты по запчастям с 01.01 по дату заявки, тг${inp("zatraty", "0", f.zatraty, 'inputmode="decimal"')}</label>
      ${f.techFrom ? `<div class="note" style="padding:0 2px 6px">Затраты — из прошлой заявки (${esc(f.techFrom)}), проверьте.</div>` : ""}
      <label>Исполнитель${inp("isp", "Фамилия И.", f.isp, 'list="zl-isp"')}</label>`;
  } else if (k !== "ГСМ") {
    h += `<label>Для чего (после «${k === "Закуп" ? "приобрести" : "изготовить"} ТМЦ»)${inp("purpose", "для мельницы №4", f.purpose, 'list="zl-pur"')}</label>
      <label>Исполнитель${inp("isp", "Фамилия И.", f.isp, 'list="zl-isp"')}</label>`;
  }
  h += `</div><div class="h2">Строки</div>`;
  f.items.forEach((it, i) => {
    const n = f.items.length;
    h += `<div class="card zform"><div style="display:flex;align-items:center;gap:8px"><b style="flex:1">${i + 1}</b>
      ${n > 1 ? `<button class="badge b-mute" data-z="uprow" data-v="${i}" style="height:32px;min-width:40px;font-size:15px" ${i ? "" : "disabled"} aria-label="Выше">▲</button>
      <button class="badge b-mute" data-z="downrow" data-v="${i}" style="height:32px;min-width:40px;font-size:15px" ${i < n - 1 ? "" : "disabled"} aria-label="Ниже">▼</button>` : ""}
      <button class="badge b-bad" data-z="delrow" data-v="${i}" style="height:32px">убрать</button></div>
      <label>Наименование<textarea class="zin" rows="2" data-zfi="${i}:name" placeholder="${k === "Оплата" ? "за что платим" : "наименование"}">${esc(it.name)}</textarea></label>`;
    if (k === "Оплата") h += `<label>Сумма, тенге<input class="zin num" data-zfi="${i}:sum" value="${esc(it.sum)}" inputmode="decimal" placeholder="0"></label>`;
    else if (k === "ГСМ") h += `<label>Кол-во<input class="zin" data-zfi="${i}:qty" value="${esc(it.qty)}" placeholder="500 л"></label>`;
    else h += `<label>Характеристика и марка<input class="zin" data-zfi="${i}:char" value="${esc(it.char)}"></label>
      <div style="display:flex;gap:8px"><label style="flex:1">Ед.<input class="zin" data-zfi="${i}:unit" value="${esc(it.unit)}" list="zl-unit"></label>
      <label style="flex:1">Кол-во<input class="zin" data-zfi="${i}:qty" value="${esc(it.qty)}" inputmode="decimal"></label></div>
      <label>Примечание<input class="zin" data-zfi="${i}:note" value="${esc(it.note)}"></label>`;
    h += `</div>`;
  });
  h += `<button class="btn sec" data-z="addrow">＋ строка</button>`;
  if (k === "Оплата") h += `<div class="note" id="ztotal" style="font-size:15px;font-weight:800;color:var(--text);text-align:right">${zTotalTxt()}</div>`;
  h += zSignBlock(k);
  h += `<div class="h2">После ${ed ? "сохранения" : "создания"}</div><div class="seg"><button class="${f.out === "print" ? "on" : ""}" data-z="fout" data-v="print">🖨 Печать на ПК</button><button class="${f.out === "word" ? "on" : ""}" data-z="fout" data-v="word">📄 Word на телефон</button></div>
    <div class="note">${ed ? (f.out === "print" ? "ПК исправит заявку (Word, реестр) и сразу распечатает её." : "ПК исправит заявку и пришлёт файл Word — его можно отправить в WhatsApp или на почту.")
      : f.out === "print" ? "ПК создаст заявку (номер, Word, реестр) и сразу распечатает на своём принтере." : "ПК создаст заявку и пришлёт файл Word — его можно отправить в WhatsApp или на почту."}
    Выполняется через несколько секунд, если «Рабочая среда» на ПК открыта.</div>
    ${prvBanner("z")}<button class="btn sec" data-pv-send="z">👁 Предпросмотр</button>
    <button class="btn" data-z="submit">${ed ? "Сохранить изменения" : "Создать заявку"}</button>
    ${ed ? "" : `<button class="btn sec" data-z="fclear" style="background:var(--surface2);color:var(--muted)">Очистить форму</button>`}`;
  return { top, main: lists + h };
}
function zTotalTxt() { if (!ZF || ZF.kind !== "Оплата") return ""; const s = ZF.items.reduce((a, it) => a + (zNum(it.sum) || 0), 0); return s ? "Итого: " + N(s) + " ₸" : ""; }

function zMyBlock() {
  const my = ZMY.filter((m) => !["Акт", "АктП", "Пред", "Копия"].includes(m.kind)).filter((m) => m.state === "wait" || (m.state === "err" && m.c) || (m.file && Date.now() - m.at < 3 * 864e5)).slice(-5).reverse();
  if (!my.length) return "";
  return `<div class="h2">С телефона</div>` + my.map((m) => {
    const d = new Date(m.at), rid = m.rid || { "Оплата": "О", "ГСМ": "О", "Закуп": "З", "Ремонт": "З", "Технопарк": "Т" }[m.kind] + "-" + d.getFullYear() + String(d.getMonth() + 1).padStart(2, "0") + String(d.getDate()).padStart(2, "0") + "-" + m.num;
    const st = m.state === "wait" ? `<span class="badge b-warn">⏳ ждёт ПК</span>` : m.state === "err" ? `<span class="badge b-bad">ошибка</span>`
      : (m.num && ZD.byId[rid] ? `<button class="badge b-ok" style="height:30px" data-go="#rq/${encodeURIComponent(rid)}">№ ${m.num} ›</button>` : `<span class="badge b-ok">№ ${m.num || "—"}</span>`);
    let share = m.file ? `<button class="btn sec" style="height:42px;margin-top:8px" data-z="share" data-v="${m.id}">📤 Отправить Word (WhatsApp, почта)</button>` : "";
    if (m.state === "err") share += `<span style="display:flex;gap:8px;margin-top:8px">${m.c ? `<button class="btn sec" style="height:40px;flex:2" data-z="resend" data-v="${m.id}">↻ Отправить ещё раз</button>` : ""}
      <button class="btn sec" style="height:40px;flex:1;background:var(--surface2);color:var(--muted)" data-z="mydel" data-v="${m.id}">Убрать</button></span>`;
    return `<div class="row" style="flex-direction:column;align-items:stretch;cursor:default"><span style="display:flex;gap:10px;align-items:center">
      <span class="m"><span class="d">${esc(ZT[m.kind] || m.kind)} · ${new Date(m.at).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · ${m.out === "word" ? "Word" : "печать на ПК"}</span>
      <span class="n" style="font-size:14px">${esc(m.title)}</span>${m.msg && m.state !== "wait" ? `<span class="d">${esc(m.msg)}</span>` : ""}</span><span class="r">${st}</span></span>${share}</div>`;
  }).join("");
}

function zBuild() {
  const f = ZF, k = f.kind;
  const items = f.items.filter((it) => Object.values(it).some((v) => String(v).trim()));
  if (!items.length || items.some((it) => !String(it.name).trim())) { toast("Заполните наименование в каждой строке"); return null; }
  if (k === "Оплата") {
    if (!f.recipient.trim() && !items[0].name.match(/^(ТОО|ИП|АО|ГКП|РГП|ГУ)\b/)) { toast("Укажите получателя"); return null; }
    if (items.some((it) => it.sum !== "" && isNaN(zNum(it.sum)))) { toast("Сумма — только число"); return null; }
  }
  if ((k === "Закуп" || k === "Технопарк") && !f.purpose.trim()) { toast("Укажите, для чего"); return null; }
  if (k === "Ремонт" && !String(f.marka || "").trim()) { toast("Укажите технику (марку)"); return null; }
  const data = { items };
  data.signers = zSigners(k).filter((x) => x["ставить"]).map((x) => [x["должность"], x["фио"]]);
  if (k === "Оплата") Object.assign(data, { recipient: f.recipient, note: f.note, bank: f.bank, accounts: f.accounts || (f.edit ? "" : 1), form: f.form });
  else if (k === "Ремонт") { data.isp = f.isp; data.tech = {}; TECH_F.forEach((x) => { data.tech[x] = String(f[x] || "").trim(); }); }
  else if (k !== "ГСМ") Object.assign(data, { purpose: f.purpose, isp: f.isp });
  const title = (k === "Оплата" ? (f.recipient || items[0].name) : k === "ГСМ" ? items[0].name : k === "Ремонт" ? f.marka + " — " + items[0].name : f.purpose + " — " + items[0].name).slice(0, 90);
  return { k, data, title };
}
function zPreview() {
  const b = zBuild(); if (!b) return;
  const ed = ZF.edit;
  prvSend("z", ed ? { t: "update", id: ed.id, kind: b.k, data: b.data, out: "preview" } : { t: "create", kind: b.k, data: b.data, out: "preview" }, b.title);
}
async function zSubmit() {
  const b = zBuild(); if (!b) return;
  const f = ZF, { k, data, title } = b;
  const id = "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  ZMY = ZMY.filter((m) => !(m.kind === "Пред" && m.key === "z"));
  const ed = f.edit;
  const cmd = ed ? { t: "update", id: ed.id, kind: k, data, out: f.out, copies: 1 } : { t: "create", kind: k, data, out: f.out, copies: 1 };
  ZQ.push({ id, c: cmd, at: Date.now(), sent: false });
  ZMY.push(Object.assign({ id, kind: k, title: ed ? "✎ № " + ed.n + ": " + title : title, out: f.out, at: Date.now(), state: "wait", c: cmd },
    ed ? { rid: ed.id, num: ed.n } : {}));
  ZMY = ZMY.slice(-30);
  zlsSet(LS_ZMY, ZMY); zSave();
  ZF = null; try { localStorage.removeItem(LS_ZF); } catch (e) { /* */ }
  toast(ed ? "Изменение отправлено на ПК" : "Заявка отправлена на ПК");
  go("#req");
  zSync(true);
}

async function zShare(id) {
  try {
    const t = await idbGet("zf:" + id), k = zKeys();
    if (!t || !k) { toast("Файл не найден"); return; }
    const p = await zOpenBox(JSON.parse(t), k);
    const bytes = b64(p.b64);
    const file = new File([bytes], p.name.replace(/[\\/:*?"<>|]/g, " "), { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: p.name }); return; }
    const a = document.createElement("a"); a.href = URL.createObjectURL(file); a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
    toast("Файл сохранён в «Загрузки»");
  } catch (e) { if (e.name !== "AbortError") toast("Не получилось: " + e.message); }
}

document.addEventListener("click", (e) => {
  if (e.target.closest("[data-pv-send]")) { zPreview(); return; }
  const b = e.target.closest("[data-z]");
  if (!b) return;
  const a = b.dataset.z, v = b.dataset.v;
  if (a === "perall") { PER.pr = { k: "c" }; render(true); }
  else if (a === "fcancel") { ZF = zNewForm(ZF.kind); zSaveForm(); prvDrop("z"); toast("Изменение отменено"); render(true); }
  else if (a === "fkind") { if (ZF.kind !== v && !ZF.edit) { const keep = ZF; ZF = zNewForm(v); ZF.out = keep.out; zSaveForm(); render(true); } }
  else if (a === "fout") { ZF.out = v; zSaveForm(); render(true); }
  else if (a === "addrow") { ZF.items.push(zEmptyItem(ZF.kind)); zSaveForm(); render(true); }
  else if (a === "uprow" || a === "downrow") {
    const i = +v, j = i + (a === "uprow" ? -1 : 1);
    if (j < 0 || j >= ZF.items.length) return;
    [ZF.items[i], ZF.items[j]] = [ZF.items[j], ZF.items[i]];
    zSaveForm(); render(true);
  }
  else if (a === "delrow") { ZF.items.splice(+v, 1); if (!ZF.items.length) ZF.items.push(zEmptyItem(ZF.kind)); zSaveForm(); render(true); }
  else if (a === "fclear") { ZF = zNewForm(ZF.kind); zSaveForm(); render(true); }
  else if (a === "submit") zSubmit();
  else if (a === "share") zShare(v);
  else if (a === "resend") {
    const m = ZMY.find((x) => x.id === v);
    if (m && m.c) {
      const id = "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      ZQ.push({ id, c: m.c, at: Date.now(), sent: false });
      Object.assign(m, { id, state: "wait", msg: "", at: Date.now() });
      zlsSet(LS_ZMY, ZMY); zSave(); render(true); zSync(true); toast("Отправлено на ПК ещё раз");
    }
  }
  else if (a === "mydel") { ZMY = ZMY.filter((x) => x.id !== v); zlsSet(LS_ZMY, ZMY); render(true); }
  else return;
  e.stopPropagation();
}, true);
document.addEventListener("click", (e) => {      // готовая заявка ещё раз: печать на ПК или Word
  const b = e.target.closest("[data-zr]");
  if (!b) return;
  e.stopPropagation();
  const r = ZD && ZD.byId[b.dataset.v];
  if (!r) return;
  const id = "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), out = b.dataset.zr;
  const cmd = { t: "reprint", id: r.id, out, copies: 1 };
  ZQ.push({ id, c: cmd, at: Date.now(), sent: false });
  ZMY.push({ id, kind: "Копия", title: "Ещё раз: № " + r.n + " от " + zRu(r.d), out, at: Date.now(), state: "wait", c: cmd });
  ZMY = ZMY.slice(-30); zlsSet(LS_ZMY, ZMY); zSave();
  toast(out === "print" ? "Печать отправлена на ПК" : "Запрос файла отправлен на ПК");
  render(true); zSync(true);
}, true);
document.addEventListener("input", (e) => {
  const t = e.target;
  if (!ZF || !t.dataset) return;
  if (t.dataset.zf) {
    ZF[t.dataset.zf] = t.value;
    if (t.dataset.ztech) {
      const tt = (ZD.lists.tech || []).find((x) => zTechLabel(x) === t.value);
      if (tt) { zTechFill(ZF, tt); zSaveForm(); render(true); return; }
    }
    zSaveForm();
  }
  else if (t.dataset.zfi) { const [i, f] = t.dataset.zfi.split(":"); if (ZF.items[+i]) ZF.items[+i][f] = t.value; zSaveForm(); const tt = document.getElementById("ztotal"); if (tt) tt.textContent = zTotalTxt(); }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (ZF && t.dataset && t.dataset.zf && t.tagName === "SELECT") { ZF[t.dataset.zf] = t.value; zSaveForm(); }
});


/* ───────── подписи (как «Подписи» и «Изменить список» на ПК) ───────── */
const LS_ZSG = "spr_zsign_v1";
let ZSG = zls(LS_ZSG, {});            // {группа: {list, at}} — изменено на телефоне, ПК ещё не прислал новое
let ZSE = null;                       // список в режиме «Изменить»: {grp, list}
function zGrp(kind) { return kind === "ГСМ" ? "Оплата" : kind === "Ремонт" ? "Закуп" : kind; }
function zSigners(kind) {
  const grp = zGrp(kind), fromPc = (ZD.lists.signers || {})[grp] || [], loc = ZSG[grp];
  if (loc) {
    if (JSON.stringify(loc.list) === JSON.stringify(fromPc) || Date.now() - loc.at > 15 * 60000) { delete ZSG[grp]; zlsSet(LS_ZSG, ZSG); }
    else return loc.list;
  }
  return fromPc;
}
function zSignSend(grp, list) {
  ZSG[grp] = { list, at: Date.now() }; zlsSet(LS_ZSG, ZSG);
  ZQ = ZQ.filter((c) => !(c.c.t === "signers" && c.c.grp === grp && !c.sent));
  ZQ.push({ id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), c: { t: "signers", grp, list }, at: Date.now(), sent: false });
  zSave(); zSync(true);
}
function zSignBlock(kind) {
  const grp = zGrp(kind);
  let h = `<div class="h2">Подписи</div><div class="card zform">`;
  if (ZSE && ZSE.grp === grp) {
    h += ZSE.list.map((x, i) => `<div style="display:flex;gap:6px;align-items:flex-end">
        <label style="flex:3">Должность<input class="zin" data-zse="${i}:должность" value="${esc(x["должность"])}"></label>
        <label style="flex:2">ФИО<input class="zin" data-zse="${i}:фио" value="${esc(x["фио"])}"></label>
        <button class="badge b-bad" style="height:44px" data-z="sdel" data-v="${i}">✕</button></div>`).join("")
      + `<button class="btn sec" style="height:42px" data-z="sadd">＋ подписант</button>
        <span style="display:flex;gap:8px"><button class="btn" style="flex:2;height:44px" data-z="ssave">Сохранить</button>
        <button class="btn sec" style="flex:1;height:44px;background:var(--surface2);color:var(--muted)" data-z="scancel">Отмена</button></span>
        <div class="note" style="padding:0">Сохранится и на ПК — для всех заявок ${grp === "Оплата" ? "на деньги и ГСМ" : grp === "Закуп" ? "на закуп" : "на Технопарк"}.</div>`;
  } else {
    const list = zSigners(kind);
    h += list.length ? list.map((x, i) => `<label style="flex-direction:row;align-items:center;gap:10px;font-size:14px;color:var(--text);font-weight:600">
        <input type="checkbox" data-zs="${i}" ${x["ставить"] ? "checked" : ""} style="width:22px;height:22px;accent-color:var(--accent)">
        <span>${esc(x["должность"].replace(/:$/, "").replace("ТОО «Урожай»", "").trim())} — ${esc(x["фио"])}</span></label>`).join("")
      : `<div class="note" style="padding:0">Как в последней заявке на ПК (список придёт с журналом).</div>`;
    h += `<button class="btn sec" style="height:42px" data-z="sedit">✎ Изменить список</button>`;
    if (ZSG[grp]) h += `<div class="note" style="padding:0">⏳ Изменение ждёт ПК.</div>`;
  }
  return h + `</div>`;
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-z]");
  if (!b || !ZF) return;
  const a = b.dataset.z, grp = zGrp(ZF.kind);
  if (a === "sedit") ZSE = { grp, list: zSigners(ZF.kind).map((x) => Object.assign({}, x)) };
  else if (a === "sadd" && ZSE) ZSE.list.push({ "должность": "", "фио": "", "ставить": true });
  else if (a === "sdel" && ZSE) ZSE.list.splice(+b.dataset.v, 1);
  else if (a === "scancel") ZSE = null;
  else if (a === "ssave" && ZSE) {
    const list = ZSE.list.filter((x) => (x["должность"] || x["фио"]).trim());
    if (!list.length) { toast("Нужен хотя бы один подписант"); return; }
    zSignSend(ZSE.grp, list); ZSE = null; toast("Подписи уйдут на ПК");
  } else return;
  e.stopPropagation(); render(true);
}, true);
document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.zse && ZSE) { const [i, f] = t.dataset.zse.split(":"); if (ZSE.list[+i]) ZSE.list[+i][f] = t.value; }
});
document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset && t.dataset.zs != null && ZF) {
    const list = zSigners(ZF.kind).map((x) => Object.assign({}, x));
    if (list[+t.dataset.zs]) { list[+t.dataset.zs]["ставить"] = t.checked; zSignSend(zGrp(ZF.kind), list); }
  }
});

document.addEventListener("click", (e) => {
  const b = e.target.closest('[data-z="rdel"]');
  if (!b) return;
  e.stopPropagation();
  const r = ZD && ZD.byId[b.dataset.v];
  if (!r) return;
  if (!confirm(`Удалить заявку № ${r.n} от ${zRu(r.d)}?\n\n${(r.who + " " + r.what).slice(0, 120)}\n\nОна будет удалена из файла Word и реестра на ПК (копия файлов сохранится).`)) return;
  ZQ.push({ id: "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), c: { t: "delete", id: r.id }, at: Date.now(), sent: false });
  zSave(); toast("Удаление отправлено на ПК"); go("#req"); zSync(true);
}, true);
