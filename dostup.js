/* Справочник экономиста — доступ коллегам: разнарядки, продукция и мешкотара в отдельном приложении «Остатки» (папка ostatki).
   Обмен — отдельный скрипт Google (ostatki/script.gs.txt), там лежат только зашифрованные данные.
   Каждому телефону данные шифруются под его ключ; подключение — одноразовая ссылка + код + подтверждение здесь. */
"use strict";

const LS_DO = "spr_dostup_v1";
let DO = zls(LS_DO, null);              // {u, k, auto, inv:{id:{t,c,exp}}}
let DS = null, doBusy = "", doErr = "", doTimer = null, doSheet = "", doSeen = 0;
function doSave() { try { localStorage.setItem(LS_DO, JSON.stringify(DO)); return true; } catch (e) { return false; } }
const DO_URL = /^https:\/\/script\.google\.com\/(a\/(macros\/)?[^/]+\/)?(macros\/)?s\/[\w-]+\/exec$/;
const DO_APP = () => new URL("ostatki/", location.origin + location.pathname.replace(/[^/]*$/, "")).href;

function b64url(u8) { return bytesB64(u8).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
function rnd(n) { return crypto.getRandomValues(new Uint8Array(n)); }
async function sha256(s) { return [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, "0")).join(""); }

const DO_ERR = { busy: "этот скрипт уже привязан к другому телефону — выполните в нём resetOwner", denied: "скрипт не узнал этот телефон — подключите его заново", big: "данных слишком много", noreq: "запрос уже неактуален", script: "ошибка в скрипте Google" };
async function doPost(body) {
  const r = await fetchT(DO.u, { method: "POST", body: JSON.stringify(Object.assign({ k: DO.k }, body)), headers: { "Content-Type": "text/plain;charset=utf-8" } }, 40000);
  const t = await r.text();
  if (!t.trim().startsWith("{")) throw new Error("скрипт не отвечает — проверьте, что в развертывании доступ «Все»");
  const j = JSON.parse(t);
  if (j.err) throw new Error(DO_ERR[j.err] || "ошибка скрипта: " + j.err);
  if (j.people) { DS = j; doSeen = Date.now(); }
  return j;
}

/* ссылка из Telegram: …/#dsetup=<base64> — адрес и ключ с ПК; подключаем только после нажатия «Подключить» */
let doAsk = null;
function doTakeSetup() {
  const m = /^#dsetup=([A-Za-z0-9_\-]+)/.exec(location.hash);
  if (!m) return false;
  try {
    const c = JSON.parse(atob(b64u(m[1])));
    if (DO_URL.test(c.u) && typeof c.k === "string" && c.k.length >= 40 && !(DO && DO.ok && DO.u === c.u && DO.k === c.k)) doAsk = { u: c.u, k: c.k };
  } catch (e) { /* */ }
  history.replaceState(history.state, "", "#dostup");
  return true;
}

/* ───── что уходит коллегам: без персонала, зарплаты, заявок, актов, зерна по фирмам и комбикорма ───── */
function doPack() {
  const pick = (o, ks) => { const r = {}; ks.forEach((k) => { if (o[k] !== undefined) r[k] = o[k]; }); return r; };
  return {
    d: DATA.meta.data_na_utro, dn: DATA.meta.nastroyki ? DATA.meta.nastroyki.period_sredney_dney : 90,
    prod: products().filter((p) => p.gruppa !== "Комбикорм").map((p) => pick(p, ["key", "name", "gruppa", "fasovka_kg", "ostatok_kg", "po_mestam", "rezerv_kg", "svobodno_kg"])),
    razn: razn().filter((x) => !isK(x)).map((x) => pick(x, ["key", "nomer", "pokupatel", "produkt", "produkt_name", "pometka", "obem_kg", "ostatok_kg", "otgruzheno_kg", "procent", "vagonov", "status", "snyata", "posl_data", "posl_ostatok_kg"])),
    tara: tara().map((m) => pick(m, ["key", "name", "vid", "mesto", "ostatok", "ed", "vagonov", "rashod_s_nachala_mes", "dlya", "rashod_v_sutki", "hvatit_dney", "v_rabote", "pod_razn_nuzhno", "pod_razn_ostatok", "pod_razn_raznica", "pod_razn_vmeste"]))
  };
}
async function doPut() {
  if (!DATA) throw new Error("в телефоне пока нет данных");
  const v = DATA.meta.sobrano, d = DATA.meta.data_na_utro;
  const z = new Uint8Array(await new Response(new Blob([JSON.stringify(doPack())]).stream().pipeThrough(new CompressionStream("gzip"))).arrayBuffer());
  const raw = rnd(32), iv = rnd(12);                                  // новый ключ при каждой отправке
  const ck = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const ct = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, ck, z));
  const keys = {};
  for (const p of DS.people) if (p.dev) {
    const pk = await crypto.subtle.importKey("spki", b64(p.dev.pub), { name: "RSA-OAEP", hash: "SHA-256" }, false, ["encrypt"]);
    keys[p.id] = { at: p.dev.at, wk: bytesB64(new Uint8Array(await crypto.subtle.encrypt({ name: "RSA-OAEP" }, pk, raw))) };
  }
  await doPost({ a: "put", v, d, iv: bytesB64(iv), ct: bytesB64(ct), keys });
}
function doActive() { return DS ? DS.people.filter((p) => p.dev) : []; }
function doFresh() { return !!(DS && DS.arch && DATA && DS.arch.v === DATA.meta.sobrano && doActive().every((p) => p.dev.key)); }

