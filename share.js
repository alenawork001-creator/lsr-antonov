/* PDF-предложение по квартире (A4) и макет для сторис 9:16.
   Всё рисуется в браузере на canvas: планировки с stat.jcat.ru отдаются с CORS, поэтому их можно класть в файл.
   Использует общие функции страницы: PRJ, CONFIG, DATA, fmt, rooms, area, due, discLabel, installmentPlans. */

const SH = {
  blue: '#1c1b1d', blueDark: '#000000', blueSoft: '#ebe9e5', ink: '#1c1b1d', muted: '#6b6a6e', line: '#e2e0dc',
  surface: '#f6f5f3', accent: '#b08a4f', accentSoft: '#f3ebdd', accentInk: '#8a6a37', red: '#d6153c', white: '#fff',
  font: '"Lato","Trebuchet MS",Arial,sans-serif'
};

/* ---------- расчёты ---------- */
const fmtMln = n => (n / 1e6).toLocaleString('ru-RU', {maximumFractionDigits: 2}) + ' млн ₽';
const flatUrl = f => location.origin + location.pathname + '#kv-' + f.id;
// в промо (PDF, сторис, имена файлов) название ЖК не показываем — и из названия корпуса тоже его убираем
const houseNoJk = f => { const n = PRJ[f.p]?.name || ''; return n && f.h.toLowerCase().startsWith(n.toLowerCase()) ? f.h.slice(n.length).replace(/^[\s,·-]+/, '') || f.h : f.h; };
const fileBase = f => `${rooms(f)} ${String(f.a).replace('.', ',')} м2 ID${f.id}`.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, '_');

/* ---------- утилиты рисования ---------- */
function loadImg(src) {
  return new Promise(res => {
    if (!src) return res(null);
    const im = new Image(); im.crossOrigin = 'anonymous';
    im.onload = () => res(im); im.onerror = () => res(null);
    // свой ключ кэша для каждого сайта: иначе браузер может подставить копию без нужного CORS-заголовка
    im.src = src + (src.includes('?') ? '&' : '?') + 'cors=' + encodeURIComponent(location.host);
  });
}
function rr(c, x, y, w, h, r, fill, stroke) {
  c.beginPath(); c.roundRect(x, y, w, h, r);
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1.5; c.stroke(); }
}
function font(c, size, weight = 400) { c.font = `${weight} ${size}px ${SH.font}`; }
function text(c, s, x, y, {size = 16, weight = 400, color = SH.ink, align = 'left', max} = {}) {
  font(c, size, weight); c.fillStyle = color; c.textAlign = align; c.textBaseline = 'alphabetic';
  if (max) while (c.measureText(s).width > max && size > 8) { size -= 1; font(c, size, weight); }   // уменьшаем, но не обрезаем
  c.fillText(s, x, y); return c.measureText(s).width;
}
function wrap(c, s, x, y, w, lh, opts = {}) {
  font(c, opts.size || 16, opts.weight || 400);
  const words = s.split(' '); let line = '', yy = y;
  for (const wd of words) {
    const t = line ? line + ' ' + wd : wd;
    if (c.measureText(t).width > w && line) { text(c, line, x, yy, opts); line = wd; yy += lh; } else line = t;
  }
  if (line) text(c, line, x, yy, opts);
  return yy;
}
function strike(c, x, y, w, size, color) { c.strokeStyle = color; c.lineWidth = Math.max(1.2, size / 14); c.beginPath(); c.moveTo(x, y - size * 0.33); c.lineTo(x + w, y - size * 0.33); c.stroke(); }
function contain(c, im, x, y, w, h) {
  if (!im) return;
  const k = Math.min(w / im.naturalWidth, h / im.naturalHeight);
  const iw = im.naturalWidth * k, ih = im.naturalHeight * k;
  c.imageSmoothingQuality = 'high';
  c.drawImage(im, x + (w - iw) / 2, y + (h - ih) / 2, iw, ih);
}
// Только сама квартира: всё лишнее (компас, табличка с номером, подписи) закрашиваем белым.
// Квартира — самый большой сплошной кусок рисунка (стены + заливка комнат). Тонкие линии и текст
// сначала «стираем» (эрозия), чтобы табличка не цеплялась к квартире выносной линией.
// планировки из каталога агентства уже без компаса и номеров, а заливка у них бледная — только обрезаем поля
const cleanPlan = (f, im) => (f.img || '').startsWith('parkside2/') ? trimWhite(im) : planOnly(im);
function planOnly(im) {
  if (!im) return null;
  try {
    const W0 = im.naturalWidth, H0 = im.naturalHeight, k = Math.min(1, 600 / Math.max(W0, H0));
    const w = Math.max(1, Math.round(W0 * k)), h = Math.max(1, Math.round(H0 * k)), N = w * h;
    const t = document.createElement('canvas'); t.width = w; t.height = h;
    const x = t.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, w, h); x.drawImage(im, 0, 0, w, h);
    const d = x.getImageData(0, 0, w, h).data;
    const ink = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (0.3 * r + 0.59 * g + 0.11 * b < 236 || mx - mn > 4) ink[i] = 1;   // бледная цветная заливка комнат тоже часть квартиры
    }
    const SAT = m => { const S = new Int32Array((w + 1) * (h + 1)); for (let yy = 0; yy < h; yy++) { let row = 0; for (let xx = 0; xx < w; xx++) { row += m[yy * w + xx]; S[(yy + 1) * (w + 1) + xx + 1] = S[yy * (w + 1) + xx + 1] + row; } } return S; };
    const sum = (S, xa, ya, xb, yb) => S[(yb + 1) * (w + 1) + xb + 1] - S[ya * (w + 1) + xb + 1] - S[(yb + 1) * (w + 1) + xa] + S[ya * (w + 1) + xa];
    const erode = (m, r) => { const S = SAT(m), o = new Uint8Array(N), full = (2 * r + 1) ** 2;
      for (let yy = r; yy < h - r; yy++) for (let xx = r; xx < w - r; xx++) if (sum(S, xx - r, yy - r, xx + r, yy + r) === full) o[yy * w + xx] = 1; return o; };
    const dilate = (m, r) => { const S = SAT(m), o = new Uint8Array(N);
      for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) if (sum(S, Math.max(0, xx - r), Math.max(0, yy - r), Math.min(w - 1, xx + r), Math.min(h - 1, yy + r)) > 0) o[yy * w + xx] = 1; return o; };
    const core = erode(ink, 1);
    // самый большой связный кусок
    const lab = new Int32Array(N), st = new Int32Array(N); let id = 0, best = 0, bestN = 0;
    for (let i = 0; i < N; i++) {
      if (!core[i] || lab[i]) continue;
      id++; let sp = 0, n = 0; st[sp++] = i; lab[i] = id;
      while (sp) { const j = st[--sp], xx = j % w; n++;
        if (xx > 0 && core[j - 1] && !lab[j - 1]) { lab[j - 1] = id; st[sp++] = j - 1; }
        if (xx < w - 1 && core[j + 1] && !lab[j + 1]) { lab[j + 1] = id; st[sp++] = j + 1; }
        if (j >= w && core[j - w] && !lab[j - w]) { lab[j - w] = id; st[sp++] = j - w; }
        if (j < N - w && core[j + w] && !lab[j + w]) { lab[j + w] = id; st[sp++] = j + w; } }
      if (n > bestN) { bestN = n; best = id; }
    }
    if (!best || bestN < N * 0.02) return trimWhite(im);
    // у двухуровневых квартир два крупных куска — оставляем все, что не меньше трети самого большого
    const sizes = new Int32Array(id + 1); for (let i = 0; i < N; i++) sizes[lab[i]]++;
    const keep0 = new Uint8Array(N); for (let i = 0; i < N; i++) keep0[i] = lab[i] && sizes[lab[i]] >= bestN * 0.35 ? 1 : 0;
    const keep = dilate(keep0, 5);                 // возвращаем тонкие детали у стен: окна, двери, мебель
    // всё, что внутри стен, — тоже квартира (комнаты бывают залиты почти белым и в «чернила» не попадают).
    // Зазоры в стенах (окна, двери) закрываем расширением стен на R, затем заливаем фон от краёв картинки:
    // куда заливка не дошла — квартира; сжатием на R возвращаем её к внешней грани стен.
    const R = Math.max(8, Math.round(Math.max(w, h) * 0.035));
    const wall = dilate(keep0, R), out = new Uint8Array(N), q = new Int32Array(N); let qh = 0, qt = 0;
    const push = j => { if (!wall[j] && !out[j]) { out[j] = 1; q[qt++] = j; } };
    for (let xx = 0; xx < w; xx++) { push(xx); push((h - 1) * w + xx); }
    for (let yy = 0; yy < h; yy++) { push(yy * w); push(yy * w + w - 1); }
    while (qh < qt) { const j = q[qh++], xx = j % w;
      if (xx > 0) push(j - 1); if (xx < w - 1) push(j + 1); if (j >= w) push(j - w); if (j < N - w) push(j + w); }
    const inner = new Uint8Array(N); for (let i = 0; i < N; i++) inner[i] = out[i] ? 0 : 1;
    const filled = erode(inner, R);
    for (let i = 0; i < N; i++) if (filled[i]) keep[i] = 1;
    // закрашиваем белым всё вне квартиры на полном разрешении
    const o = document.createElement('canvas'); o.width = W0; o.height = H0;
    const ox = o.getContext('2d'); ox.fillStyle = '#fff'; ox.fillRect(0, 0, W0, H0); ox.drawImage(im, 0, 0);
    const D = ox.getImageData(0, 0, W0, H0), P = D.data;
    for (let yy = 0; yy < H0; yy++) { const ly = Math.min(h - 1, Math.floor(yy * k)) * w;
      for (let xx = 0; xx < W0; xx++) if (!keep[ly + Math.min(w - 1, Math.floor(xx * k))]) { const q = (yy * W0 + xx) * 4; P[q] = P[q + 1] = P[q + 2] = 255; P[q + 3] = 255; } }
    ox.putImageData(D, 0, 0);
    o.naturalWidth = W0; o.naturalHeight = H0;
    return trimWhite(o);
  } catch (e) { return trimWhite(im); }
}

