(function () {
  "use strict";

  var KEY = "dywl.pos.v1";

  function readPos() {
    try { return localStorage.getItem(KEY); } catch (e) { return null; }
  }
  function savePos(value) {
    try { localStorage.setItem(KEY, value); } catch (e) { /* private mode */ }
  }

  var viewer = document.getElementById("viewer");
  var loading = document.getElementById("loading");
  var chapterEl = document.getElementById("chapter-name");
  var percentEl = document.getElementById("percent");
  var fillEl = document.getElementById("progress-fill");
  var tocPanel = document.getElementById("toc");
  var tocList = document.getElementById("toc-list");

  var book = ePub("book.epub");
  var rendition = book.renderTo(viewer, {
    width: viewer.clientWidth || window.innerWidth,
    height: viewer.clientHeight || window.innerHeight,
    flow: "paginated",
    spread: "none",
    allowScriptedContent: false
  });

  var resizeTimer = null;
  window.addEventListener("resize", function () {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      rendition.resize(viewer.clientWidth, viewer.clientHeight);
    }, 250);
  });

  // Reader-side style fix only: the book leaves a few long web addresses unbreakable,
  // so they run across the column edge and over the next page. Nothing else is changed.
  rendition.themes.register("reader-break", {
    "p, li, td, th, div, span, a": { "overflow-wrap": "break-word" }
  });
  rendition.themes.select("reader-break");

  var chapters = [];
  var percent = null;
  var firstRender = true;

  function fileName(href) {
    return String(href || "").split("#")[0].split("/").pop();
  }

  function labelFor(href) {
    var name = fileName(href);
    var label = "";
    for (var i = 0; i < chapters.length; i++) {
      if (fileName(chapters[i].href) === name) { label = chapters[i].label; break; }
    }
    return label;
  }

  function paintProgress() {
    if (percent === null) {
      percentEl.textContent = "";
      return;
    }
    percentEl.textContent = Math.round(percent * 100) + "%";
    fillEl.style.width = (percent * 100).toFixed(1) + "%";
  }

  function turn(direction) {
    if (direction > 0) { rendition.next(); } else { rendition.prev(); }
  }

  function openToc() {
    tocPanel.hidden = false;
    document.body.style.overflow = "hidden";
  }
  function closeToc() {
    tocPanel.hidden = true;
  }

  document.getElementById("toc-button").addEventListener("click", openToc);
  document.getElementById("toc-close").addEventListener("click", closeToc);

  document.addEventListener("keydown", function (event) {
    if (event.key === "ArrowRight") { turn(1); }
    if (event.key === "ArrowLeft") { turn(-1); }
    if (event.key === "Escape") { closeToc(); }
  });

  book.loaded.navigation.then(function (navigation) {
    chapters = (navigation.toc || []).map(function (item) {
      return { label: String(item.label || "").trim(), href: item.href };
    });
    tocList.innerHTML = "";
    chapters.forEach(function (chapter) {
      var link = document.createElement("a");
      link.href = "#";
      link.textContent = chapter.label;
      link.addEventListener("click", function (event) {
        event.preventDefault();
        closeToc();
        rendition.display(chapter.href);
      });
      tocList.appendChild(link);
    });
    var current = null;
    try { current = rendition.currentLocation(); } catch (e) { current = null; }
    if (current && current.start) {
      chapterEl.textContent = labelFor(current.start.href);
    }
  });

  function visibleWindow(document_) {
    // epub.js lays a section out as one wide strip of columns and slides it, so the
    // iframe's own width is not the width the reader sees. Measure in the top document.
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
    var window_ = visibleWindow(document_);
    if (window_ && window_.rect && window_.rect.width) {
      var x = clientX + window_.left - window_.rect.left;
      if (x < window_.rect.width * 0.32) { return -1; }
      if (x > window_.rect.width * 0.68) { return 1; }
      return 0;
    }
    var width = (document_.defaultView && document_.defaultView.innerWidth) || window.innerWidth;
    if (clientX < width * 0.32) { return -1; }
    if (clientX > width * 0.68) { return 1; }
    return 0;
  }

  function bindPage(document_) {
    if (!document_ || document_.__readerBound) { return; }
    document_.__readerBound = true;

    var startX = 0, startY = 0, startTime = 0;

    document_.addEventListener("touchstart", function (event) {
      if (event.touches.length !== 1) { return; }
      startX = event.touches[0].clientX;
      startY = event.touches[0].clientY;
      startTime = Date.now();
    }, { passive: true });

    document_.addEventListener("touchend", function (event) {
      var touch = event.changedTouches && event.changedTouches[0];
      if (!touch) { return; }
      var dx = touch.clientX - startX;
      var dy = touch.clientY - startY;
      var dt = Date.now() - startTime;
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4 && dt < 900) {
        turn(dx < 0 ? 1 : -1);
      }
    }, { passive: true });

    document_.addEventListener("click", function (event) {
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

      var selection = document_.getSelection ? String(document_.getSelection()) : "";
      if (selection && selection.length) { return; }

      var zone = zoneFor(document_, event.clientX);
      if (zone !== 0) { turn(zone); }
    });
  }

  rendition.hooks.content.register(function (contents) {
    bindPage(contents.document);
  });

  rendition.on("rendered", function (section, view) {
    if (view && view.document) { bindPage(view.document); }
    if (firstRender) {
      firstRender = false;
      loading.hidden = true;
    }
  });

  rendition.on("relocated", function (location) {
    if (!location || !location.start) { return; }
    savePos(location.start.cfi);
    chapterEl.textContent = labelFor(location.start.href);
    if (book.locations && book.locations.length()) {
      percent = book.locations.percentageFromCfi(location.start.cfi);
    }
    paintProgress();
  });

  var saved = readPos();
  if (saved) {
    rendition.display(saved).catch(function () {
      rendition.display();
    });
  } else {
    rendition.display();
  }

  book.ready
    .then(function () { return book.locations.generate(1200); })
    .then(function () {
      var current = null;
      try { current = rendition.currentLocation(); } catch (e) { current = null; }
      if (current && current.start) {
        percent = book.locations.percentageFromCfi(current.start.cfi);
      }
      paintProgress();
    })
    .catch(function () { /* progress stays blank */ });

  window.__reader = {
    rendition: rendition,
    book: book,
    turn: turn,
    position: function () {
      var current = rendition.currentLocation();
      return {
        cfi: current && current.start ? current.start.cfi : null,
        href: current && current.start ? current.start.href : null,
        percent: percent,
        chapter: chapterEl.textContent,
        pages: book.pages ? book.pages.length : null,
        stored: readPos()
      };
    }
  };
})();
