/* Bhuvnesh Brawar — site behaviour (no dependencies) */
(function () {
  "use strict";

  var root = document.documentElement;

  /* ---------- Theme toggle ---------- */
  function setTheme(theme) {
    root.setAttribute("data-theme", theme);
    try { localStorage.setItem("theme", theme); } catch (e) {}
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute("content", theme === "dark" ? "#0c111c" : "#f6f7fb");
  }
  document.querySelectorAll(".theme-toggle").forEach(function (btn) {
    btn.addEventListener("click", function () {
      setTheme(root.getAttribute("data-theme") === "dark" ? "light" : "dark");
    });
  });

  /* ---------- Mobile menu ---------- */
  var menuBtn = document.querySelector(".menu-toggle");
  var menu = document.getElementById("primary-menu");
  if (menuBtn && menu) {
    menuBtn.addEventListener("click", function () {
      var open = menu.classList.toggle("open");
      menuBtn.setAttribute("aria-expanded", String(open));
      menuBtn.querySelector("i").className = open ? "fas fa-times" : "fas fa-bars";
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && menu.classList.contains("open")) menuBtn.click();
    });
  }

  /* ---------- Toast + clipboard ---------- */
  var toast;
  function notify(msg) {
    if (!toast) {
      toast = document.createElement("div");
      toast.className = "toast";
      toast.setAttribute("role", "status");
      document.body.appendChild(toast);
    }
    toast.textContent = msg;
    toast.classList.add("show");
    clearTimeout(notify.t);
    notify.t = setTimeout(function () { toast.classList.remove("show"); }, 1800);
  }
  function copy(text, msg) {
    var done = function () { notify(msg || "Copied to clipboard"); };
    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else { fallback(); }
    function fallback() {
      var ta = document.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "absolute"; ta.style.left = "-9999px";
      document.body.appendChild(ta); ta.select();
      try { document.execCommand("copy"); done(); } catch (e) { notify("Copy failed"); }
      document.body.removeChild(ta);
    }
  }
  window.siteCopy = copy;

  document.querySelectorAll("[data-copy]").forEach(function (btn) {
    btn.addEventListener("click", function () { copy(btn.getAttribute("data-copy"), btn.getAttribute("data-copy-msg")); });
  });

  /* ---------- Publication filters ---------- */
  var filterBtns = document.querySelectorAll(".filter-btn");
  if (filterBtns.length) {
    var apply = function (filter) {
      filterBtns.forEach(function (b) { b.setAttribute("aria-pressed", String(b.dataset.filter === filter)); });
      document.querySelectorAll(".pub").forEach(function (p) {
        p.hidden = !(filter === "all" || p.dataset.type === filter);
      });
      document.querySelectorAll(".pub-group").forEach(function (g) {
        g.hidden = !g.querySelector(".pub:not([hidden])");
      });
      var status = document.getElementById("filter-status");
      if (status) {
        var n = document.querySelectorAll(".pub:not([hidden])").length;
        status.textContent = "Showing " + n + " item" + (n === 1 ? "" : "s");
      }
    };
    filterBtns.forEach(function (b) {
      b.addEventListener("click", function () {
        apply(b.dataset.filter);
        if (history.replaceState) history.replaceState(null, "", b.dataset.filter === "all" ? location.pathname : "#" + b.dataset.filter);
      });
    });
    var initial = location.hash.replace("#", "");
    apply(["journal", "book", "conference"].indexOf(initial) > -1 ? initial : "all");
  }

  /* ---------- Reading progress (blog posts) ---------- */
  var bar = document.querySelector(".progress");
  var article = document.querySelector("article.post");
  if (bar && article) {
    var onScroll = function () {
      var rect = article.getBoundingClientRect();
      var total = article.offsetHeight - window.innerHeight;
      var pct = total > 0 ? Math.min(100, Math.max(0, (-rect.top / total) * 100)) : 100;
      bar.style.width = pct + "%";
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  /* ---------- Rotating role on the home page ---------- */
  var rot = document.querySelector(".rotator");
  if (rot && rot.dataset.words && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    var words = rot.dataset.words.split("|"), i = 0;
    setInterval(function () {
      i = (i + 1) % words.length;
      rot.style.opacity = 0;
      setTimeout(function () { rot.textContent = words[i]; rot.style.opacity = 1; }, 250);
    }, 2600);
    rot.style.transition = "opacity .25s ease";
  }

  /* ---------- Reveal on scroll ---------- */
  var revealEls = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (en) {
        if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); }
      });
    }, { rootMargin: "0px 0px -40px 0px" });
    revealEls.forEach(function (el) { io.observe(el); });
  } else {
    revealEls.forEach(function (el) { el.classList.add("in"); });
  }

  /* ---------- Copy buttons on code blocks ---------- */
  document.querySelectorAll(".prose pre > code").forEach(function (code) {
    var btn = document.createElement("button");
    btn.type = "button"; btn.className = "code-copy"; btn.textContent = "Copy";
    btn.setAttribute("aria-label", "Copy code");
    btn.addEventListener("click", function () { copy(code.textContent, "Code copied"); });
    code.parentNode.appendChild(btn);
  });

  /* ---------- Header: hairline + shadow once the page is scrolled ---------- */
  var header = document.querySelector(".site-header");
  if (header) {
    var onHeader = function () { header.classList.toggle("is-scrolled", window.scrollY > 8); };
    window.addEventListener("scroll", onHeader, { passive: true });
    onHeader();
  }

  /* ---------- Footer year ---------- */
  document.querySelectorAll("[data-year]").forEach(function (el) { el.textContent = new Date().getFullYear(); });
})();