/* одно действие за раз; показывает ход и ошибку на экране */
async function doRun(what, fn) {
  for (let i = 0; doBusy === "check" && i < 450; i++) await new Promise((f) => setTimeout(f, 100));   // фоновая проверка — подождать
  if (doBusy) return false;
  doBusy = what; doErr = ""; doDraw();
  try { await fn(); return true; }
  catch (e) { doErr = e.message; return false; }
  finally { doBusy = ""; doDraw(); doPoll(); }
}
/* что сейчас на экране — чтобы не перерисовывать зря */
let doDrawn = "";
function doSig() { return JSON.stringify([DS && DS.arch, DS && DS.people.map((p) => [p, !!(p.inv && p.inv.exp > Date.now())])]); }
function doOn() { return ["dostup", "dos"].includes(route().a); }
function doDraw() {
  if (!doOn()) return;
  const f = document.activeElement;
  if (f && ["dourl", "doname"].includes(f.id) && !doBusy && !doErr) return;   // не мешать вводу
  const keepv = ["dourl", "doname"].map((i) => [i, (document.getElementById(i) || {}).value]);
  const y = document.getElementById("main").scrollTop;
  render();
  keepv.forEach(([i, v]) => { const e = document.getElementById(i); if (e && v) e.value = v; });
  document.getElementById("main").scrollTop = y;
}

/* при запуске, после новых данных и пока открыт экран: кто просит подключиться, не пора ли отправить */
async function doCheck() {
  if (!DO || !DO.ok || doBusy || !navigator.onLine) return;
  const reqs = DS ? DS.people.filter((p) => p.req).length : 0;
  doBusy = "check";
  try {
    await doPost({ a: "state" });
    if (DO.auto && DATA && doActive().length && !doFresh() && !doOlder()) { await doPut(); toast("Данные отправлены коллегам: на " + DATA.meta.data_na_utro); }
    if (DS.people.filter((p) => p.req).length > reqs && !doOn()) toast("Новый телефон просит доступ: Ещё → Доступ коллегам");
    doErr = "";
  } catch (e) { if (doOn()) doErr = e.message; }
  doBusy = "";
  if (doOn() && (doErr || doSig() !== doDrawn)) doDraw();
  doPoll();
}
/* в этом телефоне данные старше, чем уже отправленные (например, загружен старый архив) — сами не отправляем */
function doOlder() { const a = DS && DS.arch && parseRu(DS.arch.d), b = parseRu(DATA.meta.data_na_utro); return !!(a && b && b < a); }
function doPoll() {
  clearTimeout(doTimer);
  if (!DO || !DO.ok || document.hidden || !doOn()) return;
  const wait = DS && DS.people.some((p) => p.inv || p.req);
  doTimer = setTimeout(doCheck, wait ? 4000 : 45000);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) doCheck(); });
window.addEventListener("online", () => doCheck());

