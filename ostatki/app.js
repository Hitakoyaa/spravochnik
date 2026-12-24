/* Остатки и разнарядки — приложение для коллег: разнарядки, продукция, мешкотара. Только просмотр.
   Данные приходят зашифрованными под ключ этого телефона; ключ создаётся здесь и не выгружается.
   Доступ даёт и закрывает владелец «Справочника экономиста». Экраны данных — в view.js. */
"use strict";

const VERSION = "1.0.0";
let DATA = null, Q = "", READY = false;
let ST = {};               // {dev:{u,id,t,priv}, inv:{u,t}, used:[t], box:{v,d,at,iv,wk,ct}, ok, days, lost:"closed"|"rejected"|"stale"}
let busy = false, lastSync = 0, msg = "", pollT = null, deferred = null, inBrowser = false;

/* ───────── память телефона ───────── */
function db() {
  return new Promise((res, rej) => {
    const r = indexedDB.open("ostatki", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("kv");
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
async function load() { const d = await db(); return new Promise((res, rej) => { const q = d.transaction("kv").objectStore("kv").get("st"); q.onsuccess = () => { d.close(); res(q.result || {}); }; q.onerror = () => { d.close(); rej(q.error); }; }); }
async function save() { const d = await db(); return new Promise((res, rej) => { const t = d.transaction("kv", "readwrite"); t.objectStore("kv").put(ST, "st"); t.oncomplete = () => { d.close(); res(); }; t.onerror = t.onabort = () => { d.close(); rej(t.error || new Error("память телефона недоступна")); }; }); }

/* ───────── кодирование и шифр ───────── */
function b64(u8) { let s = ""; for (let i = 0; i < u8.length; i += 8192) s += String.fromCharCode.apply(null, u8.subarray(i, i + 8192)); return btoa(s); }
function unb64(s) { s = s.replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); }
function b64url(u8) { return b64(u8).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""); }
async function openBox(b, priv) {
  const raw = await crypto.subtle.decrypt({ name: "RSA-OAEP" }, priv, unb64(b.wk));
  const k = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
  const z = await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(b.iv) }, k, unb64(b.ct));
  return JSON.parse(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream("gzip"))).text());
}

/* ───────── связь ───────── */
async function post(u, body) {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 30000);
  try {
    const r = await fetch(u, { method: "POST", body: JSON.stringify(body), headers: { "Content-Type": "text/plain;charset=utf-8" }, signal: ctl.signal });
    const x = await r.text();
    if (!x.trim().startsWith("{")) throw new Error("сервер не ответил");
    return JSON.parse(x);
  } finally { clearTimeout(t); }
}
const URL_OK = /^https:\/\/script\.google\.com\/(a\/(macros\/)?[^/]+\/)?(macros\/)?s\/[\w-]+\/exec$/;
function readInvite(s) {
  const m = /#i=([A-Za-z0-9_-]+)/.exec(s || "");
  if (!m) return null;
  try { const c = JSON.parse(new TextDecoder().decode(unb64(m[1]))); return URL_OK.test(c.u) && typeof c.t === "string" && c.t.length > 20 ? { u: c.u, t: c.t } : null; } catch (e) { return null; }
}
async function takeInvite(s) {
  const c = readInvite(s);
  if (!c) return "bad";
  if ((ST.used || []).includes(c.t)) return "used";
  ST.inv = c;
  await save();
  return "ok";
}

/* стереть данные; full — вместе с ключом (доступ закрыт), иначе только цифры (давно не было связи) */
async function wipe(why, full) {
  const dev = ST.dev;
  DATA = null; Q = "";
  delete ST.box;
  if (full) { delete ST.dev; delete ST.ok; }
  ST.lost = why;
  await save();
  if (full && dev && why === "closed") post(dev.u, { a: "wiped", id: dev.id, dt: dev.t }).catch(() => { /* */ });
}
const DAY = 864e5;
function deadline() { return (ST.ok || 0) + (ST.days || 3) * DAY; }
/* часы переведены назад — тоже считаем просроченным: откроется после ближайшей связи */
function stale() { return !!(ST.box && ST.ok) && (Date.now() > deadline() || Date.now() < ST.ok - 36e5); }

