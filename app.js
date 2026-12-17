(function () {
  "use strict";

  var NS = "http://www.w3.org/2000/svg", XL = "http://www.w3.org/1999/xlink";
  var params = new URLSearchParams(location.search);
  var name = (params.get("name") || "Nikhila").trim();
  name = name.charAt(0).toUpperCase() + name.slice(1);
  var to = params.get("to") || "f";
  var LIT = window.ROSE_LITERAL || {};

  var phrases = [];
  window.ROSE_LANGUAGES.forEach(function (l) {
    var t = l.text || (to === "m" ? l.m : to === "f" ? l.f : null);
    if (t) phrases.push({ lang: l.lang, text: t.split("{n}").join(name), lit: LIT[l.lang] });
  });
  var english = "I like you, " + name;

  function el(tag, attrs, parent) {
    var n = document.createElementNS(NS, tag);
    for (var k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  // Text along a path, one <tspan> per sentence so a tap can find it.
  var cursor = 0, pid = 0;
  function writeAlong(svg, d, size, color) {
    var defs = svg.querySelector("defs") || el("defs", {}, svg);
    var id = "p" + pid++;
    var p = el("path", { id: id, d: d, fill: "none" }, defs);
    var need = p.getTotalLength() / (size * 0.42) + 8, chars = 0;
    var t = el("text", { "font-size": size.toFixed(2), fill: color }, svg);
    var tp = el("textPath", { href: "#" + id }, t);
    tp.setAttributeNS(XL, "xlink:href", "#" + id);
    while (chars < need) {
      var i = cursor++ % phrases.length;
      var s = el("tspan", { "data-i": i }, tp);
      s.textContent = phrases[i].text + "  ·  ";
      chars += s.textContent.length;
    }
  }

  var PETAL = { start: [0, 0], segs: [
    [[-30, -10], [-52, -55], [-42, -92]],
    [[-34, -114], [-12, -114], [0, -104]],
    [[12, -114], [34, -114], [42, -92]],
    [[52, -55], [30, -10], [0, 0]]
  ] };
  var LEAF = { start: [0, 0], segs: [
    [[35, -42], [115, -52], [165, 0]],
    [[115, 52], [35, 42], [0, 0]]
  ] };
  function tf(pt, o) {
    var x = pt[0] * o.s, y = pt[1] * o.s, c = Math.cos(o.rot || 0), s = Math.sin(o.rot || 0);
    return [(x * c - y * s + (o.tx || 0)).toFixed(2), (x * s + y * c + (o.ty || 0)).toFixed(2)];
  }
  function shapeD(shape, o) {
    var d = "M" + tf(shape.start, o).join(",");
    shape.segs.forEach(function (seg) {
      d += " C" + seg.map(function (p) { return tf(p, o).join(","); }).join(" ");
    });
    return d + " Z";
  }

  // ---------- 3D rose ----------
  // Sizes are fractions of --S so the rose can be redrawn larger (and sharp) when zoomed.
  var spin = document.getElementById("spin");
  var scene = document.getElementById("scene");
  function cs(f) { return "calc(var(--S) * " + f.toFixed(5) + ")"; }
  var VB = { x: -58, y: -118, w: 116, h: 120 };

  // Outer ring opens first and widest; inner rings stay cupped.
  var rings = [
    { n: 7, s: 1.28, off: 20, turn: 0,  open: -22, delay: 0.3, colors: ["#ff5a78", "#e8385a", "#c9213f", "#a3152e", "#7f0e23"] },
    { n: 6, s: 1.05, off: 14, turn: 26, open: -46, delay: 0.9, colors: ["#ff6f8a", "#f0466a", "#d22a4b", "#ad1a35"] },
    { n: 5, s: 0.88, off: 9,  turn: 12, open: -64, delay: 1.5, colors: ["#ff8aa0", "#f75878", "#de3457", "#b81f3d"] },
    { n: 4, s: 0.62, off: 5,  turn: 40, open: -78, delay: 2.0, colors: ["#ff9fb2", "#ff7690", "#ef4d6c"] }
  ];
  var contourScales = [1, 0.84, 0.68, 0.52, 0.36];

  rings.forEach(function (ring) {
    for (var j = 0; j < ring.n; j++) {
      var wf = VB.w * ring.s / 400, hf = VB.h * ring.s / 400, base = -VB.y / VB.h;
      var svg = el("svg", { class: "petal3d", viewBox: [VB.x, VB.y, VB.w, VB.h].join(" ") }, spin);
      svg.style.width = cs(wf);
      svg.style.height = cs(hf);
      svg.style.left = cs(0.5 - wf / 2);
      svg.style.top = cs(0.5 - hf * base);
      svg.style.transformOrigin = "50% " + (base * 100).toFixed(2) + "%";
      svg.style.setProperty("--a", (j * 360 / ring.n + ring.turn) + "deg");
      svg.style.setProperty("--o", cs(-ring.off / 400));
      svg.style.setProperty("--open", ring.open + "deg");
      svg.style.animationDelay = (ring.delay + j * 0.06).toFixed(2) + "s";
      el("path", { d: shapeD(PETAL, { s: 1 }), fill: "url(#petalfill)" }, svg);
      ring.colors.forEach(function (color, ci) {
        writeAlong(svg, shapeD(PETAL, { s: contourScales[ci] }), (ci === 0 ? 6.2 : 5.2 - ci * 0.25) / ring.s, color);
      });
    }
  });

  // Center bud: two spiral arms of text.
  var core = el("svg", { class: "core3d", viewBox: "-52 -52 104 104" }, spin);
  core.style.width = core.style.height = cs(104 / 400);
  core.style.left = core.style.top = cs(0.5 - 52 / 400);
  el("circle", { r: 50, fill: "#0b0507" }, core);
  [0, Math.PI].forEach(function (phase, arm) {
    var pts = [], turns = 5.5 * Math.PI, a = 43 / turns;
    for (var t = turns; t >= 0; t -= 0.05) {
      var r = 4 + a * t;
      pts.push((r * Math.cos(t + phase)).toFixed(2) + "," + (r * Math.sin(t + phase)).toFixed(2));
    }
    writeAlong(core, "M" + pts.join(" L"), 4.6, arm ? "#ffb3c2" : "#ff7f98");
  });

  // Use the first photo path that loads (inside photos/ or next to index.html).
  function setPhoto(img, srcs) {
    var probe = new Image();
    probe.onload = function () { img.setAttribute("href", srcs[0]); img.setAttributeNS(XL, "xlink:href", srcs[0]); };
    probe.onerror = function () { if (srcs.length > 1) setPhoto(img, srcs.slice(1)); };
    probe.src = srcs[0];
  }

  // ---------- leaves (one block per photo, revealed on scroll) ----------
  var leavesEl = document.getElementById("leaves");
  var PHOTOS = 5;
  for (var i = 0; i < PHOTOS; i++) {
    var right = i % 2 === 1;
    var blk = document.createElement("div");
    blk.className = "leafblk zoomable";
    leavesEl.appendChild(blk);
    var svg = el("svg", { viewBox: "0 0 400 300" }, blk);
    var d = shapeD(LEAF, { s: 1.35, rot: (right ? -28 : -152) * Math.PI / 180, tx: 200, ty: 275 });
    var g = el("g", { class: "leafg", style: "--r:" + (right ? -35 : 35) + "deg" }, svg);
    var defs = el("defs", {}, svg);
    el("path", { d: d }, el("clipPath", { id: "leafclip" + i }, defs));
    var probe = el("path", { d: d }, defs);
    var bb = probe.getBBox();
    el("path", { d: d, fill: "url(#leafgrad)" }, g);
    var img = el("image", {
      x: bb.x, y: bb.y, width: bb.width, height: bb.height,
      preserveAspectRatio: "xMidYMid slice", "clip-path": "url(#leafclip" + i + ")"
    }, g);
    setPhoto(img, ["photos/leaf" + (i + 1) + ".jpg", "leaf" + (i + 1) + ".jpg"]);
    el("path", { d: d, fill: "none", stroke: "#2f6b3c", "stroke-width": 1.6 }, g);
    writeAlong(g, d, 7, "#8fe09c");
  }

  document.getElementById("end-text").textContent = english;
  document.getElementById("end-count").textContent = "in " + phrases.length + " languages";

  // ---------- stem: runs from the rose down past every leaf ----------
  var stemwrap = document.getElementById("stemwrap");
  var page = document.getElementById("page");
  var stemTop = 0, stemH = 0;
  function buildStem() {
    var sc = document.getElementById("scene").getBoundingClientRect();
    stemTop = sc.top + window.scrollY + sc.height * 0.55;
    var last = leavesEl.lastElementChild.getBoundingClientRect();
    var bottom = last.top + window.scrollY + last.height * (275 / 300);
    stemH = bottom - stemTop;
    var W = document.documentElement.clientWidth;
    stemwrap.style.top = stemTop + "px";
    stemwrap.style.height = stemH + "px";
    stemwrap.innerHTML = "";
    var svg = el("svg", { viewBox: "0 0 " + W + " " + stemH, preserveAspectRatio: "none" }, stemwrap);
    var cx = W / 2;
    [-3, 3].forEach(function (dx, n) {
      writeAlong(svg, "M" + (cx + dx) + ",0 L" + (cx + dx) + "," + stemH.toFixed(0), 7, ["#4f9e5e", "#6fc07c"][n]);
    });
  }
  buildStem();
  setTimeout(function () { stemwrap.classList.add("on"); }, 2600);
  function onScroll() {
    if (window.scrollY > 30) {
      document.documentElement.classList.add("scrolled");
      window.removeEventListener("scroll", onScroll);
    }
  }
  window.addEventListener("scroll", onScroll, { passive: true });
  // Phones fire resize when the address bar hides; only rebuild when the width really changes.
  var lastW = window.innerWidth, rt;
  window.addEventListener("resize", function () {
    if (window.innerWidth === lastW) return;
    lastW = window.innerWidth;
    clearTimeout(rt); rt = setTimeout(buildStem, 300);
  });

  var io = new IntersectionObserver(function (entries) {
    entries.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add("shown"); io.unobserve(e.target); } });
  }, { threshold: 0.45 });
  document.querySelectorAll(".leafblk").forEach(function (b) { io.observe(b); });

  // ---------- tap anywhere: zoom in and explain the nearest sentence ----------
  var root = document.documentElement, zoomed = null;
  var card = {
    lang: document.getElementById("card-lang"), native: document.getElementById("card-native"),
    en: document.getElementById("card-en"), lit: document.getElementById("card-lit")
  };

  // Ask the browser which letters are under the finger, widening the search in rings.
  function nearestSentence(x, y) {
    for (var r = 0; r <= 40; r += 8) {
      var steps = r ? 8 : 1;
      for (var n = 0; n < steps; n++) {
        var a = n / steps * Math.PI * 2;
        var hits = document.elementsFromPoint(x + r * Math.cos(a), y + r * Math.sin(a));
        for (var h = 0; h < hits.length; h++) {
          var t = hits[h].closest && hits[h].closest("tspan[data-i]");
          if (t) return t;
        }
      }
    }
    return null;
  }

  var Z = 2.5;
  function zoomIn(span, x, y) {
    var cont = span.closest(".zoomable");
    var r = cont.getBoundingClientRect();
    var z = { cont: cont, span: span, ox: x - r.left, oy: y - r.top, tx: innerWidth / 2 - x, ty: innerHeight * 0.34 - y };
    cont.style.transformOrigin = z.ox + "px " + z.oy + "px";
    cont.style.transform = "translate(" + z.tx + "px," + z.ty + "px) scale(" + Z + ")";
    cont.classList.add("zoom-target");
    span.classList.add("hit");
    var p = phrases[+span.getAttribute("data-i")];
    card.lang.textContent = p.lang;
    card.native.textContent = p.text;
    card.en.textContent = p.lang === "English" ? "" : "English: " + english;
    card.lit.textContent = p.lit ? "Word for word: \u201C" + p.lit + "\u201D" : "";
    root.classList.add("zoomed");
    zoomed = z;
    // The 3D rose is scaled as a picture during the zoom; once it lands,
    // redraw it at full size so the letters are sharp.
    if (cont.id === "zoomer") z.timer = setTimeout(function () { sharpen(z); }, 850);
  }

  function sharpen(z) {
    var S0 = scene.offsetWidth;
    var cx = scene.offsetLeft + S0 / 2, cy = scene.offsetTop + scene.offsetHeight / 2;
    z.cont.style.transition = "none";
    scene.style.setProperty("--S", (S0 * Z) + "px");
    z.cont.style.transform = "translate(" + (z.tx + (1 - Z) * z.ox + (Z - 1) * cx) + "px," +
                                            (z.ty + (1 - Z) * z.oy + (Z - 1) * cy) + "px)";
    z.sharp = true;
  }

  function zoomOut() {
    var z = zoomed;
    clearTimeout(z.timer);
    if (z.sharp) {
      scene.style.removeProperty("--S");
      z.cont.style.transform = "translate(" + z.tx + "px," + z.ty + "px) scale(" + Z + ")";
      void z.cont.offsetWidth;
      z.cont.style.transition = "";
    }
    z.cont.style.transform = "";
    z.span.classList.remove("hit");
    setTimeout(function () { z.cont.classList.remove("zoom-target"); }, 800);
    root.classList.remove("zoomed");
    zoomed = null;
  }

  document.addEventListener("click", function (e) {
    if (e.target.closest("#share")) return;
    if (zoomed) { zoomOut(); return; }
    var span = nearestSentence(e.clientX, e.clientY);
    if (span) zoomIn(span, e.clientX, e.clientY);
  });

  // ---------- share ----------
  var share = document.getElementById("share");
  share.addEventListener("click", function () {
    var url = location.href;
    if (navigator.share) navigator.share({ title: "A rose for " + name, url: url }).catch(function () {});
    else if (navigator.clipboard) navigator.clipboard.writeText(url).then(function () { share.textContent = "Link copied"; });
  });
})();
