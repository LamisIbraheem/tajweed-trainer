// Lesson pages (lessons/…, made by tools/build_lessons.pl): the ▶ buttons and the enlarged stop signs, as in app.js.
(function () {
  "use strict";
  const me = document.currentScript, base = me.dataset.base, errorText = me.dataset.error;
  const player = new Audio(); player.preload = "none"; player.crossOrigin = "anonymous";
  let playing = null, timer = null;
  function stop() { clearInterval(timer); player.pause(); if (playing) playing.classList.remove("playing", "loading"); playing = null; }
  function fail(b) { if (playing === b) { stop(); b.classList.add("error"); b.title = errorText; } }
  document.addEventListener("click", e => {
    const b = e.target.closest("button[data-file]"); if (!b) return;
    const again = playing === b; stop(); if (again) return;
    playing = b; b.classList.add("loading"); b.classList.remove("error");
    const src = base + b.dataset.file, start = Math.max(0, b.dataset.from / 1000 - 0.05), end = b.dataset.to / 1000 + 0.15;
    const go = () => {
      if (playing !== b) return;
      player.currentTime = start;
      player.play().then(() => {
        if (playing !== b) return;
        b.classList.replace("loading", "playing");
        timer = setInterval(() => { if (player.currentTime >= end || player.ended) stop(); }, 30);
      }).catch(() => fail(b));
    };
    if (player.src === src && player.readyState) return go();
    player.src = src;
    player.onloadedmetadata = () => { player.onloadedmetadata = null; go(); };
    player.onerror = () => fail(b);
    player.load();
  });
  // Going into the app from an Arabic page for the first time: start it in Arabic (a saved choice is never changed).
  document.addEventListener("click", e => {
    const a = e.target.closest('a[href^="/#"]'); if (!a || document.documentElement.lang !== "ar") return;
    try { if (!localStorage.getItem("tajweed.v1")) localStorage.setItem("tajweed.v1", JSON.stringify({ lang: "ar" })); } catch (err) { /* private mode */ }
  });
  // Stop signs: drawn on a canvas, centred by their ink (see paintSigns in app.js).
  function paintSigns() {
    document.querySelectorAll(".sign-mark canvas").forEach(cv => {
      const box = cv.parentElement, w = box.clientWidth, h = box.clientHeight; if (!w || !h) return;
      const dpr = window.devicePixelRatio || 1, ctx = cv.getContext("2d"), text = "\u00A0" + cv.dataset.mark;
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); cv.style.width = w + "px"; cv.style.height = h + "px";
      ctx.font = `100px "Amiri", "Traditional Arabic", "Geeza Pro", "Noto Naskh Arabic", serif`; ctx.direction = "rtl";
      const m = ctx.measureText(text), iw = m.actualBoundingBoxLeft + m.actualBoundingBoxRight, ih = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
      if (!(iw > 0 && ih > 0)) return;
      const s = Math.min(cv.width * 0.72 / iw, cv.height * 0.72 / ih);
      ctx.setTransform(s, 0, 0, s, 0, 0); ctx.fillStyle = getComputedStyle(box).color;
      ctx.fillText(text, cv.width / 2 / s - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, cv.height / 2 / s + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    });
  }
  paintSigns();
  if (document.fonts && document.fonts.load) document.fonts.load('40px "Amiri"', "\u00A0\u06D7").then(paintSigns, () => {});
  if (window.matchMedia) { const mq = matchMedia("(prefers-color-scheme: dark)"); if (mq.addEventListener) mq.addEventListener("change", () => setTimeout(paintSigns, 50)); }
})();
