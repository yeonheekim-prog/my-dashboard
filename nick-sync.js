/* Nick 앱 자동 맞추기 — 아침 루틴·단어 카드 기록을 비공개 저장소(nick-apps-data)로 맞춘다.
   마지막으로 맞춘 기록(base)과 비교해 양쪽에서 늘어난 만큼 더한다. 열쇠(토큰)는 기기에만 저장. */
(function () {
  'use strict';
  var API = 'https://api.github.com', REPO = 'yeonheekim-prog/nick-apps-data', CFG = 'nickSync_cfg';

  /* ── 도구 ── */
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function stable(x) {
    if (Array.isArray(x)) return '[' + x.map(stable).join(',') + ']';
    if (x && typeof x === 'object') return '{' + Object.keys(x).filter(function (k) { return x[k] !== undefined; }).sort()
      .map(function (k) { return JSON.stringify(k) + ':' + stable(x[k]); }).join(',') + '}';
    return JSON.stringify(x === undefined ? null : x);
  }
  function same(a, b) { return stable(a) === stable(b); }
  function obj(x) { return x && typeof x === 'object' && !Array.isArray(x) ? x : {}; }
  function n(x) { return typeof x === 'number' && isFinite(x) ? x : 0; }
  function add(b, l, r) { return Math.max(0, n(l) + n(r) - n(b)); }
  // 한쪽만 바뀌었으면 바뀐 쪽, 둘 다 바뀌었으면 이 기기
  function pick(b, l, r) { return same(l, b) ? r : l; }
  function keysOf() {
    var o = {};
    for (var i = 0; i < arguments.length; i++) Object.keys(obj(arguments[i])).forEach(function (k) { o[k] = 1; });
    return Object.keys(o);
  }
  function pickMap(b, l, r) {
    var out = {}; b = obj(b); l = obj(l); r = obj(r);
    keysOf(l, r).forEach(function (k) { var v = pick(b[k], l[k], r[k]); if (v !== undefined) out[k] = v; });
    return out;
  }
  function union(a, b) {
    var out = [];
    (a || []).concat(b || []).forEach(function (x) { if (out.indexOf(x) < 0) out.push(x); });
    return out;
  }

  /* ── 아침 루틴 합치기 ── */
  function mergeRoutine(B, L, R) {
    B = B || {}; var out = clone(L);
    out.settings = pickMap(B.settings, L.settings, R.settings);
    var drop = []; // 같은 미션을 두 곳에서 따로 체크했으면 포켓몬은 한 마리만
    var ld = obj(L.day), rd = obj(R.day);
    if (!ld.date || (rd.date && rd.date > ld.date)) out.day = clone(rd);
    else if (ld.date !== rd.date) out.day = clone(ld);
    else {
      var bd = obj(B.day); if (bd.date !== ld.date) bd = {};
      var bt = obj(bd.tasks), lt = obj(ld.tasks), rt = obj(rd.tasks);
      out.day = pickMap(bd, ld, rd);
      out.day.tasks = {};
      keysOf(lt, rt).forEach(function (k) {
        if (lt[k] && rt[k] && !bt[k] && !same(lt[k], rt[k])) {
          if (!rt[k].id && lt[k].id) out.day.tasks[k] = lt[k];
          else { out.day.tasks[k] = rt[k]; if (lt[k].id) drop.push([lt[k].id, !!lt[k].sh]); }
        } else if (lt[k] && rt[k] && !bt[k] && lt[k].id) { out.day.tasks[k] = rt[k]; drop.push([lt[k].id, !!lt[k].sh]); }
        else { var v = pick(bt[k], lt[k], rt[k]); if (v) out.day.tasks[k] = v; }
      });
      out.day.items = pickMap(bd.items, ld.items, rd.items);
      if (ld.bonus && rd.bonus && !bd.bonus) {
        if (!rd.bonus.id && ld.bonus.id) out.day.bonus = ld.bonus;
        else { out.day.bonus = rd.bonus; if (ld.bonus.id) drop.push([ld.bonus.id, true]); }
      }
      out.day.al = ld.al || rd.al;
    }
    var bx = obj(B.dex), lx = obj(L.dex), rx = obj(R.dex);
    out.dex = {};
    keysOf(lx, rx).forEach(function (id) {
      var m = Object.assign({}, rx[id], lx[id]), b = obj(bx[id]), l = obj(lx[id]), r = obj(rx[id]);
      m.c = add(b.c, l.c, r.c); m.cs = add(b.cs, l.cs, r.cs);
      if (m.c || m.cs) out.dex[id] = m;
    });
    // 최근 획득: 저쪽 목록에 이 기기에서 새로 얻은 것을 앞에 붙이고, 이 기기에서 되돌린 것은 뺀다
    var key = function (h) { return h.id + (h.sh ? 's' : ''); };
    var hist = clone(R.history || []), left = (B.history || []).map(key), fresh = [];
    (L.history || []).slice().reverse().forEach(function (h) {
      var i = left.lastIndexOf(key(h)); if (i >= 0) left.splice(i, 1); else fresh.unshift(h);
    });
    if ((L.history || []).length < 60) left.forEach(function (k) {
      for (var i = 0; i < hist.length; i++) if (key(hist[i]) === k) { hist.splice(i, 1); break; }
    });
    hist = fresh.concat(hist);
    drop.forEach(function (d) {
      var m = out.dex[d[0]];
      if (m) { var f = d[1] ? 'cs' : 'c'; m[f] = Math.max(0, n(m[f]) - 1); if (!m.c && !m.cs) delete out.dex[d[0]]; }
      for (var i = 0; i < hist.length; i++) if (String(hist[i].id) === String(d[0]) && !!hist[i].sh === d[1]) { hist.splice(i, 1); break; }
    });
    out.history = hist.slice(0, 60);
    return clone(out);
  }

  /* ── 단어 카드 합치기 ── */
  function dayNo(s) { var p = String(s || '').split('-').map(Number); return p.length === 3 && p[0] ? Date.UTC(p[0], p[1] - 1, p[2]) / 864e5 : 0; }
  function later(a, b) { return dayNo(a) >= dayNo(b) ? a : b; }
  function mergeWord(B, L, R) {
    B = B || {}; var out = Object.assign({}, clone(R), clone(L));
    var map = function (s) { var o = {}; (s.words || []).forEach(function (x) { o[x.w] = x; }); return o; };
    var bw = map(B), lw = map(L), rw = map(R);
    out.words = [];
    union((R.words || []).map(function (x) { return x.w; }), (L.words || []).map(function (x) { return x.w; })).forEach(function (w) {
      var b = bw[w], l = lw[w], r = rw[w];
      if (b && (!l || !r)) return; // 한쪽에서 지운 단어
      if (!l || !r) { out.words.push(clone(l || r)); return; }
      var m = Object.assign({}, r, l), bl = b ? b.lv : 0;
      m.lv = l.lv === bl ? r.lv : r.lv === bl ? l.lv : Math.max(l.lv, r.lv);
      m.m = b ? pick(b.m, l.m, r.m) : r.m;
      m.t = Math.min(l.t || r.t, r.t || l.t);
      out.words.push(m);
    });
    var gone = union(R.removed, L.removed), inBase = {};
    out.removed = gone.filter(function (w) { return gone.indexOf(w) >= 0; });
    (B.removed || []).forEach(function (w) { inBase[w] = 1; });
    // 새로 지운 단어는 양쪽에서 뺀다 (지운 뒤 직접 다시 넣은 단어는 남긴다)
    out.words = out.words.filter(function (x) { var k = x.w.toLowerCase(); return out.removed.indexOf(k) < 0 || inBase[k] ||
      ((L.removed || []).indexOf(k) >= 0 && lw[x.w]) || ((R.removed || []).indexOf(k) >= 0 && rw[x.w]); });

    var stars = n(L.stars) + n(R.stars) - n(B.stars);
    // 출석
    var ba = obj(B.att), la = obj(L.att), ra = obj(R.att), bn = dayNo(ba.last), ln = dayNo(la.last), rn = dayNo(ra.last);
    var total = n(la.total) + n(ra.total) - n(ba.total);
    if (ln === rn) {
      if (ln > bn) { // 같은 날 두 곳에서 출석 → 한 번만
        total--; var s = Math.min(n(la.streak), n(ra.streak)); stars -= s >= 7 ? 3 : s >= 3 ? 2 : 1;
      }
      out.att = { last: la.last, streak: Math.max(n(la.streak), n(ra.streak)), total: total };
    } else {
      var hi = ln > rn ? la : ra, lo = ln > rn ? ra : la, streak = n(hi.streak);
      if (dayNo(hi.last) - dayNo(lo.last) === 1) streak = Math.max(streak, n(lo.streak) + 1);
      out.att = { last: hi.last, streak: streak, total: total };
    }
    // 오늘의 단어
    var bd = B.daily || {}, l0 = L.daily, r0 = R.daily;
    if (l0 && r0 && l0.date === r0.date) {
      var words = r0.words.slice();
      out.daily = { date: r0.date, words: words, ok: union(r0.ok, l0.ok).filter(function (w) { return words.indexOf(w) >= 0; }), done: !!(l0.done || r0.done) };
      if (l0.done && r0.done && !(bd.date === l0.date && bd.done)) stars -= 5;
    } else if (l0 && r0) out.daily = clone(dayNo(l0.date) > dayNo(r0.date) ? l0 : r0);
    else out.daily = clone(l0 || r0);
    out.stars = Math.max(0, stars);
    // 키우는 포켓몬: 45점마다 다음 포켓몬
    var p = function (m) { m = obj(m); return n(m.line) * 45 + n(m.exp); };
    var prog = add(p(B.mon), p(L.mon), p(R.mon)), line = Math.floor(prog / 45);
    var ldx = obj(L.mon).dex || [], rdx = obj(R.mon).dex || [], dex = union(ldx, rdx);
    for (var i = 0; i < line; i++) if (dex.indexOf(i) < 0) dex.push(i);
    out.mon = { line: line, exp: prog % 45, dex: dex.sort(function (a, b) { return a - b; }) };
    // 특별 알은 번호가 안 겹치니 그대로 합치고, 한쪽에서 깨진 알은 뺀다
    out.special = union(R.special, L.special);
    out.eggs = union(R.eggs, L.eggs).filter(function (x) { return out.special.indexOf(x) < 0; });
    out.celebrated = Math.max(n(L.celebrated), n(R.celebrated));
    if (L.quizDay || R.quizDay) out.quizDay = later(L.quizDay, R.quizDay);
    out.lastReport = Math.max(n(L.lastReport), n(R.lastReport));
    return clone(out);
  }

  /* ── 저장소 읽고 쓰기 ── */
  function b64e(s) { var u = new TextEncoder().encode(s), o = ''; for (var i = 0; i < u.length; i++) o += String.fromCharCode(u[i]); return btoa(o); }
  function b64d(s) { var b = atob(s.replace(/\s/g, '')), u = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new TextDecoder().decode(u); }
  function getJSON(k) { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; } }
  function call(token, path, method, body) {
    var ctl = window.AbortController ? new AbortController() : null;
    var t = setTimeout(function () { if (ctl) ctl.abort(); }, 15000);
    return fetch(API + '/repos/' + REPO + path, { method: method || 'GET', cache: 'no-store', signal: ctl ? ctl.signal : undefined,
      headers: { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined })
      .then(function (r) {
        if (!r.ok) { var e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
        return r.json();
      }).finally(function () { clearTimeout(t); });
  }
  function errText(e) {
    return e.status === 401 ? '열쇠가 맞지 않거나 기간이 끝났어요.' : e.status === 403 || e.status === 404 ? '열쇠에 저장소 권한이 없어요.' :
      e.status ? '저장소 오류(' + e.status + ')' : '인터넷 연결을 확인해 주세요.';
  }

  /* opt: name, title, key(localStorage), get(), apply(data), merge(b,l,r), busy(), onStatus() */
  function create(opt) {
    var MK = 'nickSync_' + opt.name, FILE = '/contents/' + opt.name + '.json';
    var running = null, again = false, timer = null, status = '', dead = false;
    function token() { return getJSON(CFG).token || ''; }
    function meta() { return getJSON(MK); }
    function setMeta(m) { localStorage.setItem(MK, JSON.stringify(m)); }
    function joined() { return !!(token() && meta().on); }
    function say(s) { status = s; if (opt.onStatus) opt.onStatus(text()); }
    function text() {
      if (!joined()) return '자동 맞추기 꺼짐';
      var last = meta().last;
      return '자동 맞추기 켜짐' + (last ? ' · 마지막 ' + new Date(last).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }) : '') + (status ? ' · ' + status : '');
    }
    function pull(tk) {
      return call(tk, FILE + '?t=' + Date.now()).then(function (j) {
        if (j.content) return { sha: j.sha, doc: JSON.parse(b64d(j.content)) };
        return call(tk, '/git/blobs/' + j.sha).then(function (b) { return { sha: j.sha, doc: JSON.parse(b64d(b.content)) }; });
      }, function (e) { if (e.status === 404) return { sha: null, doc: null }; throw e; });
    }
    function once() {
      var tk = token();
      if (dead || opt.busy()) { schedule(3000); return Promise.resolve(); }
      return pull(tk).then(function (r) {
        if (dead || !joined()) return;
        if (opt.busy()) { schedule(3000); return; }
        var m = meta(), doc = r.doc, snap = clone(opt.get());
        // 올리긴 했는데 답을 못 받았던 경우: 두 번 더하지 않게 기준을 바로잡는다
        if (m.pending && doc && (doc.revs || []).indexOf(m.pending.rev) >= 0) m.base = m.pending.snap;
        if (doc) {
          var merged = m.force ? snap : opt.merge(m.base, snap, doc.data);
          if (!same(merged, snap)) opt.apply(merged);
          m.base = doc.data; delete m.pending;
          snap = clone(opt.get());
        }
        if (doc && same(snap, doc.data)) { delete m.force; m.last = Date.now(); setMeta(m); return; }
        var rev = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
        m.pending = { rev: rev, snap: snap }; setMeta(m);
        var body = { message: 'sync ' + opt.name, content: b64e(JSON.stringify({ v: 1, revs: ((doc && doc.revs) || []).concat(rev).slice(-200), data: snap })) };
        if (r.sha) body.sha = r.sha;
        return call(tk, FILE, 'PUT', body).then(function () {
          var x = meta(); if (!x.on) return;
          x.base = snap; delete x.pending; delete x.force; x.last = Date.now(); setMeta(x);
        }, function (e) { if (e.status === 409 || e.status === 422) again = true; else throw e; });
      });
    }
    function locked() {
      return navigator.locks && navigator.locks.request ? navigator.locks.request(MK, once) : once();
    }
    function sync() {
      if (!joined() || dead) return Promise.resolve();
      if (running) { again = true; return running; }
      running = locked().then(function () { say(''); }, function (e) { say('⚠️ ' + errText(e)); }).then(function () {
        running = null;
        if (again) { again = false; schedule(1000); }
      });
      return running;
    }
    function schedule(ms) { if (!joined()) return; clearTimeout(timer); timer = setTimeout(sync, ms || 2500); }

    // 같은 앱을 다른 탭에서 고쳤으면 옛 기록으로 덮지 않게 새로 연다
    window.addEventListener('storage', function (e) {
      if (e.key === opt.key && e.newValue !== e.oldValue) { dead = true; location.reload(); }
    });
    document.addEventListener('visibilitychange', function () { sync(); });
    window.addEventListener('online', function () { sync(); });
    setInterval(function () { if (!document.hidden) sync(); }, 60000);

    /* ── 연결 화면 ── */
    function open() {
      var w = document.createElement('div');
      w.setAttribute('style', 'position:fixed;inset:0;z-index:2147483646;background:rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center;padding:16px');
      var c = document.createElement('div');
      c.setAttribute('style', 'background:#fff;color:#222;border-radius:18px;padding:20px;max-width:480px;width:100%;max-height:90vh;overflow:auto;font:16px/1.6 sans-serif;text-align:left');
      w.appendChild(c); document.body.appendChild(w);
      function btn(t, fn, main) {
        var b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.onclick = fn;
        b.setAttribute('style', 'display:block;width:100%;margin-top:10px;padding:13px;border:0;border-radius:12px;font:600 16px sans-serif;background:' + (main ? '#2450c8;color:#fff' : '#e9ecf3;color:#222'));
        c.appendChild(b); return b;
      }
      function page(t, body) {
        c.innerHTML = ''; var h = document.createElement('b'); h.style.fontSize = '19px'; h.textContent = t; c.appendChild(h);
        var p = document.createElement('div'); p.style.whiteSpace = 'pre-line'; p.textContent = body || ''; c.appendChild(p); return p;
      }
      function close() { w.remove(); }
      function closeBtn() { btn('닫기', close); }
      function fail(e) { page('연결이 안 됐어요', errText(e)); btn('열쇠 다시 넣기', askToken, true); closeBtn(); }
      function askToken() {
        page('☁️ ' + opt.title + ' 자동 맞추기', 'PC에서 만든 열쇠를 붙여넣어 주세요. 이 기기에만 저장돼요.');
        var i = document.createElement('input'); i.type = 'password'; i.autocomplete = 'off'; i.placeholder = 'github_pat_…';
        i.setAttribute('style', 'width:100%;box-sizing:border-box;margin-top:10px;padding:12px;font-size:16px;border:1px solid #aaa;border-radius:10px;background:#fff;color:#222');
        c.appendChild(i);
        btn('연결', function () { var t = i.value.trim(); if (t) choose(t); }, true); closeBtn();
      }
      function start(tk, base, data, force) {
        try {
          var old = localStorage.getItem(opt.key); if (old) localStorage.setItem(MK + '_before', old); // 연결 전 기록 보관
          localStorage.setItem(CFG, JSON.stringify({ token: tk }));
          if (data) opt.apply(clone(data));
          setMeta({ on: 1, base: base, force: force ? 1 : undefined });
        } catch (e) { page('저장 공간이 부족해요', ''); closeBtn(); return; }
        page('맞추는 중…', '');
        sync().then(function () { page(status ? '연결했지만 아직 못 맞췄어요' : '연결됐어요!', text()); btn('닫기', function () { close(); if (data) location.reload(); }, true); });
      }
      function choose(tk) {
        page('확인하는 중…', '');
        call(tk, '').then(function () { return pull(tk); }).then(function (r) {
          if (!r.doc) {
            page('첫 번째 기기예요', '이 태블릿 기록을 기준으로 올릴게요.\n이 태블릿 기록: ' + opt.summary(opt.get()) + '\n\n포켓몬을 모아 온 태블릿이 맞나요?');
            btn('맞아요, 이 기록으로 시작', function () { start(tk, undefined, null); }, true); closeBtn(); return;
          }
          page('어느 기록을 쓸까요?', '올라가 있는 기록: ' + opt.summary(r.doc.data) + '\n이 태블릿 기록: ' + opt.summary(opt.get()));
          btn('올라가 있는 기록 받기 (두 번째 태블릿)', function () { start(tk, r.doc.data, r.doc.data); }, true);
          btn('이 태블릿 기록으로 바꾸기', function () {
            if (confirm('올라가 있는 기록을 이 태블릿 기록으로 바꿀까요? 다른 태블릿도 함께 바뀌어요.')) start(tk, r.doc.data, null, true);
          });
          closeBtn();
        }).catch(fail);
      }
      if (joined()) {
        page('☁️ ' + opt.title + ' 자동 맞추기', text());
        btn('지금 맞추기', function () { sync().then(function () { close(); open(); }); }, true);
        btn('이 태블릿에서 끄기', function () { if (confirm('이 앱의 자동 맞추기를 끌까요? 기록은 그대로 남아요.')) { localStorage.removeItem(MK); say(''); close(); } });
        closeBtn();
      } else if (token()) choose(token());
      else askToken();
    }
    return { sync: sync, schedule: schedule, open: open, text: text, joined: joined };
  }
  window.NickSync = { create: create, mergeRoutine: mergeRoutine, mergeWord: mergeWord, same: same };
})();