// обрезаем белые поля вокруг планировки, чтобы она была крупнее
function trimWhite(im) {
  if (!im) return null;
  try {
    const w = im.naturalWidth, h = im.naturalHeight, t = document.createElement('canvas'); t.width = w; t.height = h;
    const x = t.getContext('2d'); x.drawImage(im, 0, 0);
    const d = x.getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let yy = 0; yy < h; yy++) for (let xx = 0; xx < w; xx++) {
      const i = (yy * w + xx) * 4;
      if (d[i + 3] > 20 && (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235)) { if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; }
    }
    if (x1 < 0) return im;
    const pad = Math.round(Math.max(w, h) * 0.015);
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
    const o = document.createElement('canvas'); o.width = x1 - x0 + 1; o.height = y1 - y0 + 1;
    const ox = o.getContext('2d'); ox.fillStyle = '#fff'; ox.fillRect(0, 0, o.width, o.height); ox.drawImage(t, -x0, -y0);
    o.naturalWidth = o.width; o.naturalHeight = o.height;
    return o;
  } catch (e) { return im; }
}
async function fontsReady() {
  try { await Promise.all(['400', '700', '900'].map(w => document.fonts.load(`${w} 20px Lato`, 'АаЯя₽'))); } catch (e) { /* шрифт по умолчанию */ }
}
function loadScript(src) {
  return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = rej; document.head.append(s); });
}
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
// стили окна предпросмотра сторис
document.head.insertAdjacentHTML('beforeend', `<style>
.sp{position:fixed;inset:0;z-index:2000;background:rgba(20,20,22,.8);display:flex;align-items:center;justify-content:center;padding:16px}
.sp-box{display:flex;flex-direction:column;align-items:center;gap:12px;max-height:100%}
.sp-pages{display:flex;flex-direction:column;align-items:center;gap:14px;overflow:auto;max-height:calc(100vh - 150px);padding:2px}
.sp-pages img{border-radius:18px;box-shadow:0 20px 60px rgba(0,0,0,.35);background:#fff;flex:none}
.sp.story .sp-pages img{height:min(calc(100vh - 150px),900px);max-width:calc(100vw - 32px);aspect-ratio:9/16;object-fit:contain}
.sp.pdf .sp-pages img{width:min(720px,calc(100vw - 32px));border-radius:8px}
.sp-tabs{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;max-width:calc(100vw - 32px)}
.sp-tabs button{border:0;border-radius:999px;padding:8px 14px;font-weight:700;font-size:14px;background:rgba(255,255,255,.18);color:#fff;white-space:nowrap}
.sp-tabs button.on{background:#fff;color:var(--ink)}
.sp.story.has-tabs .sp-pages{max-height:calc(100vh - 215px)}
.sp.story.has-tabs .sp-pages img{height:min(calc(100vh - 215px),860px)}
.sp-bar{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
.sp-bar button{border:0;border-radius:14px;padding:11px 18px;font-weight:700;font-size:15px;white-space:nowrap}
.sp-main{background:var(--accent);color:#fff}
.sp-soft{background:#fff;color:var(--ink)}
.sp-hint{color:#e6e3de;font-size:13px;text-align:center}
</style>`);