/* ───── экраны ───── */
function doWhen(ms) {
  if (!ms) return "—";
  const d = new Date(ms), p = (x) => String(x).padStart(2, "0");
  return `${p(d.getDate())}.${p(d.getMonth() + 1)} в ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function doStatus(p) {
  if (p.req) return ["просит доступ", "b-warn"];
  if (p.dev) return ["подключён", "b-ok"];
  if (p.inv && p.inv.exp > Date.now()) return ["ждём ввода кода", "b-info"];
  if (p.cl) return ["доступ закрыт", "b-bad"];
  return ["не подключён", "b-mute"];
}
function doErrBox() { return doErr ? `<div class="alert bad" role="alert"><span class="bad">${I.warn}</span><span class="a2" style="color:var(--text)">Не получилось: ${esc(doErr)}</span></div>` : ""; }

function viewDostup() {
  doDrawn = doSig();
  const top = backbar("Ещё", "Доступ коллегам");
  if (doAsk) return { top, main: `${doErrBox()}<div class="card big" style="gap:12px"><div style="font-size:17px;font-weight:800">Подключить доступ коллегам?</div>
      <div class="note" style="padding:0">Подключайте, только если сами сейчас отправили эту ссылку из «Рабочей среды» на ПК.${DO && DO.ok ? " Прежнее подключение на этом телефоне заменится." : ""}</div>
      <button class="btn" data-do="take" ${doBusy ? "disabled" : ""}>${doBusy === "connect" ? "Подключаю…" : "Подключить"}</button><button class="btn sec" style="background:var(--surface2);color:var(--text)" data-do="notake">Отмена</button></div>` };
  if (!DO || !DO.ok) return { top, main: `${doErrBox()}<div class="card big" style="gap:8px"><div style="font-size:17px;font-weight:800">Подключите с ПК</div>
      <div class="note" style="padding:0">Нужно один раз. На ПК: «Рабочая среда» → «Заявки» → «👥 Коллеги». Там код скрипта и кнопка «Отправить ссылку в Telegram». Откройте эту ссылку на телефоне.</div></div>
    <div class="h2">Без ПК</div>
    <div class="card kv">
      <div><span>1</span><b>script.google.com → «Новый проект»</b></div>
      <div><span>2</span><b>Удалить всё в окне и вставить код скрипта</b></div>
      <div><span>3</span><b>«Начать развертывание» → «Новое развертывание» → «Веб-приложение»</b></div>
      <div><span>4</span><b>Запуск от имени: «От моего имени»<br>Доступ: «Все»</b></div>
      <div><span>5</span><b>Скопировать адрес, который кончается на /exec</b></div></div>
    <button class="btn sec" data-do="copycode">Скопировать код скрипта</button>
    <div class="card zform"><label>Адрес скрипта<input id="dourl" class="zin" inputmode="url" autocomplete="off" placeholder="https://script.google.com/…/exec"></label>
      <button class="btn" data-do="connect" ${doBusy ? "disabled" : ""}>${doBusy ? "Подключаю…" : "Подключить"}</button></div>` };
  if (!DS) return { top, main: doErrBox() + `<div class="card empty">${!navigator.onLine ? "Нет интернета" : doErr ? "Нет связи со скриптом" : "Загружаю список…"}</div>${doErr ? `<button class="btn sec" data-do="retry">Повторить</button><button class="btn sec" style="background:var(--surface2);color:var(--muted)" data-do="forget">Подключить другой скрипт</button>` : ""}` };
  const act = doActive(), fresh = doFresh(), my = DATA ? DATA.meta.data_na_utro.slice(0, 5) : "—", th = DS.arch ? DS.arch.d.slice(0, 5) : "—";
  const main = doErrBox() + (act.length ? `<div class="card big" style="gap:10px">
      <div style="font-size:16px;font-weight:800">${fresh ? "У коллег свежие данные" : "Есть данные для отправки"}</div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px"><div><span class="l">В моём телефоне</span><div class="num" style="font-size:22px;font-weight:800">на ${my}</div></div><div><span class="l">Отправлено</span><div class="num ${fresh ? "" : "warn"}" style="font-size:22px;font-weight:800">на ${th}</div></div></div>
      <button class="btn ${fresh ? "sec" : ""}" data-do="send" ${(doBusy && doBusy !== "check") || !DATA ? "disabled" : ""}>${doBusy === "send" ? "Отправляю…" : I.upload + (fresh ? "Отправить ещё раз" : "Отправить данные на " + my)}</button>
      ${DS.arch ? `<div class="note num" style="padding:0">Последняя отправка: ${doWhen(DS.arch.at)}</div>` : ""}</div>
    <button class="row" role="switch" aria-checked="${!!DO.auto}" data-do="auto"><span class="m"><span class="n">Отправлять автоматически</span><span class="d">сразу, как в моё приложение пришли новые данные</span></span><span class="dosw ${DO.auto ? "on" : ""}"><i></i></span></button>` : "") +
    `<div class="h2">Люди${DS.people.length ? " · " + DS.people.length : ""}</div>` +
    (DS.people.map((p) => { const s = doStatus(p); return `<button class="row" data-go="#dos/${p.id}"><span class="m"><span class="n">${esc(p.name)}</span><span class="d num">${p.dev ? (p.dev.gotd ? "данные на " + esc(p.dev.gotd.slice(0, 5)) + " · " : "") + (p.dev.seen ? "открывали " + doWhen(p.dev.seen) : "ещё не открывали") : "нет доступа"}</span></span><span class="badge ${s[1]}">${s[0]}</span>${I.chev}</button>`; }).join("") || `<div class="card empty" style="padding:16px">Пока никого нет</div>`) +
    `<div class="card zform"><label>Добавить человека<input id="doname" class="zin" maxlength="60" autocomplete="off" placeholder="Например, зам. директора"></label><button class="btn sec" data-do="add" ${doBusy && doBusy !== "check" ? "disabled" : ""}>${doBusy === "add" ? "Создаю…" : "Создать ссылку и код"}</button></div>
    <div class="note">Коллеги видят только разнарядки, остатки и потребность продукции и мешкотары. Комбикорм, зерно, персонал, зарплата, заявки и акты не отправляются.</div>`;
  return { top, main };
}

function viewDos(id) {
  doDrawn = doSig();
  const p = DS && DS.people.find((x) => x.id === id);
  if (!p) return { top: backbar("Доступ коллегам", "Доступ"), main: doErrBox() + `<div class="empty">${DS ? "Нет в списке" : "Загружаю…"}</div>` };
  const s = doStatus(p), loc = (DO.inv || {})[id], live = p.inv && p.inv.exp > Date.now(), dis = doBusy && doBusy !== "check" ? "disabled" : "";
  let m = doErrBox() + `<div class="card big" style="gap:6px"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><span style="font-size:16px;font-weight:800">${esc(p.name)}</span><span class="badge ${s[1]}">${s[0]}</span></div></div>`;
  if (p.req) m += `<div class="card big" style="gap:12px"><div style="font-size:18px;font-weight:800">Подключить этот телефон?</div>
      <div class="kv" style="margin:0 -14px"><div><span>Телефон</span><b>${esc(p.req.model || "неизвестно")}</b></div><div><span>Код введён</span><b class="num">${doWhen(p.req.at)}</b></div></div>
      <div class="note" style="padding:0">Спросите: «Это вы сейчас ввели код?»${p.dev ? " Прежний телефон отключится, данные на нём сотрутся." : ""}</div>
      <button class="btn" data-do="approve" data-id="${id}" ${dis}>${doBusy === "approve" ? "Подключаю…" : "Подтвердить"}</button><button class="btn dodel" data-do="reject" data-id="${id}" ${dis}>Отклонить</button></div>`;
  else if (live && loc && loc.exp > Date.now()) m += `<div class="card big" style="gap:12px"><div><span class="l">1. Отправьте ссылку</span></div><button class="btn sec" data-do="share" data-id="${id}">Отправить ссылку</button>
      <div><span class="l">2. Назовите код голосом</span><div class="num" style="font-size:38px;font-weight:800;letter-spacing:6px">${loc.c.slice(0, 3)} ${loc.c.slice(3)}</div>
      <div class="note num" style="padding:0">Действует до ${doWhen(loc.exp).slice(-5)}${p.inv.n ? ` · неверных попыток: ${p.inv.n} из 5` : ""}. Не пишите код в тот же чат, что ссылку.</div></div>
      <div class="note" style="padding:0">3. Когда код введут, здесь появится запрос на подтверждение.</div></div>`;
  else if (p.burn) m += `<div class="alert bad"><span class="bad">${I.warn}</span><span><span class="a1">Код ввели неверно 5 раз</span><span class="a2 num">${doWhen(p.burn)}. Ссылка больше не действует, создайте новую.</span></span></div>`;
  if (p.dev) m += `<div class="card kv"><div><span>Телефон</span><b>${esc(p.dev.model || "—")}</b></div><div><span>Данные на телефоне</span><b class="num">${p.dev.gotd ? "на " + esc(p.dev.gotd) : "ещё не получены"}</b></div><div><span>Открывали приложение</span><b class="num">${doWhen(p.dev.seen)}</b></div></div>
    <div class="h2">Без интернета стереть данные через</div><div class="seg">${[1, 3, 7, 14].map((d) => `<button class="num ${p.days === d ? "on" : ""}" data-do="days" data-id="${id}" data-d="${d}">${d} ${plural(d, "день", "дня", "дней")}</button>`).join("")}</div>`;
  if (p.cl && !p.dev) {
    const lim = (p.cl.seen || p.cl.at) + p.days * 864e5;
    m += `<div class="card kv"><div><span>Доступ закрыт</span><b class="num">${doWhen(p.cl.at)}</b></div>${p.cl.had ? `<div><span>Данные на телефоне</span><b class="num ${p.cl.wiped ? "ok" : "warn"}">${p.cl.wiped ? "стёрты " + doWhen(p.cl.wiped) : Date.now() < lim ? "ждём, когда откроют приложение; после " + doWhen(lim) + " не откроются в любом случае" : "срок вышел, данные больше не открываются"}</b></div>` : ""}</div>`;
  }
  if (!p.req) m += `<button class="btn sec" data-do="relink" data-id="${id}" ${dis}>${doBusy === "relink" ? "Создаю…" : p.dev ? "Подключить другой телефон" : "Новая ссылка и код"}</button>`;
  if (p.dev || !p.req) m += p.dev || live ? `<button class="btn dodel" data-do="ask" data-id="${id}" ${dis}>Закрыть доступ и стереть</button>` : `<button class="btn sec" style="background:var(--surface2);color:var(--muted)" data-do="del" data-id="${id}" ${dis}>Убрать из списка</button>`;
  if (doSheet === id) m += `<div class="doscrim"><div class="dosheet" role="dialog" aria-modal="true" aria-label="Закрыть доступ и стереть данные"><h1 class="htitle" style="white-space:normal">Закрыть доступ и стереть данные?</h1>
      <div><b>Сразу</b><br>${esc(p.name)}: новые данные отправляться не будут.</div><div><b>Когда приложение откроют с интернетом</b><br>Данные сотрутся с телефона.</div><div><b>Если интернета не будет</b><br>Через ${p.days} ${plural(p.days, "день", "дня", "дней")} после последней связи данные перестанут открываться.</div>
      <div class="note" style="padding:0">Мои данные не изменятся.</div><button class="btn" style="background:#A3271E;color:#fff" data-do="close" data-id="${id}">Закрыть доступ и стереть</button><button class="btn sec" style="background:var(--surface2);color:var(--text)" data-do="nosheet">Отмена</button></div></div>`;
  return { top: backbar("Доступ коллегам", p.name), main: m };
}
function doMoreTxt() {
  if (!DO || !DO.ok) return "остатки и разнарядки на другом телефоне";
  const r = DS ? DS.people.filter((p) => p.req).length : 0;
  return r ? "новый телефон просит доступ" : DS ? "подключено: " + doActive().length : "остатки и разнарядки на другом телефоне";
}

async function doInvite(id, name) {
  const t = b64url(rnd(32));
  let n; do { n = crypto.getRandomValues(new Uint32Array(1))[0]; } while (n >= 4294000000);   // без перекоса
  const c = String(n % 1000000).padStart(6, "0");
  await doPost({ a: "invite", id, name, h: await sha256(t), ch: await sha256(t + ":" + c) });
  DO.inv = { [id]: { t, c, exp: Date.now() + 10 * 60000 } };
  doSave();
}
const doAct = {
  async copycode() { try { const r = await fetch("ostatki/script.gs.txt", { cache: "no-store" }); if (!r.ok) throw 0; await navigator.clipboard.writeText(await r.text()); toast("Код скрипта скопирован"); } catch (e) { toast("Не получилось скопировать код"); } },
  async connect() {
    const u = document.getElementById("dourl").value.trim();
    if (!DO_URL.test(u)) { doErr = "адрес должен начинаться с https://script.google.com/ и кончаться на /exec"; render(); document.getElementById("dourl").value = u; return; }
    if (!DO || DO.u !== u) DO = { u, k: b64url(rnd(32)), auto: true, inv: {} };
    if (!doSave()) { toast("Память телефона недоступна"); return; }
    await doRun("connect", async () => { await doPost({ a: "init" }); DO.ok = 1; doSave(); await doPost({ a: "state" }); });
  },
  async take() {
    const was = DO, wasS = DS;
    DO = { u: doAsk.u, k: doAsk.k, auto: true, inv: {} }; DS = null;
    if (await doRun("connect", async () => { await doPost({ a: "init" }); await doPost({ a: "state" }); DO.ok = 1; if (!doSave()) throw new Error("память телефона недоступна"); })) { doAsk = null; render(); toast("Подключено"); }
    else { DO = was; DS = wasS; }
  },
  notake() { doAsk = null; doErr = ""; render(); },
  forget(b) { if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Точно? Нажмите ещё раз"; return; } DO = null; DS = null; doErr = ""; localStorage.removeItem(LS_DO); render(); },
  retry() { doErr = ""; render(); doCheck(); },
  send() { return doRun("send", async () => { await doPost({ a: "state" }); await doPut(); toast("Отправлено: данные на " + DATA.meta.data_na_utro); }); },
  auto() { DO.auto = !DO.auto; doSave(); render(); if (DO.auto) doCheck(); },
  async add() {
    const n = document.getElementById("doname").value.trim();
    if (!n) { toast("Напишите, кому даёте доступ"); document.getElementById("doname").focus(); return; }
    const id = [...rnd(8)].map((b) => b.toString(16).padStart(2, "0")).join("");
    document.getElementById("doname").blur();
    if (await doRun("add", () => doInvite(id, n))) go("#dos/" + id);
  },
  relink(b) { return doRun("relink", () => doInvite(b.dataset.id)); },
  async share(b) {
    const l = DO.inv[b.dataset.id]; if (!l) return;
    const url = DO_APP() + "#i=" + b64url(new TextEncoder().encode(JSON.stringify({ u: DO.u, t: l.t })));
    try { if (navigator.share) { await navigator.share({ title: "Остатки и разнарядки", text: "Приложение «Остатки и разнарядки». Код назову отдельно.", url }); return; } } catch (e) { if (e.name === "AbortError") return; }
    try { await navigator.clipboard.writeText(url); toast("Ссылка скопирована"); } catch (e) { toast("Не получилось скопировать ссылку"); }
  },
  approve(b) {
    const p = DS.people.find((x) => x.id === b.dataset.id);
    return doRun("approve", async () => { await doPost({ a: "approve", id: p.id, at: p.req.at }); if (DO.inv) { delete DO.inv[p.id]; doSave(); } if (DATA) await doPut(); toast("Телефон подключён"); });
  },
  reject(b) { return doRun("reject", () => doPost({ a: "reject", id: b.dataset.id })); },
  days(b) { return doRun("days", () => doPost({ a: "days", id: b.dataset.id, days: +b.dataset.d })); },
  ask(b) { doSheet = b.dataset.id; render(); },
  nosheet() { doSheet = ""; render(); },
  close(b) { doSheet = ""; return doRun("close", async () => { await doPost({ a: "close", id: b.dataset.id }); if (DO.inv) { delete DO.inv[b.dataset.id]; doSave(); } toast("Доступ закрыт"); }); },
  async del(b) { if (!b.dataset.sure) { b.dataset.sure = "1"; b.textContent = "Точно убрать? Нажмите ещё раз"; return; } if (await doRun("del", () => doPost({ a: "del", id: b.dataset.id }))) goUp("#dostup"); }
};
document.addEventListener("click", (e) => { const b = e.target.closest("[data-do]"); if (b && !b.disabled) doAct[b.dataset.do](b); });
