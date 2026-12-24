/* Справочник экономиста — Акты с телефона: контрольное взвешивание, ГСМ автобуса, котельная.
   Форма и расчёт — здесь; Word делает ПК той же программой «Акты» (через «Рабочую среду», как заявки)
   и печатает его или присылает файл. Настройки (продукция, последние значения) приходят с журналом заявок. */
"use strict";

const LS_AF = "spr_aktform_v1";
let AF = zls(LS_AF, {});              // черновики форм: {ключ: {...}}
function afSave() { zlsSet(LS_AF, AF); }
function AK() { return ZD && ZD.lists && ZD.lists.akty ? ZD.lists.akty : null; }

const A_MODES = [["normal", "Обычный"], ["dry", "Усушка"], ["ship", "Отгрузка"]];
const A_PERIODS = ["зимний", "весенний", "летний", "осенний"];

/* ───────── числа и даты (как в программе «Акты») ───────── */
function aNum(x) { const v = String(x == null ? "" : x).replace(/\s/g, "").replace(",", "."); return v === "" || isNaN(+v) ? null : +v; }
function aRound(x, d) { const f = Math.pow(10, d); return Math.round((x + Math.sign(x) * 1e-9) * f) / f; }
function aFmt(x, d) { return aRound(x, d).toFixed(d).replace(".", ","); }
function aShort(x, d) { return String(aRound(x, d == null ? 3 : d)).replace(".", ","); }
function aKg(x) { return Math.round(x).toLocaleString("ru-RU").replace(/\u00a0/g, " "); }
function aToday() { const t = new Date(); return t.getFullYear() + "-" + String(t.getMonth() + 1).padStart(2, "0") + "-" + String(t.getDate()).padStart(2, "0"); }
function aRuD(iso) { return iso ? iso.slice(8, 10) + "." + iso.slice(5, 7) + "." + iso.slice(0, 4) : ""; }
function aAddDay(iso, n) { const d = new Date(iso + "T12:00:00"); d.setDate(d.getDate() + n); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
function aSeason(iso) { const m = +iso.slice(5, 7); return m === 12 || m <= 2 ? "зимний" : m <= 5 ? "весенний" : m <= 8 ? "летний" : "осенний"; }
function aWd(iso) { return ["вс", "пн", "вт", "ср", "чт", "пт", "сб"][new Date(iso + "T12:00:00").getDay()]; }

/* ───────── черновики ───────── */
function aProd(i) { const a = AK(); return a ? a.products[+i] : null; }
function aForm(key) {
  if (AF[key]) return AF[key];
  const a = AK(), today = aToday();
  let f;
  if (key === "bus") {
    const L = a.bus.last || {};
    f = { date: today, out: "print", period: "" };
    ["заказчик", "время_начала", "остаток_начало", "время_окончания", "км", "рейсов", "скорость", "остановок"].forEach((k) => { f[k] = L[k] || ""; });
    ["остаток_конец", "темп_от", "темп_до"].forEach((k) => { f[k] = ""; });
    if (!f["заказчик"]) f["заказчик"] = Object.keys(a.bus.zak || {})[0] || "";
  } else if (key === "coal") {
    const L = a.coal.last || {};
    f = { date: today, out: "print", rows: [], "дата_проверки": aAddDay(today, 1) };
    ["время_загрузки", "тара", "т_подача", "марка", "время_проверки", "остаток", "график"].forEach((k) => { f[k] = L[k] || ""; });
    ["т_улица", "ср_от", "ср_до"].forEach((k) => { f[k] = ""; });
    if (!f["марка"]) f["марка"] = (a.coal.brands || [])[0] || "";
  } else {
    const p = aProd(key.slice(1));
    f = { date: today, out: "print", mode: p && p.ship ? "ship" : "normal", rows: [], two: false, dd: "", caption: "Дата выбоя",
      buyer: "", norm: p ? aShort(p.nom + p.tare) : "", verdict: "", remarkAuto: true, remark: "" };
  }
  AF[key] = f; afSave();
  return f;
}

/* ───────── расчёт для просмотра (точный акт считает ПК) ───────── */
function aKvCalc(p, f) {
  const rows = f.rows.filter((r) => r.v != null);
  if (!rows.length) return null;
  const avg = rows.reduce((s, r) => s + r.v, 0) / rows.length, a = aRound(avg, p.dig), ok = a >= p.nom;
  const odd = rows.filter((r) => p.nom && Math.abs(r.v - p.nom) > p.nom * 0.1).map((r) => r.v);
  const parts = {};
  if (f.mode === "dry") rows.forEach((r) => { (parts[r.d || ""] = parts[r.d || ""] || []).push(r.v); });
  return { n: rows.length, avg, ok, odd, parts: Object.entries(parts) };
}
function aAutoRemark(p, f, c) {          // при недовесе (средний ниже номинала) и при перегрузе (выше нормы с мешкотарой)
  if (!c || c.parts.length > 1) return "";
  const norm = aNum(f.norm);
  if (!norm) return "";
  const a = aRound(c.avg, p.dig);
  if (Math.abs(a - norm) < 1e-9 || (a < norm && c.ok)) return "";
  const diff = Math.abs(norm - a), pct = aRound(diff / norm * 100, 1), unit = p.nom >= 10 ? "на мешок" : "на пачку";
  return a > norm
    ? `Вес в норме с учётом мешкотары составляет ${aShort(norm)} кг. Вес согласно контрольному взвешиванию больше нормы на ${aShort(pct, 1)}%, что соответствует перегрузу ${aFmt(diff, p.dig)} кг ${unit}.`
    : `Вес в норме с учётом мешкотары составляет ${aShort(norm)} кг. Вес согласно контрольному взвешиванию меньше нормы на ${aShort(pct, 1)}%, что соответствует недогрузу ${aFmt(diff, p.dig)} кг ${unit}.`;
}
function aVerdict(p, f, c) { return f.verdict || (c && !c.ok ? "не соответствует норме" : p.norm_txt); }
function aBusCalc(f) {
  const s = aNum(f["остаток_начало"]), e = aNum(f["остаток_конец"]), km = aNum(f["км"]), n = aNum(f["рейсов"]);
  if (s == null || e == null || !km || !n) return { err: "Введите остатки, маршрут и рейсы" };
  if (e > s) return { err: "Остаток по окончании больше, чем на начало" };
  const trip = s - e;
  return { trip, day: trip * n, perKm: trip / km, per100: trip / km * 100 };
}
function aCoalCalc(f) {
  const tare = aNum(f["тара"]), rows = f.rows.filter((r) => r.b != null);
  if (tare == null) return { err: "Введите вес тары погрузчика" };
  if (!rows.length) return { err: "Добавьте брутто по каждому ковшу" };
  const bad = rows.find((r) => r.b <= tare);
  if (bad) return { err: `Брутто ${aKg(bad.b)} не больше тары ${aKg(tare)}` };
  const nets = rows.map((r) => r.b - tare), total = nets.reduce((a, b) => a + b, 0), rest = aNum(f["остаток"]) || 0;
  if (rest > total) return { err: "Остаток в бункере больше, чем загружено" };
  return { nets, total, used: total - rest };
}

/* ───────── экраны ───────── */
function aMyBlock() {
  const my = ZMY.filter((m) => m.kind === "Акт" && (m.state === "wait" || (m.state === "err" && m.c) || (m.file && Date.now() - m.at < 3 * 864e5))).slice(-6).reverse();
  if (!my.length) return "";
  return `<div class="h2">Отправлено с телефона</div>` + my.map((m) => {
    const st = m.state === "wait" ? `<span class="badge b-warn">⏳ ждёт ПК</span>` : m.state === "err" ? `<span class="badge b-bad">ошибка</span>` : `<span class="badge b-ok">✓ готов</span>`;
    let act = m.file ? `<button class="btn sec" style="height:42px;margin-top:8px" data-z="share" data-v="${m.id}">📤 Отправить Word (WhatsApp, почта)</button>` : "";
    if (m.state === "err") act += `<span style="display:flex;gap:8px;margin-top:8px">${m.c ? `<button class="btn sec" style="height:40px;flex:2" data-z="resend" data-v="${m.id}">↻ Отправить ещё раз</button>` : ""}
      <button class="btn sec" style="height:40px;flex:1;background:var(--surface2);color:var(--muted)" data-z="mydel" data-v="${m.id}">Убрать</button></span>`;
    return `<div class="row" style="flex-direction:column;align-items:stretch;cursor:default"><span style="display:flex;gap:10px;align-items:center">
      <span class="m"><span class="d">${new Date(m.at).toLocaleString("ru-RU", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })} · ${m.out === "word" ? "Word" : "печать на ПК"}</span>
      <span class="n" style="font-size:14px">${esc(m.title)}</span>${m.msg && m.state !== "wait" ? `<span class="d">${esc(m.msg)}</span>` : ""}</span><span class="r">${st}</span></span>${act}</div>`;
  }).join("");
}

function viewAkt() {
  const top = backbar("Ещё", "Акты");
  const set = zSetupCard();
  if (set) return { top, main: `<div class="note">Акты уходят на ПК тем же путём, что заявки — сначала подключите заявки.</div>` + set };
  if (Date.now() - zLast > 30000) setTimeout(() => zSync(true), 50);
  const a = AK();
  if (!a) return { top, main: zSyncLine(true) + `<div class="card big" style="gap:8px"><div style="font-weight:800">Акты ещё не пришли с ПК</div>
    <div class="note" style="padding:0">Обновите «Рабочую среду» на ПК и откройте её — список продукции придёт вместе с журналом заявок.</div></div>` };
  const row = (h, t, s) => `<button class="row" data-go="${h}"><span class="m"><span class="n">${esc(t)}</span>${s ? `<span class="d">${esc(s)}</span>` : ""}</span>${I.chev}</button>`;
  let h = zSyncLine(true) + prvBanner(aPrvKey() || "", true);
  h += `<div class="h2">Хронометраж</div>` + row("#aktf/bus", a.bus.name, "ГСМ · " + a.bus.fuel) + row("#aktf/coal", a.coal.name, "котельная · загрузка угля");
  const groups = {};
  a.products.forEach((p, i) => { (groups[p.g] = groups[p.g] || []).push([p, i]); });
  Object.entries(groups).forEach(([g, list]) => {
    h += `<div class="h2">${esc(g)}</div>` + list.map(([p, i]) => row("#aktf/p" + i, p.n, (AF["p" + i] && AF["p" + i].rows.length ? "черновик: " + AF["p" + i].rows.length + " шт. · " : "") + "номинал " + aShort(p.nom) + " кг")).join("");
  });
  const H = a.hist || [];
  h += `<div class="h2">История актов</div><button class="row" data-go="#akth/all"><span class="m"><span class="n">Все прошлые акты · ${H.length}</span><span class="d">поиск, фильтр по виду, просмотр, Word и печать</span></span>${I.chev}</button>`;
  h += H.slice(0, 3).map(aHistRow).join("");
  h += aMyBlock();
  h += `<div class="note">Новые продукты, комиссии и подписи — в программе «Акты» на ПК, сюда они придут сами.</div>`;
  return { top, main: h };
}

function aInp(fld, v, extra) { return `<input class="zin" data-af="${fld}" value="${esc(v == null ? "" : v)}" ${extra || ""}>`; }
function aDate(fld, v, label) {
  return `<label>${label}<input class="zin" type="date" data-af="${fld}" value="${esc(v || "")}"></label>`;
}
function aOutBlock(f, what) {
  return `<div class="h2">После создания</div><div class="seg"><button class="${f.out === "print" ? "on" : ""}" data-a="out" data-v="print">🖨 Печать на ПК</button><button class="${f.out === "word" ? "on" : ""}" data-a="out" data-v="word">📄 Word на телефон</button></div>
    <div class="note">${f.out === "print" ? "ПК сохранит акт в папку «Актов» и сразу распечатает." : "ПК сохранит акт и пришлёт файл Word — его можно отправить в WhatsApp или на почту."} Выполняется через несколько секунд, если «Рабочая среда» на ПК открыта.</div>
    ${prvBanner("a:" + aKey())}<button class="btn sec" data-a="prev">👁 Предпросмотр</button>
    <button class="btn" data-a="submit">Создать ${what}</button>
    <button class="btn sec" data-a="clear" style="background:var(--surface2);color:var(--muted)">Очистить форму</button>`;
}

function viewAktf(key) {
  const a = AK();
  if (!a || (key[0] === "p" && !aProd(key.slice(1)))) return { top: backbar("Акты", "Акт"), main: `<div class="card big">Нет настроек актов — откройте раздел «Акты».</div>` };
  const f = aForm(key);
  if (key === "bus") return { top: backbar("Акты", a.bus.name), main: aBusForm(a, f) };
  if (key === "coal") return { top: backbar("Акты", a.coal.name), main: aCoalForm(a, f) };
  const p = aProd(key.slice(1));
  return { top: backbar("Акты · " + p.g, p.n), main: aKvForm(a, p, f) };
}

/* ───── контрольное взвешивание ───── */
function aKvStats(p, f) {
  const c = aKvCalc(p, f);
  if (!c) return `<div class="note">Введите веса — по одному, Enter или «＋» после каждого.</div>`;
  let badge;
  if (c.odd.length) badge = `<span class="badge b-warn" style="height:auto;padding:6px 10px">Проверьте значения: ${c.odd.slice(0, 3).map((v) => aFmt(v, p.dig)).join(", ")}</span>`;
  else if (c.parts.length > 1) badge = `<span class="badge b-mute" style="height:auto;padding:6px 10px">Партий: ${c.parts.length} — ${c.parts.map(([d, vs]) => esc(aRuD(d)) + ": " + aFmt(vs.reduce((s, x) => s + x, 0) / vs.length, p.dig)).join(" · ")}</span>`;
  else if (c.ok) badge = `<span class="badge b-ok" style="height:auto;padding:6px 10px">✓ Не ниже номинала</span>`;
  else badge = `<span class="badge b-bad" style="height:auto;padding:6px 10px">▼ Ниже номинала на ${aFmt(p.nom - aRound(c.avg, p.dig), p.dig)} кг</span>`;
  return `<div class="card kv"><div><span>Взвешено</span><b class="num">${c.n} шт.</b></div>
    <div><span>Средний вес</span><b class="num ${c.ok ? "" : "bad"}" style="font-size:18px">${aFmt(c.avg, p.dig)} кг</b></div>
    <div><span>Номинал</span><b class="num">${aShort(p.nom)} кг</b></div></div><div>${badge}</div>`;
}
function aRowsList(p, f) {
  if (!f.rows.length) return "";
  const withD = f.mode !== "normal";
  return `<div class="card" style="padding:6px 8px;display:flex;flex-wrap:wrap;gap:6px">` + f.rows.map((r, i) =>
    `<button class="badge b-mute" style="height:34px;font-size:13.5px;gap:6px" data-a="delw" data-v="${i}" aria-label="Убрать ${aFmt(r.v, p.dig)}">
      <span class="num" style="color:var(--muted)">${i + 1}.</span><b class="num" style="color:var(--text)">${aFmt(r.v, p.dig)}</b>${withD && r.d ? `<span class="num">${esc(aRuD(r.d).slice(0, 5))}</span>` : ""}<span style="color:var(--bad)">✕</span></button>`).join("") + `</div>
    <div class="note">Нажмите на вес, чтобы убрать его.</div>`;
}
function aKvForm(a, p, f) {
  const c = aKvCalc(p, f);
  let h = aDate("date", f.date, "Дата акта · " + (f.date ? aWd(f.date) : ""));
  h = `<div class="card zform">${h}</div>`;
  h += `<div class="seg">${A_MODES.map(([k, l]) => `<button class="${f.mode === k ? "on" : ""}" data-a="mode" data-v="${k}" ${p.ship && k !== "ship" ? "disabled style=\"opacity:.35\"" : ""}>${l}</button>`).join("")}</div>`;
  if (f.mode === "ship") h += `<div class="card zform"><label>Покупатель${aInp("buyer", f.buyer, 'placeholder="ТОО «…»"')}</label>${aDate("dd", f.dd, "Дата выбоя (для новых весов)")}</div>`;
  if (f.mode === "dry") h += `<div class="card zform">${aDate("dd", f.dd, "Дата для новых весов")}
    <div class="seg">${["Дата выбоя", "Дата выработки"].map((x) => `<button class="${f.caption === x ? "on" : ""}" data-a="cap" data-v="${x}">${x}</button>`).join("")}</div>
    <div class="note" style="padding:0">Другая дата — другая партия: в акте отдельная таблица и вывод по каждой.</div></div>`;
  h += `<div class="h2">Веса, кг</div><div style="display:flex;gap:8px">
    <input id="awin" class="zin num" inputmode="decimal" enterkeyhint="done" placeholder="${aShort(p.nom)}" autocomplete="off" style="flex:1;height:52px;font-size:20px">
    <button class="btn" data-a="addw" style="width:72px;font-size:24px" aria-label="Добавить вес">＋</button></div>
    <div class="note">Можно несколько через пробел: 49,9 50,1 50,05.</div>
    <div id="arows">${aRowsList(p, f)}</div><div id="astats" style="display:flex;flex-direction:column;gap:8px">${aKvStats(p, f)}</div>`;
  if (f.mode === "normal") h += `<label class="row" style="cursor:pointer"><input type="checkbox" data-afc="two" ${f.two ? "checked" : ""} style="width:22px;height:22px;accent-color:var(--accent)"><span class="m"><span class="n" style="font-size:14px">Таблица в 2 столбца</span><span class="d">для длинного списка весов</span></span></label>`;
  h += `<div class="h2">Вывод и замечание</div><div class="card zform">
    <label>Норма с мешкотарой, кг${aInp("norm", f.norm, 'inputmode="decimal"')}</label>
    <label>Вес с учётом мешкотары…<select class="zin" data-af="verdict"><option value="">авто: ${esc(aVerdict(p, Object.assign({}, f, { verdict: "" }), c))}</option>${a.verdicts.map((x) => `<option ${f.verdict === x ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
    <label style="flex-direction:row;align-items:center;gap:10px;font-size:14px;color:var(--text)"><input type="checkbox" data-afc="remarkAuto" ${f.remarkAuto ? "checked" : ""} style="width:22px;height:22px;accent-color:var(--accent)">Замечание — автоматически (недогруз или перегруз)</label>
    <textarea class="zin" id="aremark" rows="3" data-af="remark" ${f.remarkAuto ? "disabled" : ""} placeholder="без замечания">${esc(f.remarkAuto ? aAutoRemark(p, f, c) : f.remark)}</textarea></div>`;
  return h + aOutBlock(f, "акт");
}

/* ───── автобус ───── */
function aBusStats(f) {
  const c = aBusCalc(f);
  if (c.err) return `<div class="note">${esc(c.err)}</div>`;
  return `<div class="card kv"><div><span>Расход за 1 рейс</span><b class="num" style="font-size:18px">${aShort(c.trip)} л</b></div>
    <div><span>За день</span><b class="num">${aShort(c.day)} л</b></div><div><span>На 1 км</span><b class="num">${aShort(c.perKm, 3)} л</b></div>
    <div><span>На 100 км</span><b class="num">${aShort(c.per100, 1)} л</b></div></div>`;
}
function aBusForm(a, f) {
  const fld = (k, l, im) => `<label style="flex:1">${l}${aInp(k, f[k], `inputmode="${im || "decimal"}"`)}</label>`;
  let h = `<div class="card zform">${aDate("date", f.date, "Дата акта · " + (f.date ? aWd(f.date) : ""))}
    <label>Для кого<select class="zin" data-af="заказчик">${Object.keys(a.bus.zak || {}).map((x) => `<option ${x === f["заказчик"] ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label>
    <div class="note" style="padding:0">${esc(a.bus.fuel)} · время — 18:00, температура — 0, -5, +22</div></div>
    <div class="card zform"><div style="display:flex;gap:8px">${fld("время_начала", "Время начала", "text")}${fld("остаток_начало", "Остаток на начало, л")}</div>
    <div style="display:flex;gap:8px">${fld("время_окончания", "Время окончания", "text")}${fld("остаток_конец", "Остаток по окончании, л")}</div>
    <div style="display:flex;gap:8px">${fld("км", "Маршрут, км")}${fld("рейсов", "Рейсов в день", "numeric")}</div>
    <div style="display:flex;gap:8px">${fld("скорость", "Скорость до, км/ч")}${fld("остановок", "Остановок", "numeric")}</div>
    <div style="display:flex;gap:8px">${fld("темп_от", "Т воздуха от, °С", "text")}${fld("темп_до", "Т воздуха до, °С", "text")}</div>
    <label>Период<select class="zin" data-af="period"><option value="">авто: ${esc(aSeason(f.date || aToday()))}</option>${A_PERIODS.map((x) => `<option ${f.period === x ? "selected" : ""}>${x}</option>`).join("")}</select></label></div>
    <div id="astats">${aBusStats(f)}</div>`;
  return h + aOutBlock(f, "акт ГСМ");
}

/* ───── котельная ───── */
function aCoalStats(f) {
  const c = aCoalCalc(f);
  if (c.err) return `<div class="note">${esc(c.err)}</div>`;
  return `<div class="card kv"><div><span>Ковшей</span><b class="num">${c.nets.length}</b></div><div><span>Загружено</span><b class="num">${aKg(c.total)} кг</b></div>
    <div><span>Расход за сутки</span><b class="num" style="font-size:18px">${aKg(c.used)} кг</b></div></div>
    <div class="note">Нетто по ковшам: ${c.nets.map(aKg).join(" · ")}</div>`;
}
function aCoalRows(f) {
  if (!f.rows.length) return "";
  return `<div class="card" style="padding:6px 8px;display:flex;flex-wrap:wrap;gap:6px">` + f.rows.map((r, i) =>
    `<button class="badge b-mute" style="height:34px;font-size:13.5px;gap:6px" data-a="delb" data-v="${i}"><span class="num" style="color:var(--muted)">${i + 1}.</span><b class="num" style="color:var(--text)">${aKg(r.b)}</b>${r.brand !== f["марка"] ? `<span>${esc(r.brand)}</span>` : ""}<span style="color:var(--bad)">✕</span></button>`).join("") + `</div>`;
}
function aCoalForm(a, f) {
  const fld = (k, l, im) => `<label style="flex:1">${l}${aInp(k, f[k], `inputmode="${im || "decimal"}"`)}</label>`;
  let h = `<div class="card zform">${aDate("date", f.date, "Дата загрузки (дата акта)")}
    <div style="display:flex;gap:8px">${fld("время_загрузки", "Время загрузки", "text")}${fld("тара", "Тара погрузчика, кг", "numeric")}</div>
    <div style="display:flex;gap:8px">${fld("т_подача", "Т на подаче, °С", "text")}${fld("т_улица", "Т на улице, °С", "text")}</div>
    <label>Марка угля<select class="zin" data-af="марка">${(a.coal.brands || []).map((x) => `<option ${x === f["марка"] ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label></div>
    <div class="h2">Брутто по ковшам, кг</div><div style="display:flex;gap:8px">
    <input id="abin" class="zin num" inputmode="numeric" enterkeyhint="done" placeholder="12 140" autocomplete="off" style="flex:1;height:52px;font-size:20px">
    <button class="btn" data-a="addb" style="width:72px;font-size:24px" aria-label="Добавить ковш">＋</button></div>
    <div class="note">Ковш добавляется с выбранной маркой угля.</div>
    <div id="arows">${aCoalRows(f)}</div>
    <div class="card zform">${aDate("дата_проверки", f["дата_проверки"], "Дата проверки")}
    <div style="display:flex;gap:8px">${fld("время_проверки", "Время проверки", "text")}${fld("остаток", "Остаток в бункере, кг", "numeric")}</div>
    <div style="display:flex;gap:8px">${fld("ср_от", "Ср. Т улицы от, °С", "text")}${fld("ср_до", "Ср. Т улицы до, °С", "text")}</div>
    ${fld("график", "Т подачи по графику, °С", "text")}</div>
    <div id="astats">${aCoalStats(f)}</div>`;
  return h + aOutBlock(f, "акт котельной");
}

/* ───────── предпросмотр с ПК ───────── */
function aReplace(h) {          // форма ↔ предпросмотр — одна запись в истории («Назад» ведёт к списку актов)
  navReplace(h);
  render();
  document.getElementById("main").scrollTop = 0;
}
const APV = {};          // id → расшифрованный предпросмотр
/* Предпросмотр с ПК — для актов (ключ «a:<форма>», экран #aktp/<форма>) и заявок (ключ «z», экран #rprv).
   ПК собирает документ, ничего не сохраняя и не занимая номер, и присылает его текст. */
function prvOf(key) { return ZMY.filter((m) => m.kind === "Пред" && m.key === key).slice(-1)[0]; }
function prvDrop(key) {
  if (!prvOf(key)) return;
  ZMY = ZMY.filter((m) => !(m.kind === "Пред" && m.key === key)); zlsSet(LS_ZMY, ZMY);
  const b = document.getElementById("prvbanner"); if (b) b.remove();
}
function prvHash(key) { return key === "z" ? "#rprv" : "#aktp/" + key.slice(2); }
function prvForm(key) { return key === "z" ? "#rnew" : "#aktf/" + key.slice(2); }
function prvSend(key, cmd, title) {
  ZMY = ZMY.filter((m) => m.kind !== "Пред" && m.kind !== "АктП");
  ZQ = ZQ.filter((c) => !(c.c.out === "preview" && !c.sent));
  const id = "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  ZQ.push({ id, c: cmd, at: Date.now(), sent: false });
  ZMY.push({ id, kind: "Пред", key, title, out: "preview", at: Date.now(), state: "wait", c: cmd });
  zlsSet(LS_ZMY, ZMY); zSave();
  aReplace(prvHash(key));
  zSync(true);
}
function aPrvKey() { const m = ZMY.filter((x) => x.kind === "Пред" && String(x.key).startsWith("a:")).slice(-1)[0]; return m ? m.key : null; }
function prvBanner(key, withTitle) {
  const my = prvOf(key);
  if (!my) return "";
  if (key !== "z" && !AF[key.slice(2)]) return "";      // форму уже очистили или создали акт
  const t = (my.state === "wait" ? "⏳ ПК готовит предпросмотр" : my.state === "err" ? "Предпросмотр не получился" : "👁 Предпросмотр готов") +
    (withTitle ? ": " + my.title : "") + " — открыть";
  return `<button id="prvbanner" class="btn sec" data-pv="open" data-v="${esc(key)}" style="height:auto;min-height:48px;padding:10px 14px;white-space:normal;line-height:1.3;${my.state === "err" ? "color:var(--bad)" : ""}">${esc(t)}</button>`;
}
function viewPrv(key) {
  const isA = key !== "z", top = backbar(isA ? "Акты" : "Заявки", "Предпросмотр");
  if (!ZD) return { top, main: `<div class="card big">Загружаю…</div>` };
  const my = prvOf(key);
  const fix = `<button class="btn sec" data-pv="fix" data-v="${esc(key)}" style="background:var(--surface2);color:var(--muted)">✎ ${my ? "Исправить" : "Открыть форму"}</button>`;
  if (!my) return { top, main: `<div class="card big">Предпросмотра нет — форма изменилась или он устарел. Нажмите «Предпросмотр» в форме ещё раз.</div>` + fix };
  let body;
  if (my.state === "wait") body = `<div class="card big" style="gap:8px"><div style="font-weight:800">⏳ ПК готовит предпросмотр…</div>
    <div class="note" style="padding:0">Обычно 5–15 секунд, если «Рабочая среда» на ПК открыта. Можно уйти с этого экрана — в форме появится кнопка «Предпросмотр готов». Ничего не сохраняется, пока не нажмёте «${key === "z" && ZF && ZF.edit ? "Сохранить" : "Создать"}».</div></div>`;
  else if (my.state === "err" || !my.prev) body = `<div class="card big" style="gap:8px"><div class="bad" style="font-weight:800">Не получилось</div><div class="note" style="padding:0">${esc(my.msg || "ПК не прислал предпросмотр")}</div></div>`;
  else if (APV[my.id]) {
    const p = APV[my.id];
    body = (p.num ? `<div class="note">${p.edit ? `№ ${p.num} — номер не меняется.` : `Номер на сейчас — № ${p.num}. Окончательный номер ПК даст при создании.`}</div>` : "") + `<div class="card" style="padding:14px 16px">${aDocHtml(p.b)}</div>`;
  } else {
    body = `<div class="card big">Открываю…</div>`;
    const k = zKeys();
    if (k) zOpenBox(JSON.parse(my.prev), k).then((p) => { APV[my.id] = p || { b: [["p", "Не расшифровалось — PIN на ПК сменился?"]] }; if (["aktp", "rprv"].includes(route().a)) render(true); });
  }
  const ready = my.state === "done" && my.prev;
  const dis = ready ? "" : 'disabled style="opacity:.5"';
  const ed = key === "z" && ZF && ZF.edit, act = ed ? "Сохранить" : "Создать";
  const make = `<button class="btn" data-pv="print" data-v="${esc(key)}" ${dis}>🖨 ${act} и распечатать на ПК</button>
    <button class="btn sec" data-pv="word" data-v="${esc(key)}" ${dis}>📄 ${act} — Word на телефон</button>`;
  return { top, main: make + fix + body + (ready ? make : "") };
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-pv]");
  if (b) {
    e.stopPropagation();
    const a = b.dataset.pv, key = b.dataset.v;
    if (a === "open") { if (["aktf", "rnew"].includes(route().a)) aReplace(prvHash(key)); else go(prvHash(key)); }
    else if (a === "fix") aReplace(prvForm(key));   // предпросмотр стоит на месте формы — меняем обратно
    else if (key === "z") { if (ZF) { ZF.out = a; zSaveForm(); } zSubmit(); }
    else aSubmit(key.slice(2), a);
    return;
  }
  // правка формы — старый предпросмотр больше не годится
  const r = route();
  const z = e.target.closest("[data-z]"), x = e.target.closest("[data-a]");
  if (r.a === "rnew" && z && ["addrow", "delrow", "uprow", "downrow", "fkind"].includes(z.dataset.z)) prvDrop("z");
  if (r.a === "aktf" && x && ["addw", "delw", "addb", "delb", "mode", "cap", "clear"].includes(x.dataset.a)) prvDrop("a:" + r.b);
}, true);
function prvEdit(e) {
  const r = route(), t = e.target;
  if (!t || !t.dataset) return;
  if (r.a === "rnew" && (t.dataset.zf || t.dataset.zfi)) prvDrop("z");
  if (r.a === "aktf" && (t.dataset.af || t.dataset.afc)) prvDrop("a:" + r.b);
}
document.addEventListener("input", prvEdit, true);
document.addEventListener("change", prvEdit, true);

/* ───────── история актов ───────── */
const A_KINDS = [["all", "Все"], ["kv", "Взвешивание"], ["gsm", "ГСМ автобус"], ["coal", "Котельная"]];
const A_KL = { kv: "Взвешивание", gsm: "ГСМ", coal: "Котельная", other: "Акт" };
function aHistRow(x) {
  return `<button class="row" data-go="#akthc/${encodeURIComponent(x.f)}"><span class="m"><span class="d">${esc(aRuD(x.d))} · ${A_KL[x.k] || "Акт"}</span>
    <span class="n" style="font-size:14px">${esc(x.n)}</span>${x.s ? `<span class="d">${esc(x.s)}</span>` : ""}</span>${I.chev}</button>`;
}
function viewAkth(b) {
  const a = AK(), kind = (b || "all").split("/")[0];
  const top = backbar("Акты", "История актов");
  if (!a) return { top, main: `<div class="card big">Нет данных с ПК — откройте раздел «Акты».</div>` };
  const H = (a.hist || []).filter((x) => (kind === "all" || x.k === kind) && match(Q, x.n, x.s, aRuD(x.d)));
  let h = `<div class="chips scroll">${A_KINDS.map(([k, l]) => `<button class="chip ${k === kind ? "on" : ""}" data-go="#akth/${k}">${l}</button>`).join("")}</div>
    <label class="search">${I.search}<input id="q" type="search" enterkeyhint="search" aria-label="Поиск" placeholder="Продукция, дата, покупатель…" value="${esc(Q)}" autocomplete="off"><button class="iconbtn" id="qx" style="width:40px;height:40px;color:var(--muted);${Q ? "" : "display:none"}" aria-label="Очистить поиск" data-act="clearq">${I.x}</button></label>`;
  if (!H.length) return { top, main: h + `<div class="empty">Ничего не найдено</div>` };
  const byM = new Map();
  H.forEach((x) => { const m = (x.d || "").slice(0, 7); if (!byM.has(m)) byM.set(m, []); byM.get(m).push(x); });
  h += [...byM.entries()].map(([m, l]) => `<div class="h2">${m ? esc(mLabel(m)) : "Без даты"} · ${l.length}</div>` + l.map(aHistRow).join("")).join("");
  h += `<div class="note">Акты из папки «Акты хронометраж» на ПК за этот и прошлый год — и сделанные на ПК, и с телефона.</div>`;
  return { top, main: h };
}
function aDocHtml(blocks) {
  return blocks.map(([t, v]) => {
    if (t === "t") return `<div style="overflow-x:auto;margin:6px 0"><table style="width:100%;border-collapse:collapse;font-size:12.5px">${v.map((r, i) =>
      `<tr>${r.map((c) => `<${i ? "td" : "th"} class="num" style="border:1px solid var(--line);padding:5px 6px;text-align:center;${i ? "" : "font-weight:800"}">${esc(c)}</${i ? "td" : "th"}>`).join("")}</tr>`).join("")}</table></div>`;
    if (v.includes("\t")) { const [l, r] = v.split("\t").filter(Boolean); return `<div style="display:flex;gap:10px;font-size:13px;margin-top:4px"><span style="flex:1">${esc(l || "")}</span><b>${esc(r || "")}</b></div>`; }
    const center = v === "АКТ" || /^(Контрольного|хронометража|Хронометража|за \d)/.test(v);
    return `<p style="margin:4px 0;font-size:13.5px;line-height:1.45;${center ? "text-align:center;font-weight:800" : ""}">${esc(v)}</p>`;
  }).join("");
}
function viewAkthc(id) {
  const a = AK(), f = decodeURIComponent(id || ""), x = a && (a.hist || []).find((y) => y.f === f);
  if (!x) return { top: backbar("История актов", "Акт"), main: `<div class="card big">Акт не найден — возможно, файл переименовали или удалили на ПК.</div>` };
  const my = ZMY.filter((m) => m.c && m.c.t === "actfile" && m.c.f === f && Date.now() - m.at < 3 * 864e5).slice(-1)[0];
  let st = "";
  if (my) {
    st = `<div class="card" style="padding:12px 14px;display:flex;flex-direction:column;gap:8px">${my.state === "wait" ? `<span class="badge b-warn">⏳ ждёт ПК — ${my.out === "print" ? "печать" : "файл Word"}</span>`
      : my.state === "err" ? `<span class="badge b-bad">ошибка</span><span class="note" style="padding:0">${esc(my.msg || "")}</span>` : `<span class="badge b-ok">✓ ${esc(my.msg || "готово")}</span>`}
      ${my.file ? `<button class="btn sec" style="height:42px" data-z="share" data-v="${my.id}">📤 Отправить Word (WhatsApp, почта)</button>` : ""}</div>`;
  }
  const h = `${x.s ? `<div class="total"><span>${A_KL[x.k] || "Акт"} · ${esc(aRuD(x.d))}</span><b class="num" style="font-size:14px;text-align:right">${esc(x.s)}</b></div>` : ""}
    <div style="display:flex;gap:8px"><button class="btn sec" style="flex:1;height:46px" data-ah="word">📄 Word на телефон</button><button class="btn sec" style="flex:1;height:46px" data-ah="print">🖨 Печать на ПК</button></div>
    ${st}<div class="card" style="padding:14px 16px">${aDocHtml(x.b)}</div>
    <div class="note">Файл на ПК: Акты хронометраж/${esc(x.f)} · изменён ${esc(x.at)}</div>`;
  return { top: backbar("История актов · " + aRuD(x.d), x.n), main: h };
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-ah]");
  if (!b) return;
  e.stopPropagation();
  const r = route(); if (r.a !== "akthc") return;
  const f = decodeURIComponent(r.b), x = (AK().hist || []).find((y) => y.f === f);
  const id = "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), out = b.dataset.ah;
  const cmd = { t: "actfile", f, out, copies: 1 };
  ZQ.push({ id, c: cmd, at: Date.now(), sent: false });
  ZMY.push({ id, kind: "Акт", title: "Копия: " + (x ? x.n + " от " + aRuD(x.d) : f), out, at: Date.now(), state: "wait", c: cmd });
  ZMY = ZMY.slice(-30); zlsSet(LS_ZMY, ZMY); zSave();
  toast(out === "print" ? "Печать отправлена на ПК" : "Запрос файла отправлен на ПК");
  render(true); zSync(true);
}, true);

/* ───────── действия ───────── */
function aKey() { const r = route(); return r.a === "aktf" ? r.b : null; }
function aRefresh(key) {
  const f = AF[key], st = document.getElementById("astats"), rw = document.getElementById("arows");
  if (key === "bus") { if (st) st.innerHTML = aBusStats(f); return; }
  if (key === "coal") { if (st) st.innerHTML = aCoalStats(f); if (rw) rw.innerHTML = aCoalRows(f); return; }
  const p = aProd(key.slice(1));
  if (st) st.innerHTML = aKvStats(p, f);
  if (rw) rw.innerHTML = aRowsList(p, f);
  const rm = document.getElementById("aremark");
  if (rm && f.remarkAuto) rm.value = aAutoRemark(p, f, aKvCalc(p, f));
}
function aAddWeights(key) {
  const inp = document.getElementById(key === "coal" ? "abin" : "awin"), f = AF[key];
  if (!inp || !f) return;
  const vals = inp.value.replace(/(\d)\s+(?=\d{3}(\D|$))/g, key === "coal" ? "$1" : "$1 ").split(/[\s;]+/).map(aNum).filter((v) => v != null && v > 0);
  if (!vals.length) { if (inp.value.trim()) toast("Введите число"); return; }
  if (key === "coal") vals.forEach((b) => f.rows.push({ b, brand: f["марка"] }));
  else vals.forEach((v) => f.rows.push({ v, d: f.mode === "normal" ? "" : f.dd }));
  inp.value = ""; afSave(); aRefresh(key); inp.focus();
}

function aSubmit(key, outOver) {
  const a = AK(), f = AF[key];
  if (!f.date) { toast("Укажите дату"); return; }
  const data = { date: aRuD(f.date) };
  let kind, title;
  if (key === "bus") {
    const c = aBusCalc(f);
    if (c.err) { toast(c.err); return; }
    for (const [k, l] of [["время_начала", "время начала"], ["время_окончания", "время окончания"], ["скорость", "скорость"], ["остановок", "остановки"], ["темп_от", "температуру от"], ["темп_до", "температуру до"]])
      if (!String(f[k] || "").trim()) { toast("Укажите " + l); return; }
    kind = "bus";
    ["заказчик", "время_начала", "остаток_начало", "время_окончания", "остаток_конец", "км", "рейсов", "скорость", "остановок", "темп_от", "темп_до", "period"].forEach((k) => { data[k] = f[k]; });
    title = `ГСМ автобус · ${f["заказчик"]} · ${aShort(c.trip)} л за рейс`;
  } else if (key === "coal") {
    const c = aCoalCalc(f);
    if (c.err) { toast(c.err); return; }
    for (const [k, l] of [["время_загрузки", "время загрузки"], ["т_подача", "температуру на подаче"], ["т_улица", "температуру на улице"], ["время_проверки", "время проверки"], ["ср_от", "среднюю температуру от"], ["ср_до", "среднюю температуру до"], ["график", "температуру по графику"]])
      if (!String(f[k] || "").trim()) { toast("Укажите " + l); return; }
    kind = "coal";
    ["время_загрузки", "тара", "т_подача", "т_улица", "марка", "время_проверки", "остаток", "график", "ср_от", "ср_до"].forEach((k) => { data[k] = f[k]; });
    data["дата_проверки"] = aRuD(f["дата_проверки"]);
    data["брутто"] = f.rows.map((r) => String(r.b) + (r.brand !== f["марка"] ? " " + r.brand : "")).join("\n");
    title = `Котельная · ${c.nets.length} ковш. · расход ${aKg(c.used)} кг`;
  } else {
    const p = aProd(key.slice(1)), c = aKvCalc(p, f);
    if (!c) { toast("Введите хотя бы один вес"); return; }
    if (f.mode === "ship" && !f.buyer.trim()) { toast("Укажите покупателя"); return; }
    if (f.mode === "dry" && f.rows.some((r) => !r.d)) { toast("Для усушки у каждого веса нужна дата"); return; }
    kind = "kv";
    Object.assign(data, { prod: p.n, mode: f.mode, two: f.mode === "normal" && f.two, buyer: f.buyer, caption: f.caption, norm: f.norm,
      verdict: f.verdict, remark_auto: f.remarkAuto, remark: f.remark,
      weights: f.rows.map((r) => String(r.v).replace(".", ",") + (f.mode !== "normal" && r.d ? " " + aRuD(r.d) : "")).join("\n") });
    title = `${p.n} · ${c.n} шт. · ср. ${aFmt(c.avg, p.dig)} кг`;
  }
  const id = "c" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  if (outOver === "preview") { prvSend("a:" + key, { t: "act", kind, data, out: "preview" }, title); return; }
  if (outOver) f.out = outOver;
  const cmd = { t: "act", kind, data, out: f.out, copies: 1 };
  ZMY = ZMY.filter((m) => m.kind !== "АктП" && m.kind !== "Пред");
  ZQ.push({ id, c: cmd, at: Date.now(), sent: false });
  ZMY.push({ id, kind: "Акт", title, out: f.out, at: Date.now(), state: "wait", c: cmd });
  ZMY = ZMY.slice(-30);
  zlsSet(LS_ZMY, ZMY); zSave();
  delete AF[key]; afSave();
  toast("Акт отправлен на ПК");
  goUp("#akt");
  zSync(true);
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-a]");
  if (!b) return;
  const key = aKey();
  if (!key || !AF[key]) return;
  const f = AF[key], a = b.dataset.a, v = b.dataset.v;
  e.stopPropagation();
  if (a === "addw" || a === "addb") { aAddWeights(key); return; }
  if (a === "delw" || a === "delb") { f.rows.splice(+v, 1); afSave(); aRefresh(key); return; }
  if (a === "submit") { aSubmit(key, v); return; }
  if (a === "prev") { aSubmit(key, "preview"); return; }
  if (a === "out") f.out = v;
  else if (a === "mode") { const p = aProd(key.slice(1)); if (p && p.ship && v !== "ship") return; f.mode = v; if (v === "normal") f.rows.forEach((r) => { r.d = ""; }); else f.two = false; }
  else if (a === "cap") f.caption = v;
  else if (a === "clear") { if (!confirm("Очистить форму акта?")) return; delete AF[key]; aForm(key); }
  else return;
  afSave(); render(true);
}, true);
document.addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || !e.target || !["awin", "abin"].includes(e.target.id)) return;
  e.preventDefault();
  const key = aKey(); if (key) aAddWeights(key);
});
document.addEventListener("input", (e) => {
  const t = e.target, key = aKey();
  if (!key || !AF[key] || !t.dataset || !t.dataset.af) return;
  AF[key][t.dataset.af] = t.value; afSave();
  if (t.tagName !== "SELECT" && t.type !== "date") aRefresh(key);
});
document.addEventListener("change", (e) => {
  const t = e.target, key = aKey();
  if (!key || !AF[key] || !t.dataset) return;
  const f = AF[key];
  if (t.dataset.afc) { f[t.dataset.afc] = t.checked; if (t.dataset.afc === "remarkAuto" && !t.checked && !f.remark) { const p = aProd(key.slice(1)); f.remark = aAutoRemark(p, f, aKvCalc(p, f)); } afSave(); render(true); return; }
  if (!t.dataset.af) return;
  f[t.dataset.af] = t.value;
  if (t.dataset.af === "date" && key === "coal" && t.value) f["дата_проверки"] = aAddDay(t.value, 1);
  afSave();
  if (t.tagName === "SELECT" || t.type === "date") render(true);
});
