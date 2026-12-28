/* Makes a PDF of a document, in the browser. The browser lays a copy of the document out at the width of a sheet, with the fonts of
   vendor/fonts.js; this reads where every letter landed and writes it down there. So the browser takes care of lines, tables and text
   from right to left, and the PDF has real text. Letters the fonts lack (emoji, Arabic, Chinese) are drawn as small pictures, with
   invisible text over them to find, select and copy, as in a scanned document. */
globalThis.makePdf = async (article, title) => {
  const PAPER = [595.28, 841.89], SIDE = 45.35, TOP = 51, K = 0.75; // A4 and its margins in points; K is points in a CSS pixel
  const WIDTH = (PAPER[0] - 2 * SIDE) / K, HEIGHT = (PAPER[1] - 2 * TOP) / K;
  const n = (x) => String(Math.round(x * 1000) / 1000);
  const bytes = (text) => new TextEncoder().encode(text);
  const through = async (data, stream) => new Uint8Array(await new Response(new Blob([data]).stream().pipeThrough(stream)).arrayBuffer());
  const pack = (data) => through(data, new CompressionStream('deflate'));
  const pause = () => new Promise((done) => setTimeout(done));

  const fonts = (makePdf.fonts ??= await Promise.all(PDF_FONTS.map(async (f) => {
    const packed = Uint8Array.from(atob(f.data), (c) => c.charCodeAt(0));
    const face = new FontFace(f.family, (await through(packed, new DecompressionStream('deflate'))).buffer, { weight: String(f.weight) });
    document.fonts.add(await face.load());
    const glyph = new Map();
    for (let i = 0; i < f.glyphs.length; i += 2) glyph.set(f.glyphs[i], f.glyphs[i + 1]);
    return { ...f, packed, glyph };
  })));
  const UP = fonts[0].ascent / (fonts[0].ascent - fonts[0].descent);
  function fontFor(letter, style) {
    const point = letter.codePointAt(0);
    if (String.fromCodePoint(point) !== letter) return null;
    const order = style.mono ? ['PdfMono', 'PdfHebrew', 'PdfSans'] : ['PdfSans', 'PdfHebrew', 'PdfMono'];
    for (const family of order) {
      const f = fonts.find((x) => x.family === family && (x.weight === style.weight || family === 'PdfMono'));
      if (f.glyph.has(point)) return f;
    }
    return null;
  }

  const paper = article.cloneNode(true);
  paper.removeAttribute('id');
  paper.className = 'paper';
  paper.style.width = `${WIDTH}px`;
  for (const e of paper.querySelectorAll('button')) e.remove();
  for (const e of paper.querySelectorAll('details')) e.open = true;
  // Bullets, numbers and tick boxes are drawn by the browser itself and cannot be read, so they become text.
  const mark = (className, textContent) => Object.assign(document.createElement('span'), { className, textContent });
  for (const list of paper.querySelectorAll('ul,ol')) {
    let number = list.start ?? 1, depth = 0;
    for (let up = list.parentElement?.closest('ul'); up; up = up.parentElement?.closest('ul')) depth++;
    for (const li of list.children) {
      if (li.tagName !== 'LI') continue;
      if (li.hasAttribute('value')) number = li.value;
      const sign = list.tagName === 'OL' ? `${number++}.` : '•◦▪'[Math.min(depth, 2)];
      if (!li.querySelector(':scope>input')) li.prepend(mark('mark', sign));
    }
  }
  for (const input of paper.querySelectorAll('input')) input.replaceWith(mark('box', input.checked ? '✓' : '\u00a0'));
  document.body.append(paper);

  try {
    await Promise.all([...paper.querySelectorAll('img')].map((img) => img.decode().catch(() => {})));
    for (const table of paper.querySelectorAll('table')) if (table.offsetWidth > table.parentElement.clientWidth + 1) table.classList.add('tight');
    const zero = paper.getBoundingClientRect();
    const place = (r) => ({ x: r.left - zero.left, y: r.top - zero.top, w: r.width, h: r.height, end: r.bottom - zero.top });

    const items = []; // what to draw: { y, end, ops, text, head }
    const whole = []; // what a page should not end inside: { y, end, line }
    const links = [], images = [], drawn = new Map();
    // The invisible text has a font of its own: a number for each letter and width, none of it seen. The letter behind it is an M, because
    // Chrome skips a piece of text that has no size, as a lone space.
    const HIDDEN = fonts.length, hidden = new Map();
    function hide(letter, wide) {
      // Hebrew and Arabic without their points, because people search without them.
      const plain = /[\uFB1D-\uFB4F]/.test(letter) ? letter.normalize('NFKD') : letter;
      const text = plain.replace(/(?<=.)[\u0591-\u05BD\u05BF\u05C1\u05C2\u05C4\u05C5\u05C7\u064B-\u0652\u0670]/g, '');
      const width = Math.round(wide / 10) * 10, key = `${width} ${text}`;
      if (!hidden.has(key)) hidden.set(key, { id: hidden.size + 1, text, width });
      return hidden.get(key);
    }
    const paint = (css) => {
      const c = (css.match(/[\d.]+/g) ?? []).map(Number);
      return c.length < 3 || c[3] === 0 ? null : c.slice(0, 3).map((v) => n(v / 255)).join(' ');
    };
    const rect = (x, y, w, h) => `${n(x)} ${n(y)} ${n(w)} ${n(h)} re f`;
    function round(x, y, w, h, r) {
      r = Math.min(r, w / 2, h / 2);
      if (!(r > 0)) return rect(x, y, w, h);
      const c = r * 0.45, p = (...v) => v.map(n).join(' ');
      return `${p(x + r, y)} m ${p(x + w - r, y)} l ${p(x + w - c, y, x + w, y + c, x + w, y + r)} c ${p(x + w, y + h - r)} l ${p(x + w, y + h - c, x + w - c, y + h, x + w - r, y + h)} c `
        + `${p(x + r, y + h)} l ${p(x + c, y + h, x, y + h - c, x, y + h - r)} c ${p(x, y + r)} l ${p(x, y + c, x + c, y, x + r, y)} c f`;
    }
    const put = (r, ops, head, text = false) => items.push({ y: r.y, end: r.end ?? r.y + r.h, ops, head, text });
    function picture(canvas) {
      const { width, height } = canvas;
      const data = canvas.getContext('2d').getImageData(0, 0, width, height).data;
      const color = new Uint8Array(width * height * 3), alpha = new Uint8Array(width * height);
      for (let i = 0; i < alpha.length; i++) { color.set(data.subarray(i * 4, i * 4 + 3), i * 3); alpha[i] = data[i * 4 + 3]; }
      images.push({ width, height, color, alpha: alpha.every((a) => a === 255) ? null : alpha });
      return images.length - 1;
    }
    const showPicture = (id, x, y, w, h) => `q ${n(w)} 0 0 ${n(-h)} ${n(x)} ${n(y + h)} cm /I${id} Do Q`;
    function canvasOf(w, h) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.ceil(w));
      canvas.height = Math.max(1, Math.ceil(h));
      return canvas;
    }

    function box(e, head) {
      const css = getComputedStyle(e);
      const back = paint(css.backgroundColor);
      const sides = ['Top', 'Right', 'Bottom', 'Left'].map((s) => (css[`border${s}Style`] === 'none' ? 0 : parseFloat(css[`border${s}Width`])));
      if (back || sides.some(Boolean)) {
        for (const raw of e.getClientRects()) {
          const r = place(raw), ops = [];
          if (back) ops.push(`${back} rg ${round(r.x, r.y, r.w, r.h, parseFloat(css.borderTopLeftRadius))}`);
          const line = (i, side, ...at) => { const color = sides[i] && paint(css[`border${side}Color`]); if (color) ops.push(`${color} rg ${rect(...at)}`); };
          line(0, 'Top', r.x, r.y, r.w, sides[0]);
          line(1, 'Right', r.x + r.w - sides[1], r.y, sides[1], r.h);
          line(2, 'Bottom', r.x, r.end - sides[2], r.w, sides[2]);
          line(3, 'Left', r.x, r.y, sides[3], r.h);
          put(r, ops.join('\n'), head);
        }
      }
      if (e.tagName === 'IMG' && e.naturalWidth !== undefined) {
        const r = place(e.getBoundingClientRect());
        if (!r.w || !r.h || !e.complete) return;
        const vector = /^data:image\/svg/i.test(e.src), wide = vector ? r.w * 3 : Math.min(e.naturalWidth, r.w * 4);
        const canvas = canvasOf(wide, wide * r.h / r.w);
        try {
          canvas.getContext('2d').drawImage(e, 0, 0, canvas.width, canvas.height);
          put(r, showPicture(picture(canvas), r.x, r.y, r.w, r.h), head);
        } catch { /* a broken picture, or one this browser does not let a page read */ }
      }
      if (e.tagName === 'A' && e.hasAttribute('href')) for (const r of e.getClientRects()) links.push({ ...place(r), href: e.getAttribute('href'), url: e.href });
    }

    const range = document.createRange();
    const cutter = globalThis.Intl?.Segmenter ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
    const FLIP = new Map([...'()[]{}<>«»‹›≤≥'].map((c, i, all) => [c, all[i ^ 1]]));
    let before = null; // the letter before this one, also in another piece of text

    function text(node, head) {
      const parent = node.parentElement, css = getComputedStyle(parent), size = parseFloat(css.fontSize);
      const style = { mono: css.fontFamily.replace(/["']/g, '').startsWith('PdfMono'), weight: Number(css.fontWeight) >= 600 ? 700 : 400, slant: css.fontStyle !== 'normal' };
      const color = paint(css.color) ?? '0 0 0';
      const letters = [];
      let at = 0;
      for (const s of cutter ? cutter.segment(node.data) : Array.from(node.data, (segment) => ({ segment }))) {
        const from = at;
        at += s.segment.length;
        range.setStart(node, from);
        range.setEnd(node, at);
        const rects = range.getClientRects(), raw = rects[rects.length - 1];
        if (!raw || raw.width < 0.01) continue;
        letters.push({ s: /^\s+$/.test(s.segment) ? ' ' : s.segment, ...place(raw) });
      }
      if (!letters.length) return;

      // A bracket in text from right to left is drawn as its mirror image. Which way the text runs there shows in where its neighbours are.
      const sameLine = (a, b) => a && b && Math.abs(a.end - b.end) < Math.max(a.h, b.h) / 2;
      letters.forEach((l, i) => {
        const prev = i ? letters[i - 1] : before, next = letters[i + 1];
        if (!FLIP.has(l.s)) return;
        const votes = [];
        if (sameLine(prev, l)) votes.push({ rtl: prev.x > l.x, near: Math.abs(prev.x > l.x ? prev.x - l.x - l.w : l.x - prev.x - prev.w) < 0.6 });
        if (sameLine(next, l)) votes.push({ rtl: next.x < l.x, near: Math.abs(next.x < l.x ? l.x - next.x - next.w : next.x - l.x - l.w) < 0.6 });
        const near = votes.filter((v) => v.near), sure = near.length ? near : votes;
        const agree = sure.length && sure.every((v) => v.rtl === sure[0].rtl);
        if (agree ? sure[0].rtl : css.direction === 'rtl') l.shown = FLIP.get(l.s);
      });
      before = letters[letters.length - 1];

      const lines = [];
      for (const l of letters) {
        l.font = fontFor(l.shown ?? l.s, style);
        const line = lines[lines.length - 1];
        if (line && Math.abs(line[0].y - l.y) < 1) line.push(l); else lines.push([l]);
      }
      const struck = parent.closest('del,s,strike'), under = parent.closest('a[href],u,ins');
      for (const line of lines) {
        const { y, h, end } = line[0], base = y + h * UP, ops = [`${color} rg`];
        whole.push({ y, end, line: true });

        // A Hebrew word with points is drawn whole, or some readers would find only parts of it.
        for (let i = 0; i < line.length; i++) {
          let last = i;
          while (last < line.length && /[\u0590-\u05FF\uFB1D-\uFB4F]/.test(line[last].s)) last++;
          const word = line.slice(i, last);
          if (word.some((l) => !l.font)) for (const l of word) l.font = null;
          i = last;
        }
        // Letters the fonts lack, in pieces as long as possible: Arabic letters take their form from the ones beside them.
        for (let i = 0; i < line.length; i++) {
          if (line[i].font) continue;
          let last = i;
          for (let j = i + 1; j < line.length && (!line[j].font || line[j].s === ' '); j++) if (!line[j].font) last = j;
          const part = line.slice(i, last + 1);
          i = last;
          for (const l of part) l.drawn = true;
          const words = part.map((l) => l.s).join(''), x = Math.min(...part.map((l) => l.x)), w = Math.max(...part.map((l) => l.x + l.w)) - x;
          const key = JSON.stringify([words, size, style, color, Math.round(w)]), pad = size * 0.3, zoom = 4;
          if (!drawn.has(key)) {
            const canvas = canvasOf((w + 2 * pad) * zoom, (h + 2 * pad) * zoom), pen = canvas.getContext('2d');
            pen.scale(zoom, zoom);
            pen.font = `${style.slant ? 'italic' : 'normal'} ${style.weight} ${size}px ${css.fontFamily}`;
            pen.direction = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFC]/.test(words) ? 'rtl' : 'ltr';
            pen.textAlign = 'left';
            pen.fillStyle = css.color;
            pen.fillText(words, pad, pad + h * UP);
            drawn.set(key, { id: picture(canvas), w: canvas.width / zoom, h: canvas.height / zoom });
          }
          const p = drawn.get(key);
          ops.push(showPicture(p.id, x - pad, y - pad, p.w, p.h));
        }

        const seen = [...line].sort((a, b) => a.x - b.x);
        let run = null;
        const close = () => { if (run) ops.push(`BT ${run.font ? '0' : '3'} Tr /F${run.font ? fonts.indexOf(run.font) : HIDDEN} 1 Tf ${n(size)} 0 ${n(style.slant ? size * 0.2 : 0)} ${n(-size)} ${n(run.x)} ${n(base)} Tm [${run.codes}] TJ ET`); run = null; };
        for (const l of seen) {
          const f = l.drawn ? null : l.s === ' ' && run?.font?.glyph.has(32) ? run.font : l.font;
          if (run && (run.font !== f || Math.abs(l.x - run.at) > size)) close();
          run ??= { font: f, x: l.x, at: l.x, codes: '' };
          const veil = f ? null : hide(l.s, l.w / size * 1000);
          const gid = f ? f.glyph.get((l.shown ?? l.s).codePointAt(0)) : veil.id, off = Math.round((run.at - l.x) / size * 1000);
          if (Math.abs(off) > 2) { run.codes += off; run.at = l.x; }
          run.codes += `<${gid.toString(16).padStart(4, '0')}>`;
          run.at += (f ? f.widths[gid] : veil.width) * size / 1000;
        }
        close();
        const x = Math.min(...line.map((l) => l.x)), w = Math.max(...line.map((l) => l.x + l.w)) - x, thick = Math.max(0.6, size / 18);
        if (under) ops.push(rect(x, base + size * 0.12, w, thick));
        if (struck) ops.push(rect(x, base - size * 0.3, w, thick));
        put({ y, end }, ops.join('\n').replaceAll('><', ''), head, true);
      }
    }

    const tables = [...paper.querySelectorAll('table')].filter((t) => !t.parentElement.closest('table') && t.tHead).map((t) => ({ t, ...place(t.getBoundingClientRect()), head: place(t.tHead.getBoundingClientRect()) }));
    const walker = document.createTreeWalker(paper, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    let clock = performance.now();
    while (walker.nextNode()) {
      const node = walker.currentNode, e = node.nodeType === 3 ? node.parentElement : node;
      const top = e.closest('thead');
      const head = top && tables.find((t) => t.t.tHead === top);
      if (node.nodeType === 3) text(node, head); else box(node, head);
      if (performance.now() - clock > 50) { await pause(); clock = performance.now(); }
    }

    for (const e of paper.querySelectorAll('tr,img,.note,p,h1,h2,h3,h4,h5,h6')) {
      const r = place(e.getBoundingClientRect());
      if (e.tagName === 'P' && r.h > 75) continue;
      if (/^H\d$/.test(e.tagName) && e.nextElementSibling) { const next = place(e.nextElementSibling.getBoundingClientRect()); r.end = Math.min(next.end, next.y + 70); }
      if (r.end - r.y < HEIGHT * 0.8) whole.push({ y: r.y, end: r.end });
    }
    for (const t of tables) { const row = t.t.tBodies[0]?.rows[0]; if (row) whole.push({ y: t.y, end: Math.min(place(row.getBoundingClientRect()).end, t.y + HEIGHT * 0.8) }); }

    // Where each page starts and ends. A table that goes on has its first row again.
    const pages = [];
    const bottom = Math.max(1, ...items.map((i) => i.end));
    for (let start = 0; start < bottom - 0.5;) {
      const table = tables.find((t) => start > t.head.end - 1 && start < t.end - 1 && t.head.h < HEIGHT / 3);
      const limit = start + HEIGHT - (table ? table.head.h : 0);
      let end = limit;
      if (limit < bottom) {
        const near = whole.filter((a) => a.end > start && a.y < limit);
        const fit = (list) => {
          let y = limit;
          for (let moved = true; moved;) { moved = false; for (const a of list) if (a.y < y - 0.5 && a.end > y + 0.5) { y = a.y; moved = true; } }
          return y;
        };
        end = fit(near);
        if (end < start + 40) end = fit(near.filter((a) => a.line));
        if (end < start + 10) end = limit;
      }
      pages.push({ start, end, table, ops: [], links: [] });
      let next = Infinity;
      for (const i of items) if (i.end > end + 0.5) next = Math.min(next, Math.max(i.y, end));
      start = next;
    }
    if (!pages.length) pages.push({ start: 0, end: HEIGHT, ops: [], links: [] });
    const pageAt = (y) => { let a = 0, b = pages.length - 1; while (a < b) { const m = (a + b + 1) >> 1; if (pages[m].start <= y + 0.1) a = m; else b = m - 1; } return a; };
    for (const i of items) {
      const first = pageAt(i.text ? (i.y + i.end) / 2 : i.y);
      for (let p = first; p < pages.length && (p === first || (!i.text && pages[p].start < i.end - 0.5)); p++) pages[p].ops.push(i.ops);
    }
    for (const l of links) pages[pageAt((l.y + l.end) / 2)].links.push(l);
    // From a height in the layout to one on its page, in points from the bottom.
    const height = (p, y) => PAPER[1] - TOP - (y - p.start + (p.table ? p.table.head.h : 0)) * K;

    // The file: numbered objects, then a list of where each one starts.
    const parts = [], starts = [];
    let length = 0;
    const write = (data) => { const b = typeof data === 'string' ? bytes(data) : data; parts.push(b); length += b.length; };
    let count = 0;
    const reserve = () => ++count;
    const object = (id, ...body) => { starts[id] = length; write(`${id} 0 obj\n`); body.forEach(write); write('\nendobj\n'); return id; };
    const stream = (dict, data, id = reserve()) => object(id, `<<${dict}/Filter/FlateDecode/Length ${data.length}>>stream\n`, data, '\nendstream');
    const utf16 = (s) => Array.from({ length: s.length }, (_, i) => s.charCodeAt(i).toString(16).padStart(4, '0')).join('');

    write('%PDF-1.7\n');
    write(new Uint8Array([37, 226, 227, 207, 211, 10]));
    const root = reserve(), tree = reserve(), info = reserve(), pageIds = pages.map(reserve);
    const all = pages.map((p) => p.ops.join('\n')).join('\n') + items.filter((i) => i.head).map((i) => i.ops).join('\n');
    const fontIds = [];
    const toUnicode = async (list) => { // [number, text] for each letter
      const pairs = list.map(([id, c]) => `<${id.toString(16).padStart(4, '0')}><${utf16(c)}>`);
      let map = '/CIDInit/ProcSet findresource begin 12 dict begin begincmap/CIDSystemInfo<</Registry(Adobe)/Ordering(UCS)/Supplement 0>>def/CMapName/Adobe-Identity-UCS def/CMapType 2 def\n1 begincodespacerange<0000><ffff>endcodespacerange\n';
      for (let k = 0; k < pairs.length; k += 100) { const some = pairs.slice(k, k + 100); map += `${some.length} beginbfchar\n${some.join('\n')}\nendbfchar\n`; }
      map += 'endcmap CMapName currentdict/CMap defineresource pop end end';
      return stream('', await pack(bytes(map)));
    };
    for (const [i, f] of fonts.entries()) {
      const veil = i === 0 && hidden.size > 0;
      if (!veil && !all.includes(`/F${i} `)) continue;
      const letter = new Map();
      for (const [point, gid] of f.glyph) if (!letter.has(gid)) letter.set(gid, String.fromCodePoint(point));
      const file = stream(`/Length1 ${f.size}`, f.packed), unicode = await toUnicode([...letter]);
      const about = object(reserve(), `<</Type/FontDescriptor/FontName/${f.name}/Flags ${f.family === 'PdfMono' ? 5 : 4}/FontBBox[${f.box.join(' ')}]/ItalicAngle 0/Ascent ${f.ascent}/Descent ${f.descent}/CapHeight ${f.cap}/StemV ${f.weight === 700 ? 140 : 80}/FontFile2 ${file} 0 R>>`);
      const add = (name, gids, widths, map) => {
        const inner = object(reserve(), `<</Type/Font/Subtype/CIDFontType2/BaseFont/${f.name}/CIDSystemInfo<</Registry(Adobe)/Ordering(Identity)/Supplement 0>>/CIDToGIDMap${gids}/FontDescriptor ${about} 0 R/W[${widths}]>>`);
        fontIds.push(`${name} ${object(reserve(), `<</Type/Font/Subtype/Type0/BaseFont/${f.name}/Encoding/Identity-H/DescendantFonts[${inner} 0 R]/ToUnicode ${map} 0 R>>`)} 0 R`);
      };
      add(`/F${i}`, '/Identity', `0[${f.widths.join(' ')}]`, unicode);
      if (!veil) continue;
      const list = [...hidden.values()], gids = new Uint8Array((list.length + 1) * 2), stand = f.glyph.get(77);
      for (let k = 0; k < gids.length; k += 2) { gids[k] = stand >> 8; gids[k + 1] = stand & 255; }
      add(`/F${HIDDEN}`, ` ${stream('', await pack(gids))} 0 R`, `1[${list.map((h) => h.width).join(' ')}]`, await toUnicode(list.map((h) => [h.id, h.text])));
    }
    const imageIds = [];
    for (const [i, m] of images.entries()) {
      const same = `/Type/XObject/Subtype/Image/Width ${m.width}/Height ${m.height}/BitsPerComponent 8`;
      const mask = m.alpha ? `/SMask ${stream(`${same}/ColorSpace/DeviceGray`, await pack(m.alpha))} 0 R` : '';
      imageIds.push(`/I${i} ${stream(`${same}/ColorSpace/DeviceRGB${mask}`, await pack(m.color))} 0 R`);
    }
    const kit = object(reserve(), `<</Font<<${fontIds.join('')}>>/XObject<<${imageIds.join('')}>>>>`);

    for (const [i, p] of pages.entries()) {
      const top = p.table ? p.table.head.h : 0;
      const area = (y, h, shift, ops) => `q ${n(-SIDE / K)} ${n(y)} ${n(PAPER[0] / K)} ${n(h)} re W n 1 0 0 1 0 ${n(shift)} cm\n${ops}\nQ\n`;
      let ops = `${K} 0 0 ${-K} ${SIDE} ${n(PAPER[1] - TOP)} cm\n`;
      if (p.table) ops += area(0, top, -p.table.head.y, items.filter((x) => x.head === p.table).map((x) => x.ops).join('\n'));
      ops += area(top - 0.5, p.end - p.start + 1, top - p.start, p.ops.join('\n'));
      const notes = [];
      for (const l of p.links) {
        let to;
        if (l.href.startsWith('#')) {
          let name = l.href.slice(1);
          try { name = decodeURIComponent(name); } catch { /* as it is */ }
          const goal = paper.querySelector(`[id="${CSS.escape('h-' + name)}"]`);
          if (!goal) continue;
          const y = place(goal.getBoundingClientRect()).y, k = pageAt(y + 1);
          to = `/Dest[${pageIds[k]} 0 R/XYZ null ${n(height(pages[k], y) + 6)} null]`;
        } else to = `/A<</S/URI/URI(${l.url.replace(/[^\x20-\x7e]/gu, (c) => (c < ' ' ? '' : encodeURIComponent(c))).replace(/[\\()]/g, '\\$&')})>>`;
        notes.push(`<</Type/Annot/Subtype/Link/Border[0 0 0]/Rect[${[SIDE + l.x * K, height(p, l.end), SIDE + (l.x + l.w) * K, height(p, l.y)].map(n).join(' ')}]${to}>>`);
      }
      const content = stream('', await pack(bytes(ops)));
      object(pageIds[i], `<</Type/Page/Parent ${tree} 0 R/MediaBox[0 0 ${PAPER.join(' ')}]/Resources ${kit} 0 R/Contents ${content} 0 R${notes.length ? `/Annots[${notes.join('')}]` : ''}>>`);
    }
    object(tree, `<</Type/Pages/Count ${pages.length}/Kids[${pageIds.map((id) => `${id} 0 R`).join(' ')}]>>`);
    object(root, `<</Type/Catalog/Pages ${tree} 0 R/ViewerPreferences<</DisplayDocTitle true>>>>`);
    object(info, `<</Title<feff${utf16(title)}>/Producer(Markdown Reader)>>`);
    const table = length;
    write(`xref\n0 ${count + 1}\n0000000000 65535 f \n${starts.slice(1).map((s) => `${String(s).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<</Size ${count + 1}/Root ${root} 0 R/Info ${info} 0 R>>\nstartxref\n${table}\n%%EOF\n`);
    return new Blob(parts, { type: 'application/pdf' });
  } finally {
    paper.remove();
  }
};