async function sync(loud) {
  if (!ST.dev || busy) return;
  if (stale()) { await wipe("stale", false); render(); }
  const sig = () => JSON.stringify([ST.box && ST.box.at, ST.lost, ST.wait, !!ST.dev, ST.days, msg]), was = sig();
  busy = true; lastSync = Date.now(); if (loud) { msg = "Обновляю…"; render(); }
  try {
    const dev = ST.dev, r = await post(dev.u, { a: "sync", id: dev.id, dt: dev.t, have: ST.box ? ST.box.v + "|" + ST.box.at : "" });
    if (ST.dev !== dev || !r.ok) throw new Error("сервер не ответил");
    if (r.st === "closed") { await wipe(ST.wait ? "rejected" : "closed", true); delete ST.wait; await save(); }
    else if (r.st === "wait") { ST.wait = 1; }
    else if (r.st === "ok") {
      const first = ST.wait;
      delete ST.wait; ST.ok = Date.now(); ST.days = r.days;
      if (r.box && r.d) {
        const b = Object.assign({ v: r.d.v, d: r.d.d, at: r.d.at }, r.box);
        DATA = await openBox(b, dev.priv);
        ST.box = b;
        if (loud) toast("Обновлено: данные на " + b.d);
      } else if (!r.d) { delete ST.box; DATA = null; }
      else if (loud) toast("Новых данных пока нет");
      delete ST.lost;
      await save();
      if (first) { try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) { /* */ } }
    }
    msg = "";
  } catch (e) {
    msg = "";
    if (loud) toast(navigator.onLine ? "Не получилось обновить. Попробуйте ещё раз" : "Нет интернета. Показаны прежние данные");
  } finally { busy = false; if (loud || sig() !== was) render(); poll(); }
}
function poll() {
  clearTimeout(pollT);
  if (!ST.dev || document.hidden) return;
  pollT = setTimeout(() => sync(false), ST.wait ? 4000 : 300000);
}

