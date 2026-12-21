/* Справочник экономиста — Коммунальные услуги жильцов (только просмотр).
   Данные — из файла «Коммунальные услуги жильцов.xlsm», сборщик кладёт их в архив (kommunal.json). */
"use strict";

function KM() { return DATA && DATA.kom ? DATA.kom : null; }
let kMonth = null, kDom = "Все";
const K_SERV = [["el", "Электроэнергия"], ["voda", "Вода"], ["sept", "Септик"], ["otop", "Отопление"], ["inet", "Интернет"]];
function kSum(r, s) { return s === "el" ? r.el[4] : s === "voda" ? r.voda[3] : s === "sept" ? r.sept[1] : s === "otop" ? r.otop[2] : r.inet[1]; }
function kFree(r) { return !r.fio || /свободн/i.test(r.fio); }
function kNum(x, d) { return (x || 0).toLocaleString("ru-RU", { maximumFractionDigits: d == null ? 2 : d }); }
function kDomName(k) { const d = (KM().doma || []).find((x) => x.kod === k); return d ? d.n : k; }
function kId(r) { return encodeURIComponent(r.dom + "|" + r.pom); }
function kCur() { const k = KM(); if (!kMonth || !k.mes[kMonth]) kMonth = k.mesyacy[k.mesyacy.length - 1]; return kMonth; }

function kSearch(ph) {
  return `<label class="search">${I.search}<input id="q" type="search" enterkeyhint="search" aria-label="Поиск" placeholder="${esc(ph)}" value="${esc(Q)}" autocomplete="off"><button class="iconbtn" id="qx" style="width:40px;height:40px;color:var(--muted);${Q ? "" : "display:none"}" aria-label="Очистить поиск" data-act="clearq">${I.x}</button></label>`;
}

function viewKom(b) {
  const k = KM(), tab = (b || "nach").split("/")[0];
  const top = backbar("Ещё", "Коммунальные услуги");
  if (!k) return { top, main: `<div class="card empty">Коммунальных в архиве нет. Сборщик берёт файл «Коммунальные услуги жильцов.xlsm» из папки «Project\\Коммунальные услуги» — соберите архив заново.</div>` };
  const seg = `<div class="seg">${[["nach", "Начисления"], ["dolg", "Долги"], ["tar", "Тарифы"]].map(([t, l]) => `<button class="${tab === t ? "on" : ""}" data-go="#kom/${t}">${l}</button>`).join("")}</div>`;
  let body;
  if (tab === "dolg") body = kDolgi(k);
  else if (tab === "tar") body = kTarify(k);
  else body = kNach(k);
  return { top, main: seg + body + `<div class="note">Файл Excel сохранён ${esc(k.izmenen)}.</div>` };
}

function kNach(k) {
  const m = kCur(), mo = k.mes[m];
  let h = "";
  if (k.mesyacy.length > 1) h += `<div class="chips scroll">${k.mesyacy.slice().reverse().map((x) => `<button class="chip ${x === m ? "on" : ""}" data-km="${x}">${mLabel(x, true)}</button>`).join("")}</div>`;
  const doms = ["Все"].concat((k.doma || []).map((d) => d.kod).filter((d) => mo.stroki.some((r) => r.dom === d)));
  h += `<div class="chips scroll">${doms.map((d) => `<button class="chip ${d === kDom ? "on" : ""}" data-kd="${esc(d)}">${esc(d === "Все" ? "Все дома" : d)}</button>`).join("")}</div>`;
  h += kSearch("ФИО или квартира");
  const rows = mo.stroki.filter((r) => (kDom === "Все" || r.dom === kDom) && match(Q, r.fio, r.pom, r.prim));
  const tot = rows.reduce((s, r) => s + r.itogo, 0), live = rows.filter((r) => !kFree(r)).length;
  h += `<div class="total"><span>${mLabel(m)}${kDom !== "Все" ? " · " + esc(kDom) : ""}${Q ? " · найдено" : ""}</span><b class="num">${money(tot)} ₸</b></div>`;
  h += `<div class="card kv">${K_SERV.map(([s, l]) => {
    const sum = rows.reduce((a, r) => a + kSum(r, s), 0);
    const vol = s === "el" ? kNum(rows.reduce((a, r) => a + r.el[3], 0), 0) + " кВт·ч · " : s === "voda" ? kNum(rows.reduce((a, r) => a + r.voda[0], 0), 1) + " м³ · " : "";
    return `<div><span>${l}</span><b class="num">${vol}${money(sum)} ₸</b></div>`;
  }).join("")}<div><span>Помещений / с жильцами</span><b class="num">${rows.length} / ${live}</b></div></div>`;
  const groups = new Map();
  rows.forEach((r) => { if (!groups.has(r.dom)) groups.set(r.dom, []); groups.get(r.dom).push(r); });
  h += [...groups.entries()].map(([d, l]) => `<div class="card shg"><div class="shh"><span class="n">${esc(kDomName(d))}</span><span class="d num">${l.length} пом. · ${money(l.reduce((s, r) => s + r.itogo, 0))} ₸</span></div>
    ${l.map((r) => `<button class="shr" data-go="#komr/${kId(r)}"><span class="m"><span class="n2">${esc(r.fio || "—")}</span><span class="d">${esc(r.pom)}${r.prim ? " · " + esc(r.prim) : ""}</span></span>
      <span class="r2"><span class="num rv2 ${kFree(r) ? "" : ""}">${money(r.itogo)} ₸</span><span class="d num" style="color:var(--muted)">${kNum(r.el[3], 0)} кВт · ${kNum(r.voda[0], 2)} м³</span></span></button>`).join("")}</div>`).join("") || `<div class="empty">Ничего не найдено</div>`;
  h += `<div class="note">Только просмотр. Показания и оплаты вносятся в Excel на ПК, сюда попадают при следующей сборке архива.</div>`;
  return h;
}

