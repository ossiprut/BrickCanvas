/* ============================================================
   BrickCanvas – mosaic engine
   Image -> stud grid, palette matching (CIEDE2000), dithering.
   ============================================================ */
(function () {
  "use strict";

  var MAX_STUDS = 400;

  /* ---------- palette ---------- */

  function getPalette(partType) {
    var list = (window.PALETTE_DATA && window.PALETTE_DATA[partType]) || [];
    return list.map(function (c) {
      var rgb = ColorUtil.hexToRgb(c.hex);
      return {
        name: c.name,
        hex: c.hex,
        r: rgb.r, g: rgb.g, b: rgb.b,
        lab: ColorUtil.rgbToLab(rgb.r, rgb.g, rgb.b)
      };
    });
  }

  function paletteWithLabs(colors) {
    return colors.map(function (c) {
      var rgb = ColorUtil.hexToRgb(c.hex);
      return {
        name: c.name,
        hex: c.hex,
        r: rgb.r, g: rgb.g, b: rgb.b,
        lab: ColorUtil.rgbToLab(rgb.r, rgb.g, rgb.b)
      };
    });
  }

  /* ---------- nearest color (two-stage: fast Lab distance, then CIEDE2000) ---------- */

  function nearestIndex(lab, palette) {
    var best = 0, bestD = Infinity;
    var second = -1, secondD = Infinity;
    for (var i = 0; i < palette.length; i++) {
      var p = palette[i].lab;
      var dl = lab[0] - p[0], da = lab[1] - p[1], db = lab[2] - p[2];
      var d = dl * dl * 1.0 + da * da + db * db;
      if (d < bestD) { secondD = bestD; second = best; bestD = d; best = i; }
      else if (d < secondD) { secondD = d; second = i; }
    }
    if (second >= 0 && palette.length > 2) {
      var d1 = ColorUtil.deltaE2000(lab, palette[best].lab);
      var d2 = ColorUtil.deltaE2000(lab, palette[second].lab);
      if (d2 < d1) return second;
    }
    return best;
  }

  /* ---------- image -> grid ---------- */

  function process(img, settings) {
    var natW = img.naturalWidth || img.width;
    var natH = img.naturalHeight || img.height;
    var crop = settings.crop || { x: 0, y: 0, w: natW, h: natH };
    crop = {
      x: Math.max(0, Math.min(crop.x, natW - 1)),
      y: Math.max(0, Math.min(crop.y, natH - 1)),
      w: Math.max(1, Math.min(crop.w, natW - crop.x)),
      h: Math.max(1, Math.min(crop.h, natH - crop.y))
    };

    var width = Math.max(1, Math.min(MAX_STUDS, Math.round(settings.width) || 48));
    var height;
    if (settings.autoHeight) {
      height = Math.max(1, Math.round(width * (crop.h / crop.w)));
      height = Math.min(MAX_STUDS, Math.max(1, height));
    } else {
      height = Math.max(1, Math.min(MAX_STUDS, Math.round(settings.height) || width));
    }

    var palette = paletteWithLabs(settings.palette || []);
    if (!palette.length) return null;

    var canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    var ctx = canvas.getContext("2d", { willReadFrequently: true });
    var filters = [];
    if (settings.brightness !== 100) filters.push("brightness(" + settings.brightness + "%)");
    if (settings.contrast !== 100) filters.push("contrast(" + settings.contrast + "%)");
    if (settings.saturation !== 100) filters.push("saturate(" + settings.saturation + "%)");
    if (filters.length) ctx.filter = filters.join(" ");
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, width, height);

    var data = ctx.getImageData(0, 0, width, height).data;
    var cells = new Int16Array(width * height);

    /* --- background --- */
    var bgEnabled = settings.bgMode && settings.bgMode !== "off";
    var bgLab = null;
    if (bgEnabled) {
      var bgRgb;
      if (settings.bgMode === "color") {
        bgRgb = ColorUtil.hexToRgb(settings.bgColor || "#ffffff");
      } else {
        bgRgb = detectBackground(data, width, height);
      }
      bgLab = ColorUtil.rgbToLab(bgRgb.r, bgRgb.g, bgRgb.b);
    }
    var bgThreshold = ((settings.bgTolerance != null ? settings.bgTolerance : 20) / 100) * 45;
    var fillIndex = -1;
    if (bgEnabled && settings.bgAction === "color") {
      var fillRgb = ColorUtil.hexToRgb(settings.bgFill || "#f4f4f4");
      fillIndex = nearestIndex(ColorUtil.rgbToLab(fillRgb.r, fillRgb.g, fillRgb.b), palette);
    }

    /* --- matching (with optional Floyd–Steinberg dithering) --- */
    var doDither = !!settings.dithering;
    var errCurR = doDither ? new Float32Array(width) : null;
    var errCurG = doDither ? new Float32Array(width) : null;
    var errCurB = doDither ? new Float32Array(width) : null;
    var errNextR = doDither ? new Float32Array(width + 2) : null;
    var errNextG = doDither ? new Float32Array(width + 2) : null;
    var errNextB = doDither ? new Float32Array(width + 2) : null;

    for (var y = 0; y < height; y++) {
      if (doDither) {
        errNextR.fill(0); errNextG.fill(0); errNextB.fill(0);
      }
      for (var x = 0; x < width; x++) {
        var i = y * width + x;
        var o = i * 4;
        var a = data[o + 3];
        if (a < 128) { cells[i] = -1; continue; }

        var r = data[o], g = data[o + 1], b = data[o + 2];

        if (bgEnabled) {
          var pixLab = ColorUtil.rgbToLab(r, g, b);
          if (ColorUtil.deltaE2000(pixLab, bgLab) <= bgThreshold) {
            cells[i] = (settings.bgAction === "color") ? fillIndex : -1;
            continue;
          }
        }

        if (doDither) {
          var rr = clamp255(r + errCurR[x]);
          var gg = clamp255(g + errCurG[x]);
          var bb = clamp255(b + errCurB[x]);
          var labD = ColorUtil.rgbToLab(rr, gg, bb);
          var idx = nearestIndex(labD, palette);
          cells[i] = idx;
          var pc = palette[idx];
          var er = rr - pc.r, eg = gg - pc.g, eb = bb - pc.b;
          distribute(errCurR, errCurG, errCurB, errNextR, errNextG, errNextB, x, er, eg, eb);
        } else {
          cells[i] = nearestIndex(ColorUtil.rgbToLab(r, g, b), palette);
        }
      }
      if (doDither) {
        var tR = errCurR, tG = errCurG, tB = errCurB;
        errCurR = errNextR; errCurG = errNextG; errCurB = errNextB;
        errNextR = tR; errNextG = tG; errNextB = tB;
      }
    }

    return { width: width, height: height, cells: cells, palette: palette };
  }

  function clamp255(v) { return v < 0 ? 0 : v > 255 ? 255 : v; }

  function distribute(cr, cg, cb, nr, ng, nb, x, er, eg, eb) {
    var i = x + 1;
    cr[i] += er * 7 / 16; cg[i] += eg * 7 / 16; cb[i] += eb * 7 / 16;
    nr[i - 1] += er * 3 / 16; ng[i - 1] += eg * 3 / 16; nb[i - 1] += eb * 3 / 16;
    nr[i] += er * 5 / 16; ng[i] += eg * 5 / 16; nb[i] += eb * 5 / 16;
    nr[i + 1] += er / 16; ng[i + 1] += eg / 16; nb[i + 1] += eb / 16;
  }

  function detectBackground(data, width, height) {
    var bins = {};
    function add(px) {
      var o = px * 4;
      if (data[o + 3] < 128) return;
      var r = data[o], g = data[o + 1], b = data[o + 2];
      var key = (r >> 4) + "," + (g >> 4) + "," + (b >> 4);
      var bin = bins[key];
      if (!bin) bin = bins[key] = { n: 0, r: 0, g: 0, b: 0 };
      bin.n++; bin.r += r; bin.g += g; bin.b += b;
    }
    var x, y;
    for (x = 0; x < width; x++) { add(x); add((height - 1) * width + x); }
    for (y = 0; y < height; y++) { add(y * width); add(y * width + width - 1); }
    var best = null;
    Object.keys(bins).forEach(function (k) {
      if (!best || bins[k].n > best.n) best = bins[k];
    });
    if (!best) return { r: 255, g: 255, b: 255 };
    return { r: best.r / best.n, g: best.g / best.n, b: best.b / best.n };
  }

  /* ---------- stud rendering ---------- */

  function renderStuds(canvas, result, cell, partType) {
    var w = result.width, h = result.height;
    canvas.width = w * cell;
    canvas.height = h * cell;
    var ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (var y = 0; y < h; y++) {
      for (var x = 0; x < w; x++) {
        var idx = result.cells[y * w + x];
        if (idx < 0) continue;
        var c = result.palette[idx];
        var px = x * cell, py = y * cell;
        ctx.fillStyle = c.hex;
        ctx.fillRect(px, py, cell, cell);

        if (cell >= 6 && partType !== "tile") {
          var cx = px + cell / 2, cy = py + cell / 2, rad = cell * 0.32;
          var g = ctx.createRadialGradient(cx - rad * 0.35, cy - rad * 0.35, rad * 0.15, cx, cy, rad);
          g.addColorStop(0, shade(c.hex, 1.22));
          g.addColorStop(1, shade(c.hex, 0.88));
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(cx, cy, rad, 0, Math.PI * 2);
          ctx.fill();
        } else if (cell >= 8) {
          /* tile: subtle sheen */
          var grad = ctx.createLinearGradient(px, py, px + cell, py + cell);
          grad.addColorStop(0, "rgba(255,255,255,0.10)");
          grad.addColorStop(1, "rgba(0,0,0,0.07)");
          ctx.fillStyle = grad;
          ctx.fillRect(px, py, cell, cell);
        }

        if (cell >= 10) {
          ctx.strokeStyle = "rgba(0,0,0,0.10)";
          ctx.lineWidth = 1;
          ctx.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1);
        }
      }
    }
  }

  function shade(hex, factor) {
    var c = ColorUtil.hexToRgb(hex);
    return ColorUtil.rgbToHex(
      Math.min(255, c.r * factor),
      Math.min(255, c.g * factor),
      Math.min(255, c.b * factor)
    );
  }

  window.Mosaic = {
    getPalette: getPalette,
    process: process,
    renderStuds: renderStuds,
    nearestIndex: nearestIndex,
    MAX_STUDS: MAX_STUDS
  };
})();