/* ───────── подключение ───────── */
async function modelName() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return "iPhone";
  if (IOS) return "iPad";
  try {
    const h = await navigator.userAgentData.getHighEntropyValues(["model", "platform"]);
    return (h.model || h.platform || "").trim() || "Android";
  } catch (e) { const m = /Android[^;]*; ([^;)]+)/.exec(ua); return m ? m[1] : /Android/.test(ua) ? "Android" : "компьютер"; }
}
async function join(code) {
  const inv = ST.inv;
  const kp = await crypto.subtle.generateKey({ name: "RSA-OAEP", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, false, ["encrypt", "decrypt"]);
  const pub = b64(new Uint8Array(await crypto.subtle.exportKey("spki", kp.publicKey)));
  const t = b64url(crypto.getRandomValues(new Uint8Array(32)));
  const old = Object.assign({}, ST);
  /* сначала убеждаемся, что телефон умеет хранить ключ, — ссылка одноразовая */
  ST.pending = { priv: kp.privateKey, t }; await save();
  let r;
  try { r = await post(inv.u, { a: "join", t: inv.t, c: code, dt: t, pub, model: await modelName() }); }
  catch (e) { ST = old; await save(); throw e; }
  delete ST.pending;
  if (r.ok) {
    ST = { dev: { u: inv.u, id: r.id, t, priv: kp.privateKey }, used: (ST.used || []).concat(inv.t).slice(-20), wait: 1 };
    DATA = null;
  } else if (r.err === "link" || r.err === "burned") {
    ST.used = (ST.used || []).concat(inv.t).slice(-20); delete ST.inv;
  }
  await save();
  return r;
}

const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const MOBILE = IOS || /Android/.test(navigator.userAgent);
function installed() { try { return navigator.standalone === true || matchMedia("(display-mode: standalone)").matches; } catch (e) { return false; } }

/* ───────── экраны подключения ───────── */
const LOCK = '<svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
function centre(title, text, extra) {
  return `<div class="ctr"><span class="cico">${LOCK}</span><h1 class="htitle" style="white-space:normal">${title}</h1><div class="ctxt">${text}</div>${extra || ""}</div>`;
}
function pasteBox(label) {
  return `<div class="cbox"><label class="note" for="lnk">${label}</label><input id="lnk" class="zin" inputmode="url" autocomplete="off" placeholder="Вставьте ссылку"><button class="btn" data-a="link">Продолжить</button><div id="err" class="bad" role="alert"></div></div>`;
}
function viewGate() {
  if (ST.inv) {
    const no = ST.dev ? `<button class="lnk" data-a="cancel">Отмена, оставить как есть</button>` : "";
    if (MOBILE && !installed() && !inBrowser) {
      const steps = IOS
        ? ["Откройте эту страницу в Safari", "Нажмите «Поделиться» (квадрат со стрелкой)", "Выберите «На экран “Домой”» и нажмите «Добавить»", "Откройте приложение с экрана телефона и введите код"]
        : ["Нажмите ⋮ в углу браузера", "Выберите «Добавить на главный экран» или «Установить приложение»", "Откройте приложение с экрана телефона и введите код"];
      return centre("Сначала установите приложение", "Код нужно вводить уже в установленном приложении.",
        `${deferred ? `<button class="btn" data-a="install">Установить</button>` : `<ol class="steps">${steps.map((s) => `<li>${s}</li>`).join("")}</ol>`}
        <div class="note">Если приложение попросит ссылку, вставьте ту, что вам прислали.</div>
        <button class="lnk" data-a="copy">Скопировать ссылку</button>
        ${IOS ? "" : `<button class="lnk" data-a="browser">Продолжить без установки</button>`}${no}`);
    }
    return centre("Введите код", "Код из 6 цифр вам назовёт тот, кто прислал ссылку. Он действует 10 минут.",
      `<div class="cbox"><input id="code" class="code num" inputmode="numeric" autocomplete="one-time-code" maxlength="6" aria-label="Код из 6 цифр" placeholder="••••••"><button class="btn" data-a="join">Подключить</button><div id="err" class="bad" role="alert"></div></div>${no}`);
  }
  if (ST.wait) return centre("Ждём подтверждения", "Код верный. Осталось, чтобы подключение подтвердили на другом телефоне. Не закрывайте приложение.", `<span class="spin" aria-hidden="true"></span>`);
  if (ST.dev) {
    return ST.lost === "stale"
      ? centre("Нужен интернет", `Связи не было больше ${ST.days || 3} дн., поэтому данные стёрты с телефона. Подключитесь к интернету, и они загрузятся снова.`, `<div class="cbox"><button class="btn" data-a="sync">${msg || "Обновить"}</button></div>`)
      : centre("Телефон подключён", "Данные ещё не отправлены. Они появятся здесь сами.", `<div class="cbox"><button class="btn sec" data-a="sync">${msg || "Проверить"}</button></div>`);
  }
  const again = pasteBox("Прислали новую ссылку? Вставьте её сюда.");
  if (ST.lost === "closed") return centre("Доступ закрыт", "Данные удалены с этого телефона. Приложение можно удалить.", again);
  if (ST.lost === "rejected") return centre("Подключение отклонено", "Попросите новую ссылку и новый код.", again);
  return centre("Остатки и разнарядки", "Чтобы подключиться, нужна ссылка.", pasteBox("Вставьте ссылку, которую вам прислали."));
}

/* ───────── события ───────── */
function fail(t) { const e = document.getElementById("err"); if (e) e.textContent = t; }
const act = {
  async link() {
    const r = await takeInvite(document.getElementById("lnk").value);
    if (r === "bad") return fail("Это не похоже на ссылку подключения. Скопируйте её целиком.");
    if (r === "used") return fail("Эта ссылка уже использована. Попросите новую.");
    render();
  },
  async join(b) {
    const c = document.getElementById("code").value.replace(/\D/g, "");
    if (c.length !== 6) return fail("Нужно 6 цифр");
    b.disabled = true; fail("");  b.textContent = "Проверяю…";
    try {
      const r = await join(c);
      if (r.ok) { render(); poll(); return; }
      if (r.err === "code") fail("Код неверный. Осталось попыток: " + r.left);
      else if (r.err === "burned" || r.err === "link") { render(); fail(r.err === "burned" ? "Код введён неверно 5 раз. Попросите новую ссылку и код." : "Ссылка больше не действует. Попросите новую ссылку и код."); return; }
      else fail("Не получилось подключиться. Попробуйте ещё раз.");
    } catch (e) { fail(navigator.onLine ? "Не получилось подключиться. Попробуйте ещё раз." : "Нет интернета"); }
    b.disabled = false; b.textContent = "Подключить";
  },
  sync() { sync(true); },
  async cancel() { delete ST.inv; await save(); render(); },
  browser() { inBrowser = true; render(); },
  async install() { const d = deferred; deferred = null; try { d.prompt(); await d.userChoice; } catch (e) { /* */ } render(); },
  async copy() {
    const l = location.origin + location.pathname + "#i=" + b64url(new TextEncoder().encode(JSON.stringify(ST.inv)));
    try { await navigator.clipboard.writeText(l); toast("Ссылка скопирована"); } catch (e) { toast("Не получилось скопировать. Возьмите ссылку из сообщения"); }
  }
};
document.addEventListener("click", (e) => { const b = e.target.closest("[data-a]"); if (b) act[b.dataset.a](b); });
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.id === "code") act.join(document.querySelector('[data-a="join"]')); });
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferred = e; if (ST.inv && !installed() && !inBrowser) render(); });
document.addEventListener("visibilitychange", async () => {
  if (document.hidden) { clearTimeout(pollT); return; }
  if (stale()) { await wipe("stale", false); render(); }
  if (Date.now() - lastSync > (ST.wait ? 1000 : 30000)) sync(false); else poll();
});
window.addEventListener("online", () => sync(false));

