/* =====================================================================
   Kharcha Split — charts.js
   Tiny chart helpers drawn with the Canvas API (no libraries).
   Both charts animate in and are sharp on high-DPI phone screens.
   ===================================================================== */
(function () {
  'use strict';

  // Prepare a canvas for the device pixel ratio and return its 2D context
  function setup(canvas, height) {
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth || canvas.parentNode.clientWidth;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.height = height + 'px';
    const ctx = canvas.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: height };
  }

  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }

  const easeOut = function (t) { return 1 - Math.pow(1 - t, 3); };

  function animate(draw, ms) {
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { draw(1); return; }
    const start = performance.now();
    (function frame(now) {
      const t = Math.min(1, (now - start) / ms);
      draw(easeOut(t));
      if (t < 1) requestAnimationFrame(frame);
    })(start);
  }

  /* Donut chart.
     items: [{label, value, color}]   centerTop / centerBottom: text */
  function donut(canvas, items, centerTop, centerBottom) {
    const size = 200;
    const c = setup(canvas, size);
    const ctx = c.ctx;
    const cx = c.w / 2, cy = size / 2, r = 86, thick = 24;
    const total = items.reduce(function (s, x) { return s + x.value; }, 0);
    const gap = items.length > 1 ? 0.025 : 0;

    animate(function (p) {
      ctx.clearRect(0, 0, c.w, size);
      // track
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = cssVar('--track');
      ctx.lineWidth = thick;
      ctx.stroke();

      let a = -Math.PI / 2;
      ctx.lineCap = 'round';
      items.forEach(function (it) {
        const sweep = (it.value / total) * Math.PI * 2 * p;
        if (sweep <= gap * 2) { a += sweep; return; }
        ctx.beginPath();
        ctx.arc(cx, cy, r, a + gap, a + sweep - gap);
        ctx.strokeStyle = it.color;
        ctx.lineWidth = thick;
        ctx.stroke();
        a += sweep;
      });
      ctx.lineCap = 'butt';

      ctx.textAlign = 'center';
      ctx.fillStyle = cssVar('--text');
      ctx.font = '700 22px Poppins, "Noto Sans Devanagari", sans-serif';
      ctx.fillText(centerTop, cx, cy + 4);
      ctx.fillStyle = cssVar('--muted');
      ctx.font = '500 12px Poppins, "Noto Sans Devanagari", sans-serif';
      ctx.fillText(centerBottom, cx, cy + 24);
    }, 900);
  }

  /* Horizontal bar chart.
     items: [{label, value, valueText, color}] */
  function bars(canvas, items) {
    const rowH = 44;
    const h = Math.max(rowH, items.length * rowH);
    const c = setup(canvas, h);
    const ctx = c.ctx;
    const max = Math.max.apply(null, items.map(function (x) { return x.value; }).concat([1]));
    const labelW = Math.min(96, c.w * 0.28);
    const valueW = 84;
    const barW = c.w - labelW - valueW - 8;

    animate(function (p) {
      ctx.clearRect(0, 0, c.w, h);
      items.forEach(function (it, i) {
        const y = i * rowH + rowH / 2;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'left';
        ctx.fillStyle = cssVar('--text');
        ctx.font = '500 13px Poppins, "Noto Sans Devanagari", sans-serif';
        let label = it.label;
        while (ctx.measureText(label).width > labelW - 8 && label.length > 2) label = label.slice(0, -2) + '…';
        ctx.fillText(label, 0, y);

        // track
        roundRect(ctx, labelW, y - 7, barW, 14, 7);
        ctx.fillStyle = cssVar('--track');
        ctx.fill();
        // bar
        const bw = Math.max(14, (it.value / max) * barW * p);
        roundRect(ctx, labelW, y - 7, it.value ? bw : 0, 14, 7);
        ctx.fillStyle = it.color;
        ctx.fill();

        ctx.textAlign = 'right';
        ctx.fillStyle = cssVar('--text');
        ctx.font = '600 13px Poppins, sans-serif';
        ctx.fillText(it.valueText, c.w, y);
      });
    }, 800);
  }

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

  window.Charts = { donut: donut, bars: bars };
})();
