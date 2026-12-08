/* ============================================================
   BrickCanvas – parts list & CSV
   ============================================================ */
(function () {
  "use strict";

  var PART_NAMES = {
    plate: { da: "1×1 plate", en: "1×1 plate" },
    tile: { da: "1×1 tile", en: "1×1 tile" },
    brick: { da: "1×1 brick", en: "1×1 brick" }
  };

  function partName(partType, lang) {
    var p = PART_NAMES[partType] || PART_NAMES.plate;
    return p[lang] || p.en;
  }

  /* Legend numbering: used colors sorted by count (desc), numbered 1..n */
  function buildNumbering(result) {
    var w = result.width, h = result.height;
    var counts = new Map();
    var empty = 0;
    for (var i = 0; i < result.cells.length; i++) {
      var idx = result.cells[i];
      if (idx < 0) { empty++; continue; }
      counts.set(idx, (counts.get(idx) || 0) + 1);
    }
    var used = Array.from(counts.entries())
      .map(function (e) {
        var c = result.palette[e[0]];
        return { paletteIndex: e[0], name: c.name, hex: c.hex, count: e[1] };
      })
      .sort(function (a, b) { return b.count - a.count; });

    var numbers = new Map();
    used.forEach(function (u, i) { u.number = i + 1; numbers.set(u.paletteIndex, i + 1); });

    return {
      used: used,
      numbers: numbers,
      empty: empty,
      total: w * h - empty,
      colorCount: used.length
    };
  }

  function compute(result, partType) {
    var numbering = buildNumbering(result);
    var bpCols = Math.ceil(result.width / 32);
    var bpRows = Math.ceil(result.height / 32);
    return {
      rows: numbering.used,
      total: numbering.total,
      colorCount: numbering.colorCount,
      empty: numbering.empty,
      baseplates: { cols: bpCols, rows: bpRows, count: bpCols * bpRows },
      partType: partType,
      width: result.width,
      height: result.height
    };
  }

  function toCsv(result, partType, lang) {
    var info = compute(result, partType);
    var lines = [];
    lines.push("category,item,color,hex,quantity");
    info.rows.forEach(function (r) {
      lines.push([
        "part",
        csvCell(partName(partType, "en")),
        csvCell(r.name),
        r.hex,
        r.count
      ].join(","));
    });
    if (info.empty > 0) lines.push(["empty_studs", "", "", "", info.empty].join(","));
    lines.push(["baseplate", "32x32", "", "", info.baseplates.count].join(","));
    return lines.join("\r\n") + "\r\n";
  }

  function csvCell(s) {
    s = String(s == null ? "" : s);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  window.Parts = {
    compute: compute,
    toCsv: toCsv,
    partName: partName,
    buildNumbering: buildNumbering
  };
})();
