/* ============================================================
   BrickCanvas – build plan rendering
   Overview grids, sections, step-by-step pages and PDF export.
   ============================================================ */
(function () {
  "use strict";

  var FONT = "'Segoe UI', 'Inter', sans-serif";
  var MONO = "'Cascadia Mono', Consolas, monospace";
  var PAGE_W = 1782;
  var PAGE_H = 1260;

  /* ---------------- coordinate helpers ---------------- */

  function colLabel(i) {
    var s = "";
    i = i + 1;
    while (i > 0) {
      var m = (i - 1) % 26;
      s = String.fromCharCode(65 + m) + s;
      i = Math.floor((i - 1) / 26);
    }
    return s;
  }

  function sectionInfo(result, idx) {
    var cols = Math.ceil(result.width / 32);
    var rows = Math.ceil(result.height / 32);
    idx = Math.max(0, Math.min(idx, cols * rows - 1));
    var sx = (idx % cols) * 32;
    var sy = Math.floor(idx / cols) * 32;
    return {
      index: idx,
      cols: cols,
      rows: rows,
      sx: sx, sy: sy,
      sw: Math.min(32, result.width - sx),
      sh: Math.min(32, result.height - sy)
    };
  }

  function sectionCount(result) {
    return Math.ceil(result.width / 32) * Math.ceil(result.height / 32);
  }

  /* ---------------- drawing primitives ---------------- */

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawGrid(ctx, result, opts) {
    var cell = opts.cell;
    var width = opts.width != null ? opts.width : result.width;
    var height = opts.height != null ? opts.height : result.height;
    var sx = opts.sx || 0, sy = opts.sy || 0;
    var originCol = opts.originCol || 0, originRow = opts.originRow || 0;
    var ox = opts.ox, oy = opts.oy;
    var labels = opts.labels !== false;
    var labelM = labels ? Math.max(16, Math.round(cell * 0.85)) : 0;
    var showNumbers = opts.numbers !== false && cell >= 13;
    var numbersMap = opts.numbersMap || null;
    var palette = result.palette;

    ctx.save();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    if (labels) {
      ctx.fillStyle = "#6d6759";
      ctx.font = "600 " + Math.max(9, Math.round(cell * 0.42)) + "px " + FONT;
      for (var lx = 0; lx < width; lx++) {
        ctx.fillText(colLabel(originCol + lx), ox + lx * cell + cell / 2, oy - labelM / 2);
      }
      ctx.textAlign = "right";
      for (var ly = 0; ly < height; ly++) {
        ctx.fillText(String(originRow + ly + 1), ox - 6, oy + ly * cell + cell / 2);
      }
      ctx.textAlign = "center";
    }

    var x, y, idx, px, py;
    for (y = 0; y < height; y++) {
      for (x = 0; x < width; x++) {
        idx = result.cells[(sy + y) * result.width + (sx + x)];
        px = ox + x * cell;
        py = oy + y * cell;

        if (idx < 0) {
          ctx.fillStyle = ((x + y) % 2 === 0) ? "#f7f3e9" : "#ece6d7";
          ctx.fillRect(px, py, cell, cell);
        } else {
          var c = palette[idx];
          ctx.fillStyle = c.hex;
          ctx.fillRect(px, py, cell, cell);
          if (showNumbers && numbersMap) {
            var n = numbersMap.get(idx);
            if (n != null) {
              ctx.fillStyle = ColorUtil.contrastText(c.hex);
              ctx.font = "700 " + Math.max(8, Math.round(cell * 0.44)) + "px " + MONO;
              ctx.fillText(String(n), px + cell / 2, py + cell / 2 + 0.5);
            }
          }
        }

        ctx.strokeStyle = "rgba(30,26,18,0.15)";
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1);
      }
    }

    /* baseplate boundaries */
    ctx.strokeStyle = "#26221a";
    ctx.lineWidth = Math.max(2, cell * 0.09);
    for (x = 0; x <= width; x++) {
      if ((originCol + x) % 32 === 0) {
        ctx.beginPath();
        ctx.moveTo(ox + x * cell, oy);
        ctx.lineTo(ox + x * cell, oy + height * cell);
        ctx.stroke();
      }
    }
    for (y = 0; y <= height; y++) {
      if ((originRow + y) % 32 === 0) {
        ctx.beginPath();
        ctx.moveTo(ox, oy + y * cell);
        ctx.lineTo(ox + width * cell, oy + y * cell);
        ctx.stroke();
      }
    }

    ctx.strokeStyle = "#26221a";
    ctx.lineWidth = 2;
    ctx.strokeRect(ox + 1, oy + 1, width * cell - 2, height * cell - 2);
    ctx.restore();
    return { labelM: labelM, gridW: width * cell, gridH: height * cell };
  }

  function legendItemWidth(ctx, entry) {
    var text = entry.number + "  " + entry.name + "  ×" + entry.count;
    return 16 + 6 + ctx.measureText(text).width + 20;
  }

  function drawLegend(ctx, entries, opts) {
    var ox = opts.ox, oy = opts.oy, maxW = opts.maxWidth;
    var size = opts.size || 14;
    var lineH = opts.lineH || 22;
    var measureOnly = !!opts.measure;
    if (!measureOnly) {
      ctx.save();
      ctx.font = "500 13px " + FONT;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
    } else {
      ctx.save();
      ctx.font = "500 13px " + FONT;
    }
    var x = 0, y = 0;
    entries.forEach(function (e) {
      var tw = legendItemWidth(ctx, e);
      if (x + tw > maxW && x > 0) { x = 0; y += lineH; }
      if (!measureOnly) {
        ctx.fillStyle = e.hex;
        roundRect(ctx, ox + x, oy + y + (lineH - size) / 2, size, size, 3);
        ctx.fill();
        ctx.strokeStyle = "rgba(0,0,0,0.2)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.fillStyle = "#3c382e";
        ctx.fillText(e.number + "  " + e.name + "  ×" + e.count, ox + x + size + 6, oy + y + lineH / 2);
      }
      x += tw;
    });
    ctx.restore();
    return y + lineH;
  }

  function legendHeight(ctx, entries, maxWidth) {
    return drawLegend(ctx, entries, { ox: 0, oy: 0, maxWidth: maxWidth, measure: true });
  }

  /* ---------------- overview image (screen / PNG) ---------------- */

  function renderOverviewImage(canvas, result, meta, opts) {
    opts = opts || {};
    var width = opts.width || 1200;
    var margin = Math.max(24, Math.round(width * 0.03));
    var numbering = Parts.buildNumbering(result);
    var info = Parts.compute(result, meta.partType);
    var t = I18n.t;

    var ctx0 = canvas.getContext("2d");
    var maxGridW = width - margin * 2;
    var cell = opts.cell || Math.max(4, Math.min(30, Math.floor(maxGridW / (result.width + 0.9))));
    var labelM = Math.max(16, Math.round(cell * 0.85));
    var gridW = result.width * cell;
    var gridH = result.height * cell;

    var headerH = 96;
    var legendMaxW = width - margin * 2;
    ctx0.save();
    ctx0.font = "500 13px " + FONT;
    var legH = legendHeight(ctx0, numbering.used, legendMaxW);
    ctx0.restore();

    var totalH = margin + headerH + labelM + gridH + 36 + legH + margin;
    canvas.width = width;
    canvas.height = totalH;
    var ctx = canvas.getContext("2d");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, totalH);

    /* header */
    ctx.fillStyle = "#24211b";
    ctx.font = "800 30px " + FONT;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(t("planTitle") + (meta.name ? " – " + meta.name : ""), margin, margin + 26);

    ctx.font = "500 15px " + FONT;
    ctx.fillStyle = "#6d6759";
    ctx.fillText(t("summaryLine", {
      w: result.width, h: result.height, total: info.total,
      colors: info.colorCount, plates: info.baseplates.count
    }), margin, margin + 52);

    ctx.font = "500 13px " + FONT;
    ctx.fillStyle = "#8b8575";
    ctx.fillText(t("partTypeLabel") + ": " + Parts.partName(meta.partType, I18n.getLang()) +
      " · " + t("legendTitle") + ": " + info.colorCount, margin, margin + 74);

    /* grid */
    var ox = margin + labelM;
    var oy = margin + headerH + labelM;
    drawGrid(ctx, result, {
      cell: cell, ox: ox, oy: oy,
      numbersMap: numbering.numbers,
      numbers: true,
      labels: true
    });

    /* legend */
    var legY = oy + gridH + 24;
    ctx.fillStyle = "#24211b";
    ctx.font = "700 15px " + FONT;
    ctx.fillText(t("legendTitle"), margin, legY + 4);
    drawLegend(ctx, numbering.used, { ox: margin, oy: legY + 12, maxWidth: legendMaxW });

    /* footer */
    ctx.fillStyle = "#a29b8b";
    ctx.font = "500 12px " + FONT;
    ctx.textAlign = "right";
    ctx.fillText(t("generatedBy"), width - margin, totalH - margin / 2);
    ctx.textAlign = "left";

    return canvas;
  }

  /* ---------------- section image (screen) ---------------- */

  function sectionEntries(result, sec, numbering) {
    var counts = new Map();
    for (var y = 0; y < sec.sh; y++) {
      for (var x = 0; x < sec.sw; x++) {
        var idx = result.cells[(sec.sy + y) * result.width + (sec.sx + x)];
        if (idx < 0) continue;
        counts.set(idx, (counts.get(idx) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(function (e) {
        return {
          number: numbering.numbers.get(e[0]),
          name: result.palette[e[0]].name,
          hex: result.palette[e[0]].hex,
          count: e[1]
        };
      })
      .sort(function (a, b) { return a.number - b.number; });
  }

  function renderSectionImage(canvas, result, sectionIdx, meta, opts) {
    opts = opts || {};
    var width = opts.width || 1100;
    var margin = Math.max(24, Math.round(width * 0.03));
    var sec = sectionInfo(result, sectionIdx);
    var numbering = Parts.buildNumbering(result);
    var entries = sectionEntries(result, sec, numbering);
    var t = I18n.t;

    var maxGridW = width - margin * 2;
    var cell = opts.cell || Math.max(8, Math.min(34, Math.floor(maxGridW / (sec.sw + 0.9))));
    var labelM = Math.max(16, Math.round(cell * 0.85));
    var gridW = sec.sw * cell;
    var gridH = sec.sh * cell;

    var ctx0 = canvas.getContext("2d");
    ctx0.save();
    ctx0.font = "500 13px " + FONT;
    var legH = legendHeight(ctx0, entries, maxGridW);
    ctx0.restore();

    var headerH = 86;
    var totalH = margin + headerH + labelM + gridH + 36 + legH + margin;
    canvas.width = width;
    canvas.height = totalH;
    var ctx = canvas.getContext("2d");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, width, totalH);

    ctx.fillStyle = "#24211b";
    ctx.font = "800 26px " + FONT;
    ctx.textAlign = "left";
    ctx.fillText(t("sectionTitle", {
      n: sec.index + 1,
      c1: colLabel(sec.sx), c2: colLabel(sec.sx + sec.sw - 1),
      r1: sec.sy + 1, r2: sec.sy + sec.sh
    }), margin, margin + 26);

    ctx.font = "500 14px " + FONT;
    ctx.fillStyle = "#6d6759";
    ctx.fillText(t("baseplate") + " · " + sec.sw + " × " + sec.sh + " studs", margin, margin + 50);

    drawGrid(ctx, result, {
      cell: cell,
      ox: margin + labelM,
      oy: margin + headerH + labelM,
      width: sec.sw, height: sec.sh,
      sx: sec.sx, sy: sec.sy,
      originCol: sec.sx, originRow: sec.sy,
      numbersMap: numbering.numbers,
      numbers: true
    });

    var legY = margin + headerH + labelM + gridH + 26;
    ctx.fillStyle = "#24211b";
    ctx.font = "700 14px " + FONT;
    ctx.fillText(t("legendTitle"), margin, legY);
    drawLegend(ctx, entries, { ox: margin, oy: legY + 10, maxWidth: maxGridW });

    ctx.fillStyle = "#a29b8b";
    ctx.font = "500 12px " + FONT;
    ctx.textAlign = "right";
    ctx.fillText(t("generatedBy"), width - margin, totalH - margin / 2);

    return canvas;
  }

  /* ---------------- steps ---------------- */

  function buildSteps(result, sectionIdx) {
    var sec = sectionInfo(result, sectionIdx);
    var numbering = Parts.buildNumbering(result);
    var steps = [];
    for (var ry = 0; ry < sec.sh; ry++) {
      var counts = new Map();
      for (var rx = 0; rx < sec.sw; rx++) {
        var idx = result.cells[(sec.sy + ry) * result.width + (sec.sx + rx)];
        if (idx < 0) continue;
        counts.set(idx, (counts.get(idx) || 0) + 1);
      }
      var items = Array.from(counts.entries()).map(function (e) {
        return {
          number: numbering.numbers.get(e[0]),
          name: result.palette[e[0]].name,
          hex: result.palette[e[0]].hex,
          count: e[1]
        };
      }).sort(function (a, b) { return b.count - a.count; });
      steps.push({
        row: sec.sy + ry + 1,
        localRow: ry,
        items: items,
        total: items.reduce(function (s, i) { return s + i.count; }, 0)
      });
    }
    return { section: sec, steps: steps };
  }

  /* ---------------- PDF pages ---------------- */

  function pageCanvas() {
    var c = document.createElement("canvas");
    c.width = PAGE_W;
    c.height = PAGE_H;
    return c;
  }

  function pageChrome(ctx, title, subtitle, pageNo, totalPages) {
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, PAGE_W, PAGE_H);

    /* top accent */
    ctx.fillStyle = "#d9482f";
    ctx.fillRect(0, 0, PAGE_W, 10);
    ctx.fillStyle = "#f2c53d";
    ctx.fillRect(0, 10, PAGE_W, 4);

    ctx.fillStyle = "#24211b";
    ctx.font = "800 30px " + FONT;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.fillText(title, 70, 74);

    if (subtitle) {
      ctx.font = "500 15px " + FONT;
      ctx.fillStyle = "#6d6759";
      ctx.fillText(subtitle, 70, 100);
    }

    ctx.strokeStyle = "#e3dccd";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(70, 118);
    ctx.lineTo(PAGE_W - 70, 118);
    ctx.stroke();

    /* footer */
    ctx.font = "500 12px " + FONT;
    ctx.fillStyle = "#9a9382";
    ctx.fillText("BrickCanvas", 70, PAGE_H - 28);
    ctx.textAlign = "right";
    ctx.fillText(I18n.t("pageXofY", { i: pageNo, n: totalPages }), PAGE_W - 70, PAGE_H - 28);
    ctx.textAlign = "left";
  }

  function renderOverviewPage(desc, result, meta, pageNo, totalPages) {
    var canvas = pageCanvas();
    var ctx = canvas.getContext("2d");
    var t = I18n.t;
    var numbering = Parts.buildNumbering(result);
    var info = Parts.compute(result, meta.partType);

    pageChrome(ctx, t("planTitle"), meta.name || "", pageNo, totalPages);

    var margin = 70;
    var top = 150;
    var legendW = 480;
    var gridAreaW = PAGE_W - margin * 2 - legendW - 40;
    var gridAreaH = PAGE_H - top - 90;
    var cell = Math.max(4, Math.min(28, Math.floor(Math.min(gridAreaW / (result.width + 0.9), gridAreaH / (result.height + 0.9)))));
    var labelM = Math.max(16, Math.round(cell * 0.85));

    drawGrid(ctx, result, {
      cell: cell,
      ox: margin + labelM,
      oy: top + labelM + Math.max(0, (gridAreaH - result.height * cell) / 2 - labelM / 2),
      numbersMap: numbering.numbers,
      numbers: true
    });

    /* right column: stats + legend */
    var rx = PAGE_W - margin - legendW;
    var ry = top + 10;

    ctx.fillStyle = "#24211b";
    ctx.font = "800 18px " + FONT;
    ctx.fillText(t("overviewTitle"), rx, ry);

    ctx.font = "500 14px " + FONT;
    ctx.fillStyle = "#4c4739";
    ctx.fillText(t("summaryLine", {
      w: result.width, h: result.height, total: info.total,
      colors: info.colorCount, plates: info.baseplates.count
    }), rx, ry + 28, legendW);

    ctx.fillStyle = "#6d6759";
    ctx.fillText(t("partTypeLabel") + ": " + Parts.partName(meta.partType, I18n.getLang()), rx, ry + 50);

    var legY = ry + 86;
    ctx.fillStyle = "#24211b";
    ctx.font = "700 15px " + FONT;
    ctx.fillText(t("legendTitle"), rx, legY);
    drawLegend(ctx, numbering.used, { ox: rx, oy: legY + 12, maxWidth: legendW, lineH: 21 });

    return canvas;
  }

  function renderSectionPage(desc, result, meta, pageNo, totalPages) {
    var canvas = pageCanvas();
    var ctx = canvas.getContext("2d");
    var t = I18n.t;
    var sec = sectionInfo(result, desc.section);
    var numbering = Parts.buildNumbering(result);
    var entries = sectionEntries(result, sec, numbering);

    pageChrome(ctx,
      t("sectionTitle", {
        n: sec.index + 1,
        c1: colLabel(sec.sx), c2: colLabel(sec.sx + sec.sw - 1),
        r1: sec.sy + 1, r2: sec.sy + sec.sh
      }),
      t("baseplate") + " · " + sec.sw + " × " + sec.sh + " studs · " + t("piecesN", { n: entries.reduce(function (s, e) { return s + e.count; }, 0) }),
      pageNo, totalPages);

    var cell = 32;
    var labelM = Math.round(cell * 0.85);
    var gridW = sec.sw * cell;
    var ox = 90 + labelM;
    var oy = 170 + labelM;
    drawGrid(ctx, result, {
      cell: cell,
      ox: ox, oy: oy,
      width: sec.sw, height: sec.sh,
      sx: sec.sx, sy: sec.sy,
      originCol: sec.sx, originRow: sec.sy,
      numbersMap: numbering.numbers,
      numbers: true
    });

    var rx = ox + gridW + 70;
    var ry = oy + 4;
    ctx.fillStyle = "#24211b";
    ctx.font = "700 16px " + FONT;
    ctx.fillText(t("legendTitle"), rx, ry);
    var legW = PAGE_W - rx - 70;
    drawLegend(ctx, entries, { ox: rx, oy: ry + 14, maxWidth: legW, lineH: 24 });

    return canvas;
  }

  function renderStepsPage(desc, result, meta, pageNo, totalPages) {
    var canvas = pageCanvas();
    var ctx = canvas.getContext("2d");
    var t = I18n.t;
    var built = buildSteps(result, desc.section);
    var sec = built.section;
    var steps = built.steps;
    var numbering = Parts.buildNumbering(result);

    var stepsPerPage = desc.stepsPerPage;
    var start = desc.page * stepsPerPage;
    var slice = steps.slice(start, start + stepsPerPage);
    var end = start + slice.length;

    pageChrome(ctx,
      t("buildSequence") + " – " + t("sectionOption", { n: sec.index + 1 }),
      t("stepN", { n: start + 1 }) + "–" + (end) + " / " + steps.length + " · " + t("sectionTitle", {
        n: sec.index + 1,
        c1: colLabel(sec.sx), c2: colLabel(sec.sx + sec.sw - 1),
        r1: sec.sy + 1, r2: sec.sy + sec.sh
      }),
      pageNo, totalPages);

    var y = 150;
    var cell = 24;
    var blockH = 60;
    var stripX = 220;

    slice.forEach(function (step) {
      var stepNo = start + slice.indexOf(step) + 1;
      /* row chip */
      ctx.fillStyle = "#f6f1e4";
      roundRect(ctx, 70, y, 60, 44, 8);
      ctx.fill();
      ctx.fillStyle = "#24211b";
      ctx.font = "700 16px " + MONO;
      ctx.textAlign = "center";
      ctx.fillText("R" + step.row, 100, y + 27);
      ctx.textAlign = "left";

      /* header line */
      ctx.fillStyle = "#24211b";
      ctx.font = "700 13px " + FONT;
      ctx.fillText(t("stepN", { n: stepNo }) + " · " + t("rowN", { n: step.row }) + " · " + t("piecesN", { n: step.total }), stripX, y + 10);

      /* strip */
      for (var x = 0; x < sec.sw; x++) {
        var idx = result.cells[(sec.sy + step.localRow) * result.width + (sec.sx + x)];
        var px = stripX + x * cell;
        var py = y + 18;
        if (idx < 0) {
          ctx.fillStyle = "#f4efe3";
          ctx.fillRect(px, py, cell, cell);
        } else {
          var c = result.palette[idx];
          ctx.fillStyle = c.hex;
          ctx.fillRect(px, py, cell, cell);
          var n = numbering.numbers.get(idx);
          if (n != null && cell >= 14) {
            ctx.fillStyle = ColorUtil.contrastText(c.hex);
            ctx.font = "700 10px " + MONO;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(n), px + cell / 2, py + cell / 2 + 0.5);
            ctx.textAlign = "left";
            ctx.textBaseline = "alphabetic";
          }
        }
        ctx.strokeStyle = "rgba(30,26,18,0.16)";
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, cell - 1, cell - 1);
      }
      ctx.strokeStyle = "#26221a";
      ctx.lineWidth = 1.5;
      ctx.strokeRect(stripX + 1, y + 19, sec.sw * cell - 2, cell - 2);

      y += blockH;
    });

    return canvas;
  }

  function renderPartsPage(desc, result, meta, pageNo, totalPages) {
    var canvas = pageCanvas();
    var ctx = canvas.getContext("2d");
    var t = I18n.t;
    var info = Parts.compute(result, meta.partType);

    pageChrome(ctx, t("tabParts"), meta.name || "", pageNo, totalPages);

    var top = 160;
    ctx.fillStyle = "#24211b";
    ctx.font = "700 17px " + FONT;
    ctx.fillText(t("summaryLine", {
      w: result.width, h: result.height, total: info.total,
      colors: info.colorCount, plates: info.baseplates.count
    }), 70, top);
    ctx.font = "500 14px " + FONT;
    ctx.fillStyle = "#6d6759";
    ctx.fillText(t("partTypeLabel") + ": " + Parts.partName(meta.partType, I18n.getLang()) +
      " · " + t("baseplate") + ": " + info.baseplates.count +
      " (" + info.baseplates.cols + " × " + info.baseplates.rows + ")", 70, top + 24);

    var rowH = 24;
    var startY = top + 60;
    var rowsPerPage = Math.floor((PAGE_H - startY - 70) / rowH);
    var rows = info.rows.slice(desc.page * rowsPerPage, desc.page * rowsPerPage + rowsPerPage);

    /* header */
    ctx.font = "700 12px " + FONT;
    ctx.fillStyle = "#7d7668";
    ctx.textBaseline = "middle";
    var y0 = startY;
    ctx.fillText(t("numShort"), 70, y0);
    ctx.fillText(t("partsColor"), 130, y0);
    ctx.fillText(t("partsPart"), 700, y0);
    ctx.textAlign = "right";
    ctx.fillText(t("partsCount"), PAGE_W - 70, y0);
    ctx.textAlign = "left";
    ctx.strokeStyle = "#cfc6b4";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(70, y0 + 14); ctx.lineTo(PAGE_W - 70, y0 + 14); ctx.stroke();

    rows.forEach(function (r, i) {
      var y = startY + 30 + i * rowH + rowH / 2;
      if (i % 2 === 0) {
        ctx.fillStyle = "#faf6ec";
        ctx.fillRect(64, y - rowH / 2, PAGE_W - 128, rowH);
      }
      ctx.fillStyle = "#7d7668";
      ctx.font = "600 13px " + MONO;
      ctx.fillText(String(r.number), 70, y);
      ctx.fillStyle = r.hex;
      roundRect(ctx, 126, y - 8, 16, 16, 3);
      ctx.fill();
      ctx.strokeStyle = "rgba(0,0,0,.2)"; ctx.lineWidth = 1; ctx.stroke();
      ctx.fillStyle = "#24211b";
      ctx.font = "500 14px " + FONT;
      ctx.fillText(r.name, 152, y);
      ctx.fillStyle = "#4c4739";
      ctx.fillText(Parts.partName(meta.partType, I18n.getLang()), 700, y);
      ctx.textAlign = "right";
      ctx.font = "700 14px " + MONO;
      ctx.fillText(String(r.count), PAGE_W - 70, y);
      ctx.textAlign = "left";
    });

    /* total */
    var ty = startY + 30 + rows.length * rowH + 26;
    ctx.strokeStyle = "#cfc6b4";
    ctx.beginPath(); ctx.moveTo(70, ty - 16); ctx.lineTo(PAGE_W - 70, ty - 16); ctx.stroke();
    ctx.fillStyle = "#24211b";
    ctx.font = "800 16px " + FONT;
    ctx.fillText(t("partsTotal"), 70, ty + 4);
    ctx.textAlign = "right";
    ctx.fillText(String(info.total), PAGE_W - 70, ty + 4);
    ctx.textAlign = "left";

    return canvas;
  }

  function stepsPerPage() {
    return Math.floor((PAGE_H - 150 - 40) / 60);
  }

  function buildPageDescriptors(result) {
    var descs = [];
    descs.push({ type: "overview" });
    var n = sectionCount(result);
    for (var s = 0; s < n; s++) {
      descs.push({ type: "section", section: s });
    }
    var per = stepsPerPage();
    for (s = 0; s < n; s++) {
      var sec = sectionInfo(result, s);
      var pages = Math.ceil(sec.sh / per);
      for (var p = 0; p < pages; p++) {
        descs.push({ type: "steps", section: s, page: p, stepsPerPage: per });
      }
    }
    var info = Parts.compute(result, "plate");
    var rowsPerPage = Math.floor((PAGE_H - 220 - 70) / 24);
    var partsPages = Math.max(1, Math.ceil(info.rows.length / rowsPerPage));
    for (p = 0; p < partsPages; p++) {
      descs.push({ type: "parts", page: p, rowsPerPage: rowsPerPage });
    }
    return descs;
  }

  function renderPage(desc, result, meta, pageNo, totalPages) {
    switch (desc.type) {
      case "overview": return renderOverviewPage(desc, result, meta, pageNo, totalPages);
      case "section": return renderSectionPage(desc, result, meta, pageNo, totalPages);
      case "steps": return renderStepsPage(desc, result, meta, pageNo, totalPages);
      case "parts": return renderPartsPage(desc, result, meta, pageNo, totalPages);
    }
    return null;
  }

  async function exportPdf(result, meta, onPage) {
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
    var descs = buildPageDescriptors(result);
    for (var i = 0; i < descs.length; i++) {
      var cv = renderPage(descs[i], result, meta, i + 1, descs.length);
      if (i > 0) doc.addPage();
      doc.addImage(cv.toDataURL("image/jpeg", 0.93), "JPEG", 0, 0, 297, 210);
      if (onPage) onPage(i + 1, descs.length);
      await new Promise(function (r) { setTimeout(r, 0); });
    }
    return doc;
  }

  window.Plan = {
    colLabel: colLabel,
    sectionInfo: sectionInfo,
    sectionCount: sectionCount,
    renderOverviewImage: renderOverviewImage,
    renderSectionImage: renderSectionImage,
    buildSteps: buildSteps,
    exportPdf: exportPdf,
    PAGE_W: PAGE_W,
    PAGE_H: PAGE_H
  };
})();
