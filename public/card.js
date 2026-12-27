// The selector uses chapter numbers rather than user-supplied titles as values.
function reviewCardControls({ design='classic', privacy=true, labels=[], chapterIndex=-1 } = {}) {
  const escape = s => String(s).replace(/[&<>"']/g, c => '&#'+c.charCodeAt(0)+';');
  const option = (id, name, selected) => `<option value="${id}"${selected ? ' selected' : ''}>${escape(name)}</option>`;
  const designs = { classic:'Classic', poster:'Film poster', ticket:'Cinema ticket' };
  return `<div class="card-options" role="group" aria-label="Sharing options">
    <label>Include<select data-card="chapter">
      ${option(-1, 'Full recap', chapterIndex === -1)}
      ${labels.map((label, i) => option(i, label, chapterIndex === i)).join('')}
    </select></label>
    <label>Card design<select data-card="design">
      ${Object.entries(designs).map(([id, name]) => option(id, name, id === design)).join('')}
    </select></label>
    <label class="card-privacy"><input type="checkbox" data-card="privacy"${privacy ? ' checked' : ''}>Hide viewer and server names</label>
  </div>`;
}

// The same canvas is displayed in the preview and exported at story resolution.
async function drawReviewCard({ canvas, d, persona, server, hero, poster, logo,
  design='classic', privacy=false, chapter=null, rankLabel='Server rank', accent='#ffb31a' }) {
  const display = '"RV Display", Impact, "Arial Narrow", sans-serif';
  const body = '"RV Inter", Inter, Arial, sans-serif';
  await Promise.allSettled([
    document.fonts.load('150px ' + display),
    document.fonts.load('600 32px ' + body),
    document.fonts.load('700 60px ' + body),
  ]);
  const w = canvas.width = 1080, h = canvas.height = 1920;
  const ctx = canvas.getContext('2d');
  const paper = '#0b0c0e', white = '#fffaf3', muted = '#c9c6c2';
  const number = n => n.toLocaleString('en-GB');
  const hours = s => number(s < 36000 ? Math.round(s / 360) / 10 : Math.round(s / 3600));
  const pad = 76, inner = w - pad * 2;
  // Only explicitly public fields belong in the artwork. Never draw profile
  // images, names of other users, or the HTML of a chapter into the canvas.
  const viewer = privacy ? '' : d.user.name;
  const venue = privacy ? '' : server;
  const edition = chapter ? `CHAPTER ${String(chapter.number).padStart(2, '0')}   /   ${d.year}` : `${d.year}   /   FULL RECAP`;
  const metrics = [
    [hours(d.totalSeconds), 'Hours watched'], [number(d.plays), 'Plays'],
    [number(d.streak), 'Day streak'], ['#' + d.server.rank, rankLabel],
  ];
  const rect = (x, y, width, height, fill) => {
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, width, height);
  };
  // Fit the cap height of the actual display font. User-supplied names and titles
  // shrink to a readable minimum and then truncate without splitting surrogate pairs.
  function line(text, x, y, height, max, { face = body, weight = 600, color = white, align = 'left', tracking = 0 } = {}) {
    ctx.textAlign = align;
    ctx.fillStyle = color;
    ctx.letterSpacing = tracking + 'px';
    const setSize = size => { ctx.font = weight + ' ' + size + 'px ' + face; };
    setSize(100);
    const size = height * 100 / ctx.measureText('H').actualBoundingBoxAscent;
    setSize(size);
    const letters = Array.from(String(text)).slice(0, 120);
    const width = ctx.measureText(letters.join('')).width;
    if (width > max) {
      setSize(size * Math.max(0.7, max / width));
      if (ctx.measureText(letters.join('')).width > max) {
        while (letters.length && ctx.measureText(letters.join('') + '…').width > max) letters.pop();
        letters.push('…');
      }
    }
    ctx.fillText(letters.join(''), x, y);
  }
  const big = { face: display, weight: 400 };
  const label = { color: accent, tracking: 5, weight: 700 };
  const middle = { align: 'center' };
  const rule = y => rect(pad, y, inner, 2, '#ffffff30');

  // Wrap titles and copy within a reserved area. line() handles any single
  // oversize word, including names in languages that do not use spaces.
  function block(text, x, centerY, height, max, rows, style) {
    ctx.letterSpacing = (style.tracking || 0) + 'px';
    const font = (style.weight || 600) + ' 100px ' + (style.face || body);
    ctx.font = font;
    const size = height * 100 / ctx.measureText('H').actualBoundingBoxAscent;
    ctx.font = (style.weight || 600) + ' ' + size + 'px ' + (style.face || body);
    const words = String(text ?? '').trim().split(/\s+/);
    const lines = [words.shift()];
    for (const word of words) {
      const next = lines.at(-1) + ' ' + word;
      if (lines.length < rows && ctx.measureText(next).width > max) lines.push(word);
      else lines[lines.length - 1] = next;
    }
    const spacing = height * (style.face === display ? 1.18 : 1.78);
    const baseline = centerY + height / 2 - (lines.length - 1) * spacing / 2;
    lines.forEach((s, i) => line(s, x, baseline + i * spacing, height, max, style));
  }
  function cover(image, x, y, width, height, focus=.5) {
    if (!image?.naturalWidth || !image.naturalHeight) {
      const glow = ctx.createRadialGradient(x+width*.73, y+height*.4, 25, x+width*.73, y+height*.4, width*.76);
      glow.addColorStop(0, '#9c5015');
      glow.addColorStop(1, paper);
      rect(x, y, width, height, glow);
      return;
    }
    const iw = image.naturalWidth, ih = image.naturalHeight;
    const scale = Math.max(width / iw, height / ih);
    // Keep portrait faces above the text and off-centre backdrop subjects visible.
    const sw = width / scale, sh = height / scale;
    ctx.drawImage(image, (iw-sw)*focus, (ih-sh)*.22, sw, sh, x, y, width, height);
  }
  function brand() {
    if (logo?.naturalWidth) ctx.drawImage(logo, pad, 64, 70, 70);
    line('Re-View', pad + (logo?.naturalWidth ? 87 : 0), 115, 32, 390, { weight:700, tracking:-1 });
    if (venue) line(venue, w - pad, 111, 24, 420, {align:'right'});
  }
  function totals(y) {
    metrics.forEach(([value, title], i) => {
      const x = 165 + i * 250;
      if (i) rect(x - 126, y - 72, 2, 119, '#ffffff30');
      line(value, x, y, 85, 210, { ...big, ...middle });
      line(title, x, y + 62, 22, 222, { ...middle, color:muted });
    });
  }

  const image = chapter?.art?.naturalWidth ? chapter.art : hero?.naturalWidth ? hero : poster;
  const category = chapter ? chapter.label.toUpperCase() : 'MY YEAR IN STREAMING';
  const title = chapter ? String(chapter.value).toUpperCase() : persona.toUpperCase();
  const desc = chapter?.description || '';
  const center = w / 2;
  const billing = viewer ? 'STARRING  ·  ' + viewer : 'MY RE-VIEW';

  rect(0, 0, w, h, paper);
  if (design === 'poster') {
    // A vertical, full-bleed one-sheet, with the subject above the billing.
    cover(image, 0, 0, w, 1510, .74);
    const shade = ctx.createLinearGradient(0, 0, 0, 1510);
    for (const [at, color] of [[0,'#000d'], [.24,'#0000'], [.5,'#0000'], [.7,'#090a0d9c'], [1,paper]]) {
      shade.addColorStop(at, color);
    }
    rect(0, 0, w, 1510, shade);
    brand();
    line(edition, center, 232, 21, inner, {...label, ...middle, color:white, tracking:7});
    ctx.save();
    ctx.shadowColor = '#000a';
    ctx.shadowBlur = 20;
    line(category, center, 1045, 28, inner, {...label, ...middle});
    block(title, center, 1268, 151, inner, 2, {...big, ...middle});
    ctx.restore();
    if (chapter) block(desc, center, 1595, 31, inner, 4, {...middle, weight:500});
    else totals(1580);
    rule(1740);
    line(billing, center, 1830, 25, inner, {...label, ...middle});
    return;
  }

  if (design === 'ticket') {
    // A warm paper ticket with a perforated stub. The decorative barcode is
    // fixed, never derived from an account, session or installation.
    const ink = '#201c1a', stock = '#f6e8cd', print = '#923715';
    const press = { ...label, color:print };
    const stockTitle = { ...big, color:ink };
    const left = 103, right = w - left, width = right - left;
    const stroke = y => rect(left, y, width, 3, ink);
    rect(50, 50, w-100, h-100, stock);
    rect(50, 50, w-100, 177, accent);
    line('RE-VIEW', left, 177, 82, 482, stockTitle);
    line('ADMIT ONE', right, 161, 36, 380, {...label, color:ink, align:'right'});
    cover(image, left, 278, width, 535, .68);
    line(category, left, 909, 26, width, press);
    block(title, left, 1084, 101, width, 2, stockTitle);
    stroke(1240);
    if (chapter) block(desc, left, 1380, 29, width, 4, {color:ink, weight:550});
    else {
      metrics.forEach(([value, text], i) => {
        const x = left + (i % 2) * 452, y = 1340 + Math.floor(i / 2) * 103;
        line(value, x, y, 64, 153, stockTitle);
        line(text, x+173, y-7, 22, 245, {color:ink});
      });
    }
    for (const x of [50, w-50]) {
      ctx.beginPath();
      ctx.arc(x, 1517, 33, 0, Math.PI * 2);
      ctx.fillStyle = paper;
      ctx.fill();
    }
    for (let x=96; x<right; x+=34) rect(x, 1515, 18, 4, '#715737');
    line(edition, left, 1624, 25, width, press);
    line(viewer || 'MY RE-VIEW', left, 1741, 58, 512, {color:ink, weight:700});
    line(venue || 'CINEMA PASS', left, 1810, 21, 512, {color:ink, tracking:2});
    const marks = [9,4,13,3,5,8,7,3,9,10,5,8,4,10,6];
    for (let x=666, i=0; x<right-12; i++) {
      const size = marks[i % marks.length];
      rect(x, 1675, size, 135, ink);
      x += size + (i%3)*2 + 3;
    }
    return;
  }

  if (chapter) {
    cover(image, 0, 0, w, 1150, .74);
    const fade = ctx.createLinearGradient(0, 0, 0, 1150);
    fade.addColorStop(0, '#000d');
    fade.addColorStop(.24, '#0000');
    fade.addColorStop(.61, '#0000');
    fade.addColorStop(1, paper);
    rect(0, 0, w, 1150, fade);
    brand();
    line(category, pad, 1045, 32, inner, {...label, color:white});
    block(title, pad, 1253, 137, inner, 2, {...big, color:accent});
    block(desc, pad, 1574, 32, inner, 4, {weight:500});
    rule(1740);
    line(edition, pad, 1830, 22, 514, label);
    line(viewer || 'MY RE-VIEW', w-pad, 1830, 24, 375, {align:'right'});
    return;
  }

  const artHeight = 980;
  // The sample panoramas put their subject near the right quarter of the frame.
  cover(hero, 0, 0, w, artHeight, .87);
  const shade = ctx.createLinearGradient(0, 0, 745, 0);
  shade.addColorStop(0, '#090908e6');
  shade.addColorStop(.68, '#100b0794');
  shade.addColorStop(1, '#100b0700');
  rect(0, 0, w, artHeight, shade);
  const fade = ctx.createLinearGradient(0, 0, 0, artHeight);
  fade.addColorStop(0, '#080808eb');
  fade.addColorStop(.105, '#080808b0');
  fade.addColorStop(.24, '#08080800');
  fade.addColorStop(.63, '#0b0c0e00');
  fade.addColorStop(.95, paper);
  rect(0, 0, w, artHeight, fade);

  brand();

  line(viewer ? 'STARRING' : 'MY YEAR IN', pad, 338, 21, 500, label);
  line(viewer || 'STREAMING', pad - 3, 448, 70, 525, viewer ? { weight:700, tracking:-2 } : big);
  line(d.year, pad - 7, 706, 211, 520, { ...big, color: accent });

  totals(971);

  rule(1117);
  const show = d.shows.top[0], favorite = show || d.movies.top[0];
  if (favorite) {
    const hasArt = poster?.naturalWidth > 0;
    if (hasArt) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(pad, 1186, 208, 312, 13);
      ctx.clip();
      ctx.drawImage(poster, pad, 1186, 208, 312);
      ctx.restore();
    }
    const x = hasArt ? 337 : w / 2, max = hasArt ? w - pad - x : inner;
    const align = hasArt ? 'left' : 'center';
    const plays = favorite.plays, unit = show ? 'episode' : 'play';
    const titleStyle = { align, weight: 700, tracking: -2 };
    const title = favorite.title || 'Untitled';
    ctx.letterSpacing = '-2px';
    ctx.font = '700 66px ' + body;
    const wrap = title.includes(' ') && ctx.measureText(title).width > max;
    if (wrap) {
      const words = title.split(' ');
      let first = words.shift();
      while (words.length > 1 && ctx.measureText(first + ' ' + words[0]).width < max) first += ' ' + words.shift();
      line(first, x, 1320, 48, max, titleStyle);
      line(words.join(' '), x, 1400, 48, max, titleStyle);
    } else {
      line(title, x, 1374, 67, max, titleStyle);
    }
    line(show ? 'TOP SHOW' : 'TOP MOVIE', x, wrap ? 1224 : 1253, 21, max, { ...label, align });
    line(`${number(plays)} ${unit}${plays === 1 ? '' : 's'}  ·  ${hours(favorite.seconds)} h`, x, wrap ? 1476 : 1447, 26, max, { align, color: muted });
  }

  rule(1566);
  line('VIEWER PERSONALITY', w / 2, 1671, 21, inner, { ...label, ...middle });
  line(persona.toUpperCase(), w / 2, 1812, 91, inner, { ...big, ...middle });
}
