(function () {
  "use strict";

  var hero = document.getElementById("hero");
  if (!hero) return;

  var isMobile =
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
      navigator.userAgent
    ) || window.innerWidth < 600;

  var GRID = isMobile ? 7 : 10;
  var SPACING = isMobile ? 13 : 20;
  var MAX_DIST = 20;
  var MAX_DIST_SQ = MAX_DIST * MAX_DIST;
  var FOV_RAD = (25 * Math.PI) / 180;
  var FOCAL = 1 / Math.tan(FOV_RAD / 2);

  // Palette matching VANTA.NET(#fa6220 on #000621) additive difference
  var BG_HEX = "#000621";
  var LINE_R = 250;
  var LINE_G = 92;
  var LINE_B = 0;
  var DOT_FILL = "#e65a1d";

  // Ensure hero stacking context without shifting layout
  if (getComputedStyle(hero).position === "static") {
    hero.style.position = "relative";
  }
  hero.style.overflow = "hidden";
  for (var c = 0; c < hero.children.length; c++) {
    var child = hero.children[c];
    if (getComputedStyle(child).position === "static") {
      child.style.position = "relative";
    }
    if (getComputedStyle(child).zIndex === "auto") {
      child.style.zIndex = "1";
    }
  }

  var canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    "position:absolute;top:0;left:0;width:100%;height:100%;z-index:0;pointer-events:none;display:block;";
  hero.insertBefore(canvas, hero.firstChild);

  var ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) return;

  function randInt(min, max) {
    return Math.floor(min + Math.random() * (max - min + 1));
  }

  // Exact VANTA.NET point cloud generation
  var points = [];
  function addPoint(x, y, z) {
    points.push({
      x: x,
      y: y,
      z: z,
      r: -2 + Math.random() * 4,
      sx: 0,
      sy: 0,
      cz: 0,
      scale: 0,
      vis: false,
    });
  }

  for (var i = 0; i <= GRID; i++) {
    for (var j = 0; j <= GRID; j++) {
      var n = randInt(-3, 3);
      var px = (i - GRID / 2) * SPACING + randInt(-5, 5);
      var pz = (j - GRID / 2) * SPACING + randInt(-5, 5);
      if (i % 2) pz += 0.5 * SPACING;
      addPoint(px, n - randInt(5, 15), pz);
      addPoint(
        px + randInt(-5, 5),
        n + randInt(5, 15),
        pz + randInt(-5, 5)
      );
    }
  }

  var count = points.length;

  // Camera state (exact VANTA.NET defaults & orbit math)
  var cam = {
    x: 50,
    y: 100,
    z: 150,
    ox: 50,
    oy: 100,
    oz: 150,
    tx: 50,
    ty: 100,
  };
  var camBaseAngle = Math.atan2(cam.oz, cam.ox);
  var camOrbitDist = Math.sqrt(cam.oz * cam.oz + cam.ox * cam.ox);

  var width = 0;
  var height = 0;
  var dpr = 1;

  function resize() {
    var rect = hero.getBoundingClientRect();
    width = Math.max(rect.width || hero.offsetWidth, 200);
    height = Math.max(rect.height || hero.offsetHeight, 200);
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function updateMouseTarget(clientX, clientY) {
    var rect = canvas.getBoundingClientRect();
    var mx = clientX - rect.left;
    var my = clientY - rect.top;
    if (mx < 0 || my < 0 || mx > rect.width || my > rect.height) return;
    var nx = mx / (rect.width || 1);
    var ny = my / (rect.height || 1);
    var angle = camBaseAngle + 2 * (nx - 0.5);
    cam.tx = camOrbitDist * Math.cos(angle);
    cam.ty = cam.oy + 50 * (ny - 0.5);
  }

  window.addEventListener(
    "mousemove",
    function (e) {
      updateMouseTarget(e.clientX, e.clientY);
    },
    { passive: true }
  );

  window.addEventListener(
    "touchmove",
    function (e) {
      if (e.touches.length === 1) {
        updateMouseTarget(e.touches[0].clientX, e.touches[0].clientY);
      }
    },
    { passive: true }
  );

  window.addEventListener("resize", resize, { passive: true });

  // Pre-allocated alpha buckets (10 levels) to batch ctx.stroke() calls
  var BUCKETS = 10;
  var bucketCoords = new Array(BUCKETS);
  var bucketStyle = new Array(BUCKETS);
  for (var b = 0; b < BUCKETS; b++) {
    bucketCoords[b] = [];
    var a = (b + 0.5) / BUCKETS;
    bucketStyle[b] =
      "rgba(" + LINE_R + "," + LINE_G + "," + LINE_B + "," + a.toFixed(2) + ")";
  }

  var prevTime = 0;
  var rafId = 0;
  var isVisible = true;
  var reducedMotion =
    window.matchMedia &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  function renderFrame(now, animate) {
    var dt = 1;
    if (animate && prevTime) {
      dt = Math.max(0.2, Math.min((now - prevTime) / 16.6667, 3));
    }
    prevTime = now;

    // Ease camera position toward mouse target
    if (Math.abs(cam.tx - cam.x) > 0.01) cam.x += 0.02 * (cam.tx - cam.x) * dt;
    if (Math.abs(cam.ty - cam.y) > 0.01) cam.y += 0.02 * (cam.ty - cam.y) * dt;

    // Camera lookAt(0, 0, 0) basis vectors (right-handed, up = (0,1,0))
    var fx = -cam.x;
    var fy = -cam.y;
    var fz = -cam.z;
    var flen = Math.sqrt(fx * fx + fy * fy + fz * fz) || 1;
    fx /= flen;
    fy /= flen;
    fz /= flen;

    // right = normalize(cross(forward, (0,1,0))) = normalize((-fz, 0, fx))
    var rx = -fz;
    var rz = fx;
    var rlen = Math.sqrt(rx * rx + rz * rz) || 1;
    rx /= rlen;
    rz /= rlen;

    // camUp = cross(right, forward) = (-rz*fy, rz*fx - rx*fz, rx*fy)
    var ux = -rz * fy;
    var uy = rz * fx - rx * fz;
    var uz = rx * fy;

    var halfW = width * 0.5;
    var halfH = height * 0.5;
    var focalPx = halfH * FOCAL;

    // Update orbital positions & project all points to 2D
    for (var i = 0; i < count; i++) {
      var p = points[i];
      if (animate && p.r !== 0) {
        var ang = Math.atan2(p.z, p.x) + 0.00025 * p.r * dt;
        var rad = Math.sqrt(p.z * p.z + p.x * p.x);
        p.x = rad * Math.cos(ang);
        p.z = rad * Math.sin(ang);
      }

      var dx = p.x - cam.x;
      var dy = p.y - cam.y;
      var dz = p.z - cam.z;

      var cz = dx * fx + dy * fy + dz * fz;
      if (cz > 1) {
        var cx = dx * rx + dz * rz;
        var cy = dx * ux + dy * uy + dz * uz;
        var sc = focalPx / cz;
        p.sx = halfW + cx * sc;
        p.sy = halfH - cy * sc;
        p.scale = sc;
        p.vis = true;
      } else {
        p.vis = false;
      }
    }

    // Clear buckets
    for (var b = 0; b < BUCKETS; b++) {
      bucketCoords[b].length = 0;
    }

    // Collect edges within maxDistance
    for (var i = 0; i < count; i++) {
      var p1 = points[i];
      if (!p1.vis) continue;
      for (var j = i + 1; j < count; j++) {
        var p2 = points[j];
        if (!p2.vis) continue;
        var ex = p1.x - p2.x;
        var ey = p1.y - p2.y;
        var ez = p1.z - p2.z;
        var d2 = ex * ex + ey * ey + ez * ez;
        if (d2 < MAX_DIST_SQ) {
          var alpha = 2 * (1 - Math.sqrt(d2) / MAX_DIST);
          if (alpha > 1) alpha = 1;
          var idx = Math.min(BUCKETS - 1, Math.floor(alpha * BUCKETS));
          if (idx >= 0) {
            var arr = bucketCoords[idx];
            arr.push(p1.sx, p1.sy, p2.sx, p2.sy);
          }
        }
      }
    }

    // Fill background
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = BG_HEX;
    ctx.fillRect(0, 0, width, height);

    // Draw lines with additive blending (exact VANTA.NET additive look)
    ctx.globalCompositeOperation = "lighter";
    ctx.lineWidth = 1;
    for (var b = 0; b < BUCKETS; b++) {
      var coords = bucketCoords[b];
      var len = coords.length;
      if (len === 0) continue;
      ctx.strokeStyle = bucketStyle[b];
      ctx.beginPath();
      for (var k = 0; k < len; k += 4) {
        ctx.moveTo(coords[k], coords[k + 1]);
        ctx.lineTo(coords[k + 2], coords[k + 3]);
      }
      ctx.stroke();
    }

    // Draw 3D-scaled nodes (matching SphereGeometry(0.25))
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = DOT_FILL;
    ctx.beginPath();
    for (var i = 0; i < count; i++) {
      var pt = points[i];
      if (!pt.vis) continue;
      var dotR = Math.max(1.1, 0.28 * pt.scale);
      ctx.moveTo(pt.sx + dotR, pt.sy);
      ctx.arc(pt.sx, pt.sy, dotR, 0, Math.PI * 2);
    }
    ctx.fill();
  }

  function loop(now) {
    if (!isVisible || document.hidden) {
      rafId = 0;
      return;
    }
    renderFrame(now, true);
    rafId = window.requestAnimationFrame(loop);
  }

  function start() {
    resize();
    if (reducedMotion) {
      renderFrame(performance.now(), false);
      return;
    }
    if (!rafId && isVisible && !document.hidden) {
      prevTime = 0;
      rafId = window.requestAnimationFrame(loop);
    }
  }

  // Pause automatically when hero scrolls out of viewport
  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(
      function (entries) {
        isVisible = entries[0].isIntersecting;
        if (isVisible && !reducedMotion && !rafId && !document.hidden) {
          prevTime = 0;
          rafId = window.requestAnimationFrame(loop);
        }
      },
      { threshold: 0 }
    );
    io.observe(hero);
  }

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden && isVisible && !reducedMotion && !rafId) {
      prevTime = 0;
      rafId = window.requestAnimationFrame(loop);
    }
  });

  start();
})();