function kDolgi(k) {
  const D = k.dolgi;
  if (!D) return `<div class="card empty">В файле нет листа «Долги».</div>`;
  let h = kSearch("ФИО или квартира");
  const rows = D.stroki.filter((r) => match(Q, r.fio, r.pom, r.dom)).sort((a, b) => b.vsego - a.vsego);
  const dolg = rows.filter((r) => r.vsego > 0.5);
  h += `<div class="tiles"><div class="tile"><span class="l">Долг с пеней</span><span class="v num">${money(rows.reduce((s, r) => s + r.vsego, 0))} <small>₸</small></span><span class="s">на ${esc(D.na || "—")}</span></div>
    <div class="tile"><span class="l">Должников</span><span class="v num">${dolg.length}</span><span class="s num">пеня ${money(rows.reduce((s, r) => s + r.penya, 0))} ₸</span></div></div>`;
  h += `<div class="card shg">${rows.map((r) => `<button class="shr" data-go="#komr/${kId(r)}"><span class="m"><span class="n2">${esc(r.fio)}</span><span class="d">${esc(r.dom)} · ${esc(r.pom)}${r.prosr ? " · просрочка с " + esc(r.prosr) + " (" + r.dni + " дн.)" : ""}</span></span>
    <span class="r2"><span class="num rv2 ${r.vsego > 0.5 ? (r.penya > 0 ? "bad" : "warn") : "ok"}">${money(r.vsego)} ₸</span><span class="d num" style="color:var(--muted)">нач. ${money(r.nach)} · опл. ${money(r.opl)}${r.penya ? " · пеня " + money(r.penya) : ""}</span></span></button>`).join("") || `<div class="empty">Ничего не найдено</div>`}</div>
    <div class="note">Срок оплаты — до 15 числа следующего месяца. Пеня 0,1% в день, не более 10% от долга.</div>`;
  return h;
}

function kTarify(k) {
  const T = k.tarify;
  let h = "";
  if (T) {
    const ms = T.mesyacy.slice(-6);
    const off = T.mesyacy.length - ms.length;
    h += `<div class="card" style="overflow-x:auto"><table class="ztab" style="width:100%;border-collapse:collapse;font-size:13px">
      <tr><th style="text-align:left;padding:8px 10px">Тариф</th>${ms.map((m) => `<th class="num" style="padding:8px 6px;text-align:right">${mLabel(m, true)}</th>`).join("")}</tr>
      ${T.stroki.map((r) => `<tr style="border-top:1px solid var(--line)"><td style="padding:8px 10px"><b>${esc(r.n)}</b><div class="d" style="color:var(--muted);font-size:11.5px">${esc(r.ed)} · среднее ${kNum(r.sr)}</div></td>
        ${ms.map((_, i) => { const v = r.v[off + i], p = off + i > 0 ? r.v[off + i - 1] : v; return `<td class="num" style="padding:8px 6px;text-align:right;${v !== p ? "color:var(--warn);font-weight:800" : ""}">${v == null ? "—" : kNum(v)}</td>`; }).join("")}</tr>`).join("")}
    </table></div><div class="note">Жёлтым — тариф изменился по сравнению с прошлым месяцем.</div>`;
  }
  const mo = k.mes[kCur()];
  h += `<div class="h2">Расчёт за ${mLabel(kCur())}</div><div class="card kv">
    <div><span>Дней в месяце</span><b class="num">${kNum(mo.dni, 0)}</b></div><div><span>Дней отопления</span><b class="num">${kNum(mo.dni_otop, 0)}</b></div>
    <div><span>Коэф. отопления</span><b class="num">${kNum(mo.koef)}</b></div>
    ${K_SERV.map(([s, l]) => `<div><span>${l}</span><b class="num">${kNum(mo.tar[s])}</b></div>`).join("")}</div>`;
  return h;
}

