// Wireframe behaviour only: draws the piano-roll mock, opens ▾ menus / flyouts, toggles the scan panel,
// editing mode and the annotations. Nothing here is app code.

const NAMES = ['Ре', 'Соль', 'Ля', 'ре', 'соль', 'ля', 'ре', 'мі', 'фа', 'соль', 'ля', 'сі♭', 'до', 'ре', 'мі', 'фа', 'соль', 'ля', 'сі♭', 'до', 'ре'];
const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Piano-roll as the app paints it: ruler + loop, voice lane, rows 21 → 1, then «поза строєм»; playhead. */
function drawRoll(el) {
  const w = el.clientWidth;
  const h = el.clientHeight;
  const ink = css('--bv-ink');
  const labelW = 70;
  const rulerH = 22;
  const voiceH = el.dataset.voice === 'off' ? 0 : 54;
  const rows = 22;
  const rowH = (h - rulerH - voiceH - 4) / rows;
  const top = rulerH + voiceH;
  const secW = 110; // px per second
  const playX = labelW + 7.5 * secW;
  const s = [];
  const rect = (x, y, rw, rh, fill, extra = '') => s.push(`<rect x="${x}" y="${y}" width="${rw}" height="${rh}" fill="${fill}" ${extra}/>`);
  const text = (x, y, t, extra = '') => s.push(`<text x="${x}" y="${y}" font-size="11" fill="${ink}" ${extra}>${t}</text>`);

  // loop range on the ruler
  rect(labelW + 4 * secW, 2, 6 * secW, rulerH - 6, css('--bv-loop'), 'opacity="0.35" rx="3"');
  for (let t = 0; labelW + t * secW < w; t++) {
    const x = labelW + t * secW;
    s.push(`<line x1="${x}" y1="${rulerH - 6}" x2="${x}" y2="${h}" stroke="${ink}" stroke-opacity="${t % 4 ? 0.06 : 0.16}"/>`);
    text(x + 3, 13, `0:${String(t).padStart(2, '0')}`, 'opacity="0.6"');
  }
  // voice lane
  if (voiceH) {
    text(6, rulerH + voiceH / 2 + 4, 'голос', 'opacity="0.8"');
    let y = rulerH + voiceH / 2;
    for (let x = labelW + 20; x < w - 40; x += 90) {
      y = rulerH + 8 + ((Math.sin(x / 140) + 1) / 2) * (voiceH - 20);
      rect(x, y, 80, 5, css('--bv-voice'), 'rx="2"');
    }
  }
  // rows
  for (let r = 0; r < rows; r++) {
    const y = top + r * rowH;
    if (r % 2) rect(0, y, w, rowH, ink, 'opacity="0.035"');
    const label = r < 21 ? `${21 - r} ${NAMES[20 - r]}` : 'поза строєм';
    text(6, y + rowH * 0.72, label, r === 21 ? `fill="${css('--bv-missing')}"` : '');
  }
  s.push(`<line x1="${labelW}" y1="${rulerH}" x2="${labelW}" y2="${h}" stroke="${ink}" stroke-opacity="0.3"/>`);
  // notes: a deterministic pattern of arpeggios
  let seed = 7;
  const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);
  for (let t = 0.2; labelW + t * secW < w; t += 0.5) {
    const row = 2 + Math.floor(rnd() * 18);
    const len = 0.4 + Math.floor(rnd() * 3) * 0.25;
    const x = labelW + t * secW;
    const nowNote = x <= playX && x + len * secW >= playX;
    rect(x, top + row * rowH + rowH * 0.11, len * secW - 2, rowH * 0.78, nowNote ? css('--bv-now') : css('--bv-note'), 'rx="2"');
    if (rnd() > 0.7) rect(x, top + (row + 4 > 20 ? row - 5 : row + 4) * rowH + rowH * 0.11, len * secW - 2, rowH * 0.78, css('--bv-note'), 'rx="2"');
    if (rnd() > 0.93) rect(x + 20, top + 21 * rowH + rowH * 0.11, 0.5 * secW, rowH * 0.78, css('--bv-missing'), 'rx="2"');
  }
  // playhead
  s.push(`<line x1="${playX}" y1="0" x2="${playX}" y2="${h}" stroke="${css('--bv-now')}" stroke-width="2"/>`);

  el.innerHTML = `<svg viewBox="0 0 ${w} ${h}" font-family="Segoe UI, sans-serif">${s.join('')}</svg>`;
}

function drawRolls() {
  document.querySelectorAll('[data-roll]').forEach(drawRoll);
}

