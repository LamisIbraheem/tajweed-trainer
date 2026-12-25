// Shared by the app (index.html) and the lesson pages (lessons/…): lesson addresses, Share buttons, mistake reports.
window.TAJWEED_SITE = (function () {
  "use strict";
  const SITE = "https://tajweed.muallim.dev";
  // Mistake-report form (a Google Form; no account needed to fill it in).
  // url: the form's address ending in /viewform; where: the "entry.…" name of the question that is filled in for the visitor.
  // If url is empty, reports go to GitHub instead.
  const form = { url: "https://docs.google.com/forms/d/e/1FAIpQLSfr0XmmTKLfhFV4lAQbIYrh_DZ_IOKJ_sH9uIsWBX_m3OZgzw/viewform", where: "entry.1001621854" };
  // Address of each lesson page. Never change one once published: search engines and shared links use them.
  const SLUG = { istiadha: "istiadha-basmala", noon: "noon-sakinah-tanween", meem: "meem-sakinah", ghunnah: "ghunnah", qalqalah: "qalqalah",
    lam: "rules-of-lam", wasl: "hamzat-al-wasl", madd: "madd", tafkheem: "tafkheem-tarqeeq", meeting: "idgham-two-letters", waqf: "waqf",
    signs: "stop-signs", makharij: "makharij", sifat: "sifat" };
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const lessonPath = (lang, id) => `${lang === "ar" ? "/ar" : ""}/lessons/${id ? SLUG[id] + "/" : ""}`;
  // t: the i18n lookup of the page's language
  const shareButton = (url, title, t) => `<button class="btn small ghost share" type="button" data-share="${esc(url)}" data-title="${esc(title)}" data-done="${esc(t("shareCopied"))}"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg> <span>${esc(t("share"))}</span></button>`;
  // The form with "where" filled in, or null while there is no form.
  const reportForm = where => form.url ? form.url + (form.where ? `?usp=pp_url&${form.where}=${encodeURIComponent(where)}` : "") : null;

  // Phones open their own share menu (WhatsApp, Telegram…); other browsers copy the link.
  document.addEventListener("click", async e => {
    const b = e.target.closest("button[data-share]"); if (!b) return;
    const url = b.dataset.share, title = b.dataset.title;
    if (navigator.share) {
      try { await navigator.share({ title, text: title, url }); return; }
      catch (err) { if (err.name === "AbortError") return; }   // closed by the visitor; otherwise copy instead
    }
    try { await navigator.clipboard.writeText(url); } catch (err) { window.prompt(title, url); return; }
    const label = b.querySelector("span"), old = label.textContent;
    if (old === b.dataset.done) return;
    label.textContent = b.dataset.done;
    setTimeout(() => { label.textContent = old; }, 2000);
  });
  // The general "Report a mistake" link in the footer.
  document.addEventListener("click", e => {
    const a = e.target.closest("a[data-report]"), u = a && reportForm(location.href);
    if (u) a.href = u;
  });
  return { SITE, form, SLUG, lessonPath, shareButton, reportForm };
})();