function viewKomr(id) {
  const k = KM();
  const [dom, pom] = decodeURIComponent(id || "").split("|");
  if (!k) return { top: backbar("Коммунальные", "Помещение"), main: `<div class="card empty">Нет данных</div>` };
  const m = kCur(), mo = k.mes[m], r = mo.stroki.find((x) => x.dom === dom && x.pom === pom);
  const D = k.dolgi ? k.dolgi.stroki.filter((x) => x.dom === dom && x.pom === pom) : [];
  const name = r ? r.fio : D.length ? D[0].fio : "";
  const top = backbar(kDomName(dom) + " · " + pom, name || pom);
  let h = "";
  if (k.mesyacy.length > 1) h += `<div class="chips scroll">${k.mesyacy.slice().reverse().map((x) => `<button class="chip ${x === m ? "on" : ""}" data-km="${x}">${mLabel(x, true)}</button>`).join("")}</div>`;
  if (r) {
    const t = mo.tar;
    h += `<div class="total"><span>Начислено за ${mLabel(m)}</span><b class="num">${money(r.itogo)} ₸</b></div>
    <div class="card kv">
      <div><span>Электроэнергия<br><small style="color:var(--muted)">${r.el[2] ? "норма " + kNum(r.el[2]) + " кВт" : kNum(r.el[0]) + " → " + kNum(r.el[1])} · ${kNum(r.el[3], 1)} кВт × ${kNum(t.el)}</small></span><b class="num">${money(r.el[4])} ₸</b></div>
      <div><span>Вода<br><small style="color:var(--muted)">${kNum(r.voda[0], 3)} м³${r.voda[1] ? " · оплачено в ЖСА " + kNum(r.voda[1]) + " м³" : ""}${r.voda[2] ? " × " + kNum(t.voda) : " · не начисляется"}</small></span><b class="num">${money(r.voda[3])} ₸</b></div>
      <div><span>Септик<br><small style="color:var(--muted)">${r.sept[0] ? kNum(r.voda[0], 3) + " м³ × " + kNum(t.sept) : "не начисляется"}</small></span><b class="num">${money(r.sept[1])} ₸</b></div>
      <div><span>Отопление<br><small style="color:var(--muted)">${kNum(r.otop[0])} м² × ${kNum(t.otop)} · ${kNum(r.otop[1], 0)} из ${kNum(mo.dni, 0)} дн. × ${kNum(mo.koef)}</small></span><b class="num">${money(r.otop[2])} ₸</b></div>
      <div><span>Интернет${r.inet[0] && r.inet[0] !== 1 ? `<br><small style="color:var(--muted)">доля месяца ${kNum(r.inet[0])}</small>` : ""}</span><b class="num">${money(r.inet[1])} ₸</b></div>
    </div>${r.prim ? `<div class="note">${esc(r.prim)}</div>` : ""}`;
  } else h += `<div class="card empty" style="padding:14px">За ${mLabel(m)} строки нет</div>`;
  const hist = k.mesyacy.map((x) => [x, k.mes[x].stroki.find((y) => y.dom === dom && y.pom === pom)]).filter(([, y]) => y);
  const opl = (k.oplaty || []).filter((x) => x.dom === dom && x.pom === pom);
  if (hist.length > 1 || opl.length) {
    h += `<div class="h2">По месяцам</div><div class="card kv">${hist.slice().reverse().map(([x, y]) => {
      const o = opl.filter((p) => p.m === x), paid = o.reduce((s, p) => s + p.opl, 0);
      return `<div><span>${mLabel(x)} · ${esc(y.fio || "—")}</span><b class="num">${money(y.itogo)}${o.length ? ` <small style="color:${paid >= y.itogo - 1 ? "var(--accent)" : "var(--muted)"}">опл. ${money(paid)}${o.find((p) => p.d) ? " " + esc(o.find((p) => p.d).d) : ""}</small>` : ""}</b></div>`;
    }).join("")}</div>`;
  }
  D.forEach((d) => {
    h += `<div class="h2">Долг на ${esc(k.dolgi.na || "—")}${D.length > 1 ? " · " + esc(d.fio) : ""}</div><div class="card kv">
      <div><span>Долг на начало</span><b class="num">${money(d.dolg0)} ₸</b></div><div><span>Начислено</span><b class="num">${money(d.nach)} ₸</b></div>
      <div><span>Оплачено</span><b class="num">${money(d.opl)} ₸</b></div><div><span>Долг</span><b class="num ${d.dolg > 0.5 ? "warn" : "ok"}">${money(d.dolg)} ₸</b></div>
      ${d.prosr ? `<div><span>Просрочка с</span><b class="num">${esc(d.prosr)} · ${d.dni} дн.</b></div>` : ""}${d.penya ? `<div><span>Пеня</span><b class="num bad">${money(d.penya)} ₸</b></div>` : ""}
      <div><span>Долг с пеней</span><b class="num">${money(d.vsego)} ₸</b></div></div>`;
  });
  if (r && !D.length && !kFree(r)) h += `<div class="note">В «Долгах» этого жильца нет (не стоит «В долги»).</div>`;
  return { top, main: h };
}

document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-km],[data-kd]");
  if (!b) return;
  e.stopPropagation();
  if (b.dataset.km) kMonth = b.dataset.km; else kDom = b.dataset.kd;
  render(true);
}, true);
