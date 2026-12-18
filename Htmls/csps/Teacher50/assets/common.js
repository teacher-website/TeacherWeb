/* 教師互動教具 50 — 共用程式
 * 每個工具頁：<script src="../assets/tools.js"></script><script src="../assets/common.js"></script>
 * 然後呼叫 TK.init({id:'01', help:'說明', roster:true, onImport(){...}})
 * 資料一律存在 localStorage，鍵名以 "tk50." 開頭：
 *   （tk50.roster 另有 groups：{班級:{n:組數, names:[組名], of:{座號:第幾組(0起)}}}＝班級分組，小組加分榜、角色分配、互評共用）
 *   （tk50.roster 另有 layout：{班級:{座號:[x%,y%]}}＝座位配置，在 tools/座位配置.html 拖曳設定）
 *   tk50.roster      共用班級名單 {cur:'班級', classes:{班級:['1 王小明','2 李小華','4 陳大同',...]}}（可跳號；舊版只存姓名也相容）
 *   tk50.t<編號>@<班級>  各工具自己的資料，依「上課班級」分開存（班級無關的工具 shared:true 存 tk50.t<編號>）
 */
(function () {
  'use strict';
  const PREFIX = 'tk50.';
  const TK = {};
  window.TK = TK;

  /* ---------- 小工具 ---------- */
  TK.$ = (s, el) => (el || document).querySelector(s);
  TK.$$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  TK.esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  TK.rand = n => Math.floor(Math.random() * n);
  TK.shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = TK.rand(i + 1);[a[i], a[j]] = [a[j], a[i]]; } return a; };
  TK.pad = n => String(n).padStart(2, '0');
  TK.fmt = sec => { sec = Math.max(0, Math.round(sec)); const h = Math.floor(sec / 3600), m = Math.floor(sec % 3600 / 60), s = sec % 60; return (h ? h + ':' + TK.pad(m) : m) + ':' + TK.pad(s); };
  TK.today = () => { const d = new Date(); return d.getFullYear() + '-' + TK.pad(d.getMonth() + 1) + '-' + TK.pad(d.getDate()); };
  TK.lines = t => String(t || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  TK.el = (tag, attrs, html) => { const e = document.createElement(tag); if (attrs) for (const k in attrs) { if (k === 'class') e.className = attrs[k]; else if (k.startsWith('on')) e.addEventListener(k.slice(2), attrs[k]); else e.setAttribute(k, attrs[k]); } if (html != null) e.innerHTML = html; return e; };

  /* ---------- 儲存 ---------- */
  TK.get = (key, def) => { try { const v = localStorage.getItem(PREFIX + key); return v == null ? def : JSON.parse(v); } catch (e) { return def; } };
  TK.set = (key, val) => { try { localStorage.setItem(PREFIX + key, JSON.stringify(val)); } catch (e) { TK.toast('⚠️ 無法儲存（瀏覽器空間已滿或被封鎖）'); } };
  /* 資料鍵：依上課班級分開。舊版（沒有班級）的資料第一次打開時搬到目前的上課班級。 */
  TK.cls = () => TK.rosterData().cur;
  TK.keyFor = (id, cls) => { const t = (window.TOOLS || []).find(x => x.id === id); return 't' + id + (t && t.shared ? '' : '@' + cls); };
  TK.state = def => {
    TK.skey = TK.keyFor(TK.id, TK.cls());
    let v = TK.get(TK.skey, null);
    if (v == null && TK.skey !== 't' + TK.id) { const old = TK.get('t' + TK.id, null); if (old != null) { v = old; TK.set(TK.skey, old); localStorage.removeItem(PREFIX + 't' + TK.id); } }
    TK.S = Object.assign(JSON.parse(JSON.stringify(def)), v || {}); return TK.S;
  };
  TK.save = () => TK.set(TK.skey || TK.keyFor(TK.id, TK.cls()), TK.S);
  TK.setClass = name => { const d = TK.rosterData(); if (!d.classes[name]) return false; d.cur = name; TK.rosterSave(d); return true; };
  TK.classPicker = () => {
    const d = TK.rosterData(), names = Object.keys(d.classes);
    const dlg = TK.dialog('🏫 上課班級', `<p class="muted">選好班級後，所有工具都讀這個班級的名單與資料。</p><div class="col">${names.map(n => { const c = TK.parseRoster(d.classes[n]).length; return `<button class="btn ${n === d.cur ? '' : 'w'}" data-cls="${TK.esc(n)}">${n === d.cur ? '✔ ' : ''}${TK.esc(n)}（${c ? c + ' 人' : '未輸入名單'}）</button>`; }).join('')}</div>
      <div class="row" style="margin-top:12px"><button class="btn sm o" id="cpEdit">👥 編輯名單／新增班級</button><button class="btn sm w" onclick="TK.closeDialog()">取消</button></div>`);
    dlg.addEventListener('click', e => { const b = e.target.closest('[data-cls]'); if (!b) return; const changed = b.dataset.cls !== TK.cls(); TK.setClass(b.dataset.cls); TK.closeDialog(); if (changed) location.reload(); });
    TK.$('#cpEdit', dlg).onclick = () => { TK.closeDialog(); TK.editRoster(); };
  };

  /* ---------- 共用名單 ---------- */
  TK.rosterData = () => TK.get('roster', { cur: '我的班級', classes: { '我的班級': [] } });
  TK.rosterSave = d => TK.set('roster', d);
  /* 名單每一行：「座號 姓名」「座號」（只有座號）或「姓名」（沒寫座號＝上一位的座號＋1）。
     座號可以跳號（例：沒有 5 號、17 號），各工具一律用 s.no 當座號。 */
  const SEAT_RE = /^\s*(\d{1,3})(?:\s*(?:號|[.、,，:：\t]|\s)\s*(.*))?$/;
  TK.parseRoster = lines => {
    const out = [], seen = new Set(); let last = 0;
    (lines || []).forEach(l => {
      l = String(l).trim(); if (!l) return;
      const m = l.match(SEAT_RE); let no, name;
      if (m) { no = +m[1]; name = (m[2] || '').trim(); } else { no = last + 1; name = l; }
      last = no; if (no < 1 || seen.has(no)) return; seen.add(no);
      out.push({ no, name: name || no + '號' });
    });
    return out.sort((a, b) => a.no - b.no);
  };
  TK.formatRoster = list => list.map(s => s.name === s.no + '號' ? String(s.no) : s.no + ' ' + s.name);
  /* 「1-30」「跳過 5,17,20-22」→ 座號陣列 */
  TK.seatRange = (from, to, skip) => {
    const sk = new Set(); String(skip || '').split(/[,，、\s]+/).filter(Boolean).forEach(p => {
      const r = p.match(/^(\d+)\s*[-~～－]\s*(\d+)$/); if (r) { for (let i = +r[1]; i <= +r[2]; i++) sk.add(i); } else if (/^\d+$/.test(p)) sk.add(+p);
    });
    const a = []; for (let i = Math.max(1, from | 0); i <= (to | 0) && a.length < 200; i++) if (!sk.has(i)) a.push(i); return a;
  };
  /* 把文字框裡的姓名依序配上座號（沒有姓名就只列座號），回傳新的文字 */
  TK.applySeats = (text, from, to, skip) => {
    const seats = TK.seatRange(from, to, skip); if (!seats.length) return { text, msg: '座號範圍不正確' };
    const names = TK.lines(text).map(l => { const m = l.match(SEAT_RE); return m ? (m[2] || '').trim() : l; });
    const hasName = names.some(Boolean);
    if (!hasName) return { text: seats.join('\n'), msg: '產生 ' + seats.length + ' 個座號' };
    const out = names.map((n, i) => { const no = i < seats.length ? seats[i] : seats[seats.length - 1] + (i - seats.length + 1); return no + (n ? ' ' + n : ''); });
    for (let i = names.length; i < seats.length; i++) out.push(String(seats[i]));
    const msg = names.length > seats.length ? `⚠️ 姓名 ${names.length} 人比座號 ${seats.length} 個多，多的人接在後面編號` : names.length < seats.length ? `姓名 ${names.length} 人，空著的座號 ${seats.length - names.length} 個只寫號碼` : `已配上 ${seats.length} 個座號`;
    return { text: out.join('\n'), msg };
  };
  TK.seatToolHTML = p => `<div class="row" style="margin:6px 0;font-size:18px"><span>座號從</span><input class="inp" type="number" id="${p}F" value="1" style="width:76px">
    <span>到</span><input class="inp" type="number" id="${p}T" value="30" style="width:76px"><span>跳過</span><input class="inp" id="${p}S" placeholder="例：5,17,20-22" style="width:170px">
    <button class="btn sm o" id="${p}Go" type="button">套用座號</button></div>`;
  TK.bindSeatTool = (root, p, txt, after) => {
    const nums = TK.parseRoster(TK.lines(txt.value)).map(s => s.no);
    if (nums.length) { TK.$('#' + p + 'T', root).value = Math.max(...nums); TK.$('#' + p + 'F', root).value = Math.min(...nums); }
    TK.$('#' + p + 'Go', root).onclick = () => { const r = TK.applySeats(txt.value, +TK.$('#' + p + 'F', root).value, +TK.$('#' + p + 'T', root).value, TK.$('#' + p + 'S', root).value); txt.value = r.text; TK.toast(r.msg); if (after) after(); };
  };
  TK.roster = () => {
    const d = TK.rosterData(); const list = TK.parseRoster(d.classes[d.cur] || []);
    if (list.length) return list;
    return Array.from({ length: 25 }, (_, i) => ({ no: i + 1, name: (i + 1) + '號' }));
  };
  TK.rosterIsDefault = () => { const d = TK.rosterData(); return !(d.classes[d.cur] || []).filter(Boolean).length; };
  TK.label = s => s.name === s.no + '號' ? s.name : s.no + ' ' + s.name;
  TK.editRoster = () => {
    const d = TK.rosterData(), was = d.cur;
    const names = Object.keys(d.classes);
    const dlg = TK.dialog('👥 班級名單', `
      <div class="row"><select class="inp grow" id="rsCls">${names.map(n => `<option ${n === d.cur ? 'selected' : ''}>${TK.esc(n)}</option>`).join('')}</select>
      <button class="btn sm g" id="rsNew">＋新班級</button></div>
      <p class="muted" style="margin:6px 0">一行一位：「座號 姓名」（例：<b>3 陳大同</b>），沒寫座號就接上一位往下編。<b>有跳號</b>（例如沒有 5 號）就直接寫座號，或貼上姓名後用下面的「套用座號」。留空則用 1～25 號。</p>
      <textarea class="inp" id="rsTxt" rows="10"></textarea>
      ${TK.seatToolHTML('rsSeat')}
      <div class="row" style="margin-top:10px"><button class="btn" id="rsOk">儲存</button><button class="btn w" id="rsCancel">取消</button><button class="btn sm p" id="rsGrp" style="margin-left:auto">🧩 分組（先儲存名單）</button></div>`);
    const sel = TK.$('#rsCls', dlg), txt = TK.$('#rsTxt', dlg);
    const fill = () => { txt.value = TK.formatRoster(TK.parseRoster(d.classes[sel.value] || [])).join('\n'); TK.bindSeatTool(dlg, 'rsSeat', txt); };
    fill();
    sel.onchange = () => { d.classes[d.cur] = TK.lines(txt.value); d.cur = sel.value; fill(); };
    TK.$('#rsNew', dlg).onclick = async () => {
      const n = await TK.ask('新班級名稱（例：五年三班）', '');
      if (!n) return; if (d.classes[n]) { TK.toast('已經有「' + n + '」這個班級'); return; }
      d.classes[d.cur] = TK.lines(txt.value); d.classes[n] = []; d.cur = n;
      const saved = TK.rosterData(); saved.classes[n] = []; TK.rosterSave(saved);   // 班級馬上建立（上課班級等按「儲存」才切換）
      TK.toast('已新增班級「' + n + '」，請輸入名單後按「儲存」'); if (!TK.id && TK.opt.onRoster) TK.opt.onRoster(); setTimeout(() => txt.focus(), 50);
      sel.innerHTML = Object.keys(d.classes).map(k => `<option ${k === n ? 'selected' : ''}>${TK.esc(k)}</option>`).join(''); fill();
    };
    TK.$('#rsCancel', dlg).onclick = () => TK.closeDialog();
    TK.$('#rsGrp', dlg).onclick = () => { TK.$('#rsOk', dlg).click(); setTimeout(() => TK.editGroups(TK.opt.onRoster), TK.id && TK.cls() !== was ? 0 : 30); };
    TK.$('#rsOk', dlg).onclick = () => {
      d.classes[sel.value] = TK.formatRoster(TK.parseRoster(TK.lines(txt.value))); d.cur = sel.value;
      TK.rosterSave(d); TK.closeDialog(); TK.toast('名單已儲存（' + d.classes[d.cur].length + ' 人）');
      if (TK.id && d.cur !== was) { setTimeout(() => location.reload(), 500); return; }  // 換了上課班級 → 重新載入該班資料
      if (TK.opt.onRoster) TK.opt.onRoster();
    };
  };

  /* ---------- 班級分組（各班一份；小組加分榜、小組角色分配、小組互評共用） ---------- */
  TK.groupData = cls => { const d = TK.rosterData(); return ((d.groups || {})[cls || d.cur]) || null; };
  TK.saveGroups = (g, cls) => { const d = TK.rosterData(), c = cls || d.cur; d.groups = d.groups || {}; if (g) d.groups[c] = g; else delete d.groups[c]; TK.rosterSave(d); };
  TK.defaultGroupNames = n => Array.from({ length: n }, (_, i) => '第' + (i + 1) + '組');
  /* 回傳 [{name, members:[{no,name}]}...] 與 unassigned（沒分到組的學生） */
  TK.groupMembers = () => {
    const g = TK.groupData(), r = TK.roster(); if (!g) return null;
    const out = g.names.slice(0, g.n).map(name => ({ name, members: [] })), un = [];
    r.forEach(s => { const i = g.of[s.no]; if (i != null && out[i]) out[i].members.push(s); else un.push(s); });
    out.unassigned = un; return out;
  };
  TK.autoGroups = (n, mode) => {   // mode: seq 依座號平均、rand 隨機平均、seat 依座位圖（左到右每一行一組）
    let r = TK.roster(); const of = {};
    if (mode === 'rand') r = TK.shuffle(r);
    if (mode === 'seat') { const lay = TK.layout() || {}; r = r.slice().sort((a, b) => { const p = lay[a.no] || [999, 999], q = lay[b.no] || [999, 999]; return p[0] - q[0] || p[1] - q[1]; }); }
    if (mode === 'snake') r.forEach((s, i) => { const k = i % (2 * n); of[s.no] = k < n ? k : 2 * n - 1 - k; });
    else r.forEach((s, i) => { of[s.no] = Math.min(n - 1, Math.floor(i * n / r.length)); });
    return of;
  };
  TK.editGroups = (onDone) => {
    const cur = TK.groupData();
    let n = cur ? cur.n : 6, names = cur ? cur.names.slice() : TK.defaultGroupNames(12), of = cur ? Object.assign({}, cur.of) : {}, pick = null;
    while (names.length < 12) names.push('第' + (names.length + 1) + '組');
    const COL = ['#FFD6E0', '#E3F2FD', '#DFF7EC', '#FFF3C4', '#F1E9FF', '#FFE0CC', '#D9F7F2', '#FCE4EC', '#E8F5E9', '#FFF8E1', '#EDE7F6', '#E0F7FA'];
    const hasLay = !!TK.layout();
    const dlg = TK.dialog('🧩 班級分組：' + TK.esc(TK.cls()), `
      <div class="row" style="font-size:18px"><span>組數</span><select class="inp" id="gpN">${[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map(i => `<option>${i}</option>`).join('')}</select>
        <span>自動分組：</span><button class="btn sm b" data-auto="seq">依座號</button><button class="btn sm b" data-auto="snake">S 型（1→6→1）</button><button class="btn sm b" data-auto="rand">🎲 隨機</button>${hasLay ? '<button class="btn sm b" data-auto="seat">🪑 依座位圖</button>' : ''}
        <button class="btn sm w" id="gpClr">全部取消分組</button></div>
      <p class="muted" style="margin:6px 0">點一位學生（變藍色），再點要去的組別，就移過去；點組名可以改名。</p>
      <div id="gpBox" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px;max-height:58vh;overflow:auto"></div>
      <div class="row" style="margin-top:10px"><button class="btn" id="gpOk">💾 儲存分組</button><button class="btn w" id="gpCancel">取消</button><button class="btn sm r" id="gpDel" style="margin-left:auto">刪除這班的分組</button></div>`);
    TK.$('.tk-dlg', dlg).style.width = 'min(1200px,96vw)';
    const box = TK.$('#gpBox', dlg), sel = TK.$('#gpN', dlg); sel.value = n;
    const draw = () => {
      const r = TK.roster(), cols = Array.from({ length: n }, () => []), un = [];
      r.forEach(s => { const i = of[s.no]; if (i != null && i < n) cols[i].push(s); else un.push(s); });
      const chip = s => `<span class="tk-gchip ${pick === s.no ? 'on' : ''}" data-no="${s.no}">${TK.esc(TK.label(s))}</span>`;
      box.innerHTML = cols.map((c, i) => `<div class="tk-gcol" data-g="${i}" style="background:${COL[i % 12]}"><div class="tk-ghd"><b data-rn="${i}">${TK.esc(names[i])}</b><span>${c.length} 人</span></div>${c.map(chip).join('')}</div>`).join('') +
        `<div class="tk-gcol" data-g="-1" style="background:#fff;border-style:dashed"><div class="tk-ghd"><b>未分組</b><span>${un.length} 人</span></div>${un.map(chip).join('')}</div>`;
    };
    box.addEventListener('click', async e => {
      const rn = e.target.closest('[data-rn]'); if (rn && pick == null) { const v = await TK.ask('組名', names[+rn.dataset.rn]); if (v) { names[+rn.dataset.rn] = v; draw(); } return; }
      const c = e.target.closest('.tk-gchip'); if (c) { const no = +c.dataset.no; pick = pick === no ? null : no; draw(); return; }
      const col = e.target.closest('[data-g]'); if (col && pick != null) { const g = +col.dataset.g; if (g < 0) delete of[pick]; else of[pick] = g; pick = null; TK.tick(); draw(); }
    });
    sel.onchange = () => { n = +sel.value; Object.keys(of).forEach(k => { if (of[k] >= n) delete of[k]; }); draw(); };
    TK.$$('[data-auto]', dlg).forEach(b => b.onclick = () => { of = TK.autoGroups(n, b.dataset.auto); pick = null; draw(); TK.ding(); });
    TK.$('#gpClr', dlg).onclick = () => { of = {}; draw(); };
    TK.$('#gpCancel', dlg).onclick = () => TK.closeDialog();
    TK.$('#gpDel', dlg).onclick = async () => { if (await TK.confirm('刪除「' + TK.esc(TK.cls()) + '」的分組？')) { TK.saveGroups(null); TK.closeDialog(); if (onDone) onDone(); } };
    TK.$('#gpOk', dlg).onclick = () => { const roles = {}; if (cur && cur.roles) for (const no in cur.roles) if (of[no] != null && of[no] === cur.of[no]) roles[no] = cur.roles[no];  // 沒換組的人保留角色
      TK.saveGroups({ n, names: names.slice(0, 12), of, roles }); TK.closeDialog(); TK.toast('分組已儲存（' + n + ' 組）'); if (onDone) onDone(); };
    draw();
  };

  /* ---------- 座位配置（各班自己的座位圖） ---------- */
  TK.layout = cls => { const d = TK.rosterData(); return ((d.layout || {})[cls || d.cur]) || null; };
  TK.saveLayout = (cls, lay) => { const d = TK.rosterData(); d.layout = d.layout || {}; if (lay && Object.keys(lay).length) d.layout[cls] = lay; else delete d.layout[cls]; TK.rosterSave(d); };
  TK.seatNoOf = el => { if (el.dataset.k && el.dataset.k.includes('|')) return +el.dataset.k.split('|').pop(); return +el.dataset.n; };
  /* 把工具裡的學生格子依座位圖擺放：container 是格子的父層，itemSel 是每位學生的元素 */
  TK.seatmap = (containerSel, itemSel, reserve) => {
    const box = TK.$(containerSel); if (!box) return;
    const pref = () => Object.assign({ fit: true, even: true, stu: false }, (TK.get('seatview', {}) || {})[TK.id] || {});
    const setPref = (k, v) => { const all = TK.get('seatview', {}) || {}; all[TK.id] = Object.assign(pref(), { [k]: v }); TK.set('seatview', all); apply(); };
    // 把一串座標分群（差距 3% 以內算同一行／同一排），回傳 座標→第幾群
    const cluster = vals => { const u = [...new Set(vals)].sort((a, b) => a - b), map = {}; let g = -1, last = -99; u.forEach(v => { if (v - last > 3) g++; map[v] = g; last = v; }); return { map, n: g + 1 }; };
    const apply = () => {
      const lay = TK.layout(), items = TK.$$(itemSel, box), P = pref();
      let note = TK.$('.tk-seatnote', box.parentNode);
      if (!lay) { box.classList.remove('tk-seatmap', 'tk-stuview'); box.style.height = ''; items.forEach(e => { e.style.left = e.style.top = e.style.width = ''; e.style.removeProperty('--k'); }); if (note) note.remove(); return; }
      box.classList.add('tk-seatmap');
      if (!note) {
        note = TK.el('div', { class: 'tk-seatnote muted noprint' }); box.parentNode.insertBefore(note, box);
        note.addEventListener('click', e => { const b = e.target.closest('[data-sv]'); if (b) setPref(b.dataset.sv, !pref()[b.dataset.sv]); });
      }
      const top = box.getBoundingClientRect().top + scrollY, W = box.clientWidth;
      let H = Math.max(360, innerHeight - top - (reserve || 24));
      const placed = items.filter(e => lay[TK.seatNoOf(e)]), lost = items.length - placed.length;
      const P0 = placed.map(e => lay[TK.seatNoOf(e)]), xs = P0.map(p => p[0]), ys = P0.map(p => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), yMax = lost ? 76 : 90;
      // 位置：撐滿畫面；「平均擺放」時把同一行／同一排對齊並等距排開（走道的大空隙也一起平均掉）
      const cx = cluster(xs), cy = cluster(ys);
      const nx = x => P.even ? (cx.n > 1 ? 7 + cx.map[x] * 86 / (cx.n - 1) : 50) : (x1 > x0 ? 7 + (x - x0) / (x1 - x0) * 86 : 50);
      const ny = y => P.even ? (cy.n > 1 ? 13 + cy.map[y] * (yMax - 13) / (cy.n - 1) : 45) : (y1 > y0 ? 13 + (y - y0) / (y1 - y0) * (yMax - 13) : 45);
      let k = 0;
      items.forEach(e => { e.classList.remove('tk-unplaced'); const p = lay[TK.seatNoOf(e)];
        if (p) { e.style.left = nx(p[0]) + '%'; e.style.top = ny(p[1]) + '%'; }
        else { e.style.left = (5 + (k % 13) * 7.5) + '%'; e.style.top = Math.min(97, 90 + Math.floor(k / 13) * 6) + '%'; k++; e.classList.add('tk-unplaced'); } });
      // 老師視角（老師站在講台往台下看）：整張圖轉 180 度（講台在下、左右相反）；預設學生視角＝講台在上
      box.classList.toggle('tk-stuview', !!P.stu);
      if (P.stu) items.forEach(e => { e.style.left = (100 - parseFloat(e.style.left)) + '%'; e.style.top = (100 - parseFloat(e.style.top)) + '%'; });
      // 大小：試幾種格子寬度，挑「不重疊又最大」的縮放比例 → 格子盡量放大填滿畫面，不用捲動
      const pos = items.map(e => [parseFloat(e.style.left) / 100, parseFloat(e.style.top) / 100]);
      const best = h => { let bestK = 0, bestW = 150;
        for (const w of P.fit ? [100, 120, 140, 165, 190, 220, 260, 300, 350] : [150]) {
          items.forEach(e => { e.style.width = w + 'px'; });
          const ch = Math.max(...items.map(e => e.offsetHeight)); let m = P.fit ? 2.4 : 1;
          for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) {
            const dx = Math.abs(pos[i][0] - pos[j][0]) * W, dy = Math.abs(pos[i][1] - pos[j][1]) * h; m = Math.min(m, Math.max(dx / w, dy / ch) * .94); }
          m = Math.min(m, (W * .32) / w, (h * .3) / ch);
          if (m > bestK) { bestK = m; bestW = w; } }
        items.forEach(e => { e.style.width = bestW + 'px'; }); return bestK; };
      let sc = best(H);
      if (sc < .55) { H = Math.min(H * 1.8, H * .55 / Math.max(sc, .05)); sc = best(H); }   // 真的太擠才拉高、可捲動
      if (!P.fit) sc = Math.min(sc, 1);
      sc = Math.max(.35, sc);
      box.style.height = H + 'px'; items.forEach(e => e.style.setProperty('--k', sc.toFixed(3)));
      note.innerHTML = `🪑 依「${TK.esc(TK.cls())}」的座位圖（講台在${P.stu ? '下' : '上'}方）${lost ? `，${lost} 位還沒排座位（虛線，在最${P.stu ? '上' : '下'}面）` : ''}
        <button class="tk-sv ${P.stu ? 'on' : ''}" data-sv="stu">👀 ${P.stu ? '老師視角（講台在下）' : '學生視角（講台在上）'}</button>
        <button class="tk-sv ${P.even ? 'on' : ''}" data-sv="even">⚖ 平均擺放：${P.even ? '開' : '關'}</button>
        <button class="tk-sv ${P.fit ? 'on' : ''}" data-sv="fit">⛶ 放大填滿畫面：${P.fit ? '開' : '關'}</button>
        <a href="座位配置.html?back=${encodeURIComponent(location.pathname.split('/').pop())}">調整座位</a>`;
      TK.seatInfo = { k: sc, w: parseFloat(items[0] && items[0].style.width), H, even: P.even, fit: P.fit };
    };
    new MutationObserver(apply).observe(box, { childList: true });
    addEventListener('resize', apply); apply(); TK.seatApply = apply;
  };

  /* ---------- 彈窗 ---------- */
  TK.dialog = (title, html) => {
    // 彈窗可以疊在另一個彈窗上（例：名單視窗裡按「新班級」再跳出輸入框），關閉時只關最上面那個
    const m = TK.el('div', { class: 'tk-mask' }); m.style.zIndex = 100 + TK.$$('.tk-mask').length;
    m.innerHTML = `<div class="tk-dlg pop"><h3>${title}</h3>${html}</div>`;
    m.addEventListener('pointerdown', e => { if (e.target === m) TK.closeDialog(); });
    document.body.appendChild(m); return m;
  };
  TK.closeDialog = () => { const ms = TK.$$('.tk-mask'); if (ms.length) ms[ms.length - 1].remove(); };
  TK.dialogOpen = () => !!document.querySelector('.tk-mask');
  TK.ask = (title, def, multi) => new Promise(res => {
    const dlg = TK.dialog(title, (multi ? `<textarea class="inp" id="askI" rows="8"></textarea>` : `<input class="inp" style="width:100%" id="askI">`) +
      `<div class="row" style="margin-top:12px"><button class="btn" id="askOk">確定</button><button class="btn w" id="askNo">取消</button></div>`);
    const i = TK.$('#askI', dlg); i.value = def || ''; setTimeout(() => i.focus(), 30);
    TK.$('#askOk', dlg).onclick = () => { TK.closeDialog(); res(i.value.trim()); };
    TK.$('#askNo', dlg).onclick = () => { TK.closeDialog(); res(null); };
    if (!multi) i.onkeydown = e => { if (e.key === 'Enter') TK.$('#askOk', dlg).click(); };
  });
  TK.confirm = (msg) => new Promise(res => {
    const dlg = TK.dialog('請確認', `<p>${msg}</p><div class="row"><button class="btn r" id="cfY">確定</button><button class="btn w" id="cfN">取消</button></div>`);
    TK.$('#cfY', dlg).onclick = () => { TK.closeDialog(); res(true); };
    TK.$('#cfN', dlg).onclick = () => { TK.closeDialog(); res(false); };
  });
  let toastT;
  TK.toast = msg => {
    let t = document.getElementById('tkToast');
    if (!t) { t = TK.el('div', { class: 'tk-toast', id: 'tkToast' }); document.body.appendChild(t); }
    t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2200);
  };

  /* ---------- 檔案 ---------- */
  TK.download = (name, text, type) => {
    const b = new Blob([text], { type: type || 'application/json;charset=utf-8' });
    const a = TK.el('a', { href: URL.createObjectURL(b), download: name }); document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  };
  TK.csv = (name, rows) => TK.download(name, '﻿' + rows.map(r => r.map(c => { c = String(c == null ? '' : c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(',')).join('\r\n'), 'text/csv;charset=utf-8');
  TK.pickFile = accept => new Promise(res => {
    const i = TK.el('input', { type: 'file', accept: accept || '.json' });
    i.onchange = () => { const f = i.files[0]; if (!f) return res(null); const r = new FileReader(); r.onload = () => res(r.result); r.readAsText(f, 'utf-8'); };
    i.click();
  });
  TK.pickBinary = accept => new Promise(res => {
    const i = TK.el('input', { type: 'file', accept: accept || '*' });
    i.onchange = () => { const f = i.files[0]; if (!f) return res(null); f.arrayBuffer().then(buf => res({ name: f.name, buf }), () => res(null)); };
    i.click();
  });

  /* ---------- 讀 Excel（.xlsx）：不需要網路與外掛，自己解 zip（瀏覽器內建 DecompressionStream） ---------- */
  const unzip = async buf => {
    const v = new DataView(buf), u8 = new Uint8Array(buf), files = {};
    let e = -1; for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) if (v.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('不是 zip');
    let p = v.getUint32(e + 16, true); const n = v.getUint16(e + 10, true), dec = new TextDecoder();
    for (let k = 0; k < n; k++) {
      if (v.getUint32(p, true) !== 0x02014b50) break;
      const method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), off = v.getUint32(p + 42, true);
      const name = dec.decode(u8.subarray(p + 46, p + 46 + nl)); p += 46 + nl + xl + cl;
      const start = off + 30 + v.getUint16(off + 26, true) + v.getUint16(off + 28, true);
      files[name] = { method, data: u8.subarray(start, start + csize) };
    }
    return async name => {
      const f = files[name]; if (!f) return null;
      if (f.method === 0) return dec.decode(f.data);
      const s = new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return dec.decode(await new Response(s).arrayBuffer());
    };
  };
  /* 回傳 [{name:工作表名稱, rows:[[儲存格文字,...],...]}]，依活頁簿裡的工作表順序 */
  TK.readXlsx = async buf => {
    const get = await unzip(buf), xml = t => new DOMParser().parseFromString(t, 'application/xml');
    const kids = (el, tag) => Array.from(el.getElementsByTagNameNS('*', tag));
    const wb = await get('xl/workbook.xml'); if (!wb) throw new Error('不是 xlsx');
    const rels = {}, rt = await get('xl/_rels/workbook.xml.rels');
    if (rt) kids(xml(rt), 'Relationship').forEach(r => { let t = r.getAttribute('Target'); t = t.startsWith('/') ? t.slice(1) : 'xl/' + t; rels[r.getAttribute('Id')] = t.replace(/\/\.\//g, '/'); });
    const ss = [], st = await get('xl/sharedStrings.xml');
    if (st) kids(xml(st), 'si').forEach(si => ss.push(kids(si, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('')));
    const colNo = ref => { let c = 0; for (const ch of ref.replace(/\d+$/, '')) c = c * 26 + ch.charCodeAt(0) - 64; return c - 1; };
    const out = [];
    for (const sh of kids(xml(wb), 'sheet')) {
      const rid = sh.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') || sh.getAttribute('r:id');
      const t = await get(rels[rid] || ''); if (!t) continue;
      const rows = [];
      kids(xml(t), 'row').forEach(r => {
        const row = [];
        kids(r, 'c').forEach((c, i) => {
          const ty = c.getAttribute('t'), ref = c.getAttribute('r'), vv = kids(c, 'v')[0];
          let val = ty === 'inlineStr' ? kids(c, 't').map(x => x.textContent).join('') : vv ? vv.textContent : '';
          if (ty === 's') val = ss[+val] || '';
          row[ref ? colNo(ref) : i] = String(val).trim();
        });
        rows[(+r.getAttribute('r') || rows.length + 1) - 1] = Array.from(row, x => x || '');
      });
      out.push({ name: sh.getAttribute('name'), rows: Array.from(rows, x => x || []) });
    }
    return out;
  };
  /* 表格（CSV 或工作表的列）→ 名單行「座號 姓名」。
     標題列在前 5 列內找「姓名」「座號」；沒有標題時，第一個 1～3 位數字欄當座號、最後一個文字欄（不是男／女）當姓名。 */
  TK.rowsToRoster = rows => {
    rows = rows.map(r => (r || []).map(c => String(c == null ? '' : c).trim())).filter(r => r.some(Boolean));
    let h = rows.slice(0, 5).findIndex(r => r.some(c => /姓名|名字|^name$/i.test(c)));
    if (h < 0) h = rows.slice(0, 5).findIndex(r => r.some(c => /座號|號碼|座次|^no\.?$|^number$/i.test(c)));
    const head = h >= 0 ? rows[h] : [];
    const nc = head.findIndex(c => /姓名|名字|^name$/i.test(c)), sc = head.findIndex(c => /座號|號碼|座次|^no\.?$|^number$/i.test(c));
    return rows.slice(h + 1).map(r => {
      let no = sc >= 0 ? r[sc] : r.find(c => /^\d{1,3}(\.0+)?$/.test(c));
      no = no && /^\d+(\.0+)?$/.test(no) ? String(parseInt(no, 10)) : '';
      const name = nc >= 0 ? r[nc] : r.filter(c => c && !/^\d+(\.\d+)?$/.test(c) && !/^[男女]$/.test(c)).pop();
      return ((no ? no + ' ' : '') + (name || '')).trim();
    }).filter(Boolean);
  };
  /* 匯入 Excel：每個工作表＝一個班級（工作表名稱＝班級名稱）。先列出來讓老師勾選，done() 在匯入後呼叫。 */
  TK.importXlsxClasses = async done => {
    const f = await TK.pickBinary('.xlsx'); if (!f) return;
    if (!/\.xlsx$/i.test(f.name)) { TK.toast('⚠️ 請選 .xlsx 檔（舊的 .xls 請用 Excel「另存新檔」成 .xlsx）'); return; }
    let sheets; try { sheets = await TK.readXlsx(f.buf); } catch (e) { TK.toast('⚠️ 讀不到這個 Excel 檔（' + e.message + '）'); return; }
    const d = TK.rosterData();
    const list = sheets.map(s => { const lines = TK.rowsToRoster(s.rows), r = TK.parseRoster(lines); return { name: s.name.trim(), lines: TK.formatRoster(r), r, old: !!d.classes[s.name.trim()] }; });
    if (!list.length) { TK.toast('⚠️ 這個檔案沒有工作表'); return; }
    const emptyDef = Object.keys(d.classes).find(n => n === '我的班級' && !(d.classes[n] || []).filter(Boolean).length && !list.some(x => x.name === n));
    const dlg = TK.dialog('📥 匯入 Excel 建立班級', `<p class="muted">「${TK.esc(f.name)}」有 ${list.length} 個工作表，<b>每個工作表＝一個班級</b>（工作表名稱就是班級名稱）。勾選要匯入的班級：</p>
      <div class="col" style="max-height:52vh;overflow:auto">${list.map((x, i) => `<label class="pill" style="display:flex;gap:10px;align-items:flex-start;font-size:18px;text-align:left;cursor:${x.r.length ? 'pointer' : 'default'};opacity:${x.r.length ? 1 : .5}">
        <input type="checkbox" data-x="${i}" style="width:24px;height:24px;flex:0 0 auto" ${x.r.length && !x.old ? 'checked' : ''} ${x.r.length ? '' : 'disabled'}>
        <span><b>${TK.esc(x.name)}</b>　${x.r.length ? x.r.length + ' 人' : '讀不到名單'}　${x.r.length ? (x.old ? '<span style="color:#D84F6B">⚠️ 已有這個班級：勾了會取代名單（加分、點名等資料保留）</span>' : '<span style="color:#2E7D32">🆕 新班級</span>') : ''}
        <br><span class="muted" style="font-size:15px">${TK.esc(x.r.slice(0, 4).map(s => s.no + ' ' + (s.name === s.no + '號' ? '' : s.name)).join('、'))}${x.r.length > 4 ? '…' : ''}</span></span></label>`).join('')}</div>
      ${emptyDef ? '<label style="display:block;margin-top:10px;font-size:18px"><input type="checkbox" id="xlDrop" checked style="width:20px;height:20px"> 移除空白的預設班級「我的班級」</label>' : ''}
      <p class="muted" style="font-size:15px">每個工作表要有「座號」「姓名」欄（標題列可在前 5 列）；沒有標題列時，第一個數字欄當座號、最後一個文字欄當姓名。</p>
      <div class="row" style="margin-top:12px"><button class="btn" id="xlOk">📥 匯入勾選的班級</button><button class="btn w" id="xlNo">取消</button></div>`);
    TK.$('#xlNo', dlg).onclick = TK.closeDialog;
    TK.$('#xlOk', dlg).onclick = () => {
      const pick = TK.$$('[data-x]', dlg).filter(c => c.checked).map(c => list[+c.dataset.x]);
      if (!pick.length) return TK.toast('沒有勾選任何班級');
      const s = TK.rosterData();
      pick.forEach(x => { s.classes[x.name] = x.lines; });
      if (emptyDef && TK.$('#xlDrop', dlg) && TK.$('#xlDrop', dlg).checked) {
        delete s.classes[emptyDef]; if (s.layout) delete s.layout[emptyDef]; if (s.groups) delete s.groups[emptyDef];
        if (s.cur === emptyDef) s.cur = pick[0].name;
      }
      TK.rosterSave(s); TK.closeDialog();
      TK.toast('已匯入 ' + pick.length + ' 個班級：' + pick.map(x => x.name + '（' + x.r.length + ' 人）').join('、'));
      if (done) done(pick);
    };
  };

  /* ---------- 匯出／匯入（單一工具或全部） ---------- */
  TK.exportAll = () => {
    const data = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith(PREFIX)) data[k] = localStorage.getItem(k); }
    TK.download('教具備份_' + TK.today() + '.json', JSON.stringify({ app: 'tk50', kind: 'all', time: new Date().toISOString(), data }, null, 1));
  };
  TK.importJSON = (text) => {
    let o; try { o = JSON.parse(text); } catch (e) { TK.toast('⚠️ 檔案不是正確的 JSON'); return false; }
    if (!o || o.app !== 'tk50' || (!o.data && o.kind !== 'class')) { TK.toast('⚠️ 這不是教具的備份檔'); return false; }
    if (o.kind === 'all') { for (const k in o.data) if (k.startsWith(PREFIX)) localStorage.setItem(k, o.data[k]); TK.toast('已還原全部資料'); return true; }
    if (o.kind === 'class') {  // 座位配置頁匯出的「班級＋名單＋座位」
      const d = TK.get('roster', null) || { cur: o.class, classes: {} };
      d.classes[o.class] = o.roster || []; d.layout = d.layout || {}; if (o.layout && Object.keys(o.layout).length) d.layout[o.class] = o.layout; else delete d.layout[o.class];
      if (o.groups) { d.groups = d.groups || {}; d.groups[o.class] = o.groups; }
      if (!(d.classes[d.cur])) d.cur = o.class; TK.set('roster', d); TK.toast('已匯入班級「' + o.class + '」（' + (o.roster || []).length + ' 人' + (o.layout ? '＋座位' : '') + '）'); return true;
    }
    if (o.kind === 'tool') {
      if (TK.id && o.tool !== TK.id) { TK.toast('⚠️ 這是「' + (o.toolName || o.tool) + '」的資料，不是本工具的'); return false; }
      if (o.roster) { const cur = TK.get('roster', null); if (cur) { for (const c in o.roster.classes) cur.classes[c] = o.roster.classes[c]; if (o.roster.layout) { cur.layout = cur.layout || {}; for (const c in o.roster.layout) cur.layout[c] = o.roster.layout[c]; } if (o.roster.groups) { cur.groups = cur.groups || {}; for (const c in o.roster.groups) cur.groups[c] = o.roster.groups[c]; } TK.set('roster', cur); } else localStorage.setItem(PREFIX + 'roster', JSON.stringify(o.roster)); }
      // 匯入到「目前的上課班級」（把別班的資料拿來用也可以）
      localStorage.setItem(PREFIX + TK.keyFor(o.tool, TK.cls()), JSON.stringify(o.data));
      TK.toast('已匯入'); return true;
    }
    return false;
  };
  TK.dataPanel = () => {
    const dlg = TK.dialog('💾 資料（存在這台電腦的瀏覽器）', `
      <p class="muted">資料自動儲存在這台電腦。換電腦或清除瀏覽器前，請先匯出備份。</p>
      <div class="col">
        <div class="pill" style="font-size:18px">${(TK.info || {}).shared ? '本工具的資料各班共用' : '目前上課班級：' + TK.esc(TK.cls())}</div>
        <button class="btn g" id="dpExp">⬇️ 匯出本工具資料（含名單）</button>
        <button class="btn b" id="dpImp">⬆️ 匯入資料檔</button>
        <button class="btn o" id="dpRos">👥 編輯班級名單</button>
        <button class="btn w" id="dpClr">🧹 清除本工具資料</button>
      </div>`);
    TK.$('#dpExp', dlg).onclick = () => {
      const info = TK.info || {};
      TK.download(TK.id + '_' + (info.name || '工具') + (info.shared ? '' : '_' + TK.cls()) + '_' + TK.today() + '.json', JSON.stringify({ app: 'tk50', kind: 'tool', tool: TK.id, toolName: info.name, time: new Date().toISOString(), cls: TK.cls(), data: TK.get(TK.skey || TK.keyFor(TK.id, TK.cls()), {}), roster: TK.get('roster', null) }, null, 1));
    };
    TK.$('#dpImp', dlg).onclick = async () => { const t = await TK.pickFile('.json'); if (t && TK.importJSON(t)) setTimeout(() => location.reload(), 700); };
    TK.$('#dpRos', dlg).onclick = () => { TK.closeDialog(); TK.editRoster(); };
    TK.$('#dpClr', dlg).onclick = async () => { if (await TK.confirm('確定清除「' + ((TK.info || {}).name || '') + '」' + ((TK.info || {}).shared ? '' : '（' + TK.esc(TK.cls()) + '）') + '的資料？（名單不會被清除）')) { localStorage.removeItem(PREFIX + (TK.skey || TK.keyFor(TK.id, TK.cls()))); location.reload(); } };
  };

  /* ---------- 聲音 ---------- */
  let ac;
  TK.beep = (freq, dur, type, vol) => {
    try {
      ac = ac || new (window.AudioContext || window.webkitAudioContext)();
      const o = ac.createOscillator(), g = ac.createGain(); o.type = type || 'sine'; o.frequency.value = freq || 660;
      const t = ac.currentTime, d = dur || .15; g.gain.setValueAtTime(vol || .25, t); g.gain.exponentialRampToValueAtTime(.001, t + d);
      o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + d);
    } catch (e) { }
  };
  TK.ding = () => { TK.beep(880, .25); setTimeout(() => TK.beep(1320, .4), 160); };
  TK.tick = () => TK.beep(1200, .03, 'square', .08);
  TK.alarm = () => { [0, 300, 600, 1000, 1300, 1600].forEach((t, i) => setTimeout(() => TK.beep(i % 2 ? 660 : 990, .25, 'triangle', .3), t)); };
  TK.buzz = () => TK.beep(160, .35, 'sawtooth', .2);

  /* ---------- 彩帶 ---------- */
  TK.confetti = (n) => {
    const c = TK.el('canvas', { class: 'tk-confetti' }); document.body.appendChild(c);
    const W = c.width = innerWidth, H = c.height = innerHeight, x = c.getContext('2d');
    const cols = ['#FF8FAB', '#FFB74D', '#7ED9B0', '#7EC8F5', '#C3A6F5', '#FFE08A'];
    const ps = Array.from({ length: n || 140 }, () => ({ x: W / 2 + (Math.random() - .5) * W * .3, y: H * .45, vx: (Math.random() - .5) * 18, vy: -Math.random() * 18 - 6, r: Math.random() * 6 + 5, c: cols[TK.rand(6)], a: Math.random() * 6 }));
    let f = 0; (function step() {
      x.clearRect(0, 0, W, H); ps.forEach(p => { p.vy += .45; p.x += p.vx; p.y += p.vy; p.a += .2; x.fillStyle = p.c; x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); x.restore(); });
      if (++f < 150) requestAnimationFrame(step); else c.remove();
    })();
  };

  /* ---------- 全螢幕 ---------- */
  TK.fullscreen = () => { if (!document.fullscreenElement) document.documentElement.requestFullscreen && document.documentElement.requestFullscreen().catch(() => { }); else document.exitFullscreen(); };

  /* ---------- 初始化（頂端列） ---------- */
  TK.init = (opt) => {
    TK.opt = opt || {}; TK.id = TK.opt.id;
    TK.info = (window.TOOLS || []).find(t => t.id === TK.id) || { name: TK.opt.name || document.title, icon: TK.opt.icon || '🧸' };
    const cat = (window.CATS || []).find(c => c.id === TK.info.cat);
    document.title = TK.info.name + '｜教師互動教具';
    document.body.classList.add('tool');
    const top = TK.el('header', { class: 'tk-top noprint' });
    top.innerHTML = `<a class="tk-ib" href="../index.html" title="回首頁">🏠 首頁</a>
      <div class="ttl">${TK.info.icon} ${TK.esc(TK.info.name)}<small>${cat ? cat.icon + ' ' + cat.name : ''}</small></div>
      <button class="tk-ib" id="tkCls" title="切換上課班級" style="background:#FFF3C4;border-color:#FFB74D;font-weight:800">🏫 ${TK.esc(TK.cls())}</button>
      ${TK.opt.roster ? '<button class="tk-ib" id="tkRos">👥 名單</button>' : ''}
      ${TK.opt.seats ? `<a class="tk-ib" id="tkSeat" href="座位配置.html?back=${encodeURIComponent(location.pathname.split('/').pop())}">🪑 座位</a>` : ''}
      <button class="tk-ib" id="tkHelp">❓ 說明</button>
      ${TK.opt.noData ? '' : '<button class="tk-ib" id="tkData">💾 資料</button>'}
      <button class="tk-ib" id="tkFs">🖥️ 全螢幕</button>`;
    document.body.prepend(top);
    if (TK.$('#tkRos')) TK.$('#tkRos').onclick = TK.editRoster;
    TK.$('#tkCls').onclick = TK.classPicker;
    if (TK.$('#tkData')) TK.$('#tkData').onclick = TK.dataPanel;
    TK.$('#tkFs').onclick = TK.fullscreen;
    TK.$('#tkHelp').onclick = () => TK.dialog('❓ ' + TK.esc(TK.info.name), `<p>${TK.esc(TK.info.desc || '')}</p><div style="line-height:1.8">${TK.opt.help || ''}</div><button class="btn" onclick="TK.closeDialog()">知道了</button>`);
    document.addEventListener('keydown', e => { if (e.key === 'Escape') TK.closeDialog(); });
  };
})();