/* ───────── запуск ───────── */
(async () => {
  if (IOS) { const m = document.querySelector('link[rel="manifest"]'); if (m) m.remove(); }   // иначе iPhone теряет ссылку при установке
  applyTheme();
  try { ST = await load(); } catch (e) { document.getElementById("main").innerHTML = centre("Память недоступна", "Откройте приложение в обычном режиме, не в приватном."); return; }
  delete ST.pending;
  if (location.hash.startsWith("#i=")) {
    const r = await takeInvite(location.hash);
    if (!IOS || r !== "ok" || installed()) history.replaceState(null, "", location.pathname + "#razn/active");
  }
  if (stale()) await wipe("stale", false);
  if (ST.box && ST.dev) { try { DATA = await openBox(ST.box, ST.dev.priv); } catch (e) { delete ST.box; } }
  READY = true;
  render();
  sync(false);
})();
window.addEventListener("hashchange", async () => { if (location.hash.startsWith("#i=")) { const r = await takeInvite(location.hash); if (r === "ok") render(); else toast("Ссылка уже использована или неполная"); } });
if ("serviceWorker" in navigator) {
  const had = !!navigator.serviceWorker.controller; let done = false;
  navigator.serviceWorker.addEventListener("controllerchange", () => { if (had && !done) { done = true; location.reload(); } });
  window.addEventListener("load", () => navigator.serviceWorker.register("sw.js").then((r) => r.update()).catch(() => { /* */ }));
}
