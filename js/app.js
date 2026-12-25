(function () {
  "use strict";
  const { categories, rules } = window.TAJWEED;
  const letterWord = Object.fromEntries(window.TAJWEED.letterWords || []);   // letter -> Quran word to hear it in
  const ruleById = Object.fromEntries(rules.map(r => [r.id, r]));
  const catById = Object.fromEntries(categories.map(c => [c.id, c]));
  const KEY = "tajweed.v1";
  const app = document.getElementById("app");

  // ---------- state ----------
  function loadState() {
    // First visit: Arabic if that is the phone's main language. A saved choice always wins.
    const blank = { lang: /^ar\b/i.test(navigator.language || "") ? "ar" : "en", learned: {}, stats: {}, history: [], srs: {}, streak: { count: 0, last: null } };
    try { return Object.assign(blank, JSON.parse(localStorage.getItem(KEY)) || {}); }
    catch (e) { return blank; }
  }
  let state = loadState();
  function save() { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} }

  const t = k => I18N[state.lang][k];

  const { SITE, lessonPath, shareButton, reportForm } = window.TAJWEED_SITE;
  // "Report a mistake": opens the report form with the place filled in, or (while there is no form, see common.js)
  // a pre-filled GitHub issue on the project (needs a free GitHub account).
  const ISSUES_URL = "https://github.com/LamisIbraheem/tajweed-trainer/issues/new";
  function reportUrl(r, example) {
    const page = `${location.origin}${location.pathname}#/lesson/${r.cat}#${r.id}`;
    const form = reportForm([`${r.name.en} (${r.name.ar})`, ...(example ? [example.replace(/[{}|^]/g, "")] : []), page].join("\n"));
    if (form) return esc(form);
    const title = `Mistake in: ${r.name.en} (${r.name.ar})`;
    const body = [
      `**Rule:** ${r.name.en} / ${r.name.ar} (\`${r.id}\`)`,
      ...(example ? [`**Example / question:** ${example.replace(/[{}|^]/g, "")}`] : []),
      `**Page:** ${page}`,
      "",
      "**What is wrong? / ما الخطأ؟**",
      "",
      "",
      "**What should it be (and your source, if any)? / ما الصواب؟ (مع المصدر إن وُجد)**",
      ""
    ].join("\n");
    return `${ISSUES_URL}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  }
  const L = obj => obj[state.lang] || obj.en;
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // ---------- stats ----------
  function ruleStat(id) { return state.stats[id] || { a: 0, c: 0, recent: [] }; }
  function ruleAcc(id) {
    const s = ruleStat(id);
    if (!s.recent.length) return null;
    return s.recent.reduce((x, y) => x + y, 0) / s.recent.length;
  }
  function ruleStatus(id) {
    const s = ruleStat(id), acc = ruleAcc(id);
    if (s.a < 3) return "new";
    return acc >= 0.8 && s.recent.length >= 5 ? "mastered" : "learning";
  }
  function record(id, ok) {
    const s = ruleStat(id);
    s.a++; if (ok) s.c++;
    s.recent.push(ok ? 1 : 0); if (s.recent.length > 10) s.recent.shift();
    state.stats[id] = s;
    schedule(id, ok);
    save();
  }

  // ---------- daily review (spaced repetition) ----------
  // Each rule sits in a box 0–4. A right answer moves it up one box (at most once a day) and it comes back
  // after 1, 3, 7, 14 or 30 days; a wrong answer puts it back in box 0, due tomorrow. Every quiz answer counts.
  const INTERVALS = [1, 3, 7, 14, 30];
  const REVIEW_MAX = 10, REVIEW_NEW = 3, SECONDS_PER_QUESTION = 20;
  const dayStr = (offset = 0, from = new Date()) => { const d = new Date(from); d.setDate(d.getDate() + offset); return d.toLocaleDateString("en-CA"); };   // local YYYY-MM-DD
  const today = () => dayStr(0);
  function schedule(id, ok) {
    const s = state.srs[id], now = today();
    if (!ok) { state.srs[id] = { box: 0, due: dayStr(1), last: now }; return; }
    const box = !s ? 0 : s.last === now ? s.box : Math.min(s.box + 1, INTERVALS.length - 1);
    state.srs[id] = { box, due: dayStr(INTERVALS[box]), last: now };
  }
  function hasQuestions(r) {
    const c = catById[r.cat];
    if (c.quiz === "none") return false;
    return c.quiz === "letters" ? !!r.quizLetters : r.examples.length > 0 || !!r.trigger;
  }
  // Progress from before daily review existed: rules already practised join the schedule
  // (weak ones due today, strong ones in a few days).
  function seedSchedule() {
    let changed = false;
    rules.forEach(r => {
      if (state.srs[r.id] || !hasQuestions(r) || !ruleStat(r.id).a) return;
      const strong = (ruleAcc(r.id) || 0) >= 0.8;
      state.srs[r.id] = { box: strong ? 1 : 0, due: dayStr(strong ? 3 : 0), last: null };
      changed = true;
    });
    if (changed) save();
  }
  // Today's review: rules that are due (oldest first), plus a few studied rules that haven't been practised yet.
  function reviewItems() {
    const now = today();
    const due = rules.filter(r => hasQuestions(r) && state.srs[r.id] && state.srs[r.id].due <= now)
      .sort((a, b) => state.srs[a.id].due.localeCompare(state.srs[b.id].due) || state.srs[a.id].box - state.srs[b.id].box);
    const fresh = rules.filter(r => hasQuestions(r) && state.learned[r.id] && !state.srs[r.id]).slice(0, REVIEW_NEW);
    return [...due.slice(0, REVIEW_MAX - Math.min(fresh.length, REVIEW_NEW)), ...fresh].slice(0, REVIEW_MAX);
  }
  function nextReviewDate() {
    const dates = Object.entries(state.srs).filter(([id]) => ruleById[id] && hasQuestions(ruleById[id])).map(([, s]) => s.due).sort();
    return dates[0] || null;
  }
  function streakActive() { const s = state.streak; return s && s.count > 0 && (s.last === today() || s.last === dayStr(-1)); }
  function finishReviewDay() {
    const s = state.streak || { count: 0, last: null }, now = today();
    if (s.last === now) return;
    state.streak = { count: s.last === dayStr(-1) ? s.count + 1 : 1, last: now };
  }
  function fmtDay(d) {
    if (d <= today()) return t("todayWord");
    if (d === dayStr(1)) return t("tomorrowWord");
    return new Date(d + "T12:00:00").toLocaleDateString(state.lang === "ar" ? "ar" : undefined, { weekday: "long", day: "numeric", month: "long" });
  }

  // ---------- rendering helpers ----------
  function renderAr(text, color, opts = {}) {
    const key = text;
    let stop = false, start = false;
    if (text.endsWith("|")) { stop = true; text = text.slice(0, -1); }
    // A leading "^" marks an example read when starting (e.g. hamzat al-wasl); it comes from the start of an ayah.
    if (text.startsWith("^")) { start = true; text = text.slice(1); }
    const html = esc(text).replace(/\{([^}]*)\}/g, (_, m) => `<span class="hl" style="--c:${color}">${m}</span>`);
    const clip = AUDIO.clips[key];
    return `<span class="ar" lang="ar" dir="rtl">${html}</span>` + (stop ? ` <span class="stop" title="waqf">${t("stopBadge")}</span>` : "")
      + (start ? ` <span class="stop" title="ibtida'">${t("startBadge")}</span>` : "")
      + (clip && !opts.noPlay ? ` <button class="play" type="button" data-ex="${esc(key)}" title="${t("listen")}" aria-label="${t("listen")}">▶</button>` : "")
      + (clip && !opts.noPlay && opts.rec ? " " + recControls(key) : "")
      + (clip && opts.ref ? ` <small class="ref muted" dir="ltr">${clip[3]}</small>` : "");
  }

  // ---------- audio (al-Husary, played word-accurate from the full-ayah recording) ----------
  const AUDIO = window.TAJWEED_AUDIO || { base: "", clips: {} };
  const player = new Audio(); player.preload = "none";
  // CORS mode (everyayah allows it), so the network and the offline copy served by sw.js give the same kind of
  // response: browsers refuse to mix opaque and readable responses for one audio file.
  player.crossOrigin = "anonymous";
  let playing = null, stopTimer = null, onClipDone = null;
  function stopClip() {
    clearInterval(stopTimer); stopTimer = null; player.pause(); onClipDone = null;
    if (playing) playing.classList.remove("playing", "loading");
    playing = null;
  }
  // onDone runs only when the clip plays to its end (not when it is stopped), e.g. "compare" then plays your recording.
  function playClip(key, btn, onDone) {
    const clip = AUDIO.clips[key]; if (!clip) return;
    playSpan(clip[0], clip[1], clip[2], btn, onDone);
  }
  // Play part of one ayah recording (file = "SSSAAA.mp3"), from startMs to endMs; used by examples and Ayah practice.
  function playSpan(file, startMs, endMs, btn, onDone) {
    const wasThis = playing === btn; stopClip(); stopMine(); if (wasThis) return;   // second click stops it
    const src = AUDIO.base + file;
    playing = btn; btn.classList.add("loading"); btn.classList.remove("error");
    const start = Math.max(0, startMs / 1000 - 0.05), end = endMs / 1000 + 0.15;
    const go = () => {
      player.currentTime = start;
      player.play().then(() => {
        if (playing !== btn) return;
        btn.classList.replace("loading", "playing");
        onClipDone = onDone || null;
        stopTimer = setInterval(() => {
          if (player.currentTime >= end || player.ended) { const done = onClipDone; stopClip(); if (done) done(); }
        }, 30);
      }).catch(() => { if (playing === btn) { stopClip(); btn.classList.add("error"); btn.title = t("audioError"); } });
    };
    if (player.src !== src) {
      player.src = src;
      player.addEventListener("loadedmetadata", go, { once: true });
      player.addEventListener("error", () => { if (playing === btn) { stopClip(); btn.classList.add("error"); btn.title = t("audioError"); } }, { once: true });
      player.load();
    } else go();
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("button[data-ex]");
    if (b) { e.preventDefault(); playClip(b.dataset.ex, b); return; }
    const s = e.target.closest("button[data-file]");   // Ayah practice: a word, a rule or a whole ayah
    if (s) { e.preventDefault(); playSpan(s.dataset.file, +s.dataset.from, +s.dataset.to, s); }
  });
  window.addEventListener("hashchange", () => { stopClip(); stopMine(); stopRec(); });

  // ---------- record yourself and compare ----------
  // Recordings live only in memory (object URLs) for this visit: nothing is uploaded or saved.
  const CAN_RECORD = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
  const MAX_REC_MS = 20000;
  const MIC_ICON = `<svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>`;
  const recs = {};                 // example key -> object URL of the latest recording
  const mine = new Audio();
  let rec = null, minePlaying = null;
  function recControls(key) {
    if (!CAN_RECORD) return "";
    const k = esc(key), recording = rec && rec.key === key;
    return `<span class="rec" data-rec-key="${k}">`
      + `<button class="recbtn${recording ? " recording" : ""}" type="button" data-rec-action="rec" data-key="${k}" title="${recording ? t("recStop") : t("recordYou")}" aria-label="${recording ? t("recStop") : t("recordYou")}">${recording ? "■" : MIC_ICON}</button>`
      + (recs[key] ? `<button class="recbtn" type="button" data-rec-action="mine" data-key="${k}" title="${t("playMine")}" aria-label="${t("playMine")}">▶︎<small>${t("you")}</small></button>`
        + `<button class="recbtn" type="button" data-rec-action="cmp" data-key="${k}" title="${t("compare")}" aria-label="${t("compare")}">⇄</button>` : "")
      + `</span>`;
  }
  function refreshRec(key) {
    document.querySelectorAll(".rec").forEach(s => { if (s.dataset.recKey === key) s.outerHTML = recControls(key); });
  }
  function stopMine() {
    mine.pause();
    if (minePlaying) minePlaying.classList.remove("playing");
    minePlaying = null;
  }
  function playMine(key, btn) {
    if (!recs[key]) return;
    const wasThis = minePlaying === btn; stopClip(); stopMine(); if (wasThis) return;
    if (mine.src !== recs[key]) mine.src = recs[key];
    mine.muted = false; mine.currentTime = 0;
    minePlaying = btn; btn.classList.add("playing");
    mine.onended = () => { if (minePlaying === btn) stopMine(); };
    mine.play().catch(() => stopMine());
  }
  // A key is either an example (played by playClip) or a whole ayah: "ayah|SSSAAA.mp3|fromMs|toMs".
  function playKey(key, btn, onDone) {
    const a = key.split("|");
    if (a[0] === "ayah") playSpan(a[1], +a[2], +a[3], btn, onDone); else playClip(key, btn, onDone);
  }
  function stopRec() {
    if (!rec) return;
    clearTimeout(rec.timer);
    if (rec.mr.state !== "inactive") rec.mr.stop();   // onstop saves the recording and releases the microphone
    else { rec.stream.getTracks().forEach(tr => tr.stop()); const k = rec.key; rec = null; refreshRec(k); }
  }
  function startRec(key) {
    stopClip(); stopMine();
    if (rec) { const same = rec.key === key; stopRec(); if (same) return; }   // tapping ■ stops
    navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).then(stream => {
      const mr = new MediaRecorder(stream), chunks = [];
      mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      mr.onstop = () => {
        stream.getTracks().forEach(tr => tr.stop());
        if (chunks.length) {
          if (recs[key]) URL.revokeObjectURL(recs[key]);
          recs[key] = URL.createObjectURL(new Blob(chunks, { type: mr.mimeType || "audio/webm" }));
        }
        if (rec && rec.mr === mr) rec = null;
        refreshRec(key);
      };
      rec = { key, mr, stream, timer: setTimeout(stopRec, key.startsWith("ayah|") ? 90000 : MAX_REC_MS) };   // whole ayahs need longer
      mr.start();
      refreshRec(key);
    }).catch(() => alert(t("micDenied")));
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("button[data-rec-action]"); if (!b) return;
    e.preventDefault();
    const key = b.dataset.key;
    if (b.dataset.recAction === "rec") startRec(key);
    else if (b.dataset.recAction === "mine") playMine(key, b);
    else if (b.dataset.recAction === "cmp") {
      // al-Husary first, then you, with a short gap
      if (playing === b || minePlaying === b) { stopClip(); stopMine(); return; }
      // iPhone Safari only lets audio start from a tap, so "unlock" your recording now (muted, paused at once);
      // it then plays after al-Husary's clip ends.
      mine.src = recs[key]; mine.muted = true;
      const unlocked = mine.play();
      if (unlocked) unlocked.then(() => { mine.pause(); mine.currentTime = 0; mine.muted = false; }, () => { mine.muted = false; });
      else mine.muted = false;
      playKey(key, b, () => setTimeout(() => playMine(key, b), 400));
    }
  });
  const catColor = r => catById[r.cat].color;
  // A mushaf stop sign (the small mark printed above the text), enlarged so its shape reads clearly.
  // Drawn on a canvas and centred by the mark's measured ink, because phones place these marks at different
  // heights (iPhone Safari pushed a CSS-positioned version out of its box).
  const signMark = (r, small) => `<span class="sign-mark cc${small ? " small" : ""}" style="--c:${catColor(r)}" role="img" aria-label="${esc(r.letters)}"><canvas data-mark="${r.mark}"></canvas></span>`;
  let fontsReady = 0;
  function paintSigns(root = document) {
    root.querySelectorAll(".sign-mark canvas").forEach(cv => {
      const box = cv.parentElement, w = box.clientWidth, h = box.clientHeight;
      if (!w || !h) return;
      const dpr = window.devicePixelRatio || 1, color = getComputedStyle(box).color;
      const key = [w, h, dpr, color, fontsReady].join();
      if (cv.dataset.painted === key) return;
      cv.dataset.painted = key;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      cv.style.width = w + "px"; cv.style.height = h + "px";
      const ctx = cv.getContext("2d");
      const text = "\u00A0" + cv.dataset.mark;   // a no-break space as the base, so no dotted circle is drawn
      ctx.font = `100px "Amiri", "Traditional Arabic", "Geeza Pro", "Noto Naskh Arabic", serif`;
      ctx.direction = "rtl";
      const m = ctx.measureText(text);
      const inkW = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, inkH = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
      if (!(inkW > 0 && inkH > 0)) return;
      const scale = Math.min(cv.width * 0.72 / inkW, cv.height * 0.72 / inkH);
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.fillStyle = color;
      // put the centre of the ink box at the centre of the canvas
      const cx = cv.width / 2 / scale, cy = cv.height / 2 / scale;
      ctx.fillText(text, cx - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, cy + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    });
  }
  // Repaint when the Quran font has loaded and when the light/dark theme changes.
  if (document.fonts && document.fonts.load) document.fonts.load('40px "Amiri"', "\u00A0\u06D7").then(() => { fontsReady = 1; paintSigns(); }, () => {});
  if (window.matchMedia) { const mq = matchMedia("(prefers-color-scheme: dark)"); if (mq.addEventListener) mq.addEventListener("change", () => setTimeout(() => paintSigns(), 50)); }
  function shuffle(a) { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  function setNav(route) {
    document.querySelectorAll("nav a[data-r]").forEach(a => a.classList.toggle("active", a.dataset.r === route));
  }

  // ---------- views ----------
  function viewHome() {
    setNav("home");
    const learned = rules.filter(r => state.learned[r.id]).length;
    const mastered = rules.filter(r => ruleStatus(r.id) === "mastered").length;
    let a = 0, c = 0; Object.values(state.stats).forEach(s => { a += s.a; c += s.c; });
    const next = rules.find(r => !state.learned[r.id]);
    const weak = rules.filter(r => ruleStat(r.id).a > 0).sort((x, y) => ruleAcc(x.id) - ruleAcc(y.id)).slice(0, 4)
      .filter(r => ruleAcc(r.id) < 0.8);
    const items = reviewItems(), nextDue = nextReviewDate();
    const mins = Math.max(1, Math.round(items.length * SECONDS_PER_QUESTION / 60));
    app.innerHTML = `
      <section class="hero">
        <h1>${t("appName")}</h1>
        <p>${t("welcome")}</p>
        <div class="bismillah ar" lang="ar">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</div>
      </section>
      <section class="card review-card${items.length ? " due" : ""}">
        <div class="review-head"><h2>${t("dailyReview")}</h2>${streakActive() ? `<span class="streak">🔥 ${t("streakDays").replace("{n}", state.streak.count)}</span>` : ""}</div>
        ${items.length
          ? `<p>${t("reviewDue").replace("{n}", items.length).replace("{m}", mins)}</p>
             <div class="review-dots">${items.map(r => `<span class="dot" title="${esc(L(r.name))}" style="background:${catColor(r)}"></span>`).join("")}</div>
             <div class="row"><a class="btn" href="#/review">${t("reviewStart")}</a></div>`
          : nextDue ? `<p>${t("reviewNone").replace("{date}", fmtDay(nextDue))}</p>`
          : `<p class="muted">${t("reviewEmpty")}</p>`}
        <p class="muted small">${t("reviewHow")}</p>
      </section>
      <section class="stats">
        <div class="stat"><b>${learned}/${rules.length}</b><span>${t("rulesLearned")}</span></div>
        <div class="stat"><b>${mastered}</b><span>${t("mastered")}</span></div>
        <div class="stat"><b>${state.history.length}</b><span>${t("quizzesTaken")}</span></div>
        <div class="stat"><b>${a ? Math.round(100 * c / a) + "%" : "—"}</b><span>${t("accuracy")}</span></div>
      </section>
      <section class="grid2">
        <div class="card">
          <h2>${t("continueLearning")}</h2>
          ${next ? `<p class="muted">${t("nextLesson")}</p>
            <a class="rule-link" href="#/lesson/${next.cat}#${next.id}"><span class="dot" style="background:${catColor(next)}"></span>${esc(L(next.name))}</a>`
            : `<p>✓</p>`}
          <div class="row"><a class="btn" href="#/lessons">${t("lessons")}</a><a class="btn ghost" href="#/quiz">${t("startQuiz")}</a></div>
        </div>
        <div class="card">
          <h2>${t("weakest")}</h2>
          ${weak.length ? `<ul class="plain">${weak.map(r => `<li><a href="#/lesson/${r.cat}#${r.id}"><span class="dot" style="background:${catColor(r)}"></span>${esc(L(r.name))}</a> <span class="muted">${Math.round(100 * ruleAcc(r.id))}%</span></li>`).join("")}</ul>
            <a class="btn" href="#/quiz?mode=weak">${t("practiceWeak")}</a>` : `<p class="muted">${t("noWeak")}</p>`}
        </div>
      </section>`;
  }

  function viewLessons() {
    setNav("lessons");
    app.innerHTML = (quiz && quiz.away ? `<a class="backquiz" href="${esc(quiz.returnHash)}">${t("backToQuiz")} <span>(${t("question")} ${quiz.i + 1} ${t("of")} ${quiz.qs.length})</span></a>` : "")
      + `<h1>${t("allLessons")}</h1><section class="cats">` + categories.map(c => {
      const rs = rules.filter(r => r.cat === c.id);
      const done = rs.filter(r => state.learned[r.id]).length;
      return `<a class="cat card" href="#/lesson/${c.id}" style="--c:${c.color}">
        <h2>${esc(L(c.name))}</h2>
        <p class="muted">${esc(L(c.intro))}</p>
        <div class="bar"><i style="width:${100 * done / rs.length}%"></i></div>
        <small>${done}/${rs.length} ${t("rulesCount")}</small>
      </a>`;
    }).join("") + `</section>`;
  }

  function viewLesson(catId, focus) {
    setNav("lessons");
    const c = catById[catId]; if (!c) return viewLessons();
    const rs = rules.filter(r => r.cat === c.id);
    const idx = categories.indexOf(c), nextCat = categories[idx + 1];
    app.innerHTML = `
      ${quiz && quiz.away ? `<a class="backquiz" href="${esc(quiz.returnHash)}">${t("backToQuiz")} <span>(${t("question")} ${quiz.i + 1} ${t("of")} ${quiz.qs.length})</span></a>` : ""}
      <div class="topline"><a class="back" href="#/lessons">${t("back")}</a>${shareButton(SITE + lessonPath(state.lang, c.id), L(c.name) + " | " + t("appName"), t)}</div>
      <h1 class="cc" style="--c:${c.color}">${esc(L(c.name))}</h1>
      <p class="lead">${esc(L(c.intro))}</p>
      ${rs.map(r => `
        <article class="card rule" id="${r.id}" style="--c:${c.color}">
          <header>
            <h2>${esc(L(r.name))} <span class="ar-name ar" lang="ar">${state.lang === "en" ? esc(r.name.ar) : ""}</span></h2>
            <button class="btn small ${state.learned[r.id] ? "done" : "ghost"}" data-learn="${r.id}">${state.learned[r.id] ? t("learned") : t("markLearned")}</button>
          </header>
          <p>${esc(L(r.summary))}</p>
          <div class="kv"><span>${t("letters")}</span><span class="ar letters" lang="ar">${r.mark ? signMark(r, true) + " " : ""}${esc(r.letters)}</span></div>
          ${r.quizLetters && !r.mark ? `<div class="kv"><span>${t("hearLetters")}</span><span class="lchips">${r.quizLetters.split(" ").map(l => {
            const w = letterWord[l];
            return w && AUDIO.clips[w]
              ? `<button class="lchip ar" type="button" lang="ar" data-ex="${esc(w)}" title="${esc(w.replace(/[{}|]/g, ""))}">${esc(l)}</button>`
              : `<span class="lchip ar" lang="ar">${esc(l)}</span>`;
          }).join("")}</span></div>` : ""}
          <div class="kv"><span>${t("howTo")}</span><span class="how">${esc(L(r.how))}</span></div>
          ${r.examples.length ? `<h3>${t("examples")}</h3>
          ${CAN_RECORD && !r.noAudio ? `<p class="rec-note muted">${t("recNote")}</p>` : ""}
          <div class="examples">${r.examples.map(e => `<div class="ex">${renderAr(e, c.color, { ref: true, noPlay: r.noAudio, rec: true })}</div>`).join("")}</div>` : ""}
          <a class="report" href="${reportUrl(r)}" target="_blank" rel="noopener">⚑ ${t("reportMistake")}</a>
        </article>`).join("")}
      <div class="row">
        ${c.quiz !== "none" ? `<a class="btn" href="#/quiz?cats=${c.id}">${t("practiceCat")}</a>` : ""}
        ${nextCat ? `<a class="btn ghost" href="#/lesson/${nextCat.id}">${esc(L(nextCat.name))} →</a>` : ""}
      </div>`;
    app.querySelectorAll("[data-learn]").forEach(b => b.onclick = () => {
      const id = b.dataset.learn;
      state.learned[id] = !state.learned[id]; save();
      b.classList.toggle("done", !!state.learned[id]); b.classList.toggle("ghost", !state.learned[id]);
      b.textContent = state.learned[id] ? t("learned") : t("markLearned");
    });
    if (focus) { const el = document.getElementById(focus); if (el) { el.scrollIntoView({ block: "start" }); el.classList.add("flash"); } }
    else window.scrollTo(0, 0);
  }

  // ---------- quiz ----------
  let quiz = null;

  // Every question a rule can produce.
  function questionsFor(r) {
    // Makharij / sifat / stop signs: one question per letter ("where is it pronounced from?" / "which characteristic?").
    if (catById[r.cat].quiz === "letters") return (r.quizLetters || "").split(" ").filter(Boolean).map(l => ({ type: "sound", rule: r.id, letter: l }));
    return [
      ...r.examples.map(ex => ({ type: "ex", rule: r.id, ex })),
      ...(r.trigger ? r.trigger.letters.split(" ").map(l => ({ type: "letter", rule: r.id, prefix: r.trigger.prefix, letter: l })) : [])
    ];
  }
  const withOptions = q => Object.assign(q, { options: q.type === "sound" ? buildLetterOptions(q.rule, q.letter) : buildOptions(q.rule) });

  function buildQuestions(catIds, n, mode) {
    const pool = rules.filter(r => catIds.includes(r.cat)).flatMap(questionsFor);
    const counts = {};
    pool.forEach(q => { const k = q.rule + q.type; counts[k] = (counts[k] || 0) + 1; });
    const weight = q => {
      const acc = ruleAcc(q.rule), hasL = counts[q.rule + "letter"];
      const base = (q.type === "letter" ? 0.3 : (hasL ? 0.7 : 1)) / counts[q.rule + q.type];
      if (mode !== "weak") return base;
      return base * (acc === null ? 1.5 : 0.3 + 3 * (1 - acc));
    };
    const picked = [], used = new Set(), perRule = {};
    while (picked.length < n && used.size < pool.length) {
      let total = 0; const cands = pool.filter((q, i) => !used.has(i));
      const w = cands.map(q => { const v = weight(q) / (1 + (perRule[q.rule] || 0)); total += v; return v; });
      let x = Math.random() * total, k = 0;
      while (x > w[k] && k < w.length - 1) { x -= w[k]; k++; }
      const q = cands[k]; used.add(pool.indexOf(q)); perRule[q.rule] = (perRule[q.rule] || 0) + 1;
      picked.push(q);
    }
    return picked.map(withOptions);
  }

  // Today's review: one question per scheduled rule, in random order.
  function startReview() {
    setNav("home");
    const items = reviewItems();
    if (!items.length) { location.hash = "#/"; return; }
    const qs = shuffle(items).map(r => { const pool = questionsFor(r); return withOptions(Object.assign({}, pool[Math.floor(Math.random() * pool.length)])); });
    quiz = { cats: [...new Set(items.map(r => r.cat))], mode: "review", qs, i: 0, answers: [] };
    viewQuestion();
  }

  // Choices for a single-letter question: only rules from the same group (e.g. hams vs jahr),
  // never one that also applies to this letter, so exactly one answer is right.
  function buildLetterOptions(ruleId, letter) {
    const r = ruleById[ruleId];
    const has = x => (x.quizLetters || "").split(" ").includes(letter);
    const others = shuffle(rules.filter(x => x.cat === r.cat && x.id !== r.id && (x.group || "") === (r.group || "") && !has(x)));
    return shuffle([ruleId, ...others.slice(0, 3).map(x => x.id)]);
  }

  function buildOptions(ruleId) {
    const r = ruleById[ruleId], banned = new Set([ruleId]);
    // Avoid distractors that could also be considered correct for the same text.
    if (r.id === "idgham_g" || r.id === "idgham_shafawi") banned.add("ghunnah");
    if (r.id === "ghunnah") { banned.add("idgham_g"); banned.add("idgham_shafawi"); }
    if (r.id === "madd_arid") banned.add("madd_tabii");
    if (r.id === "madd_tabii") banned.add("madd_arid");
    // madd leen is a kind of madd 'arid; silah sughra and badal are 2-count madds like the natural madd
    if (r.id === "madd_leen") banned.add("madd_arid");
    if (r.id === "madd_arid") banned.add("madd_leen");
    if (r.id === "madd_silah" || r.id === "madd_badal") banned.add("madd_tabii");
    // Groups that describe the same text from another angle (e.g. قُل رَّبِّ is both "lam of a verb" and
    // "mutaqaribayn") list each other in exclusiveWith, so one is never offered as a wrong answer for the other.
    const clash = x => {
      const a = catById[r.cat], b = catById[x.cat];
      return (a.exclusiveWith || []).includes(b.id) || (b.exclusiveWith || []).includes(a.id);
    };
    const same = shuffle(rules.filter(x => x.cat === r.cat && !banned.has(x.id) && (x.group || "") === (r.group || "")));
    const close = shuffle((r.confusable || []).map(id => ruleById[id]).filter(x => x && !banned.has(x.id)));
    const other = shuffle(rules.filter(x => x.cat !== r.cat && !banned.has(x.id) && !catById[x.cat].quiz && !clash(x)));   // only rule groups quizzed by example
    const out = [];
    [...close, ...same, ...other].forEach(x => { if (out.length < 3 && !out.includes(x.id)) out.push(x.id); });
    return shuffle([ruleId, ...out]);
  }

  function viewQuizSetup(params) {
    setNav("quiz");
    quiz = null;   // the setup page starts a new quiz; an unfinished one is dropped (its answers are already saved)
    const quizCats = categories.filter(c => c.quiz !== "none");   // lesson-only groups (e.g. isti'adha) have no quiz
    const pre = params.get("cats") ? params.get("cats").split(",") : quizCats.map(c => c.id);
    const mode = params.get("mode") || "mixed";
    app.innerHTML = `
      <h1>${t("quizSetup")}</h1>
      <div class="card">
        <h3>${t("chooseCats")}</h3>
        <div class="chips">
          <label class="chip"><input type="checkbox" id="allc" ${quizCats.every(c => pre.includes(c.id)) ? "checked" : ""}> ${t("allCats")}</label>
          ${quizCats.map(c => `<label class="chip" style="--c:${c.color}"><input type="checkbox" name="cat" value="${c.id}" ${pre.includes(c.id) ? "checked" : ""}> ${esc(L(c.name))}</label>`).join("")}
        </div>
        <h3>${t("length")}</h3>
        <div class="chips">${[5, 10, 20].map(n => `<label class="chip"><input type="radio" name="len" value="${n}" ${n === 10 ? "checked" : ""}> ${n}</label>`).join("")}</div>
        <h3>${t("mode")}</h3>
        <div class="chips">
          <label class="chip"><input type="radio" name="mode" value="mixed" ${mode === "mixed" ? "checked" : ""}> ${t("modeMixed")}</label>
          <label class="chip"><input type="radio" name="mode" value="weak" ${mode === "weak" ? "checked" : ""}> ${t("modeWeak")}</label>
        </div>
        <h3>${t("afterAnswer")}</h3>
        <div class="chips">
          <label class="chip"><input type="checkbox" id="autonext" ${state.autoNext !== false ? "checked" : ""}> ${t("autoNext")}</label>
        </div>
        <div class="row"><button class="btn" id="begin">${t("begin")}</button></div>
      </div>`;
    const boxes = [...app.querySelectorAll("input[name=cat]")];
    app.querySelector("#allc").onchange = e => boxes.forEach(b => b.checked = e.target.checked);
    app.querySelector("#autonext").onchange = e => { state.autoNext = e.target.checked; save(); };   // also used by Daily review
    boxes.forEach(b => b.onchange = () => app.querySelector("#allc").checked = boxes.every(x => x.checked));
    app.querySelector("#begin").onclick = () => {
      const cats = boxes.filter(b => b.checked).map(b => b.value);
      if (!cats.length) return;
      const n = +app.querySelector("input[name=len]:checked").value;
      const m = app.querySelector("input[name=mode]:checked").value;
      quiz = { cats, mode: m, qs: buildQuestions(cats, n, m), i: 0, answers: [] };
      viewQuestion();
    };
  }

  function viewQuestion() {
    const q = quiz.qs[quiz.i], r = ruleById[q.rule];
    const prompt = q.type === "ayah"
      ? `<p class="qtext">${t("qAyah")}</p><div class="qar">${ayahQuestionHtml(q)}</div>`
      : q.type === "ex"
      ? `<p class="qtext">${t("qExample")}</p><div class="qar">${renderAr(q.ex, catColor(r), { noPlay: r.noAudio })}</div>`
      : q.type === "sound"
      ? `<p class="qtext">${esc(L(catById[r.cat].question))}</p><div class="qar">${r.mark
          // stop signs: the mark as printed in the mushaf, enlarged, then the ayah where it appears
          ? `${signMark(r)}<div class="qword">${renderAr(r.examples[0], catColor(r))}</div>`
          : `<div class="ar qletter cc" lang="ar" dir="rtl" style="--c:${catColor(r)}">${esc(q.letter)}</div>${
            letterWord[q.letter] ? `<div class="qword" title="${t("asIn")}">${renderAr(letterWord[q.letter], catColor(r))}</div>` : ""}`}</div>`
      : `<p class="qtext">${t("qLetterTitle")}</p><div class="qar"><span class="ar" lang="ar" dir="rtl">${esc(q.prefix)} <span class="plus">+</span> <span class="hl" style="--c:${catColor(r)}">${esc(q.letter)}</span></span></div>`;
    app.innerHTML = `
      <div class="qhead"><span>${t("question")} ${quiz.i + 1} ${t("of")} ${quiz.qs.length}</span>
        <div class="bar"><i style="width:${100 * quiz.i / quiz.qs.length}%"></i></div>
        <button class="endquiz" id="endquiz" type="button" title="${t("endQuiz")}">✕ <span>${t("endQuiz")}</span></button></div>
      <div class="card quiz">
        ${prompt}
        <div class="options">${q.options.map((id, k) => `<button class="opt" data-id="${id}"><kbd>${k + 1}</kbd> ${esc(L(ruleById[id].name))}</button>`).join("")}</div>
        <div id="fb"></div>
      </div>`;
    const last = quiz.i === quiz.qs.length - 1;
    let auto = null;   // { timer, listeners } while a right answer is counting down to the next question
    const stopAuto = paused => {
      if (!auto) return;
      clearTimeout(auto.timer); auto.listeners.abort(); auto = null;
      const nb = app.querySelector("#nextq"), hint = app.querySelector("#autohint");
      if (nb) nb.classList.remove("auto");
      if (hint) hint.textContent = paused ? t("autoPaused") : "";
    };
    const goNext = () => { stopAuto(false); stopClip(); quiz.answered = false; quiz.i++; last ? viewResults() : viewQuestion(); };
    // End quiz: keep what was answered and show the results; with nothing answered, just leave.
    app.querySelector("#endquiz").onclick = () => {
      stopAuto(false); stopClip(); stopRec();
      if (quiz.answers.length) viewResults();
      else { const back = quiz.mode === "review" ? "#/" : quiz.mode === "ayah" ? `#/practice/${quiz.surah}` : "#/quiz"; quiz = null; history.replaceState(null, "", back); route(); }
    };
    // replay: redraw an answer that was already given (coming back from a lesson): not recorded again, no auto-continue.
    const answer = (id, replay) => {
      if (quiz.answered && !replay) return; quiz.answered = true;
      const ok = id === q.rule;
      if (!replay) { record(q.rule, ok); quiz.answers.push({ q, chosen: id, ok }); }
      app.querySelectorAll(".opt").forEach(b => {
        b.disabled = true;
        if (b.dataset.id === q.rule) b.classList.add("right");
        else if (b.dataset.id === id) b.classList.add("wrongopt");
      });
      const autoOn = ok && !replay && state.autoNext !== false;
      app.querySelector("#fb").innerHTML = `
        <div class="feedback ${ok ? "ok" : "bad"}">
          <b>${ok ? t("correct") : t("wrong") + " " + t("answerWas") + ": " + esc(L(r.name))}</b>
          <p>${esc(L(r.summary))}</p>
          <div class="row"><button class="btn${autoOn ? " auto" : ""}" id="nextq" style="--auto-ms:${AUTO_NEXT_MS}ms"><span>${last ? t("finish") : t("next")}</span></button>
          <a class="btn ghost" id="openlesson" href="#/lesson/${r.cat}#${r.id}" target="_self">${t("openLesson")}</a></div>
          <p class="autohint muted small" id="autohint" aria-live="polite">${autoOn ? t("autoHint") : ""}</p>
          <a class="report" href="${reportUrl(r, q.type === "ayah" ? `${q.words} (${q.surah}:${q.a})` : q.type === "ex" ? q.ex : q.type === "sound" ? q.letter : q.prefix + " + " + q.letter)}" target="_blank" rel="noopener">⚑ ${t("reportQuestion")}</a>
        </div>`;
      const nb = app.querySelector("#nextq");
      nb.focus({ preventScroll: true });
      nb.onclick = goNext;
      // Open lesson: keep this quiz so the lesson page can offer "Back to the quiz" (to this same question).
      app.querySelector("#openlesson").onclick = () => { stopAuto(false); stopClip(); quiz.away = true; quiz.returnHash = quiz.returnHash || location.hash || "#/quiz"; };
      if (autoOn) {
        // A right answer moves on by itself after a few seconds, unless the learner interacts:
        // any tap (except Next), scrolling, playing audio or recording pauses it.
        const listeners = new AbortController(), opts = { signal: listeners.signal, passive: true };
        const pause = e => { if (!e || !e.target || !e.target.closest || !e.target.closest("#nextq")) stopAuto(true); };
        app.addEventListener("pointerdown", pause, opts);
        window.addEventListener("wheel", () => stopAuto(true), opts);
        window.addEventListener("touchmove", () => stopAuto(true), opts);
        document.addEventListener("visibilitychange", () => stopAuto(true), opts);
        window.addEventListener("hashchange", () => stopAuto(true), opts);   // never jump ahead while another page is open
        auto = { listeners, timer: setTimeout(() => { if (playing || minePlaying || rec) stopAuto(true); else goNext(); }, AUTO_NEXT_MS) };
      }
    };
    app.querySelectorAll(".opt").forEach(b => b.onclick = () => answer(b.dataset.id));
    // Coming back from a lesson to a question that was already answered: show that answer again.
    const prev = quiz.answers[quiz.answers.length - 1];
    if (quiz.answered && prev && prev.q === q) answer(prev.chosen, true);
    quiz.keyHandler = e => {
      if (e.key === "p" || e.key === "P") { stopAuto(true); const pb = app.querySelector(".qar .play"); if (pb) pb.dataset.file ? playSpan(pb.dataset.file, +pb.dataset.from, +pb.dataset.to, pb) : playClip(pb.dataset.ex, pb); return; }
      // Enter / Space = Next (when Next has focus the browser already does this, so don't do it twice)
      if (quiz.answered && (e.key === "Enter" || e.key === " ") && document.activeElement !== app.querySelector("#nextq")) { e.preventDefault(); goNext(); return; }
      const n = parseInt(e.key, 10);
      if (!quiz.answered && n >= 1 && n <= q.options.length) answer(q.options[n - 1]);
    };
  }
  const AUTO_NEXT_MS = 3000;

  function viewResults() {
    const score = quiz.answers.filter(a => a.ok).length, total = quiz.answers.length;
    const isReview = quiz.mode === "review";
    if (quiz.mode === "ayah") history.replaceState(null, "", `#/practice/${quiz.surah}`);
    if (isReview) { finishReviewDay(); history.replaceState(null, "", "#/"); }   // so a refresh or language switch doesn't start another review
    state.history.unshift(Object.assign({ date: new Date().toISOString(), score, total, cats: quiz.cats, mode: quiz.mode }, quiz.mode === "ayah" ? { surah: quiz.surah } : {}));
    state.history = state.history.slice(0, 50); save();
    const wrong = quiz.answers.filter(a => !a.ok);
    const next = isReview ? nextReviewDate() : null, left = isReview ? reviewItems().length : 0;
    app.innerHTML = `
      <h1>${isReview ? t("reviewDoneTitle") : t("results")}</h1>
      <div class="card center">
        <div class="score">${score} / ${total}</div>
        <div class="bar big"><i style="width:${100 * score / total}%"></i></div>
        ${isReview ? `<p class="streak-big">🔥 ${t("streakDays").replace("{n}", state.streak.count)}</p>
          <p class="muted">${left ? t("reviewMoreToday").replace("{n}", left) : next ? t("reviewNext").replace("{date}", fmtDay(next)) : ""}</p>` : ""}
      </div>
      <div class="card">
        <h2>${t("review")}</h2>
        ${wrong.length ? wrong.map(a => {
          const r = ruleById[a.q.rule];
          const shown = a.q.type === "ayah" ? `<span class="ar" dir="rtl">${esc(a.q.words)}</span> <small class="muted" dir="ltr">${a.q.surah}:${a.q.a}</small>`
            : a.q.type === "ex" ? renderAr(a.q.ex, catColor(r))
            : a.q.type === "sound" ? (r.mark ? signMark(r, true) : `<span class="ar" dir="rtl">${esc(a.q.letter)}</span>`)
            : `<span class="ar" dir="rtl">${esc(a.q.prefix)} + ${esc(a.q.letter)}</span>`;
          return `<div class="review-item"><div>${shown}</div>
            <div><s class="muted">${esc(L(ruleById[a.chosen].name))}</s> → <a href="#/lesson/${r.cat}#${r.id}"><b>${esc(L(r.name))}</b></a></div></div>`;
        }).join("") : `<p>${t("noMistakes")}</p>`}
      </div>
      <div class="row">${isReview
        ? (left ? `<a class="btn" href="#/review">${t("reviewContinue")}</a>` : "") + `<a class="btn${left ? " ghost" : ""}" href="#/">${t("home")}</a>`
        : quiz.mode === "ayah" ? `<a class="btn" href="#/practice/${quiz.surah}/test">${t("again")}</a><a class="btn ghost" href="#/practice/${quiz.surah}">${t("backToSurah")}</a>`
        : `<a class="btn" href="#/quiz?cats=${quiz.cats.join(",")}&mode=${quiz.mode}">${t("again")}</a>`}<a class="btn ghost" href="#/progress">${t("progress")}</a></div>`;
    quiz = null;
  }

  function viewProgress() {
    setNav("progress");
    const label = s => ({ new: t("statusNew"), learning: t("statusLearning"), mastered: t("statusMastered") }[s]);
    app.innerHTML = `
      <h1>${t("progress")}</h1>
      <div class="card">
        <h2>${t("perRule")}</h2>
        ${categories.map(c => `
          <h3 class="cc" style="--c:${c.color}">${esc(L(c.name))}</h3>
          ${rules.filter(r => r.cat === c.id).map(r => {
            const s = ruleStat(r.id), acc = ruleAcc(r.id), st = ruleStatus(r.id);
            return `<div class="prow">
              <a href="#/lesson/${c.id}#${r.id}">${state.learned[r.id] ? "✓ " : ""}${esc(L(r.name))}</a>
              <div class="bar"><i style="width:${acc === null ? 0 : 100 * acc}%;background:${c.color}"></i></div>
              <span class="pill ${st}">${label(st)}</span>
              <small class="muted">${s.a} ${t("attempts")}</small>
            </div>`;
          }).join("")}`).join("")}
      </div>
      <div class="card">
        <h2>${t("history")}</h2>
        ${state.history.length ? `<table><tbody>${state.history.map(h => `<tr>
          <td>${new Date(h.date).toLocaleString(state.lang === "ar" ? "ar" : undefined, { dateStyle: "medium", timeStyle: "short" })}</td>
          <td><b>${h.score}/${h.total}</b></td>
          <td class="muted">${h.mode === "review" ? t("dailyReview") : h.mode === "ayah" ? `${t("practice")}: ${esc(surahName(h.surah))}` : h.cats.length === categories.length ? t("allCats") : h.cats.map(id => esc(L(catById[id].name))).join("، ")}</td></tr>`).join("")}</tbody></table>`
          : `<p class="muted">${t("noHistory")}</p>`}
      </div>
      ${"caches" in window ? `<div class="card offline">
        <h2>${t("offlineTitle")}</h2>
        <p class="muted">${t("offlineIntro")}</p>
        <p id="off-status" class="off-status"></p>
        <div class="bar"><i id="off-bar" style="width:0%"></i></div>
        <div class="row">
          <button class="btn" id="off-get">${t("offlineGet")}</button>
          <button class="btn ghost" id="off-del">${t("offlineDel")}</button>
        </div>
      </div>` : ""}
      <div class="card backup">
        <h2>${t("backupTitle")}</h2>
        <p class="muted">${t("backupIntro")}</p>
        <div class="row">
          <button class="btn" id="bk-copy">${t("backupCopy")}</button>
          <button class="btn ghost" id="bk-download">${t("backupDownload")}</button>
        </div>
        <textarea id="bk-code" rows="3" spellcheck="false" dir="ltr" placeholder="${t("backupPaste")}"></textarea>
        <div class="row">
          <button class="btn" id="bk-load">${t("backupLoad")}</button>
          <label class="btn ghost" for="bk-file">${t("backupLoadFile")}</label>
          <input type="file" id="bk-file" accept=".json,.txt,application/json,text/plain" hidden>
        </div>
        <p id="bk-msg" class="bk-msg" role="status"></p>
      </div>
      <button class="btn danger" id="reset">${t("reset")}</button>`;
    if (app.querySelector("#off-get")) setupOfflineAudio();
    app.querySelector("#reset").onclick = () => {
      if (confirm(t("resetConfirm"))) { state = Object.assign(loadState(), { learned: {}, stats: {}, history: [], srs: {}, streak: { count: 0, last: null } }); save(); viewProgress(); }
    };
    const box = app.querySelector("#bk-code"), msg = app.querySelector("#bk-msg");
    const say = (k, ok) => { msg.textContent = t(k); msg.className = "bk-msg " + (ok ? "ok" : "bad"); };
    app.querySelector("#bk-copy").onclick = async () => {
      box.value = exportCode();   // set .value (not text content) so digit localisation never touches the code
      box.select();
      try { await navigator.clipboard.writeText(box.value); say("backupCopied", true); }
      catch (e) { say("backupCopyManual", true); }
    };
    app.querySelector("#bk-download").onclick = () => {
      const blob = new Blob([JSON.stringify(exportData(), null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `tajweed-progress-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      say("backupDownloaded", true);
    };
    const load = text => {
      const data = parseBackup(text);
      if (!data) return say("backupInvalid", false);
      if (!confirm(t("backupConfirm"))) return;
      Object.assign(state, data); seedSchedule(); save(); viewProgress();
      const m = app.querySelector("#bk-msg"); m.textContent = t("backupLoaded"); m.className = "bk-msg ok";
    };
    app.querySelector("#bk-load").onclick = () => load(box.value);
    app.querySelector("#bk-file").onchange = e => {
      const f = e.target.files[0]; if (!f) return;
      f.text().then(load, () => say("backupInvalid", false));
      e.target.value = "";
    };
  }

  // ---------- offline audio (Progress page) ----------
  // Saves every ayah recording the examples use into the "tajweed-audio" cache, which sw.js serves offline.
  const AUDIO_CACHE = "tajweed-audio";
  let offlineJob = null;
  function audioFiles() { return [...new Set(Object.values(AUDIO.clips).map(c => c[0]))].map(f => AUDIO.base + f); }
  function setupOfflineAudio() {
    const files = audioFiles(), status = app.querySelector("#off-status"), bar = app.querySelector("#off-bar");
    const get = app.querySelector("#off-get"), del = app.querySelector("#off-del");
    const show = (n, busy) => {
      if (!status.isConnected) return;
      status.textContent = t("offlineStatus").replace("{n}", n).replace("{total}", files.length);
      bar.style.width = (100 * n / files.length) + "%";
      get.disabled = busy || n === files.length; del.disabled = busy || n === 0;
      get.textContent = busy ? t("offlineBusy") : n === files.length ? t("offlineDone") : t("offlineGet");
      localizeDigits(status);
    };
    const count = async () => {
      const keys = await (await caches.open(AUDIO_CACHE)).keys();
      const have = new Set(keys.map(k => k.url));
      return files.filter(f => have.has(f)).length;
    };
    count().then(n => show(n, !!offlineJob));
    get.onclick = async () => {
      if (offlineJob) return;
      if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});   // ask the browser not to evict it
      offlineJob = true;
      const cache = await caches.open(AUDIO_CACHE);
      const have = new Set((await cache.keys()).map(k => k.url));
      const todo = files.filter(f => !have.has(f));
      let done = files.length - todo.length, failed = 0;
      show(done, true);
      const viaWorker = !!(navigator.serviceWorker && navigator.serviceWorker.controller);
      const worker = async () => {
        while (todo.length) {
          const f = todo.shift();
          try {
            if (viaWorker) { const r = await fetch(f + "?dl=1", { mode: "cors" }); if (!r.ok) throw 0; }   // sw.js saves it
            else { const r = await fetch(f, { mode: "cors" }); if (!r.ok) throw 0; await cache.put(f, r); }
            done++;
          } catch (e) { failed++; }
          show(done, true);
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);
      offlineJob = null;
      show(await count(), false);
      if (failed && status.isConnected) { status.textContent += " " + t("offlineFailed"); }
    };
    del.onclick = async () => {
      if (offlineJob || !confirm(t("offlineDelConfirm"))) return;
      await caches.delete(AUDIO_CACHE);
      show(0, false);
    };
  }

  // ---------- backup (export / import) ----------
  function exportData() {
    return { app: "tajweed-trainer", v: 1, saved: new Date().toISOString(), learned: state.learned, stats: state.stats, history: state.history, srs: state.srs, streak: state.streak };
  }
  function exportCode() {
    const bytes = new TextEncoder().encode(JSON.stringify(exportData()));
    let bin = ""; bytes.forEach(b => bin += String.fromCharCode(b));
    return "TJW1." + btoa(bin);
  }
  // Accepts a downloaded JSON file or a copied code. Returns clean {learned, stats, history} or null.
  function parseBackup(text) {
    try {
      text = String(text || "").trim();
      if (!text.startsWith("{")) {
        const b64 = text.replace(/^TJW1\./, "").replace(/\s+/g, "");
        text = new TextDecoder().decode(Uint8Array.from(atob(b64), ch => ch.charCodeAt(0)));
      }
      const d = JSON.parse(text);
      if (!d || d.app !== "tajweed-trainer") return null;
      const isObj = o => o && typeof o === "object" && !Array.isArray(o);
      const num = x => Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0;
      const learned = {}, stats = {};
      if (isObj(d.learned)) for (const id in d.learned) if (ruleById[id] && d.learned[id]) learned[id] = true;
      if (isObj(d.stats)) for (const id in d.stats) {
        const s = d.stats[id];
        if (!ruleById[id] || !isObj(s)) continue;
        const recent = Array.isArray(s.recent) ? s.recent.slice(-10).map(x => x ? 1 : 0) : [];
        stats[id] = { a: num(s.a), c: Math.min(num(s.c), num(s.a)), recent };
      }
      const history = (Array.isArray(d.history) ? d.history : [])
        .filter(h => isObj(h) && !isNaN(new Date(h.date)) && Array.isArray(h.cats))
        .map(h => ({ date: h.date, score: num(h.score), total: num(h.total), cats: h.cats.filter(id => catById[id]), mode: ["weak", "review", "ayah"].includes(h.mode) ? h.mode : "mixed", ...(h.mode === "ayah" ? { surah: num(h.surah) } : {}) }))
        .filter(h => h.total > 0 && h.cats.length).slice(0, 50);
      // Daily review schedule and streak (absent in backups made before daily review existed).
      const isDay = x => typeof x === "string" && /^\d{4}-\d{2}-\d{2}$/.test(x);
      const srs = {};
      if (isObj(d.srs)) for (const id in d.srs) {
        const s = d.srs[id];
        if (ruleById[id] && isObj(s) && isDay(s.due)) srs[id] = { box: Math.min(num(s.box), INTERVALS.length - 1), due: s.due, last: isDay(s.last) ? s.last : null };
      }
      const streak = isObj(d.streak) && isDay(d.streak.last) ? { count: num(d.streak.count), last: d.streak.last } : { count: 0, last: null };
      return { learned, stats, history, srs, streak };
    } catch (e) { return null; }
  }

  // ---------- printable copy for teacher review ----------
  function viewPrint() {
    setNav("");
    const both = (o, cls = "") => `<p class="pr-en ${cls}" lang="en" dir="ltr">${esc(o.en)}</p><p class="pr-ar ar ${cls}" lang="ar" dir="rtl">${esc(o.ar)}</p>`;
    const box = `<div class="pr-review"><span>☐ ${t("printOk")}</span><span>☐ ${t("printFix")}</span><div class="pr-notes">${t("printNotes")}</div></div>`;
    app.innerHTML = `
      <div class="print-page">
        <div class="no-print row"><button class="btn" id="doprint">${t("printBtn")}</button><a class="btn ghost" href="#/lessons">${t("back")}</a></div>
        <h1>${t("printTitle")}</h1>
        <p>${t("printIntro")}</p>
        <p class="muted">${t("printRef")} <bdi class="ar" lang="ar">غاية المريد في علم التجويد، عطية قابل نصر</bdi> · <bdi dir="ltr">${esc(new Date().toISOString().slice(0, 10))}</bdi></p>
        <p class="pr-sign">${t("reviewer")} ____________________ &nbsp; ${t("reviewDate")} ____________</p>
        ${categories.map(c => `
          <section class="pr-cat">
            <h2 class="cc" style="--c:${c.color}">${esc(c.name.en)} · <span class="ar" lang="ar">${esc(c.name.ar)}</span></h2>
            ${both(c.intro, "muted")}
            ${rules.filter(r => r.cat === c.id).map((r, i) => `
              <article class="pr-rule" style="--c:${c.color}">
                <h3>${i + 1}. ${esc(r.name.en)} · <span class="ar" lang="ar">${esc(r.name.ar)}</span></h3>
                ${both(r.summary)}
                <p><b>${t("letters")}:</b> <span class="ar" lang="ar">${r.mark ? signMark(r, true) + " " : ""}${esc(r.letters)}</span></p>
                ${both(r.how, "how")}
                <div class="pr-ex">${r.examples.map(e => `<span class="ex">${renderAr(e, c.color, { ref: true, noPlay: true })}</span>`).join("")}</div>
                ${box}
              </article>`).join("")}
          </section>`).join("")}
      </div>`;
    app.querySelector("#doprint").onclick = () => window.print();
  }

  // ---------- ayah practice: real ayahs, colour-coded ----------
  // Text and rule labels come from quran.com's tajweed Uthmani text (js/ayahs.js, built by tools/ayah_data.pl).
  // Each label is shown in the colour of the lesson group it belongs to; tapping it explains the rule.
  const SURAHS = window.TAJWEED_AYAHS || [];
  // A mark (haraka, madd sign ٓ, Quranic sign) must stay in the same span as the letter it sits on: in جَآءَ the data
  // puts ٓ with the hamza, and some phones (iPhone) then draw the madd sign over the hamza.
  SURAHS.forEach(s => s.ayahs.forEach(ay => ay.w.forEach(w => {
    for (let i = 1; i < w.s.length; i++) {
      const m = w.s[i][0].match(/^[\u064B-\u065F\u0670\u06D6-\u06E4\u06E7-\u06ED]+/);   // not the small و / ي (silah), which are letters
      // A part that is only a mark (the dagger alif of صِرَٰطَ) goes back with its letter too: phones don't draw a mark
      // that is split from its letter (it was invisible on iPhone). It loses its colour, but the word reads right.
      if (m && m[0] === w.s[i][0] && w.s[i][2]) (ay.partial = ay.partial || []).push(w.s[i][2]);   // this rule is no longer fully marked: not asked in Test me
      if (m) { w.s[i - 1][0] += m[0]; w.s[i][0] = w.s[i][0].slice(m[0].length); }
    }
    w.s = w.s.filter(x => x[0]);
  })));
  // ۞ (hizb) before a word and ۩ (sajdah) after it: shown, but not part of the word
  const withSigns = (w, html) => (w.pre ? `<span class="qsign">${w.pre}</span> ` : "") + html + (w.post ? ` <span class="qsign">${w.post}</span>` : "");
  const PRACTICE_RULES = {
    ham_wasl:            { cat: "wasl",     en: "Hamzat al-Wasl",              ar: "همزة الوصل",
      note: { en: "Pronounced only when you start from this word; dropped when joining.", ar: "تُنطق عند البدء بالكلمة وتسقط عند الوصل." } },
    laam_shamsiyah:      { rule: "lam_shamsiyyah" },
    madda_normal:        { rule: "madd_tabii", en: "Natural madd (2 counts)", ar: "مد طبيعي (حركتان)" },
    madda_obligatory:    { cat: "madd",     en: "Madd of 4 or 5 counts (muttasil or munfasil)", ar: "مد بمقدار أربع أو خمس حركات (متصل أو منفصل)",
      note: { en: "A madd letter followed by a hamza, in the same word (muttasil) or the next word (munfasil). In Hafs via ash-Shatibiyyah both take 4 or 5 counts, the same length.", ar: "حرف مد بعده همز في الكلمة نفسها (متصل) أو في الكلمة التالية (منفصل)، ويُمدّان عند حفص من طريق الشاطبية أربعًا أو خمسًا بمقدار واحد." } },
    madda_permissible:   { rule: "madd_arid", en: "Madd 'arid lis-sukun (2, 4 or 6)", ar: "مد عارض للسكون (٢ أو ٤ أو ٦)" },
    madda_necessary:     { rule: "madd_lazim" },
    qalaqah:             { cat: "qalqalah", en: "Qalqalah", ar: "القلقلة",
      note: { en: "A qalqalah letter (ق ط ب ج د) with sukun: bounce it. Stronger when you stop on it.", ar: "حرف قلقلة (ق ط ب ج د) ساكن: يُقلقل، وتكون أقوى عند الوقف عليه." } },
    ikhafa:              { rule: "ikhfa" },
    ikhafa_shafawi:      { rule: "ikhfa_shafawi" },
    idgham_shafawi:      { rule: "idgham_shafawi" },
    iqlab:               { rule: "iqlab" },
    idgham_ghunnah:      { rule: "idgham_g" },
    idgham_wo_ghunnah:   { rule: "idgham_ng" },
    idgham_mutajanisayn: { rule: "mutajanisayn" },
    idgham_mutaqaribayn: { rule: "mutaqaribayn" },
    ghunnah:             { rule: "ghunnah" },
    slnt:                { silent: true, en: "Silent letter", ar: "حرف لا يُنطق",
      note: { en: "Written in the mushaf but not pronounced.", ar: "يُكتب في المصحف ولا يُنطق." } }
  };
  // Colours follow the printed colour-coded tajweed mushaf, so each kind of rule is clearly different
  // (CSS variables --k-<key>, with separate light and dark shades). The legend uses the same keys, in this order.
  const PRACTICE_KEYS = {
    lazim:       { en: "Madd lazim: 6",            ar: "مد لازم: ٦ حركات" },
    obligatory:  { en: "Madd of 4 or 5",            ar: "مد ٤ أو ٥ حركات" },
    permissible: { en: "Madd 'arid: 2, 4 or 6",     ar: "مد عارض: ٢ أو ٤ أو ٦" },
    normal:      { en: "Natural madd: 2",           ar: "مد طبيعي: حركتان" },
    ghunnah:     { en: "Ghunnah / idgham with ghunnah", ar: "غنة / إدغام بغنة" },
    ikhfa:       { en: "Ikhfa",                     ar: "إخفاء" },
    iqlab:       { en: "Iqlab",                     ar: "إقلاب" },
    qalqalah:    { en: "Qalqalah",                  ar: "قلقلة" },
    silent:      { en: "Not pronounced",            ar: "لا يُنطق" }
  };
  const PRACTICE_KEY_OF = {
    madda_necessary: "lazim", madda_obligatory: "obligatory", madda_permissible: "permissible", madda_normal: "normal",
    ghunnah: "ghunnah", idgham_ghunnah: "ghunnah", idgham_shafawi: "ghunnah",
    ikhafa: "ikhfa", ikhafa_shafawi: "ikhfa", iqlab: "iqlab", qalaqah: "qalqalah",
    ham_wasl: "silent", laam_shamsiyah: "silent", slnt: "silent", idgham_wo_ghunnah: "silent",
    idgham_mutajanisayn: "silent", idgham_mutaqaribayn: "silent"
  };
  function practiceInfo(cls) {
    const p = PRACTICE_RULES[cls] || { silent: true, en: cls, ar: cls };
    const r = p.rule && ruleById[p.rule];
    const catId = r ? r.cat : p.cat;
    const key = PRACTICE_KEY_OF[cls] || "silent";
    return {
      name: p[state.lang] || (r ? L(r.name) : cls),
      text: p.note ? L(p.note) : r ? L(r.summary) : "",
      key, color: `var(--k-${key})`,
      link: r ? `#/lesson/${r.cat}#${r.id}` : catId ? `#/lesson/${catId}` : null
    };
  }
  const surahName = n => { const s = SURAHS.find(x => x.n === n); return s ? (state.lang === "ar" ? "سورة " + s.ar : s.en) : ""; };
  const practiceHidden = new Set();   // colour keys switched off (for this visit)

  // ----- "Test me": which lesson rule a coloured part is, worked out from the ayah where quran.com's label is broader.
  const MARKS = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;   // harakat, Quranic marks, tatweel
  const HAMZA = /^[\u0621\u0623\u0625\u0624\u0626]/;
  function practiceRuleFor(cls, ay, wis, text, run) {
    // the first word of the part, split around the part: letters before it and after it
    const segs = ay.w[wis[0]].s, i = segs.findIndex(x => x[2] === run);
    const before = segs.slice(0, i).map(x => x[0]).join(""), word = segs.map(x => x[0]).join("");
    const after = segs.slice(i + 1).map(x => x[0]).join("").replace(MARKS, "");
    const prev = before.replace(MARKS, "").slice(-1);   // the letter just before the part
    if (/[\u06E5\u06E6]/.test(text) && prev === "\u0647" && cls.startsWith("madda_")) return "madd_silah";   // small و / ي after the ha of the pronoun
    if (cls === "madda_normal" && /[\u0621\u0623\u0625\u0624\u0626]/.test(prev)) return "madd_badal";   // hamza, then a madd letter (إِۦلَـٰفِهِمْ)
    switch (cls) {
      // kubra only when the letter ends the ayah (the reader stops on it); inside the last word it is sughra (ٱلْأَبْتَرُ)
      case "qalaqah": return wis[wis.length - 1] === ay.w.length - 1 && !after ? "qalqalah_kubra" : "qalqalah_sughra";
      case "madda_obligatory":
        if (/^(\u064A|\u0647)\u064E\u0640?\u0670/.test(word) && !before.replace(MARKS, "").slice(1)) return "madd_munfasil";   // يَـٰٓأَيُّهَا، هَـٰٓؤُلَآءِ: the opening يا / ها is its own word
        return HAMZA.test(after) ? "madd_muttasil" : "madd_munfasil";
      case "madda_permissible": return /\u064E[\u0648\u064A]/.test((before.slice(-1) + text).replace(/[\u0652\u06E1]/g, "")) ? "madd_leen" : "madd_arid";   // aw / ay before the last letter = leen
      case "ham_wasl": case "slnt": return null;   // the data doesn't say which rule; not asked
      default: { const p = PRACTICE_RULES[cls]; return p && p.rule && ruleById[p.rule] ? p.rule : null; }
    }
  }
  // Every coloured part of a surah that can be asked about: one entry per rule occurrence (a run may span two words).
  function practiceItems(s) {
    const items = [];
    for (const ay of s.ayahs) {
      const runs = {};
      ay.w.forEach((w, wi) => w.s.forEach(([txt, cls, run]) => {
        if (!cls) return;
        const r = runs[run] || (runs[run] = { cls, wis: [], text: "" });
        if (!r.wis.includes(wi)) r.wis.push(wi);
        r.text += txt;
      }));
      for (const [run, r] of Object.entries(runs)) {
        if ((ay.partial || []).includes(+run)) continue;
        if (!r.text.replace(/[\u064B-\u065F\u0670\u06D6-\u06E4\u06E7-\u06ED]/g, "")) continue;   // only a mark (the dagger alif of صِرَٰطَ): can't be underlined, not asked
        const rule = practiceRuleFor(r.cls, ay, r.wis, r.text, +run);
        if (!rule) continue;
        items.push({ type: "ayah", rule, surah: s.n, a: ay.a, run: +run, wis: r.wis,
          from: ay.w[r.wis[0]].t[0], to: ay.w[r.wis[r.wis.length - 1]].t[1], file: ay.f,
          words: r.wis.map(i => ay.w[i].s.map(x => x[0]).join("")).join(" ") });
      }
    }
    return items;
  }
  // Pick up to n questions, spread over as many different rules as possible.
  function startAyahTest(n) {
    const s = SURAHS.find(x => x.n === n); if (!s) return viewPractice();
    const byRule = {};
    shuffle(practiceItems(s)).forEach(it => (byRule[it.rule] = byRule[it.rule] || []).push(it));
    const picked = [], lists = shuffle(Object.values(byRule));
    while (picked.length < 10 && lists.some(l => l.length)) lists.forEach(l => { if (l.length && picked.length < 10) picked.push(l.shift()); });
    if (!picked.length) return viewSurah(n);
    quiz = { cats: [...new Set(picked.map(q => ruleById[q.rule].cat))], mode: "ayah", surah: n, qs: shuffle(picked).map(withOptions), i: 0, answers: [] };
    viewQuestion();
  }
  // The ayah of a test question, with the asked part underlined and no colours.
  function ayahQuestionHtml(q) {
    const s = SURAHS.find(x => x.n === q.surah), ay = s.ayahs.find(x => x.a === q.a);
    const words = ay.w.map(w => withSigns(w, w.s.map(([txt, , run]) => run === q.run ? `<span class="qmark">${esc(txt)}</span>` : esc(txt)).join(""))).join(" ");
    return `<p class="ayah-text qayah" lang="ar" dir="rtl">${words} <span class="ayah-end">﴿${String(q.a).replace(/\d/g, d => AR_DIGITS[d])}﴾</span></p>
      <div class="ayah-tools"><button class="play" type="button" data-file="${q.file}" data-from="${q.from}" data-to="${q.to}" title="${t("listen")}" aria-label="${t("listen")}">▶</button>
        <small class="muted">${esc(surahName(q.surah))} <span dir="ltr">${q.surah}:${q.a}</span></small></div>`;
  }

  function viewPractice() {
    setNav("practice");
    app.innerHTML = `
      <h1>${t("practiceTitle")}</h1>
      <p class="lead">${t("practiceIntro")}</p>
      <section class="surahs">${SURAHS.map(s => `
        <a class="card surah" href="#/practice/${s.n}">
          <span class="surah-n">${s.n}</span>
          <span class="surah-names"><b class="ar" lang="ar">${esc(s.ar)}</b><small class="muted">${esc(s.en)} · ${esc(s.tr)}</small></span>
          <span class="muted small">${s.ayahs.length} ${t("ayahsWord")}</span>
        </a>`).join("")}</section>
      <p class="muted small">${t("practiceSource")}</p>`;
  }

  function viewSurah(n) {
    setNav("practice");
    const s = SURAHS.find(x => x.n === n); if (!s) return viewPractice();
    const used = new Set();   // colour keys used in this surah, for the legend
    const ayahHtml = s.ayahs.map(ay => {
      const words = ay.w.map((w, wi) => {
        const segs = w.s.map(([txt, cls, run]) => {
          if (!cls) return esc(txt);
          const info = practiceInfo(cls); used.add(info.key);
          return `<span class="tj${practiceHidden.has(info.key) ? " off" : ""}" style="--c:${info.color}" data-c="${cls}" data-g="${info.key}" data-run="${ay.a}-${run}">${esc(txt)}</span>`;
        }).join("");
        return withSigns(w, `<span class="w" data-a="${ay.a}" data-w="${wi}">${segs}</span>`);
      }).join(" ");
      const first = ay.w[0].t, lastW = ay.w[ay.w.length - 1].t;
      return `<div class="ayah" id="ayah-${ay.a}">
          <p class="ayah-text" lang="ar" dir="rtl">${words} <span class="ayah-end">﴿${String(ay.a).replace(/\d/g, d => AR_DIGITS[d])}﴾</span></p>
          <div class="ayah-tools"><button class="play" type="button" data-file="${ay.f}" data-from="${first[0]}" data-to="${lastW[1]}" title="${t("playAyah")}" aria-label="${t("playAyah")}">▶</button>
            ${recControls(`ayah|${ay.f}|${first[0]}|${lastW[1]}`)}
            <small class="muted" dir="ltr">${s.n}:${ay.a}</small></div>
        </div>`;
    }).join("");
    const legend = Object.keys(PRACTICE_KEYS).filter(k => used.has(k)).map(k =>
      `<label class="chip legend" style="--c:var(--k-${k})"><input type="checkbox" data-legend="${k}" ${practiceHidden.has(k) ? "" : "checked"}> <span class="dot" style="background:var(--k-${k})"></span>${esc(L(PRACTICE_KEYS[k]))}</label>`
    ).join("");
    app.innerHTML = `
      <div class="topline"><a class="back" href="#/practice">${t("back")}</a>${shareButton(`${SITE}/#/practice/${s.n}`, `${state.lang === "ar" ? "سورة " + s.ar : s.en} | ${t("practiceTitle")}`, t)}</div>
      <h1 class="surah-title"><span class="ar" lang="ar">سورة ${esc(s.ar)}</span> <small class="muted">${esc(s.en)}</small></h1>
      <p class="muted small">${t("practiceTapHint")}</p>
      <div class="card testme"><div><b>${t("testMeTitle")}</b><p class="muted small">${t("testMeText")}</p></div><a class="btn" href="#/practice/${s.n}/test">${t("testMe")}</a></div>
      <div class="chips legend-row">${legend}</div>
      <div class="card mushaf">
        ${n !== 1 && n !== 9 ? `<p class="basmala ar" lang="ar">بِسْمِ ٱللَّهِ ٱلرَّحْمَـٰنِ ٱلرَّحِيمِ</p>` : ""}
        ${ayahHtml}
      </div>
      <p class="muted small">${t("practiceSource")}</p>
      <div class="rulesheet" id="rulesheet" hidden></div>`;

    app.querySelectorAll("[data-legend]").forEach(cb => cb.onchange = () => {
      const g = cb.dataset.legend;
      cb.checked ? practiceHidden.delete(g) : practiceHidden.add(g);
      app.querySelectorAll(`.tj[data-g="${g}"]`).forEach(el => el.classList.toggle("off", !cb.checked));
    });

    const sheet = app.querySelector("#rulesheet");
    const closeSheet = () => { sheet.hidden = true; app.querySelectorAll(".tj.active, .w.active").forEach(el => el.classList.remove("active")); };
    // Tap a coloured part: explain the rule and offer to hear it. Tap any other word: hear that word.
    app.querySelector(".mushaf").addEventListener("click", e => {
      const tj = e.target.closest(".tj"), w = e.target.closest(".w");
      if (!w) return;
      const ay = s.ayahs.find(x => x.a === +w.dataset.a);
      if (!tj || tj.classList.contains("off")) {
        closeSheet(); w.classList.add("active");
        const t0 = ay.w[+w.dataset.w].t;
        playSpan(ay.f, t0[0], t0[1], w);   // the word itself shows that it's playing
        return;
      }
      closeSheet();
      const parts = [...app.querySelectorAll(`.tj[data-run="${tj.dataset.run}"]`)];
      parts.forEach(p => p.classList.add("active"));
      // the words this rule covers (one word, or two when it crosses into the next word)
      const wis = [...new Set(parts.map(p => +p.closest(".w").dataset.w))].sort((a, b) => a - b);
      const from = ay.w[wis[0]].t[0], to = ay.w[wis[wis.length - 1]].t[1];
      const words = wis.map(i => ay.w[i].s.map(x => x[0]).join("")).join(" ");
      const info = practiceInfo(tj.dataset.c);
      sheet.innerHTML = `
        <button class="sheet-x" type="button" aria-label="${t("close")}">✕</button>
        <div class="sheet-head"><span class="dot" style="background:${info.color}"></span><b>${esc(info.name)}</b></div>
        <p class="sheet-word ar" lang="ar" dir="rtl">${esc(words)} <button class="play" type="button" data-file="${ay.f}" data-from="${from}" data-to="${to}" title="${t("listen")}" aria-label="${t("listen")}">▶</button></p>
        <p>${esc(info.text)}</p>
        <div class="row">${info.link ? `<a class="btn small" href="${info.link}">${t("openLesson")}</a>` : ""}
          <a class="report" href="${reportPracticeUrl(s, ay.a, words, info.name)}" target="_blank" rel="noopener">⚑ ${t("reportMistake")}</a></div>`;
      sheet.hidden = false;
      sheet.querySelector(".sheet-x").onclick = closeSheet;
    });
  }
  function reportPracticeUrl(s, a, words, rule) {
    const form = reportForm([`${s.en} (${s.ar}) ${s.n}:${a}`, words, rule, `${location.origin}${location.pathname}#/practice/${s.n}`].join("\n"));
    if (form) return esc(form);
    const title = `Ayah practice: ${s.en} ${s.n}:${a}`;
    const body = [`**Ayah:** ${s.en} (${s.ar}) ${s.n}:${a}`, `**Word(s):** ${words}`, `**Shown as:** ${rule}`,
      `**Page:** ${location.origin}${location.pathname}#/practice/${s.n}`, "", "**What is wrong? / ما الخطأ؟**", "", ""].join("\n");
    return `${ISSUES_URL}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
  }

  // ---------- router ----------
  function route() {
    const h = location.hash.slice(1) || "/";
    const [pathPart, focus] = h.split("#");
    const [path, qs] = pathPart.split("?");
    const params = new URLSearchParams(qs || "");
    const parts = path.split("/").filter(Boolean);
    // A quiz survives a trip to the lessons ("Open lesson" under an answer) and resumes at the same question;
    // going anywhere else ends it.
    if (quiz && quiz.away) {
      // back at the quiz's own address (our "Back to the quiz" bar, or the browser's / phone's Back button)
      if ((location.hash || "#/") === quiz.returnHash) { quiz.away = false; viewQuestion(); countPage("#/" + parts.join("/")); return; }
      if (parts[0] !== "lesson" && parts[0] !== "lessons") quiz = null;
    } else if (quiz && parts[0] !== "quiz" && parts[0] !== "review") quiz = null;
    if (parts[0] === "lessons") viewLessons();
    else if (parts[0] === "lesson") viewLesson(parts[1], focus);
    else if (parts[0] === "quiz") viewQuizSetup(params);
    else if (parts[0] === "progress") viewProgress();
    else if (parts[0] === "print") viewPrint();
    else if (parts[0] === "review") startReview();
    else if (parts[0] === "practice") parts[2] === "test" ? startAyahTest(+parts[1]) : parts[1] ? viewSurah(+parts[1]) : viewPractice();
    else viewHome();
    if (!focus) window.scrollTo(0, 0);
    countPage("#/" + parts.join("/"));
  }

  // ---------- visitor counter (GoatCounter) ----------
  // The site uses #/ routes, which GoatCounter can't see on its own, so each page is counted here
  // as e.g. /tajweed-trainer/#/lesson/noon (quiz settings and scroll targets are left out).
  // GoatCounter itself ignores localhost, so local testing isn't counted.
  let lastCounted = null, pendingPage = null;
  function countPage(page) {
    const path = location.pathname + page;
    const gc = window.goatcounter;
    if (!gc || !gc.count) { pendingPage = path; return; }   // script not loaded yet
    if (path === lastCounted) return;
    lastCounted = path;
    try { gc.count({ path, title: document.title }); } catch (e) { /* counting must never break the app */ }
  }
  window.addEventListener("load", () => { if (pendingPage) { const p = pendingPage; pendingPage = null; countPage(p.slice(location.pathname.length)); } });

  // In Arabic, show Arabic-Indic digits (٠١٢…) and the Arabic percent sign in all rendered text.
  const AR_DIGITS = "٠١٢٣٤٥٦٧٨٩";
  function localizeDigits(root) {
    if (state.lang !== "ar") return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (/[0-9%]/.test(n.nodeValue)) n.nodeValue = n.nodeValue.replace(/[0-9]/g, d => AR_DIGITS[d]).replace(/%/g, "٪");
    }
  }
  new MutationObserver(() => { localizeDigits(app); paintSigns(app); }).observe(app, { childList: true, subtree: true, characterData: true });

  function applyLang() {
    document.documentElement.lang = state.lang;
    document.documentElement.dir = state.lang === "ar" ? "rtl" : "ltr";
    document.title = t("appName");
    document.querySelectorAll("[data-t]").forEach(el => el.textContent = t(el.dataset.t));
    localizeDigits(document.querySelector("footer"));
    if (banner.kind) showInstallBanner(banner.kind);   // re-draw in the new language
  }

  // ---------- install as an app + offline ----------
  // The service worker (sw.js) keeps the site working offline; see the notes at the top of that file.
  const INSTALL_KEY = "tajweed.install";   // "dismissed" or "installed": don't show the banner again
  const banner = { kind: null, prompt: null };
  const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  function installChoice() { try { return localStorage.getItem(INSTALL_KEY); } catch (e) { return null; } }
  function rememberInstall(v) { try { localStorage.setItem(INSTALL_KEY, v); } catch (e) {} }
  function hideInstallBanner() { banner.kind = null; const el = document.getElementById("install"); if (el) el.remove(); }
  function showInstallBanner(kind) {
    if (isStandalone() || installChoice()) return;
    banner.kind = kind;
    let el = document.getElementById("install");
    if (!el) { el = document.createElement("div"); el.id = "install"; el.className = "install"; el.setAttribute("role", "dialog"); document.body.appendChild(el); }
    el.innerHTML = `
      <img src="img/icon-192.png" alt="" width="44" height="44">
      <div class="install-text"><b>${t("installTitle")}</b>
        <span>${kind === "ios" ? t("installIos") : t("installBody")}</span></div>
      ${kind === "android" ? `<button class="btn small" id="install-go">${t("installBtn")}</button>` : ""}
      <button class="install-x" id="install-x" aria-label="${t("close")}" title="${t("close")}">✕</button>`;
    el.querySelector("#install-x").onclick = () => { rememberInstall("dismissed"); hideInstallBanner(); };
    const go = el.querySelector("#install-go");
    if (go) go.onclick = async () => {
      if (!banner.prompt) return;
      banner.prompt.prompt();
      const { outcome } = await banner.prompt.userChoice;
      banner.prompt = null; hideInstallBanner();
      if (outcome === "accepted") rememberInstall("installed");
    };
  }
  // Android / desktop Chrome & Edge: the browser says the site can be installed, so offer our own button.
  window.addEventListener("beforeinstallprompt", e => {
    e.preventDefault(); banner.prompt = e;
    setTimeout(() => showInstallBanner("android"), 2500);
  });
  window.addEventListener("appinstalled", () => { rememberInstall("installed"); hideInstallBanner(); });
  // iPhone / iPad: Safari never offers installation itself, so explain the two steps once.
  if (isIOS && !isStandalone()) setTimeout(() => showInstallBanner("ios"), 2500);

  if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
    const hadWorker = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register("sw.js").catch(() => {});
    // A newer version took over while this page was open: offer a refresh (pages opened later are already new).
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadWorker || document.getElementById("updated")) return;
      const el = document.createElement("button");
      el.id = "updated"; el.className = "updated"; el.textContent = t("updated");
      el.onclick = () => location.reload();
      document.body.appendChild(el);
    });
  }

  document.getElementById("lang").onclick = () => {
    state.lang = state.lang === "en" ? "ar" : "en"; save(); applyLang();
    if (quiz && !quiz.away) viewQuestion(); else route();
  };
  document.addEventListener("keydown", e => { if (quiz && !quiz.away && quiz.keyHandler) quiz.keyHandler(e); });   // not while a lesson is open over the quiz
  window.addEventListener("hashchange", route);
  seedSchedule();
  applyLang(); route();
})();
