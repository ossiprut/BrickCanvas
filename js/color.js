/* ============================================================
   BrickCanvas – color math
   sRGB -> CIELAB (D65) and CIEDE2000 color difference.
   ============================================================ */
(function () {
  "use strict";

  function srgbToLinear(c) {
    c /= 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }

  function rgbToXyz(r, g, b) {
    var rl = srgbToLinear(r), gl = srgbToLinear(g), bl = srgbToLinear(b);
    return [
      rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375,
      rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750,
      rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041
    ];
  }

  function xyzToLab(xyz) {
    var white = [0.95047, 1.0, 1.08883];
    var f = xyz.map(function (v, i) {
      var x = v / white[i];
      return x > 216 / 24389 ? Math.cbrt(x) : (841 / 108) * x + 4 / 29;
    });
    return [116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])];
  }

  function rgbToLab(r, g, b) {
    return xyzToLab(rgbToXyz(r, g, b));
  }

  function hexToRgb(hex) {
    var h = String(hex || "").replace("#", "").trim();
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var n = parseInt(h, 16);
    if (isNaN(n)) return { r: 0, g: 0, b: 0 };
    return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
  }

  function rgbToHex(r, g, b) {
    function h(v) { v = Math.max(0, Math.min(255, Math.round(v))); return v.toString(16).padStart(2, "0"); }
    return "#" + h(r) + h(g) + h(b);
  }

  /* CIEDE2000 – reference implementation of Sharma's formula */
  function deltaE2000(lab1, lab2, kL, kC, kH) {
    kL = kL || 1; kC = kC || 1; kH = kH || 1;
    var L1 = lab1[0], a1 = lab1[1], b1 = lab1[2];
    var L2 = lab2[0], a2 = lab2[1], b2 = lab2[2];

    var C1 = Math.sqrt(a1 * a1 + b1 * b1);
    var C2 = Math.sqrt(a2 * a2 + b2 * b2);
    var Cbar = (C1 + C2) / 2;
    var Cbar7 = Math.pow(Cbar, 7);
    var G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7))));

    var a1p = (1 + G) * a1;
    var a2p = (1 + G) * a2;
    var C1p = Math.sqrt(a1p * a1p + b1 * b1);
    var C2p = Math.sqrt(a2p * a2p + b2 * b2);

    var h1p = (a1p === 0 && b1 === 0) ? 0 : (Math.atan2(b1, a1p) * 180 / Math.PI + 360) % 360;
    var h2p = (a2p === 0 && b2 === 0) ? 0 : (Math.atan2(b2, a2p) * 180 / Math.PI + 360) % 360;

    var dLp = L2 - L1;
    var dCp = C2p - C1p;

    var dhp;
    if (C1p * C2p === 0) dhp = 0;
    else if (Math.abs(h2p - h1p) <= 180) dhp = h2p - h1p;
    else if (h2p - h1p > 180) dhp = h2p - h1p - 360;
    else dhp = h2p - h1p + 360;
    var dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(dhp * Math.PI / 360);

    var Lbarp = (L1 + L2) / 2;
    var Cbarp = (C1p + C2p) / 2;

    var hbarp;
    if (C1p * C2p === 0) hbarp = h1p + h2p;
    else if (Math.abs(h1p - h2p) <= 180) hbarp = (h1p + h2p) / 2;
    else if (h1p + h2p < 360) hbarp = (h1p + h2p + 360) / 2;
    else hbarp = (h1p + h2p - 360) / 2;

    var T = 1
      - 0.17 * Math.cos((hbarp - 30) * Math.PI / 180)
      + 0.24 * Math.cos((2 * hbarp) * Math.PI / 180)
      + 0.32 * Math.cos((3 * hbarp + 6) * Math.PI / 180)
      - 0.20 * Math.cos((4 * hbarp - 63) * Math.PI / 180);

    var dTheta = 30 * Math.exp(-Math.pow((hbarp - 275) / 25, 2));
    var RC = 2 * Math.sqrt(Cbar7 / (Cbar7 + Math.pow(25, 7)));
    var SL = 1 + (0.015 * Math.pow(Lbarp - 50, 2)) / Math.sqrt(20 + Math.pow(Lbarp - 50, 2));
    var SC = 1 + 0.045 * Cbarp;
    var SH = 1 + 0.015 * Cbarp * T;
    var RT = -Math.sin(2 * dTheta * Math.PI / 180) * RC;

    var tL = dLp / (kL * SL);
    var tC = dCp / (kC * SC);
    var tH = dHp / (kH * SH);

    return Math.sqrt(tL * tL + tC * tC + tH * tH + RT * tC * tH);
  }

  function relativeLuminance(r, g, b) {
    var rl = srgbToLinear(r), gl = srgbToLinear(g), bl = srgbToLinear(b);
    return 0.2126 * rl + 0.7152 * gl + 0.0722 * bl;
  }

  function contrastText(hex) {
    var c = hexToRgb(hex);
    return relativeLuminance(c.r, c.g, c.b) > 0.36 ? "#1d1a15" : "#ffffff";
  }

  window.ColorUtil = {
    rgbToLab: rgbToLab,
    deltaE2000: deltaE2000,
    hexToRgb: hexToRgb,
    rgbToHex: rgbToHex,
    contrastText: contrastText
  };
})();