/* ---------- PDF: страница A4 ---------- */
async function makePdf(f) {
  await fontsReady();
  const p = PRJ[f.p];
  const [rawPlan, logo] = await Promise.all([loadImg(f.img), loadImg('logo-dark.svg?v=3')]);
  const plan = cleanPlan(f, rawPlan);
  const W = 595, H = 842, S = 3;                    // A4 в пунктах, рисуем в 3× для чёткости
  const cv = document.createElement('canvas'); cv.width = W * S; cv.height = H * S;
  const c = cv.getContext('2d'); c.scale(S, S);
  c.fillStyle = SH.white; c.fillRect(0, 0, W, H);
  const M = 32;

  // шапка
  if (logo) contain(c, logo, M, 22, 150, 40);
  text(c, 'Предложение по квартире', W - M, 38, {size: 11, weight: 700, color: SH.blue, align: 'right'});
  text(c, 'от ' + new Date().toLocaleDateString('ru-RU'), W - M, 54, {size: 10, color: SH.muted, align: 'right'});
  c.fillStyle = SH.line; c.fillRect(M, 72, W - 2 * M, 1);

  // заголовок
  text(c, `${houseNoJk(f)}${f.s ? ', секция ' + f.s : ''}`, M, 98, {size: 11, weight: 700, color: SH.blue, max: W - 2 * M});
  text(c, `${rooms(f)}, ${area(f.a)}`, M, 128, {size: 26, weight: 900});
  let bx = W - M;
  if (f.bk) { font(c, 11, 900); const w = c.measureText('БРОНЬ').width + 20; rr(c, bx - w, 108, w, 24, 12, SH.red); text(c, 'БРОНЬ', bx - w / 2, 124, {size: 11, weight: 900, color: SH.white, align: 'center'}); }
  else if (f.steps.length) { const s = CONFIG.discountName + ' ' + discLabel(f); font(c, 11, 900); const w = c.measureText(s).width + 22; rr(c, bx - w, 108, w, 24, 12, SH.accentSoft); text(c, s, bx - w / 2, 124, {size: 11, weight: 900, color: SH.accentInk, align: 'center'}); }

  // планировка + характеристики
  const top = 146, ph = 330, pw = 330;
  rr(c, M, top, pw, ph, 16, SH.surface);
  if (plan) { c.save(); c.globalCompositeOperation = 'multiply'; contain(c, plan, M + 14, top + 14, pw - 28, ph - 28); c.restore(); }
  else text(c, 'Планировка по запросу', M + pw / 2, top + ph / 2, {size: 12, color: SH.muted, align: 'center'});

  const fx = M + pw + 14, fw = W - M - fx;
  const facts = [
    ['Общая площадь', area(f.a)], ['Жилая', f.la ? area(f.la) : ''], ['Кухня', f.ka ? area(f.ka) : ''],
    ['Этаж', `${f.fl}${f.ff ? ' из ' + f.ff : ''}`], ['Срок сдачи', due(f)], ['Отделка', f.dec],
    ['Потолки', f.ch ? f.ch.toLocaleString('ru-RU') + ' м' : ''], ['Вид из окон', f.view || ''], ['№ квартиры', f.no], ['Метро', p.metro],
  ].filter(x => x[1]);
  const rowH = Math.min(36, (ph - 8) / facts.length);
  facts.forEach(([k, v], i) => {
    const y = top + i * rowH;
    text(c, k, fx, y + 14, {size: 9.5, color: SH.muted});
    text(c, String(v), fx, y + 28, {size: 12.5, weight: 700, max: fw});
    if (i < facts.length - 1) { c.fillStyle = SH.line; c.fillRect(fx, y + rowH - 2, fw, 1); }
  });

  // цена
  let y = top + ph + 30;
  const hasBase = f.mp && f.mp > f.pr;
  const lines = [];
  if (hasBase) lines.push(['Базовая цена сайта', fmt(f.mp), 'strike']);
  lines.push([`Цена на сайте${hasBase ? ' (спецпредложение)' : ''}`, fmt(f.pr)]);
  f.steps.forEach((s, i) => {
    lines.push([`${CONFIG.discountName} ${s.pct}%`, '−' + fmt(s.cut), 'disc']);
  });
  const lw = 300;
  lines.forEach(([k, v, kind], i) => {
    const yy = y + i * 19;
    text(c, k, M, yy, {size: 11, color: kind === 'disc' ? SH.accentInk : SH.muted, weight: kind === 'disc' ? 700 : 400});
    const w = text(c, v, M + lw, yy, {size: 11, weight: 700, color: kind === 'disc' ? SH.accentInk : kind === 'strike' ? SH.muted : SH.ink, align: 'right'});
    if (kind === 'strike') strike(c, M + lw - w, yy, w, 11, SH.muted);
  });
  // итог
  const tx = M + lw + 16, tw = W - M - tx, th = Math.max(86, lines.length * 19 + 8);
  rr(c, tx, y - 16, tw, th, 16, SH.blue);
  text(c, f.steps.length ? 'Итоговая цена ' + CONFIG.discountWith : 'Цена квартиры', tx + 16, y + 4, {size: 10, color: '#cfccc6'});
  text(c, fmt(f.fp), tx + 16, y + 34, {size: 24, weight: 900, color: SH.white, max: tw - 32});
  text(c, fmt(f.fp / f.a) + ' за м²', tx + 16, y + 52, {size: 10, color: '#cfccc6'});
  if (hasBase && f.mp > f.fp) text(c, `выгода ${fmt(f.mp - f.fp)} (−${Math.round((1 - f.fp / f.mp) * 100)}%)`, tx + 16, y + 67, {size: 10, weight: 700, color: SH.white, max: tw - 32});
  y += Math.max(lines.length * 19, th - 16) + 14;
  if (cashNote(f)) { text(c, cashNote(f), M, y, {size: 9.5, weight: 700, color: SH.accentInk, max: W - 2 * M}); y += 14; }

  // способы покупки
  // рассрочка (ипотеку не показываем): таблица всех программ для этой квартиры
  const L = installmentPlans(f), bw2 = W - 2 * M;
  if (L.length) {
    const rh = 22, extra = L.find(x => x.extra), twoPrices = L.some(x => x.disc) && L.some(x => !x.disc);
    const bh2 = 54 + L.length * rh + (extra ? 30 : 18) + (twoPrices ? 12 : 0);
    rr(c, M, y, bw2, bh2, 16, SH.accentSoft);
    text(c, 'Рассрочка', M + 16, y + 22, {size: 13, weight: 900, color: SH.accentInk});
    const col = [M + 18, M + 212, M + 318, M + 420, M + bw2 - 16];
    ['Взнос и срок', 'Первый взнос', 'Ежемесячно', 'Остаток', 'Остаток вносится'].forEach((t, k) =>
      text(c, t, col[k], y + 42, {size: 8.5, color: SH.muted, align: k ? 'right' : 'left'}));
    L.forEach((p, i) => {
      const yy = y + 48 + i * rh;
      rr(c, M + 10, yy, bw2 - 20, rh - 3, 7, SH.white);
      text(c, `${p.first}% · ${p.term}${p.extra ? ' *' : ''}`, col[0], yy + 13, {size: 9.5, weight: 700, max: 122});
      text(c, fmt(p.now), col[1], yy + 13, {size: 9.5, weight: 700, align: 'right'});
      text(c, p.pays ? `${fmt(p.monthly)} × ${p.pays}` : '—', col[2], yy + 13, {size: 9.5, align: 'right'});
      text(c, fmt(p.rest), col[3], yy + 13, {size: 9.5, weight: 900, color: SH.accentInk, align: 'right'});
      text(c, p.when, col[4], yy + 13, {size: 9.5, align: 'right'});
    });
    let ny = y + 48 + L.length * rh + 11;
    if (extra) { text(c, `* Суммируется со скидкой до ${extra.extra}%: ещё до −${fmt(extra.extraCut)}.`, M + 16, ny, {size: 9, weight: 700, color: SH.accentInk, max: bw2 - 32}); ny += 13; }
    // у программ с меньшим взносом бывает своя скидка и своя цена — подписываем каждую группу
    const low = L.filter(x => x.disc), full = L.filter(x => !x.disc);
    const names = g => 'Взнос ' + g.map(x => x.first + '%').join(', ');
    const plain = {size: 8.5, color: SH.muted, max: bw2 - 32}, bold = {size: 9, weight: 700, color: SH.accentInk, max: bw2 - 32};
    if (low.length) {
      text(c, `${names(low)} — от цены ${fmt(low[0].price)} (скидка ${low[0].disc}% от спецпредложения).`, M + 16, ny, bold);
      if (full.length) { ny += 13; text(c, `${names(full)} — от цены ${fmt(full[0].price)}${f.steps.length ? ` (скидка ${f.steps[0].pct}%)` : ''}, без удорожания.`, M + 16, ny, bold); }
    } else text(c, `${L.every(x => !x.monthly) ? 'Без удорожания, промежуточных платежей нет. ' : ''}Расчёт от цены ${fmt(L[0].price)} при брони сегодня.`, M + 16, ny, plain);
  } else {
    rr(c, M, y, bw2, 64, 16, SH.accentSoft);
    text(c, 'Рассрочка', M + 18, y + 26, {size: 14, weight: 900, color: SH.accentInk});
    wrap(c, CONFIG.installmentText || 'Условия рассрочки застройщика — по запросу у менеджера ANTONOV недвижимость.', M + 18, y + 46, bw2 - 36, 13, {size: 10, color: SH.muted});
  }

  // подвал
  c.fillStyle = SH.line; c.fillRect(M, H - 46, W - 2 * M, 1);
  text(c, `Обновлено ${new Date(DATA.updated).toLocaleString('ru-RU', {day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'})}`, M, H - 28, {size: 8.5, color: SH.muted});

  if (!window.jspdf) await loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
  const doc = new window.jspdf.jsPDF({unit: 'pt', format: 'a4', compress: true});
  doc.addImage(cv.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, W, H);
  doc.link(M, 92, W - 2 * M, 40, {url: flatUrl(f)});

  // страница 2: поэтажный план и расположение в доме (если есть в фиде)
  const extra = (await Promise.all([[f.flp, 'Поэтажный план'], [f.sch, 'Расположение в доме']].filter(x => x[0])
    .map(async ([u, t]) => [trimWhite(await loadImg(u)), t]))).filter(x => x[0]);
  if (extra.length) {
    const c2v = document.createElement('canvas'); c2v.width = W * S; c2v.height = H * S;
    const c2 = c2v.getContext('2d'); c2.scale(S, S); c2.fillStyle = SH.white; c2.fillRect(0, 0, W, H);
    if (logo) contain(c2, logo, M, 22, 150, 40);
    text(c2, `${rooms(f)}, ${area(f.a)} · этаж ${f.fl}`, W - M, 46, {size: 11, weight: 700, color: SH.blue, align: 'right', max: W - 2 * M - 170});
    c2.fillStyle = SH.line; c2.fillRect(M, 72, W - 2 * M, 1);
    const bh = (H - 72 - 60 - (extra.length - 1) * 18) / extra.length;
    extra.forEach(([im, t], i) => {
      const yy = 92 + i * (bh + 18);
      text(c2, t, M, yy + 8, {size: 15, weight: 900});
      if (t === 'Поэтажный план' && !(f.flp || '').startsWith('parkside2/')) text(c2, 'квартира выделена цветом', W - M, yy + 8, {size: 10, color: SH.muted, align: 'right'});
      rr(c2, M, yy + 18, W - 2 * M, bh - 30, 16, SH.surface);
      c2.save(); c2.globalCompositeOperation = 'multiply'; contain(c2, im, M + 16, yy + 34, W - 2 * M - 32, bh - 62); c2.restore();
    });
    text(c2, `ID квартиры ${f.id} · ${flatUrl(f)}`, M, H - 30, {size: 8, color: SH.muted, max: W - 2 * M});
    doc.addPage('a4', 'p');
    doc.__p2 = c2v.toDataURL('image/jpeg', 0.9);
    doc.addImage(doc.__p2, 'JPEG', 0, 0, W, H);
  }
  doc.setProperties({title: `${rooms(f)}, ${area(f.a)}`, author: 'ANTONOV недвижимость'});
  const pages = [cv.toDataURL('image/jpeg', 0.8)];
  if (extra.length) pages.push(doc.__p2);
  filePreview({kind: 'pdf', blob: doc.output('blob'), name: fileBase(f) + '.pdf', pages});
}

