// The same canvas is displayed in the preview and exported at story resolution.
async function drawReviewCard({ canvas, d, persona, server, hero, poster, accent = '#ffb31a' }) {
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

  rect(0, 0, w, h, paper);
  const artHeight = 980;
  if (hero?.naturalWidth) {
    // The sample panoramas put their subject near the right quarter of the frame.
    const width = artHeight * hero.naturalWidth / hero.naturalHeight;
    ctx.drawImage(hero, 760 - width * .77, 0, width, artHeight);
  } else {
    const glow = ctx.createRadialGradient(885, 390, 35, 885, 390, 730);
    glow.addColorStop(0, '#9c5015');
    glow.addColorStop(1, paper);
    rect(0, 0, w, artHeight, glow);
  }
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

  // Circular replay mark with an inset play triangle.
  ctx.save();
  ctx.translate(pad + 33, 99);
  ctx.strokeStyle = ctx.fillStyle = accent;
  ctx.lineWidth = 7;
  ctx.lineCap = ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, 30, -Math.PI * .74, Math.PI * .99, false);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-20, -35);
  ctx.lineTo(-22, -19);
  ctx.lineTo(-6, -18);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-6, -11);
  ctx.lineTo(12, 0);
  ctx.lineTo(-6, 11);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  line('Plex Re-View', pad + 87, 115, 32, 390, { weight: 700, tracking: -1 });
  line(server, w - pad, 111, 24, 420, { align: 'right' });

  line('STARRING', pad, 338, 21, 500, label);
  line(d.user.name, pad - 3, 448, 70, 525, { weight: 700, tracking: -2 });
  line(d.year, pad - 7, 706, 211, 520, { ...big, color: accent });

  const metrics = [
    [hours(d.totalSeconds), 'Hours watched'], [number(d.plays), 'Plays'],
    [number(d.streak), 'Day streak'], ['#' + d.server.rank, 'Server rank'],
  ];
  metrics.forEach(([value, title], i) => {
    const x = 165 + i * 250;
    if (i) rect(x - 126, 899, 2, 119, '#ffffff30');
    line(value, x, 971, 85, 210, { ...big, ...middle });
    line(title, x, 1033, 22, 222, { ...middle, color: muted });
  });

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
