/* ============================================================
   BrickCanvas – app
   UI glue: image batch, settings, preview, plan, parts, export.
   ============================================================ */
(function () {
  "use strict";

  var t = I18n.t;
  var LS_KEY = "brickcanvas.settings.v1";
  var uid = 0;

  var state = {
    images: [],
    activeId: null,
    zoom: 1,
    section: 0,
    settings: {
      width: 48,
      autoHeight: true,
      height: 48,
      partType: "plate",
      dithering: false,
      brightness: 100,
      contrast: 100,
      saturation: 100,
      bgMode: "off",
      bgColor: "#ffffff",
      bgTolerance: 20,
      bgAction: "empty",
      bgFill: "#F4F4F4"
    },
    enabledColors: { plate: new Set(), tile: new Set(), brick: new Set() }
  };

  var previewCell = 10;
  var processTimer = null;

  function $(id) { return document.getElementById(id); }

  function fmt(n) {
    try { return Number(n).toLocaleString(I18n.getLang() === "da" ? "da-DK" : "en-US"); }
    catch (e) { return String(n); }
  }

  function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

  /* ---------------- persistence ---------------- */

  function saveSettings() {
    try {
      localStorage.setItem(LS_KEY, JSON.stringify({
        settings: state.settings,
        lang: I18n.getLang(),
        zoom: state.zoom,
        colors: {
          plate: Array.from(state.enabledColors.plate),
          tile: Array.from(state.enabledColors.tile),
          brick: Array.from(state.enabledColors.brick)
        }
      }));
    } catch (e) { /* ignore */ }
  }

  function loadSettings() {
    var defaults = JSON.parse(JSON.stringify(state.settings));
    var data = null;
    try {
      var raw = localStorage.getItem(LS_KEY);
      if (raw) data = JSON.parse(raw);
    } catch (e) { data = null; }

    if (data && data.settings) {
      Object.keys(defaults).forEach(function (k) {
        if (data.settings[k] !== undefined) state.settings[k] = data.settings[k];
      });
    }
    if (data && data.zoom) state.zoom = clamp(+data.zoom || 1, 0.5, 6);

    ["plate", "tile", "brick"].forEach(function (pt) {
      var full = Mosaic.getPalette(pt);
      var saved = data && data.colors && data.colors[pt];
      var set = state.enabledColors[pt];
      if (Array.isArray(saved)) {
        full.forEach(function (c) { if (saved.indexOf(c.name) >= 0) set.add(c.name); });
        if (!set.size) full.forEach(function (c) { set.add(c.name); });
      } else {
        full.forEach(function (c) { set.add(c.name); });
      }
    });

    if (data && data.lang) I18n.setLang(data.lang);
  }

  /* ---------------- settings snapshot ---------------- */

  function enabledPalette(partType) {
    var set = state.enabledColors[partType];
    return Mosaic.getPalette(partType)
      .filter(function (c) { return set.has(c.name); })
      .map(function (c) { return { name: c.name, hex: c.hex }; });
  }

  function currentSettings() {
    var s = Object.assign({}, state.settings);
    s.palette = enabledPalette(s.partType);
    return s;
  }

  function meta(entry) {
    return {
      name: entry ? entry.name : "",
      partType: state.settings.partType
    };
  }

  /* ---------------- images ---------------- */

  function activeImage() {
    for (var i = 0; i < state.images.length; i++) {
      if (state.images[i].id === state.activeId) return state.images[i];
    }
    return null;
  }

  var ACCEPT_RE = /\.(png|jpe?g|jfif|webp|gif|bmp|avif|svg|ico|heic|heif|tiff?)$/i;

  function addFiles(files) {
    Array.from(files || []).forEach(function (file) {
      if (file.type && !file.type.startsWith("image/") && !ACCEPT_RE.test(file.name)) return;
      var reader = new FileReader();
      reader.onload = function () {
        var img = new Image();
        img.onload = function () {
          var entry = {
            id: "img" + (++uid),
            name: file.name,
            dataURL: reader.result,
            img: img,
            crop: null,
            overrides: new Map(),
            result: null,
            lastW: 0,
            lastH: 0
          };
          state.images.push(entry);
          if (!state.activeId) state.activeId = entry.id;
          renderImageList();
          if (state.activeId === entry.id) processActive();
          else scheduleProcess();
        };
        img.onerror = function () { showStatus(t("loadError") + ": " + file.name); };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  function removeImage(id) {
    state.images = state.images.filter(function (e) { return e.id !== id; });
    if (state.activeId === id) state.activeId = state.images.length ? state.images[0].id : null;
    renderImageList();
    processActive();
  }

  function renderImageList() {
    var list = $("imageList");
    list.innerHTML = "";
    state.images.forEach(function (entry) {
      var li = document.createElement("li");
      li.className = "image-item" + (entry.id === state.activeId ? " active" : "");

      var thumb = document.createElement("img");
      thumb.src = entry.dataURL;
      thumb.alt = "";

      var name = document.createElement("span");
      name.className = "name";
      name.textContent = entry.name;
      name.title = entry.name;

      var actions = document.createElement("span");
      actions.className = "actions";

      var cropBtn = document.createElement("button");
      cropBtn.type = "button";
      cropBtn.className = "icon-btn";
      cropBtn.title = t("cropBtn");
      cropBtn.textContent = "✂";
      cropBtn.addEventListener("click", function (e) { e.stopPropagation(); openCrop(entry); });

      var removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className = "icon-btn";
      removeBtn.title = t("removeBtn");
      removeBtn.textContent = "✕";
      removeBtn.addEventListener("click", function (e) { e.stopPropagation(); removeImage(entry.id); });

      actions.appendChild(cropBtn);
      actions.appendChild(removeBtn);
      li.appendChild(thumb);
      li.appendChild(name);
      li.appendChild(actions);
      li.addEventListener("click", function () {
        state.activeId = entry.id;
        renderImageList();
        processActive();
      });
      list.appendChild(li);
    });
    $("noImagesHint").hidden = state.images.length > 0;
  }

  /* ---------------- processing ---------------- */

  function scheduleProcess() {
    clearTimeout(processTimer);
    processTimer = setTimeout(processActive, 140);
  }

  function processActive() {
    clearTimeout(processTimer);
    var entry = activeImage();
    if (!entry) {
      renderAll();
      return;
    }
    var s = currentSettings();
    s.crop = entry.crop;
    var result = Mosaic.process(entry.img, s);
    if (!result) {
      showStatus(t("paletteEmpty"));
      return;
    }
    if (entry.lastW === result.width && entry.lastH === result.height) {
      Exporter.applyOverrides(result, entry.overrides);
    } else {
      entry.overrides = new Map();
      entry.lastW = result.width;
      entry.lastH = result.height;
    }
    entry.result = result;
    if (state.section > Plan.sectionCount(result)) state.section = 0;
    renderAll();
  }

  function renderAll() {
    renderPreview();
    renderPlan();
    renderParts();
    renderStatus();
    var entry = activeImage();
    var has = !!(entry && entry.result);
    $("exportZip").disabled = state.images.length === 0;
    $("exportPng").disabled = !has;
    $("exportPdf").disabled = !has;
    $("exportCsv").disabled = !has;
  }

  /* ---------------- preview ---------------- */

  function renderPreview() {
    var entry = activeImage();
    var canvas = $("previewCanvas");
    var empty = $("previewEmpty");
    if (!entry || !entry.result) {
      canvas.hidden = true;
      empty.hidden = false;
      return;
    }
    empty.hidden = true;
    canvas.hidden = false;
    var wrap = $("previewWrap");
    var fit = clamp(Math.floor((wrap.clientWidth - 56) / entry.result.width), 3, 30);
    previewCell = clamp(Math.round(fit * state.zoom), 2, 64);
    Mosaic.renderStuds(canvas, entry.result, previewCell, state.settings.partType);
  }

  function previewClick(e) {
    var entry = activeImage();
    if (!entry || !entry.result) return;
    var canvas = $("previewCanvas");
    var rect = canvas.getBoundingClientRect();
    if (!rect.width) return;
    var scale = canvas.width / rect.width;
    var x = Math.floor((e.clientX - rect.left) * scale / previewCell);
    var y = Math.floor((e.clientY - rect.top) * scale / previewCell);
    if (x < 0 || y < 0 || x >= entry.result.width || y >= entry.result.height) return;
    openPopover(entry, x, y, e.clientX, e.clientY);
  }

  /* ---------------- color edit popover ---------------- */

  var popoverCtx = null;

  function openPopover(entry, x, y, clientX, clientY) {
    popoverCtx = { entry: entry, x: x, y: y };
    var pop = $("editPopover");
    $("popoverTitle").textContent = t("studTitle", { c: Plan.colLabel(x), r: y + 1 });

    var wrap = $("popoverSwatches");
    wrap.innerHTML = "";
    var palette = enabledPalette(state.settings.partType);
    palette.forEach(function (c, idx) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "swatch";
      b.style.background = c.hex;
      b.title = c.name;
      b.addEventListener("click", function () {
        entry.overrides.set(x + "," + y, c.hex);
        entry.result.cells[y * entry.result.width + x] = idx;
        closePopover();
        renderPreview(); renderPlan(); renderParts(); renderStatus();
      });
      wrap.appendChild(b);
    });

    pop.hidden = false;
    var pw = pop.offsetWidth || 240;
    var ph = pop.offsetHeight || 260;
    pop.style.left = clamp(clientX + 12, 8, window.innerWidth - pw - 8) + "px";
    pop.style.top = clamp(clientY + 12, 8, window.innerHeight - ph - 8) + "px";
  }

  function closePopover() {
    $("editPopover").hidden = true;
    popoverCtx = null;
  }

  /* ---------------- plan ---------------- */

  function renderPlan() {
    var entry = activeImage();
    var sel = $("sectionSelect");
    var canvas = $("planCanvas");
    var stepsList = $("stepsList");
    var metaEl = $("planMeta");

    if (!entry || !entry.result) {
      sel.innerHTML = "";
      canvas.width = 0; canvas.height = 0;
      stepsList.innerHTML = '<p class="muted">' + t("emptyPreview") + "</p>";
      metaEl.textContent = "";
      return;
    }

    var n = Plan.sectionCount(entry.result);
    if (sel.options.length !== n + 1) {
      var keep = state.section;
      sel.innerHTML = "";
      sel.add(new Option(t("sectionOverview"), "0"));
      for (var i = 1; i <= n; i++) sel.add(new Option(t("sectionOption", { n: i }), String(i)));
      state.section = clamp(keep, 0, n);
      sel.value = String(state.section);
    }

    var wrap = document.querySelector("#tab-plan .plan-wrap");
    var width = clamp(wrap.clientWidth - 64, 480, 1400);

    if (state.section === 0) {
      Plan.renderOverviewImage(canvas, entry.result, meta(entry), { width: width });
      stepsList.innerHTML = '<p class="muted">' + t("chooseSection") + "</p>";
    } else {
      Plan.renderSectionImage(canvas, entry.result, state.section - 1, meta(entry), { width: Math.min(width, 1150) });
      renderSteps(entry.result, state.section - 1);
    }

    var info = Parts.compute(entry.result, state.settings.partType);
    metaEl.textContent = t("summaryLine", {
      w: entry.result.width, h: entry.result.height,
      total: fmt(info.total), colors: info.colorCount, plates: info.baseplates.count
    });
  }

  function renderSteps(result, sectionIdx) {
    var built = Plan.buildSteps(result, sectionIdx);
    var html = "";
    built.steps.forEach(function (step, i) {
      var chips = step.items.map(function (it) {
        return '<span class="chip"><i style="background:' + it.hex + '"></i>' + it.count + "× " + it.name + "</span>";
      }).join("");
      if (!chips) chips = '<span class="muted">–</span>';
      html += '<div class="step-row"><span class="step-no">' + t("stepN", { n: i + 1 }) + " · " + t("rowN", { n: step.row }) + '</span><div class="step-chips">' + chips + "</div></div>";
    });
    $("stepsList").innerHTML = html;
  }

  /* ---------------- parts ---------------- */

  function renderParts() {
    var entry = activeImage();
    var el = $("partsTable");
    if (!entry || !entry.result) {
      el.innerHTML = '<p class="muted">' + t("emptyPreview") + "</p>";
      return;
    }
    var info = Parts.compute(entry.result, state.settings.partType);
    var partName = Parts.partName(state.settings.partType, I18n.getLang());

    var html = '<div class="parts-summary">' +
      '<span class="stat-pill">' + t("partsSummaryPieces", { n: fmt(info.total) }) + "</span>" +
      '<span class="stat-pill">' + t("partsSummaryColors", { n: info.colorCount }) + "</span>" +
      '<span class="stat-pill">' + t("partsSummaryPlates", { n: info.baseplates.count }) + " (" + info.baseplates.cols + " × " + info.baseplates.rows + ")</span>" +
      "</div>";

    html += "<table><thead><tr>" +
      '<th style="width:40px">#</th>' +
      "<th>" + t("partsColor") + "</th>" +
      "<th>" + t("partsPart") + "</th>" +
      '<th style="text-align:right">' + t("partsCount") + "</th>" +
      "</tr></thead><tbody>";

    info.rows.forEach(function (r) {
      html += "<tr>" +
        '<td class="num">' + r.number + "</td>" +
        '<td><span class="sw" style="background:' + r.hex + '"></span> &nbsp;' + r.name + "</td>" +
        "<td>" + partName + "</td>" +
        '<td style="text-align:right" class="num">' + fmt(r.count) + "</td>" +
        "</tr>";
    });

    html += "</tbody><tfoot><tr>" +
      "<td></td><td>" + t("partsTotal") + "</td><td>" + partName + "</td>" +
      '<td style="text-align:right">' + fmt(info.total) + "</td></tr></tfoot></table>";

    el.innerHTML = html;
  }

  /* ---------------- status ---------------- */

  var statusTimeout = null;

  function renderStatus() {
    var entry = activeImage();
    var bar = $("statusbar");
    if (statusTimeout) return;
    if (!entry || !entry.result) {
      bar.textContent = t("noImageStatus");
      return;
    }
    var info = Parts.compute(entry.result, state.settings.partType);
    bar.textContent = t("statusReady", {
      w: entry.result.width,
      h: entry.result.height,
      n: fmt(info.total),
      c: info.colorCount,
      b: info.baseplates.count
    });
  }

  function showStatus(msg) {
    var bar = $("statusbar");
    bar.textContent = msg;
    if (statusTimeout) clearTimeout(statusTimeout);
    statusTimeout = setTimeout(function () {
      statusTimeout = null;
      renderStatus();
    }, 4000);
  }

  /* ---------------- palette UI ---------------- */

  function renderPalette() {
    var grid = $("paletteGrid");
    grid.innerHTML = "";
    var full = Mosaic.getPalette(state.settings.partType);
    var enabled = state.enabledColors[state.settings.partType];

    full.forEach(function (c) {
      var b = document.createElement("button");
      b.type = "button";
      b.className = "swatch" + (enabled.has(c.name) ? "" : " off");
      b.style.background = c.hex;
      b.title = c.name;
      b.addEventListener("click", function () {
        if (enabled.has(c.name)) enabled.delete(c.name);
        else enabled.add(c.name);
        b.classList.toggle("off");
        updatePaletteCount();
        saveSettings();
        scheduleProcess();
      });
      grid.appendChild(b);
    });
    updatePaletteCount();
  }

  function updatePaletteCount() {
    var full = Mosaic.getPalette(state.settings.partType);
    var enabled = state.enabledColors[state.settings.partType];
    $("paletteCount").textContent = t("paletteCount", { n: enabled.size, total: full.length });
  }

  /* ---------------- crop ---------------- */

  var cropState = null;

  function openCrop(entry) {
    var modal = $("cropModal");
    var canvas = $("cropCanvas");
    var nw = entry.img.naturalWidth || entry.img.width;
    var nh = entry.img.naturalHeight || entry.img.height;
    var maxW = Math.min(920, window.innerWidth - 120);
    var maxH = Math.min(560, window.innerHeight - 280);
    var scale = Math.min(maxW / nw, maxH / nh, 1);

    canvas.width = Math.max(1, Math.round(nw * scale));
    canvas.height = Math.max(1, Math.round(nh * scale));

    var rect = entry.crop
      ? { x: entry.crop.x * scale, y: entry.crop.y * scale, w: entry.crop.w * scale, h: entry.crop.h * scale }
      : { x: 0, y: 0, w: canvas.width, h: canvas.height };

    cropState = { entry: entry, canvas: canvas, scale: scale, rect: rect, drag: null };
    drawCrop();
    modal.hidden = false;
  }

  function drawCrop() {
    if (!cropState) return;
    var c = cropState.canvas;
    var ctx = c.getContext("2d");
    var r = cropState.rect;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(cropState.entry.img, 0, 0, c.width, c.height);

    ctx.fillStyle = "rgba(18,16,10,0.58)";
    ctx.fillRect(0, 0, c.width, r.y);
    ctx.fillRect(0, r.y + r.h, c.width, c.height - (r.y + r.h));
    ctx.fillRect(0, r.y, r.x, r.h);
    ctx.fillRect(r.x + r.w, r.y, c.width - (r.x + r.w), r.h);

    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 2;
    ctx.strokeRect(r.x + 1, r.y + 1, r.w - 2, r.h - 2);
    ctx.strokeStyle = "rgba(0,0,0,0.5)";
    ctx.lineWidth = 1;
    ctx.strokeRect(r.x + 2.5, r.y + 2.5, r.w - 5, r.h - 5);
  }

  function cropPos(e) {
    var rect = cropState.canvas.getBoundingClientRect();
    var scale = cropState.canvas.width / rect.width;
    return {
      x: clamp((e.clientX - rect.left) * scale, 0, cropState.canvas.width),
      y: clamp((e.clientY - rect.top) * scale, 0, cropState.canvas.height)
    };
  }

  function bindCrop() {
    var canvas = $("cropCanvas");
    canvas.addEventListener("pointerdown", function (e) {
      if (!cropState) return;
      var p = cropPos(e);
      cropState.drag = { x0: p.x, y0: p.y };
      try { canvas.setPointerCapture(e.pointerId); } catch (err) { /* synthetic or inactive pointer */ }
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!cropState || !cropState.drag) return;
      var p = cropPos(e);
      var d = cropState.drag;
      cropState.rect = {
        x: Math.min(d.x0, p.x),
        y: Math.min(d.y0, p.y),
        w: Math.abs(p.x - d.x0),
        h: Math.abs(p.y - d.y0)
      };
      if (cropState.rect.w < 8 || cropState.rect.h < 8) {
        cropState.rect.w = Math.max(cropState.rect.w, 8);
        cropState.rect.h = Math.max(cropState.rect.h, 8);
      }
      drawCrop();
    });
    canvas.addEventListener("pointerup", function () {
      if (cropState) cropState.drag = null;
    });

    $("cropReset").addEventListener("click", function () {
      if (!cropState) return;
      cropState.rect = { x: 0, y: 0, w: cropState.canvas.width, h: cropState.canvas.height };
      drawCrop();
    });
    $("cropCancel").addEventListener("click", function () {
      $("cropModal").hidden = true;
      cropState = null;
    });
    $("cropApply").addEventListener("click", function () {
      if (!cropState) return;
      var r = cropState.rect;
      var s = cropState.scale;
      var entry = cropState.entry;
      if (r.w >= 8 && r.h >= 8 && (r.x > 0 || r.y > 0 || r.w < cropState.canvas.width - 1 || r.h < cropState.canvas.height - 1)) {
        entry.crop = {
          x: Math.round(r.x / s),
          y: Math.round(r.y / s),
          w: Math.max(1, Math.round(r.w / s)),
          h: Math.max(1, Math.round(r.h / s))
        };
      } else {
        entry.crop = null;
      }
      $("cropModal").hidden = true;
      cropState = null;
      processActive();
    });
  }

  /* ---------------- controls ---------------- */

  function syncControls() {
    var s = state.settings;
    $("widthInput").value = s.width;
    $("autoHeight").checked = s.autoHeight;
    $("heightInput").value = s.height;
    $("heightRow").hidden = s.autoHeight;
    $("brightness").value = s.brightness;
    $("brightnessOut").textContent = s.brightness + "%";
    $("contrast").value = s.contrast;
    $("contrastOut").textContent = s.contrast + "%";
    $("saturation").value = s.saturation;
    $("saturationOut").textContent = s.saturation + "%";
    $("dithering").checked = s.dithering;
    $("bgMode").value = s.bgMode;
    $("bgOptions").hidden = s.bgMode === "off";
    $("bgColorRow").hidden = s.bgMode !== "color";
    $("bgColor").value = s.bgColor;
    $("bgTolerance").value = s.bgTolerance;
    $("bgToleranceOut").textContent = s.bgTolerance;
    $("bgAction").value = s.bgAction;
    $("bgFillRow").hidden = s.bgAction !== "color";
    $("bgFill").value = s.bgFill;

    document.querySelectorAll("#partSwitch button").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-part") === s.partType);
    });
    document.querySelectorAll("#langSwitch button").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-lang") === I18n.getLang());
    });
  }

  function bindControls() {
    $("widthInput").addEventListener("input", function () {
      state.settings.width = clamp(Math.round(+this.value) || 48, 1, 400);
      saveSettings(); scheduleProcess();
    });
    $("autoHeight").addEventListener("change", function () {
      state.settings.autoHeight = this.checked;
      $("heightRow").hidden = this.checked;
      saveSettings(); scheduleProcess();
    });
    $("heightInput").addEventListener("input", function () {
      state.settings.height = clamp(Math.round(+this.value) || 48, 1, 400);
      saveSettings(); scheduleProcess();
    });

    [["brightness", "brightness"], ["contrast", "contrast"], ["saturation", "saturation"]].forEach(function (pair) {
      var el = $(pair[0]);
      el.addEventListener("input", function () {
        state.settings[pair[1]] = +el.value;
        $(pair[0] + "Out").textContent = el.value + "%";
        saveSettings(); scheduleProcess();
      });
    });

    $("dithering").addEventListener("change", function () {
      state.settings.dithering = this.checked;
      saveSettings(); scheduleProcess();
    });

    $("bgMode").addEventListener("change", function () {
      state.settings.bgMode = this.value;
      $("bgOptions").hidden = this.value === "off";
      $("bgColorRow").hidden = this.value !== "color";
      saveSettings(); scheduleProcess();
    });
    $("bgColor").addEventListener("input", function () {
      state.settings.bgColor = this.value;
      saveSettings(); scheduleProcess();
    });
    $("bgTolerance").addEventListener("input", function () {
      state.settings.bgTolerance = +this.value;
      $("bgToleranceOut").textContent = this.value;
      saveSettings(); scheduleProcess();
    });
    $("bgAction").addEventListener("change", function () {
      state.settings.bgAction = this.value;
      $("bgFillRow").hidden = this.value !== "color";
      saveSettings(); scheduleProcess();
    });
    $("bgFill").addEventListener("input", function () {
      state.settings.bgFill = this.value;
      saveSettings(); scheduleProcess();
    });

    document.querySelectorAll("#partSwitch button").forEach(function (b) {
      b.addEventListener("click", function () {
        state.settings.partType = b.getAttribute("data-part");
        document.querySelectorAll("#partSwitch button").forEach(function (x) { x.classList.toggle("active", x === b); });
        renderPalette();
        saveSettings();
        processActive();
      });
    });

    $("paletteAll").addEventListener("click", function () {
      var set = state.enabledColors[state.settings.partType];
      Mosaic.getPalette(state.settings.partType).forEach(function (c) { set.add(c.name); });
      renderPalette(); saveSettings(); scheduleProcess();
    });
    $("paletteNone").addEventListener("click", function () {
      state.enabledColors[state.settings.partType].clear();
      renderPalette(); saveSettings(); scheduleProcess();
    });

    document.querySelectorAll("#langSwitch button").forEach(function (b) {
      b.addEventListener("click", function () { setLang(b.getAttribute("data-lang")); });
    });

    document.querySelectorAll("#tabs button").forEach(function (b) {
      b.addEventListener("click", function () {
        var tab = b.getAttribute("data-tab");
        document.querySelectorAll("#tabs button").forEach(function (x) { x.classList.toggle("active", x === b); });
        ["preview", "plan", "parts"].forEach(function (name) {
          $("tab-" + name).hidden = name !== tab;
        });
        if (tab === "plan") renderPlan();
        if (tab === "parts") renderParts();
        if (tab === "preview") renderPreview();
      });
    });

    $("sectionSelect").addEventListener("change", function () {
      state.section = +this.value || 0;
      renderPlan();
    });

    $("zoomIn").addEventListener("click", function () { state.zoom = clamp(state.zoom * 1.25, 0.5, 6); saveSettings(); renderPreview(); });
    $("zoomOut").addEventListener("click", function () { state.zoom = clamp(state.zoom / 1.25, 0.5, 6); saveSettings(); renderPreview(); });
    $("zoomFit").addEventListener("click", function () { state.zoom = 1; saveSettings(); renderPreview(); });

    $("previewCanvas").addEventListener("click", previewClick);
    $("popoverClose").addEventListener("click", closePopover);
    $("popoverClear").addEventListener("click", function () {
      if (!popoverCtx) return;
      var pc = popoverCtx;
      pc.entry.overrides.set(pc.x + "," + pc.y, null);
      pc.entry.result.cells[pc.y * pc.entry.result.width + pc.x] = -1;
      closePopover();
      renderPreview(); renderPlan(); renderParts(); renderStatus();
    });

    /* file input + drag & drop */
    $("dropZone").addEventListener("click", function () { $("fileInput").click(); });
    $("dropZone").addEventListener("keydown", function (e) {
      if (e.key === "Enter" || e.key === " ") { e.preventDefault(); $("fileInput").click(); }
    });
    $("fileInput").addEventListener("change", function () {
      addFiles(this.files);
      this.value = "";
    });

    var dz = $("dropZone");
    ["dragenter", "dragover"].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.add("dragover"); });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      dz.addEventListener(ev, function (e) { e.preventDefault(); dz.classList.remove("dragover"); });
    });
    dz.addEventListener("drop", function (e) {
      if (e.dataTransfer && e.dataTransfer.files) addFiles(e.dataTransfer.files);
    });

    /* export */
    $("exportZip").addEventListener("click", function () {
      if (!state.images.length) return;
      var btn = this;
      btn.disabled = true;
      var prog = $("exportProgress");
      prog.hidden = false;
      $("exportProgressBar").style.width = "0%";
      $("exportProgressText").textContent = t("processing");

      Exporter.exportZip(
        state.images.map(function (e) {
          return { name: e.name, img: e.img, crop: e.crop, overrides: e.overrides };
        }),
        currentSettings(),
        function (i, total, stage, pct) {
          var ratio = total ? Math.min(1, i / total) : 0;
          if (stage === "zip") ratio = Math.min(1, (pct || 0) / 100);
          $("exportProgressBar").style.width = Math.round(ratio * 100) + "%";
          $("exportProgressText").textContent = stage === "zip"
            ? t("exportDone") + " " + Math.round(pct || 100) + "%"
            : t("exporting", { n: Math.min(i + 1, total), total: total });
        }
      ).then(function () {
        $("exportProgressBar").style.width = "100%";
        $("exportProgressText").textContent = t("exportDone");
        setTimeout(function () { prog.hidden = true; }, 2500);
      }).catch(function (err) {
        console.error(err);
        $("exportProgressText").textContent = t("exportError");
      }).finally(function () {
        btn.disabled = false;
      });
    });

    $("exportPng").addEventListener("click", function () {
      var entry = activeImage();
      if (!entry || !entry.result) return;
      Exporter.exportMosaicPng(entry.result, state.settings.partType, entry.name);
    });
    $("exportPdf").addEventListener("click", function () {
      var entry = activeImage();
      if (!entry || !entry.result) return;
      Exporter.exportPdfFile(entry.result, meta(entry));
    });
    $("exportCsv").addEventListener("click", function () {
      var entry = activeImage();
      if (!entry || !entry.result) return;
      Exporter.exportCsvFile(entry.result, state.settings.partType, entry.name);
    });

    var resizeTimer = null;
    window.addEventListener("resize", function () {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { renderPreview(); renderPlan(); }, 150);
    });

    document.addEventListener("click", function (e) {
      var pop = $("editPopover");
      if (!pop.hidden && !pop.contains(e.target) && e.target !== $("previewCanvas")) closePopover();
    });
  }

  /* ---------------- language ---------------- */

  function setLang(lang) {
    I18n.setLang(lang);
    I18n.applyI18n();
    document.querySelectorAll("#langSwitch button").forEach(function (b) {
      b.classList.toggle("active", b.getAttribute("data-lang") === lang);
    });
    renderImageList();
    renderPalette();
    renderPlan();
    renderParts();
    renderStatus();
    saveSettings();
  }

  /* ---------------- init ---------------- */

  function init() {
    loadSettings();
    I18n.applyI18n();
    syncControls();
    renderPalette();
    bindControls();
    bindCrop();
    renderAll();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