/* ---------- Сторис 1080×1920 (стиль ANTONOV: светлый фон, графитовый заголовок, золотистые плашки) ---------- */
const ST = {blue: '#1c1b1d', ink: '#1c1b1d', peach: '#f3e8d6', peachLine: '#dcc49c', orange: '#b08a4f', strikeRed: '#e0262f'};

// варианты сторис для этой квартиры: семейный заголовок (большие квартиры) и свои УТП жилого комплекса
const isFamily = f => f.r >= CONFIG.family.rooms && f.a >= CONFIG.family.area;
const familyOwn = f => f.r >= CONFIG.family.rooms ? CONFIG.familyByProject?.[PRJ[f.p]?.name] : null;
// у ЖК с вариантами по числу комнат (rooms) показываем только их
const byRooms = f => { const l = CONFIG.storyVariants?.[PRJ[f.p]?.name] || []; return l.some(v => v.rooms) ? l.filter(v => f.r >= v.rooms[0] && f.r <= v.rooms[1]) : null; };
const storyVariants = f => byRooms(f) ? byRooms(f) : familyOwn(f) ? [{tab: CONFIG.family.tab, family: true, own: familyOwn(f)}]
  : [...(isFamily(f) ? [{tab: CONFIG.family.tab, family: true}] : []),
     ...(CONFIG.storyVariants?.[PRJ[f.p]?.name] || []).filter(v => !v.studio || f.r === 0)];