/** Line icons, used as <svg class="icon"><use href="#i-name"/></svg>. Injected so every page shares one set. */
const ICONS = {
  lib: 'M4 4h4v16H4zM10 4h4v16h-4zM16 5.5l3.4-1 3.3 15-3.4 1z',
  comp: 'M9 18a3 3 0 1 1-3-3 3 3 0 0 1 3 3zM9 18V5l11-2v12M20 15a3 3 0 1 1-3-3 3 3 0 0 1 3 3z',
  inst: 'M12 2.5v8.5M10 3.5h4M6.5 15.5c0-3.5 2.5-5 5.5-5s5.5 1.5 5.5 5-2.5 6-5.5 6-5.5-2.5-5.5-6zM10 14.5l4-.5',
  open: 'M3 6.5h6l2 2h10v10.5H3z',
  play: 'M7 4.5l12.5 7.5L7 19.5z',
  pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z',
  loop: 'M4 12a6 6 0 0 1 6-6h9m-3-3 3 3-3 3M20 12a6 6 0 0 1-6 6H5m3 3-3-3 3-3',
  view: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM9 12a3 3 0 1 0 6 0 3 3 0 0 0-6 0',
  edit: 'M4 20l4.5-1L19 8.5 15.5 5 5 15.5zM13.5 7l3.5 3.5',
  mic: 'M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0zM5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21',
  sound: 'M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11',
  tuner: 'M4 17a8 8 0 0 1 16 0M12 17l4-6M4 17h16',
};
function injectIcons() {
  const symbols = Object.entries(ICONS)
    .map(([id, d]) => `<symbol id="i-${id}" viewBox="0 0 24 24"><path d="${d}"/></symbol>`)
    .join('');
  document.body.insertAdjacentHTML('afterbegin', `<svg width="0" height="0" style="position:absolute">${symbols}</svg>`);
}

addEventListener('resize', drawRolls);
addEventListener('DOMContentLoaded', () => {
  injectIcons();
  drawRolls();

  // ▾ menus and flyouts: [data-menu] toggles its .menu parent; a click elsewhere closes all
  document.addEventListener('click', (e) => {
    const trigger = e.target.closest('[data-menu]');
    const inside = e.target.closest('.pop');
    document.querySelectorAll('.menu.open').forEach((m) => {
      if (!m.contains(e.target) || (trigger && m !== trigger.closest('.menu'))) m.classList.remove('open');
    });
    if (trigger && !inside) trigger.closest('.menu').classList.toggle('open');
  });

  // [data-toggle="class"] toggles a class on <body>, keeps aria-pressed / checked in step
  document.querySelectorAll('[data-toggle]').forEach((el) => {
    const cls = el.dataset.toggle;
    const sync = () => {
      const on = document.body.classList.contains(cls);
      document.querySelectorAll(`[data-toggle="${cls}"]`).forEach((o) => {
        if ('checked' in o && o.type === 'checkbox') o.checked = on;
        else o.setAttribute('aria-pressed', String(on));
      });
      requestAnimationFrame(drawRolls);
    };
    el.addEventListener(el.type === 'checkbox' ? 'change' : 'click', () => {
      document.body.classList.toggle(cls);
      sync();
    });
    sync();
  });

  // [data-expand="id"] shows / hides an element (library versions, history rows)
  document.querySelectorAll('[data-expand]').forEach((el) =>
    el.addEventListener('click', () => {
      const target = document.getElementById(el.dataset.expand);
      target.hidden = !target.hidden;
      el.setAttribute('aria-expanded', String(!target.hidden));
    }),
  );

  // tabs: [role=tab][data-tab="id"] shows #id, hides its siblings' panels; the «⋯» inside a tab does not switch it
  document.querySelectorAll('[role="tab"][data-tab]').forEach((tab) =>
    tab.addEventListener('click', (e) => {
      if (e.target.closest('.menu')) return;
      tab.parentElement.querySelectorAll('[role="tab"][data-tab]').forEach((t) => {
        t.setAttribute('aria-selected', String(t === tab));
        document.getElementById(t.dataset.tab).hidden = t !== tab;
      });
    }),
  );

  // every destructive action asks first: [data-confirm="question"] (+ data-detail, data-ok) opens one shared dialog
  document.body.insertAdjacentHTML(
    'beforeend',
    `<dialog class="confirm" aria-labelledby="confirm-title"><form method="dialog">
       <h2 id="confirm-title"></h2><p class="detail"></p>
       <div class="buttons"><button value="cancel" autofocus>Скасувати</button><button value="ok" class="danger"></button></div>
     </form></dialog>`,
  );
  const confirmDialog = document.querySelector('dialog.confirm');
  document.addEventListener(
    'click',
    (e) => {
      const b = e.target.closest('[data-confirm]');
      if (!b) return;
      e.stopImmediatePropagation();
      document.querySelectorAll('.menu.open').forEach((m) => m.classList.remove('open'));
      confirmDialog.querySelector('h2').textContent = b.dataset.confirm;
      confirmDialog.querySelector('.detail').textContent = b.dataset.detail ?? '';
      confirmDialog.querySelector('[value="ok"]').textContent = b.dataset.ok ?? 'Видалити';
      confirmDialog.showModal();
    },
    true,
  );

  // [data-dialog="id"] opens <dialog id>; data-title fills its [data-slot="title"]
  document.querySelectorAll('[data-dialog]').forEach((b) =>
    b.addEventListener('click', () => {
      const d = document.getElementById(b.dataset.dialog);
      const slot = d.querySelector('[data-slot="title"]');
      if (slot && b.dataset.title) slot.textContent = b.dataset.title;
      d.showModal();
    }),
  );

  // segmented controls: one pressed at a time
  document.querySelectorAll('.seg').forEach((seg) =>
    seg.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      seg.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
      if (seg.dataset.filter !== undefined) {
        document.querySelectorAll('[data-type]').forEach((row) => {
          row.hidden = b.dataset.value !== 'all' && row.dataset.type !== b.dataset.value;
        });
      }
    }),
  );
});
