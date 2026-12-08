/* ============================================================
   BrickCanvas – exports (ZIP / PNG / PDF / CSV)
   ============================================================ */
(function () {
  "use strict";

  function sanitize(name) {
    return String(name || "mosaic")
      .replace(/\.[^.]+$/, "")
      .replace(/[\\/:*?"<>|]+/g, "-")
      .replace(/\s+/g, " ")
      .trim() || "mosaic";
  }

  function downloadBlob(blob, filename) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }

  function downloadText(text, filename, mime) {
    downloadBlob(new Blob([text], { type: mime || "text/plain;charset=utf-8" }), filename);
  }

  function canvasToBlob(canvas) {
    return new Promise(function (resolve) {
      if (canvas.toBlob) canvas.toBlob(function (b) { resolve(b); }, "image/png");
      else {
        var data = canvas.toDataURL("image/png").split(",")[1];
        var bin = atob(data);
        var arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        resolve(new Blob([arr], { type: "image/png" }));
      }
    });
  }

  /* overrides: Map "x,y" -> hex string (or null for empty) */
  function applyOverrides(result, overrides) {
    if (!overrides || !overrides.size) return;
    overrides.forEach(function (value, key) {
      var p = key.split(",");
      var x = +p[0], y = +p[1];
      if (x < 0 || y < 0 || x >= result.width || y >= result.height) return;
      if (value === null) {
        result.cells[y * result.width + x] = -1;
        return;
      }
      for (var i = 0; i < result.palette.length; i++) {
        if (result.palette[i].hex === value) {
          result.cells[y * result.width + x] = i;
          return;
        }
      }
    });
  }

  function mosaicCanvas(result, partType) {
    var canvas = document.createElement("canvas");
    var cell = Math.max(12, Math.min(28, Math.round(700 / Math.max(result.width, result.height))));
    Mosaic.renderStuds(canvas, result, cell, partType);
    return canvas;
  }

  /* Builds all output assets for one processed image. */
  async function buildAssets(result, meta, onStage) {
    var assets = [];

    var mc = mosaicCanvas(result, meta.partType);
    assets.push({ name: "mosaic.png", blob: await canvasToBlob(mc) });

    if (onStage) onStage("plan.png");
    var pc = document.createElement("canvas");
    Plan.renderOverviewImage(pc, result, meta, { width: 2800 });
    assets.push({ name: "plan.png", blob: await canvasToBlob(pc) });

    if (onStage) onStage("plan.pdf");
    var doc = await Plan.exportPdf(result, meta);
    assets.push({ name: "plan.pdf", blob: doc.output("blob") });

    assets.push({
      name: "parts.csv",
      blob: new Blob([Parts.toCsv(result, meta.partType, I18n.getLang())], { type: "text/csv;charset=utf-8" })
    });

    return assets;
  }

  /* items: [{ name, img, crop, overrides }]  settings: mosaic settings */
  async function exportZip(items, settings, onProgress) {
    if (!window.JSZip) throw new Error("JSZip not loaded");
    var zip = new JSZip();
    var used = {};
    var total = items.length;

    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      if (onProgress) onProgress(i, total, "mosaic");
      var s = Object.assign({}, settings, { crop: item.crop || null });
      var result = Mosaic.process(item.img, s);
      if (!result) continue;
      applyOverrides(result, item.overrides);

      var base = sanitize(item.name);
      if (used[base]) base = base + "-" + (++used[base]);
      else used[base] = 1;

      var meta = { name: item.name, partType: s.partType };
      var assets = await buildAssets(result, meta, function (stage) {
        if (onProgress) onProgress(i, total, stage);
      });

      var folder = zip.folder(base);
      assets.forEach(function (a) { folder.file(a.name, a.blob); });
    }

    if (onProgress) onProgress(total, total, "zip");
    var blob = await zip.generateAsync({ type: "blob" }, function (md) {
      if (onProgress) onProgress(total, total, "zip", md.percent);
    });
    downloadBlob(blob, "brickcanvas-export.zip");
  }

  /* Single-image exports */
  async function exportMosaicPng(result, partType, name) {
    var canvas = mosaicCanvas(result, partType);
    downloadBlob(await canvasToBlob(canvas), sanitize(name) + "-mosaic.png");
  }

  async function exportPlanPng(result, meta) {
    var canvas = document.createElement("canvas");
    Plan.renderOverviewImage(canvas, result, meta, { width: 2800 });
    downloadBlob(await canvasToBlob(canvas), sanitize(meta.name) + "-plan.png");
  }

  async function exportPdfFile(result, meta) {
    var doc = await Plan.exportPdf(result, meta);
    downloadBlob(doc.output("blob"), sanitize(meta.name) + "-plan.pdf");
  }

  function exportCsvFile(result, partType, name) {
    downloadText(Parts.toCsv(result, partType, I18n.getLang()), sanitize(name) + "-parts.csv", "text/csv;charset=utf-8");
  }

  window.Exporter = {
    downloadBlob: downloadBlob,
    downloadText: downloadText,
    canvasToBlob: canvasToBlob,
    applyOverrides: applyOverrides,
    exportZip: exportZip,
    exportMosaicPng: exportMosaicPng,
    exportPlanPng: exportPlanPng,
    exportPdfFile: exportPdfFile,
    exportCsvFile: exportCsvFile
  };
})();