// главное преимущество — заголовок над планировкой
function storyHeadline(f, p, v) {
  if (v) return v.title;
  if (f.dk && f.dk < NOWQ) return 'КВАРТИРА В ГОТОВОМ ДОМЕ!';
  if (f.steps.length) return `${CONFIG.discountName.toUpperCase()} ${discLabel(f).replace(' и ', ' + ')}!`;
  return 'УНИКАЛЬНОЕ ПРЕДЛОЖЕНИЕ';
}
// подпись о сдаче в нижней карточке
function handover(f) {
  if (due(f) === 'Дом сдан') return ['Дом сдан', ''];
  const y = Math.floor(f.dk / 10);
  return y === new Date().getFullYear() ? ['Сдача', 'в этом году'] : [`Сдача ${y || f.d} г.`, ''];
}
// второе преимущество — персиковая плашка под ценой (без сумм «выгоды», чтобы не спорить с ценами выше)
function storyPerk(f, v) {
  if (v?.rooms) {                                     // Парксайд: главное УТП — парк; не повторяем то, что уже в заголовке
    if (f.dk && f.dk < NOWQ) return 'КЛЮЧИ СРАЗУ';
    if (!/ парк/i.test(v.title)) return 'РЯДОМ ПАРК';
    return f.r === 0 ? 'ФУНКЦИОНАЛЬНАЯ ПЛАНИРОВКА' : f.r === 1 ? 'УДОБНАЯ ПЛАНИРОВКА' : '';
  }
  if (v?.family && f.dk && f.dk < NOWQ) return 'КЛЮЧИ СРАЗУ';
  if (v && f.steps.length) return `${CONFIG.discountName.toUpperCase()} ${discLabel(f)}`;   // заголовок занят УТП — скидка здесь
  if (v?.family) return f.fl > CONFIG.viewAboveFloor && !v.own ? CONFIG.family.viewPerk : 'ПРОСТОРНАЯ КВАРТИРА';   // без повторов с заголовком
  if (f.dk && f.dk < NOWQ) return 'КЛЮЧИ СРАЗУ';
  if (f.r === 0) return 'СТИЛЬНАЯ СТУДИЯ';
  if (f.r === 1) return 'УЮТНАЯ КВАРТИРА';
  return 'КЛАССНАЯ СЕМЕЙНАЯ КВАРТИРА';
}
// подбираем размер шрифта, чтобы строки влезли по ширине; не больше 2 строк
function fitLines(c, s, maxW, maxSize, weight) {
  const words = s.split(' ');
  for (let size = maxSize; size > 30; size -= 2) {
    font(c, size, weight);
    if (c.measureText(s).width <= maxW) return {size, lines: [s]};
    let best = null;
    for (let i = 1; i < words.length; i++) {
      const l1 = words.slice(0, i).join(' '), l2 = words.slice(i).join(' ');
      const w = Math.max(c.measureText(l1).width, c.measureText(l2).width);
      if (w <= maxW && (!best || w < best.w)) best = {w, lines: [l1, l2]};
    }
    if (best) return {size, lines: best.lines};
  }
  return {size: 30, lines: [s]};
}
function shadowCard(c, x, y, w, h, r, fill, stroke) {
  c.save(); c.shadowColor = 'rgba(28,27,29,.16)'; c.shadowBlur = 40; c.shadowOffsetY = 12;
  rr(c, x, y, w, h, r, fill); c.restore();
  if (stroke) rr(c, x, y, w, h, r, null, stroke);
}
// полупрозрачная белая подложка с плавными краями: много чуть смещённых слоёв вместо одной чёткой рамки
function softCard(c, x, y, w, h, r) {
  rr(c, x + 24, y + 24, w - 48, h - 48, r, 'rgba(255,255,255,.64)');
  for (let d = 22; d >= -34; d -= 2) rr(c, x + d, y + d, w - 2 * d, h - 2 * d, r + 24 - d, 'rgba(255,255,255,.045)');
}
// «М» в круге цвета линии метро (CONFIG.metroColors); на светлых линиях буква тёмная
function iconMetro(c, x, y, s, station) {
  const bg = CONFIG.metroColors?.[station] || '#e42313';
  const [r, g, b] = [1, 3, 5].map(i => parseInt(bg.slice(i, i + 2), 16));
  const ink = 0.299 * r + 0.587 * g + 0.114 * b > 170 ? '#1c1b1d' : '#fff';
  c.save(); c.fillStyle = bg; c.beginPath(); c.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2); c.fill();
  text(c, 'М', x + s / 2, y + s * 0.7, {size: s * 0.58, weight: 900, color: ink, align: 'center'}); c.restore();
}
function iconHouse(c, x, y, s) {   // дом линиями в цвет бренда
  c.save(); c.strokeStyle = ST.blue; c.lineWidth = s * 0.07; c.lineJoin = 'round'; c.beginPath();
  c.moveTo(x + s * .1, y + s * .48); c.lineTo(x + s * .5, y + s * .12); c.lineTo(x + s * .9, y + s * .48);
  c.moveTo(x + s * .2, y + s * .4); c.lineTo(x + s * .2, y + s * .9); c.lineTo(x + s * .8, y + s * .9); c.lineTo(x + s * .8, y + s * .4);
  c.rect(x + s * .42, y + s * .62, s * .16, s * .28); c.stroke(); c.restore();
}

/* ---------- особый макет сторис (CONFIG.specialStories): тёмный фон с фото, золотые акценты ---------- */
async function makeSpecialStory(f, spec) {
  await fontsReady();
  const p = PRJ[f.p], bg = CONFIG.storyPhoto?.[p.name];
  const [rawPlan, logo, bgPhoto] = await Promise.all([loadImg(f.img), loadImg('logo-dark.svg?v=3'), loadImg(bg?.src)]);
  const photo = bgPhoto || await loadImg(p.photos[0]), plan = cleanPlan(f, rawPlan);
  const W = 1080, H = 1920, cx = W / 2, GOLD = '#e9c481', NIGHT = '8,20,38';
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d');

  c.fillStyle = `rgb(${NIGHT})`; c.fillRect(0, 0, W, H);
  if (photo) {
    const k = Math.max(W / photo.naturalWidth, H / photo.naturalHeight), iw = photo.naturalWidth * k, ih = photo.naturalHeight * k;
    c.imageSmoothingQuality = 'high';
    c.drawImage(photo, -(iw - W) * (bgPhoto ? bg.x : 0.5), (H - ih) / 2, iw, ih);
  }
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, `rgba(${NIGHT},.80)`); g.addColorStop(.3, `rgba(${NIGHT},.55)`); g.addColorStop(.65, `rgba(${NIGHT},.45)`); g.addColorStop(1, `rgba(${NIGHT},.88)`);
  c.fillStyle = g; c.fillRect(0, 0, W, H);

  rr(c, cx - 200, 44, 400, 112, 56, '#fff');
  if (logo) contain(c, logo, cx - 165, 60, 330, 80);

  c.save(); c.shadowColor = 'rgba(0,0,0,.45)'; c.shadowBlur = 24;
  text(c, spec.overline, cx, 232, {size: 36, weight: 900, color: GOLD, align: 'center', max: W - 120});
  const hl = fitLines(c, spec.title, W - 120, 100, 900), lh = hl.size * 1.08;
  hl.lines.forEach((l, i) => text(c, l, cx, 262 + hl.size * 0.86 + i * lh, {size: hl.size, weight: 900, color: '#fff', align: 'center', max: W - 100}));
  c.restore();
  let y = 262 + hl.lines.length * lh + 34;

  // факты о квартире — золотые «таблетки» в один ряд
  const chips = [...spec.chips, `${f.fl} этаж`, area(f.a)];
  let size = 34, widths;
  for (;; size--) { font(c, size, 700); widths = chips.map(t => c.measureText(t).width + 44); if (widths.reduce((a, w) => a + w, 0) + 14 * (chips.length - 1) <= W - 80 || size < 24) break; }
  let x = cx - (widths.reduce((a, w) => a + w, 0) + 14 * (chips.length - 1)) / 2;
  chips.forEach((t, i) => {
    rr(c, x, y, widths[i], 68, 34, `rgba(${NIGHT},.55)`); c.strokeStyle = GOLD; c.lineWidth = 2.5; c.beginPath(); c.roundRect(x, y, widths[i], 68, 34); c.stroke();
    text(c, t, x + widths[i] / 2, y + 34 + size * 0.36, {size, weight: 700, color: '#fff', align: 'center'});
    x += widths[i] + 14;
  });
  y += 68 + 30;

  // планировка (оба уровня)
  const ph = 1340 - y, pw = 920;
  shadowCard(c, cx - pw / 2, y, pw, ph, 40, '#fff');
  if (plan) contain(c, plan, cx - pw / 2 + 30, y + 26, pw - 60, ph - 52);
  else text(c, 'Планировка по запросу', cx, y + ph / 2, {size: 40, color: SH.muted, align: 'center'});
  if (f.bk) { rr(c, cx + pw / 2 - 220, y + 24, 196, 64, 32, SH.red); text(c, 'БРОНЬ', cx + pw / 2 - 122, y + 68, {size: 34, weight: 900, color: '#fff', align: 'center'}); }
  y = 1366;

  // цены
  const bw = 920, bx = cx - bw / 2, old = f.fp < f.pr ? f.pr : (f.mp && f.mp > f.fp ? f.mp : null);
  if (old) {
    text(c, 'Стоимость на сайте застройщика', bx + 20, y + 44, {size: 32, weight: 700, color: '#dbe6f3', max: 520});
    const ow = text(c, fmt(old), bx + bw - 20, y + 44, {size: 42, weight: 700, color: '#fff', align: 'right', max: 340});
    c.save(); c.strokeStyle = ST.strikeRed; c.lineWidth = 5; c.lineCap = 'round'; c.beginPath(); c.moveTo(bx + bw - 26 - ow, y + 34); c.lineTo(bx + bw - 14, y + 24); c.stroke(); c.restore();
  }
  y += 74;
  const gold = c.createLinearGradient(bx, y, bx + bw, y + 250); gold.addColorStop(0, '#fbeccb'); gold.addColorStop(1, '#e9c481');
  shadowCard(c, bx, y, bw, 244, 40, gold);
  text(c, f.steps.length ? `Стоимость с НАШЕЙ СКИДКОЙ ${discLabel(f)}` : 'Стоимость квартиры', cx, y + 70, {size: 42, weight: 900, color: ST.ink, align: 'center', max: bw - 70});
  text(c, fmt(f.fp), cx, y + 196, {size: 136, weight: 900, color: ST.ink, align: 'center', max: bw - 70});
  y += 244 + 36;

  const cw = 448, ch = 140, gap = 24;
  [[cx - cw - gap / 2, (c, x, y, sz) => iconMetro(c, x, y, sz, p.metro), p.metro ? 'м. ' + p.metro : 'Москва', 'метро рядом'], [cx + gap / 2, iconHouse, ...handover(f)]].forEach(([x0, icon, t1, t2]) => {
    shadowCard(c, x0, y, cw, ch, 32, 'rgba(255,255,255,.94)');
    icon(c, x0 + 30, y + ch / 2 - 40, 80);
    c.fillStyle = '#c99c4f'; c.fillRect(x0 + 136, y + 34, 4, ch - 68);
    if (t2) { text(c, t1, x0 + 162, y + ch / 2 - 6, {size: 38, weight: 900, color: ST.ink, max: cw - 184}); text(c, t2, x0 + 162, y + ch / 2 + 40, {size: 30, weight: 700, color: SH.muted, max: cw - 184}); }
    else text(c, t1, x0 + 162, y + ch / 2 + 14, {size: 40, weight: 900, color: ST.ink, max: cw - 184});
  });

  const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
  filePreview({kind: 'story', blob, name: fileBase(f) + '_пентхаус_stories.png', pages: [URL.createObjectURL(blob)]});
}

