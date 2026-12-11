(function () {
  "use strict";

  var POS_KEY = "dywl.pos.v1";
  var PREF_KEY = "dywl.prefs.v1";

  var SIZES = [15, 17, 19, 21, 23, 26, 29];
  var SPACING = [1.35, 1.55, 1.85];

  var FONTS = {
    serif: 'Georgia, "Iowan Old Style", Charter, "Palatino Linotype", "Book Antiqua", serif',
    sans: '-apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif'
  };

  var THEMES = {
    white: {
      bg: "#ffffff", fg: "#14161a", muted: "#6d7076",
      box: "#f5f5f5", border: "#b9b9b9", link: "#1f4f9c", meta: "#ffffff"
    },
    sepia: {
      bg: "#f4ead5", fg: "#3b3226", muted: "#7d6d54",
      box: "#eee0c6", border: "#c2ae8b", link: "#7a4a1e", meta: "#efe2c9"
    },
    dark: {
      bg: "#15171a", fg: "#d8d4cc", muted: "#8d8981",
      box: "#23262a", border: "#41454a", link: "#cdae74", meta: "#1e2124"
    }
  };

  function read(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (!raw) { return fallback; }
      try { return JSON.parse(raw); } catch (e) { return raw; }
    } catch (e) { return fallback; }
  }
  function write(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* private mode */ }
  }

  var prefs = read(PREF_KEY, null) || {};
  if (!THEMES[prefs.theme]) { prefs.theme = "white"; }
  if (typeof prefs.size !== "number" || prefs.size < 0 || prefs.size >= SIZES.length) { prefs.size = 2; }
  if (typeof prefs.spacing !== "number" || prefs.spacing < 0 || prefs.spacing >= SPACING.length) { prefs.spacing = 1; }
  if (!FONTS[prefs.font]) { prefs.font = "serif"; }

  var viewer = document.getElementById("viewer");
  var loading = document.getElementById("loading");
  var chapterEl = document.getElementById("chapter-name");
  var chapterPosEl = document.getElementById("chapter-pos");
  var percentEl = document.getElementById("percent");
  var seekEl = document.getElementById("seek");
  var aaBtn = document.getElementById("open-aa");
  var aaSheet = document.getElementById("aa");
  var tocEl = document.getElementById("toc");
  var tocList = document.getElementById("toc-list");
  var scrim = document.getElementById("scrim");
  var sizeDots = document.getElementById("size-dots");
  var sizeUp = document.getElementById("size-up");
  var sizeDown = document.getElementById("size-down");

  var book = ePub("book.epub");
  var rendition = book.renderTo(viewer, {
    width: viewer.clientWidth || window.innerWidth,
    height: viewer.clientHeight || window.innerHeight,
    flow: "paginated",
    spread: "none",
    allowScriptedContent: false
  });

  var chapters = [];
  var currentCfi = null;
  var currentHref = null;
  var percent = null;
  var firstRender = true;
  var chromeOn = true;
  var animTimer = null;
  var typoTimer = null;

  /* ---------- the look of the page ---------- */

  function skinText() {
    var t = THEMES[prefs.theme];
    var size = SIZES[prefs.size];
    var lh = SPACING[prefs.spacing];
    var font = FONTS[prefs.font];
    return [
      "html,body{background:" + t.bg + " !important;color:" + t.fg + " !important;}",
      "body{font-family:" + font + " !important;font-size:" + size + "px !important;" +
        "line-height:" + lh + " !important;text-align:justify !important;" +
        "-webkit-hyphens:auto;hyphens:auto;}",
      "p,li,td,th,div,span,a{overflow-wrap:break-word;}",
      "h1,h2,h3,h4,h5,h6{color:" + t.fg + " !important;}",
      "div.box{background:" + t.box + " !important;border-color:" + t.border + " !important;}",
      "td,th{border-color:" + t.border + " !important;}",
      "figcaption{color:" + t.muted + " !important;}",
      "a{color:" + t.link + " !important;}",
      /* A line that is only a link (the book's own contents page) reads badly
         when justified: keep it ragged, as Kindle does. */
      "p:has(> a){text-align:left !important;}",
      "::selection{background:" + t.border + ";}"
    ].join("\n");
  }

  function injectSkin(doc, css) {
    if (!doc) { return; }
    var el = doc.getElementById("reader-skin");
    if (!el) {
      el = doc.createElement("style");
      el.id = "reader-skin";
      var host = doc.head || doc.documentElement;
      if (!host) { return; }
      host.appendChild(el);
    }
    if (el.textContent !== css) { el.textContent = css; }
  }

  function skinAll() {
    var css = skinText();
    var list = [];
    try { list = rendition.getContents() || []; } catch (e) { list = []; }
    for (var i = 0; i < list.length; i++) { injectSkin(list[i].document, css); }
  }

  function paintPrefs() {
    document.body.className = document.body.className
      .replace(/\btheme-\w+/g, "").trim() + " theme-" + prefs.theme;

    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) { meta.setAttribute("content", THEMES[prefs.theme].meta); }

    var swatches = aaSheet.querySelectorAll(".swatch");
    for (var i = 0; i < swatches.length; i++) {
      swatches[i].setAttribute("aria-pressed", String(swatches[i].getAttribute("data-theme") === prefs.theme));
    }
    var fontBtns = aaSheet.querySelectorAll("[data-font]");
    for (var j = 0; j < fontBtns.length; j++) {
      fontBtns[j].setAttribute("aria-pressed", String(fontBtns[j].getAttribute("data-font") === prefs.font));
    }
    var spacingBtns = aaSheet.querySelectorAll("[data-spacing]");
    for (var k = 0; k < spacingBtns.length; k++) {
      spacingBtns[k].setAttribute("aria-pressed", String(Number(spacingBtns[k].getAttribute("data-spacing")) === prefs.spacing));
    }

    var dots = "";
    for (var d = 0; d < SIZES.length; d++) {
      dots += '<i class="' + (d <= prefs.size ? "on" : "") + '"></i>';
    }
    sizeDots.innerHTML = dots;
    sizeDown.disabled = prefs.size <= 0;
    sizeUp.disabled = prefs.size >= SIZES.length - 1;
  }

  // Typography changes need the section laid out again, otherwise the page keeps
  // the old column breaks. Re-displaying the same place does that without losing it.
  function relayout() {
    clearTimeout(typoTimer);
    typoTimer = setTimeout(function () {
      skinAll();
      if (currentCfi) {
        rendition.display(currentCfi);
      } else {
        rendition.resize(viewer.clientWidth, viewer.clientHeight);
      }
    }, 60);
  }

  function setPrefs(patch) {
    for (var key in patch) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) { prefs[key] = patch[key]; }
    }
    write(PREF_KEY, prefs);
    paintPrefs();
    relayout();
  }

  /* ---------- chrome ---------- */

  function setChrome(on) {
    chromeOn = !!on;
    document.body.classList.toggle("chrome-off", !chromeOn);
    if (!chromeOn) { closeSheets(); }
  }

  function openSheet(el) {
    el.hidden = false;
    scrim.hidden = false;
    void el.offsetWidth;
    el.classList.add("open");
    scrim.classList.add("on");
    setChrome(true);
    if (el === aaSheet) { aaBtn.setAttribute("aria-expanded", "true"); }
  }
  function closeSheets() {
    [aaSheet, tocEl].forEach(function (el) {
      el.classList.remove("open");
      window.setTimeout(function () { if (!el.classList.contains("open")) { el.hidden = true; } }, 260);
    });
    scrim.classList.remove("on");
    scrim.hidden = true;
    aaBtn.setAttribute("aria-expanded", "false");
  }
  function anySheetOpen() {
    return aaSheet.classList.contains("open") || tocEl.classList.contains("open");
  }

  aaBtn.addEventListener("click", function () {
    if (aaSheet.classList.contains("open")) { closeSheets(); } else { openSheet(aaSheet); }
  });
  document.getElementById("open-toc").addEventListener("click", function () { openSheet(tocEl); });
  document.getElementById("toc-close").addEventListener("click", closeSheets);
  scrim.addEventListener("click", closeSheets);

  document.getElementById("back").addEventListener("click", function () {
    if (window.history.length > 1) { window.history.back(); }
    else { rendition.display(); }
  });

  aaSheet.addEventListener("click", function (event) {
    var el = event.target.closest ? event.target.closest("[data-theme],[data-font],[data-spacing]") : null;
    if (!el) { return; }
    if (el.hasAttribute("data-theme")) { setPrefs({ theme: el.getAttribute("data-theme") }); }
    if (el.hasAttribute("data-font")) { setPrefs({ font: el.getAttribute("data-font") }); }
    if (el.hasAttribute("data-spacing")) { setPrefs({ spacing: Number(el.getAttribute("data-spacing")) }); }
  });
  sizeUp.addEventListener("click", function () { setPrefs({ size: Math.min(SIZES.length - 1, prefs.size + 1) }); });
  sizeDown.addEventListener("click", function () { setPrefs({ size: Math.max(0, prefs.size - 1) }); });

  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      if (anySheetOpen()) { closeSheets(); }
      else { setChrome(!chromeOn); }
      return;
    }
    if (anySheetOpen()) { return; }
    if (event.key === "ArrowRight") { turn(1); }
    if (event.key === "ArrowLeft") { turn(-1); }
  });

  /* ---------- turning ---------- */

  function flash(direction) {
    viewer.classList.remove("anim-next", "anim-prev");
    void viewer.offsetWidth;
    viewer.classList.add(direction > 0 ? "anim-next" : "anim-prev");
    clearTimeout(animTimer);
    animTimer = window.setTimeout(function () {
      viewer.classList.remove("anim-next", "anim-prev");
    }, 220);
  }

  function turn(direction) {
    if (direction > 0) { rendition.next(); } else { rendition.prev(); }
    flash(direction);
  }

  /* ---------- contents ---------- */

  function fileName(href) {
    return String(href || "").split("#")[0].split("/").pop();
  }

  function labelFor(href) {
    var name = fileName(href);
    for (var i = 0; i < chapters.length; i++) {
      if (fileName(chapters[i].href) === name) { return chapters[i].label; }
    }
    return "";
  }

  function markCurrent(href) {
    var name = fileName(href);
    var buttons = tocList.querySelectorAll("button");
    for (var i = 0; i < buttons.length; i++) {
      buttons[i].classList.toggle("cur", fileName(buttons[i].getAttribute("data-href")) === name);
    }
  }

  book.loaded.navigation.then(function (navigation) {
    chapters = (navigation.toc || []).map(function (item) {
      return { label: String(item.label || "").trim(), href: item.href };
    });
    tocList.innerHTML = "";
    chapters.forEach(function (chapter, index) {
      var button = document.createElement("button");
      button.type = "button";
      button.setAttribute("data-href", chapter.href);
      var num = document.createElement("span");
      num.className = "num";
      num.textContent = String(index + 1);
      var label = document.createElement("span");
      label.textContent = chapter.label;
      button.appendChild(num);
      button.appendChild(label);
      button.addEventListener("click", function () {
        closeSheets();
        rendition.display(chapter.href);
      });
      tocList.appendChild(button);
    });
    if (currentHref) { markCurrent(currentHref); }
  });

  /* ---------- progress ---------- */

  function paintProgress() {
    if (percent === null) {
      percentEl.textContent = "";
      return;
    }
    percentEl.textContent = Math.round(percent * 100) + "%";
    if (!seekEl.disabled) { seekEl.value = String(Math.round(percent * 1000)); }
  }

  seekEl.addEventListener("input", function () {
    var value = Number(seekEl.value) / 1000;
    percentEl.textContent = Math.round(value * 100) + "%";
  });
  seekEl.addEventListener("change", function () {
    if (seekEl.disabled || !book.locations || !book.locations.length()) { return; }
    var cfi = book.locations.cfiFromPercentage(Number(seekEl.value) / 1000);
    if (cfi) { rendition.display(cfi); }
  });

  /* ---------- taps and swipes inside the page ---------- */

  function visibleWindow(document_) {
    try {
      var frame = document_.defaultView.frameElement;
      var topDocument = document_.defaultView.parent.document;
      var viewerRect = topDocument.getElementById("viewer").getBoundingClientRect();
      return { left: frame.getBoundingClientRect().left, rect: viewerRect };
    } catch (e) {
      return null;
    }
  }

  function zoneFor(document_, clientX) {
    var win = visibleWindow(document_);
    if (win && win.rect && win.rect.width) {
      var x = clientX + win.left - win.rect.left;
      if (x < win.rect.width * 0.32) { return -1; }
      if (x > win.rect.width * 0.68) { return 1; }
      return 0;
    }
    var width = (document_.defaultView && document_.defaultView.innerWidth) || window.innerWidth;
    if (clientX < width * 0.32) { return -1; }
    if (clientX > width * 0.68) { return 1; }
    return 0;
  }

  function bindPage(doc) {
    if (!doc || doc.__readerBound) { return; }
    doc.__readerBound = true;

    var startX = 0, startY = 0, startTime = 0;

    doc.addEventListener("touchstart", function (event) {
      if (event.touches.length !== 1) { return; }
      startX = event.touches[0].clientX;
      startY = event.touches[0].clientY;
      startTime = Date.now();
    }, { passive: true });

    doc.addEventListener("touchend", function (event) {
      var touch = event.changedTouches && event.changedTouches[0];
      if (!touch) { return; }
      var dx = touch.clientX - startX;
      var dy = touch.clientY - startY;
      var dt = Date.now() - startTime;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4 && dt < 900) {
        turn(dx < 0 ? 1 : -1);
      }
    }, { passive: true });

    doc.addEventListener("click", function (event) {
      var anchor = event.target && event.target.closest ? event.target.closest("a") : null;
      if (anchor) {
        var href = anchor.getAttribute("href") || "";
        if (!href) { return; }
        event.preventDefault();
        if (/^(https?:|mailto:|tel:)/i.test(href)) {
          window.open(href, "_blank", "noopener");
          return;
        }
        var hashIndex = href.indexOf("#");
        var target = hashIndex > -1 ? href.slice(0, hashIndex) : href;
        var hash = hashIndex > -1 ? href.slice(hashIndex) : "";
        if (!target) { return; }
        rendition.display(target + hash);
        return;
      }

      var selection = doc.getSelection ? String(doc.getSelection()) : "";
      if (selection && selection.length) { return; }

      var zone = zoneFor(doc, event.clientX);
      if (zone === 0) { setChrome(!chromeOn); return; }
      turn(zone);
    });
  }

  rendition.hooks.content.register(function (contents) {
    injectSkin(contents.document, skinText());
    bindPage(contents.document);
  });

  /* ---------- lifecycle ---------- */

  rendition.on("rendered", function (section, view) {
    if (view && view.document) {
      injectSkin(view.document, skinText());
      bindPage(view.document);
    }
    if (firstRender) {
      firstRender = false;
      loading.hidden = true;
    }
  });

  rendition.on("relocated", function (location) {
    if (!location || !location.start) { return; }
    currentCfi = location.start.cfi;
    currentHref = location.start.href;
    write(POS_KEY, currentCfi);

    var label = labelFor(currentHref);
    chapterEl.textContent = label || "Death And The Art of Dying while Living";
    markCurrent(currentHref);

    var shown = location.start.displayed;
    if (shown && shown.total) {
      chapterPosEl.textContent = "Page " + shown.page + " of " + shown.total;
    } else {
      chapterPosEl.textContent = "";
    }

    if (book.locations && book.locations.length()) {
      percent = book.locations.percentageFromCfi(currentCfi);
    }
    paintProgress();
  });

  var savedPosition = read(POS_KEY, null);
  if (typeof savedPosition === "string" && savedPosition) {
    rendition.display(savedPosition).catch(function () { rendition.display(); });
  } else {
    rendition.display();
  }

  book.ready
    .then(function () { return book.locations.generate(1200); })
    .then(function () {
      seekEl.disabled = false;
      if (currentCfi) { percent = book.locations.percentageFromCfi(currentCfi); }
      paintProgress();
    })
    .catch(function () { /* the slider stays off if locations cannot be built */ });

  var resizeTimer = null;
  window.addEventListener("resize", function () {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(function () {
      rendition.resize(viewer.clientWidth, viewer.clientHeight);
    }, 200);
  });

  paintPrefs();
  skinAll();
  setChrome(true);

  window.__reader = {
    rendition: rendition,
    book: book,
    turn: turn,
    prefs: function () { return JSON.parse(JSON.stringify(prefs)); },
    setTheme: function (name) { setPrefs({ theme: name }); },
    setSize: function (index) { setPrefs({ size: index }); },
    setSpacing: function (index) { setPrefs({ spacing: index }); },
    setFont: function (name) { setPrefs({ font: name }); },
    chrome: function (on) { setChrome(on); },
    openAa: function () { openSheet(aaSheet); },
    openToc: function () { openSheet(tocEl); },
    position: function () {
      var current = rendition.currentLocation();
      return {
        cfi: current && current.start ? current.start.cfi : null,
        href: current && current.start ? current.start.href : null,
        displayed: current && current.start ? current.start.displayed : null,
        percent: percent,
        chapter: chapterEl.textContent,
        stored: read(POS_KEY, null)
      };
    }
  };
})();