/* ---------- Сторис 1080×1920: заголовок и метро сверху, крупная планировка с плашкой площади,
   внизу фото дома и карточка «стоимость / взнос / платёж» ---------- */
// что показать в карточке: рассрочка с ежемесячными платежами → скидка → ипотека
function storyOffer(f) {
  const mode = storyPick.id === f.id ? storyPick.mode : null;   // что агент последним выбрал в окне квартиры
  // рассрочка — та программа, на которую нажали
  const L = installmentPlans(f);
  const p = mode === 'inst' ? L[ipSel.id === f.id && ipSel.i < L.length ? ipSel.i : 0] : null;
  if (p) return {
    headline: `РАССРОЧКА СО ВЗНОСОМ ${p.first}%`,
    rows: [['Стоимость', fmt(p.price)], [`Взнос ${p.first}%`, fmt(p.now)]],
    pill: p.monthly ? [`Платёж на ${p.pays} мес.`, `${fmt(p.monthly)}/мес`] : [`Остаток через ${p.n} мес.`, fmt(p.rest)]
  };
  // траншевая ипотека — с выбранным взносом: платёж в 1-й год и во 2-й
  if (mode === 'tranche' && trOf(f)) {
    const x = trancheCalc(f), [s1] = x.stages;
    return {
      headline: `ТРАНШЕВАЯ ИПОТЕКА · ВЗНОС ${x.pv}%`,
      rows: [['Стоимость', fmt(x.P)], [`Взнос ${x.pv}%`, fmt(x.down)]],
      pill: ['Платёж в 1-й год', `${fmt(s1.pay)}/мес`]
    };
  }
  // ипотека — по условиям калькулятора: дети, взнос, срок
  if (mode === 'mort') {
    const m = mortgageCalc(f.fp);
    return {
      headline: `СЕМЕЙНАЯ ИПОТЕКА ${String(m.rate).replace('.', ',')}%`,
      rows: [['Стоимость', fmt(f.fp)], [`Взнос ${Math.round(m.down / f.fp * 100)}%`, fmt(m.down)]],
      pill: [`Платёж · ${MC.years} ${plural(MC.years, 'год', 'года', 'лет')}`, `${fmt(m.pay)}/мес`]
    };
  }
  // ничего не выбрано — только цена: зачёркнутая цена застройщика и итоговая со скидкой
  const old = f.steps.length ? f.pr : f.mp && f.mp > f.fp ? f.mp : null;
  return {
    rows: old ? [['Цена застройщика', fmt(old), true]] : [['За м²', fmt(f.fp / f.a)]],
    pill: [f.steps.length ? `${CONFIG.discountName} ${discLabel(f)}` : old ? 'Итоговая цена' : 'Стоимость', fmt(f.fp)],
    cash: true
  };
}
function iconWalk(c, x, y, s, color) {     // человечек или машина — как добираться до метро
  c.save(); c.strokeStyle = color; c.fillStyle = color; c.lineWidth = s * 0.11; c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath(); c.arc(x + s * .55, y + s * .13, s * .11, 0, Math.PI * 2); c.fill();
  c.beginPath(); c.moveTo(x + s * .5, y + s * .3); c.lineTo(x + s * .42, y + s * .62); c.lineTo(x + s * .25, y + s * .95);
  c.moveTo(x + s * .42, y + s * .62); c.lineTo(x + s * .62, y + s * .76); c.lineTo(x + s * .66, y + s * .95);
  c.moveTo(x + s * .22, y + s * .5); c.lineTo(x + s * .36, y + s * .34); c.lineTo(x + s * .5, y + s * .3); c.lineTo(x + s * .64, y + s * .46); c.lineTo(x + s * .8, y + s * .52);
  c.stroke(); c.restore();
}
function iconCar(c, x, y, s, color) {
  c.save(); c.fillStyle = color;
  c.beginPath(); c.roundRect(x + s * .04, y + s * .42, s * .92, s * .36, s * .1); c.fill();
  c.beginPath(); c.moveTo(x + s * .18, y + s * .44); c.lineTo(x + s * .3, y + s * .18); c.lineTo(x + s * .7, y + s * .18); c.lineTo(x + s * .82, y + s * .44); c.fill();
  c.fillStyle = '#fff'; c.beginPath(); c.roundRect(x + s * .3, y + s * .25, s * .4, s * .16, s * .03); c.fill();
  c.beginPath(); c.arc(x + s * .22, y + s * .6, s * .07, 0, Math.PI * 2); c.arc(x + s * .78, y + s * .6, s * .07, 0, Math.PI * 2); c.fill();
  c.fillStyle = color; c.fillRect(x + s * .1, y + s * .76, s * .16, s * .14); c.fillRect(x + s * .74, y + s * .76, s * .16, s * .14);
  c.restore();
}

// значок линии: кружок с номером в цвет линии, у МЦД — скруглённая плашка «D2»; на светлых линиях цифра тёмная
function lineBadge(c, x, y, s, [no, color, mcd]) {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  const ink = 0.299 * r + 0.587 * g + 0.114 * b > 165 ? '#1c1b1d' : '#fff';
  const w = mcd ? s * 1.3 : s;
  c.save(); c.fillStyle = color; c.beginPath();
  if (mcd) c.roundRect(x, y, w, s, s * 0.28); else c.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2);
  c.fill(); c.restore();
  text(c, no, x + w / 2, y + s * 0.68, {size: s * (no.length > 2 ? 0.42 : 0.5), weight: 900, color: ink, align: 'center'});
  return w;
}
// строка метро для сторис; возвращает y под ней
function metroRow(c, near, cx, y, maxW, INK, GREY) {
  let st = near.st.slice(), size, s, gap, widths;
  const measure = () => {
    widths = st.map(x => { font(c, size, 700); return x.l.reduce((a, l) => a + (l[2] ? s * 1.3 : s) + 8, 0) + 6 + c.measureText(x.n).width; });
    return widths.reduce((a, w) => a + w, 0) + gap * (st.length - 1);
  };
  for (;;) {                                  // уменьшаем шрифт; если всё равно не влезает — убираем дальнюю станцию
    for (size = 42; size >= 32; size -= 2) { s = size * 1.2; gap = size * 0.9; if (measure() <= maxW) break; }
    if (measure() <= maxW || st.length === 1) break;
    st.pop();
  }
  const total = measure();
  let x = cx - total / 2;
  st.forEach((st1, i) => {
    st1.l.forEach(l => { x += lineBadge(c, x, y + 8, s, l) + 8; });
    text(c, st1.n, x + 6, y + 8 + s * 0.78, {size, weight: 700, color: INK});
    x += widths[i] - st1.l.reduce((a, l) => a + (l[2] ? s * 1.3 : s) + 8, 0) + gap;
  });
  y += s + 24;
  const lw = Math.min(maxW, Math.max(total + 60, 560));
  c.fillStyle = '#cfcdc9'; c.fillRect(cx - lw / 2, y, lw, 2);
  // сколько идти и ехать
  const parts = [];
  if (near.walk) parts.push([iconWalk, `≈ ${near.walk} мин пешком`]);
  if (near.drive) parts.push([iconCar, `≈ ${near.drive[0]}–${near.drive[1]} мин на машине`]);
  font(c, 34, 400);
  const pw = parts.map(([, t]) => 50 + c.measureText(t).width), sep = 56;
  let px = cx - (pw.reduce((a, w) => a + w, 0) + sep * (parts.length - 1)) / 2;
  parts.forEach(([icon, t], i) => {
    icon(c, px, y + 16, 40, GREY);
    text(c, t, px + 50, y + 50, {size: 34, color: GREY});
    px += pw[i] + sep;
  });
  return y + 84;
}

async function makeStory(f, vi = 0) {
  if (CONFIG.specialStories?.[f.id]) return makeSpecialStory(f, CONFIG.specialStories[f.id]);
  await fontsReady();
  const p = PRJ[f.p];
  const own = Object.entries(CONFIG.storyPhotoHouse || {}).find(([h]) => f.h.startsWith(h));
  const bg = own ? own[1] : CONFIG.storyPhoto?.[p.name];
  const [rawPlan, logo, bgPhoto] = await Promise.all([loadImg(f.img), loadImg('logo-dark.svg?v=3'), loadImg(bg?.src)]);
  const photo = bgPhoto || await loadImg(p.photos[0]), bgX = bgPhoto ? bg.x : 0.5;
  const plan = cleanPlan(f, rawPlan);
  const variants = storyVariants(f), variant = variants[vi];
  const offer = storyOffer(f);
  const W = 1080, H = 1920, cx = W / 2, INK = '#141414', GREY = '#6b6a6e';
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);

  // логотип и заголовок
  if (logo) contain(c, logo, cx - 120, 34, 240, 64);
  const famTitle = variant?.own ? variant.own.title : f.fl > CONFIG.viewAboveFloor ? CONFIG.family.viewTitle : CONFIG.family.title;
  const title = (variant?.family ? famTitle : variant ? variant.title : offer.headline || storyHeadline(f, p)).replace(/!$/, '').toUpperCase();
  const hl = fitLines(c, title, W - 110, 84, 900), lh = hl.size * 1.1;
  let y = 120;
  hl.lines.forEach((l, i) => text(c, l, cx, y + hl.size * 0.82 + i * lh, {size: hl.size, weight: 900, color: INK, align: 'center'}));
  y += hl.lines.length * lh + 8;
  const sub = `${rooms(f)} · ${f.fl} этаж${f.ff ? " из " + f.ff : ""}`.toUpperCase();
  text(c, sub, cx, y + 40, {size: 38, color: '#3a393c', align: 'center', max: W - 110});
  y += 78;

  // метро: ближайшие станции с номерами линий в их цветах, под чертой — сколько идти и ехать
  if (p.near?.st?.length) {
    y = metroRow(c, p.near, cx, y, W - 90, INK, GREY);
  } else if (p.metro) {
    const name = p.metro, s = 54;
    font(c, 44, 700); const nw = c.measureText(name).width, rw = s + 18 + nw;
    const x0 = cx - rw / 2;
    iconMetro(c, x0, y + 10, s, name);
    text(c, name, x0 + s + 18, y + 54, {size: 44, weight: 700, color: INK});
    const lw = Math.max(rw + 120, 520);
    c.fillStyle = '#cfcdc9'; c.fillRect(cx - lw / 2, y + 80, lw, 2);
    if (p.mt) {
      const t = `≈ ${p.mt} ${plural(p.mt, 'минута', 'минуты', 'минут')}${p.mw ? ' пешком' : ' на транспорте'}`;
      font(c, 36, 400); const tw = c.measureText(t).width + 54;
      (p.mw ? iconWalk : iconCar)(c, cx - tw / 2, y + 96, 42, GREY);
      text(c, t, cx - tw / 2 + 54, y + 132, {size: 36, color: GREY});
    }
    y += 160;
  }

  // планировка — на всю ширину, до фото
  const photoTop = 1330, planTop = y + 10, planH = photoTop - 40 - planTop;
  if (plan) { c.save(); c.globalCompositeOperation = 'multiply'; contain(c, plan, 40, planTop, W - 80, planH); c.restore(); }
  else text(c, 'Планировка по запросу', cx, planTop + planH / 2, {size: 40, color: GREY, align: 'center'});
  if (f.bk) { rr(c, W - 236, planTop, 196, 64, 32, SH.red); text(c, 'БРОНЬ', W - 138, planTop + 44, {size: 34, weight: 900, color: '#fff', align: 'center'}); }

  // плашка «Площадь» с хвостиком
  const bw = 290, bh = 150, bx = 30, by = planTop + planH * 0.46;
  c.save(); c.shadowColor = 'rgba(0,0,0,.18)'; c.shadowBlur = 24; c.shadowOffsetY = 8;
  rr(c, bx, by, bw, bh, 34, INK);
  c.beginPath(); c.moveTo(bx + bw - 60, by + 2); c.lineTo(bx + bw + 6, by - 26); c.lineTo(bx + bw - 16, by + 36); c.fill();
  c.restore();
  text(c, 'ПЛОЩАДЬ', bx + bw / 2, by + 56, {size: 30, color: '#e6e3de', align: 'center'});
  text(c, area(f.a), bx + bw / 2, by + 118, {size: 56, weight: 900, color: '#fff', align: 'center', max: bw - 30});

  // фото дома внизу со скруглённым верхом
  c.save(); c.beginPath(); c.roundRect(0, photoTop, W, H - photoTop + 60, [48, 48, 0, 0]); c.clip();
  c.fillStyle = '#d9d6d1'; c.fillRect(0, photoTop, W, H - photoTop);
  if (photo) {
    const ph = H - photoTop, k = Math.max(W / photo.naturalWidth, ph / photo.naturalHeight), iw = photo.naturalWidth * k, ih = photo.naturalHeight * k;
    c.imageSmoothingQuality = 'high';
    c.drawImage(photo, -(iw - W) * (bgX ?? 0.5), photoTop - (ih - ph) / 2, iw, ih);
  }
  c.restore();

  // карточка: стоимость, вторая строка и чёрная плашка
  const kw = 560, kx = 24, ky = photoTop - 70, rowH = 150, kh = 30 + offer.rows.length * rowH + 175;
  shadowCard(c, kx, ky, kw, kh, 40, '#fff');
  offer.rows.forEach(([lab, val, strikeIt], i) => {
    const yy = ky + 30 + i * rowH;
    text(c, lab.toUpperCase(), kx + kw / 2, yy + 46, {size: 30, color: GREY, align: 'center', max: kw - 60});
    const w = text(c, val, kx + kw / 2, yy + 112, {size: 54, weight: 700, color: INK, align: 'center', max: kw - 60});
    if (strikeIt) { c.save(); c.strokeStyle = ST.strikeRed; c.lineWidth = 5; c.lineCap = 'round'; c.beginPath(); c.moveTo(kx + kw / 2 - w / 2 - 6, yy + 100); c.lineTo(kx + kw / 2 + w / 2 + 6, yy + 86); c.stroke(); c.restore(); }
    if (i < offer.rows.length - 1) { c.fillStyle = '#e6e3de'; c.fillRect(kx + 50, yy + rowH + 4, kw - 100, 2); }
  });
  const py = ky + 30 + offer.rows.length * rowH + 4;
  rr(c, kx + 22, py, kw - 44, 150, 34, INK);
  text(c, offer.pill[0].toUpperCase(), kx + kw / 2, py + 54, {size: 30, color: '#e6e3de', align: 'center', max: kw - 90});
  text(c, offer.pill[1], kx + kw / 2, py + 116, {size: 54, weight: 900, color: '#fff', align: 'center', max: kw - 90});
  if (offer.cash && lowDown(f) && f.steps.length) text(c, `за наличные или при взносе от ${lowDown(f).fullFrom}%`, kx + kw / 2, ky + kh + 40, {size: 28, weight: 700, color: '#fff', align: 'center', max: kw});

  const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
  filePreview({kind: 'story', blob, name: fileBase(f) + (variant ? '_' + variant.tab.replace(/ /g, '_') : '') + '_stories.png', pages: [URL.createObjectURL(blob)],
    tabs: variants.map(v => v.tab), active: vi, onTab: i => makeStory(f, i)});
}

/* Окно предпросмотра: сначала смотрим, потом «Скачать» / «Поделиться» (или просто скриншот) */
let closePreview = null;
function filePreview({kind, blob, name, pages, tabs = [], active = 0, onTab}) {
  closePreview?.();
  const type = kind === 'pdf' ? 'application/pdf' : 'image/png';
  const file = new File([blob], name, {type});
  const canShare = matchMedia('(pointer:coarse)').matches && navigator.canShare && navigator.canShare({files: [file]});
  const el = document.createElement('div'); el.className = 'sp ' + kind + (tabs.length > 1 ? ' has-tabs' : '');
  el.innerHTML = `<div class="sp-box" role="dialog" aria-modal="true" aria-label="${kind === 'pdf' ? 'PDF-предложение' : 'Сторис 9:16'}">
      ${tabs.length > 1 ? `<div class="sp-tabs">${tabs.map((t, i) => `<button class="${i === active ? 'on' : ''}" data-tab="${i}">${t}</button>`).join('')}</div>` : ''}
      <div class="sp-pages">${pages.map((u, i) => `<img src="${u}" alt="${kind === 'pdf' ? 'Страница ' + (i + 1) : 'Макет сторис 9:16'}">`).join('')}</div>
      <div class="sp-bar">
        ${canShare ? '<button class="sp-main" data-sp="share">Поделиться / сохранить</button>' : ''}
        <button class="${canShare ? 'sp-soft' : 'sp-main'}" data-sp="dl">${kind === 'pdf' ? 'Сохранить PDF' : 'Скачать PNG'}</button>
        <button class="sp-soft" data-sp="close">Закрыть</button>
      </div>
      <div class="sp-hint">${kind === 'pdf' ? `${pages.length} ${pages.length > 1 ? 'страницы' : 'страница'} A4 — сохранится в «Загрузки».` : canShare ? 'Можно также удержать палец на картинке и выбрать «Сохранить в Фото».' : 'Файл 1080×1920 — сохранится в «Загрузки».'}</div>
    </div>`;
  const close = () => { closePreview = null; el.remove(); pages.forEach(u => u.startsWith('blob:') && URL.revokeObjectURL(u)); document.removeEventListener('keydown', esc, true); };
  closePreview = close;
  const esc = e => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', esc, true);
  el.addEventListener('click', async e => {
    e.stopPropagation();
    const tb = e.target.closest('[data-tab]');
    if (tb) { if (+tb.dataset.tab !== active) { tb.textContent = 'Рисую…'; onTab(+tb.dataset.tab); } return; }
    const b = e.target.closest('[data-sp]');
    if (!b) { if (e.target === el) close(); return; }
    if (b.dataset.sp === 'close') return close();
    if (b.dataset.sp === 'dl') { download(blob, name); b.textContent = 'Сохранено ✓'; return; }
    try { await navigator.share({files: [file]}); } catch (err) { if (err.name !== 'AbortError') download(blob, name); }
  });
  document.body.append(el);
}

/* ---------- статистика: цель в Метрике после того, как файл действительно сделан ---------- */
function countGoal(goal, f) {
  try { if (window.ym) ym(CONFIG.metrikaId, 'reachGoal', goal, {zhk: PRJ[f.p].name, korpus: f.h, kvartira: f.id}); } catch (e) { /* статистика не должна мешать работе */ }
}

/* ---------- кнопки в окне квартиры ---------- */
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-pdf],[data-story]'); if (!b) return;
  e.preventDefault();
  const f = BY[b.dataset.pdf || b.dataset.story]; if (!f || b.disabled) return;
  const label = b.innerHTML; b.disabled = true; b.classList.add('busy');
  b.querySelector('span').textContent = b.dataset.pdf ? 'Готовлю PDF…' : 'Рисую сторис…';
  try { await (b.dataset.pdf ? makePdf(f) : makeStory(f)); countGoal(b.dataset.pdf ? 'pdf' : 'story', f); }
  catch (err) { console.error(err); toast('Не удалось подготовить файл. Попробуйте ещё раз.'); }
  finally { b.disabled = false; b.classList.remove('busy'); b.innerHTML = label; }
});
