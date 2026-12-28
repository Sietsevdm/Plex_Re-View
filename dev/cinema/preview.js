// Static loopback preview only. No production environment, credentials, or network APIs.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { serveTrailer } from '../../trailers.js';

const types = { html:'text/html; charset=utf-8', js:'text/javascript; charset=utf-8', css:'text/css', jpg:'image/jpeg', woff2:'font/woff2', png:'image/png', svg:'image/svg+xml' };
const allowed = /^\/(index\.html|tour\.css|(cinema|collection|compare|credits|projector|studio|eras|quiz|warmup|rabbit|encore|reel|finale|playback|library|sharing)\.css|(cinema|card|atmosphere|sample|tour|studio-sample|eras-sample|encore-sample|reel-sample|library-sample|collection|compare|credits|projector|studio|eras|quiz|warmup|rabbit|encore|reel|finale|playback|library|countries)\.js|favicon\.png|logo\.svg|assets\/[\w-]+\.(woff2|jpg))$/;
const chapterArt = new Set([
  '/assets/year-in-film-2026.jpg', '/assets/pilot-graveyard.jpg',
  '/assets/night-owl.jpg', '/assets/back-from-grave.jpg',
  '/assets/viewing-evolution.jpg', '/assets/viewing-personality.jpg',
  '/assets/portrait-marathon.jpg',
  '/assets/portrait-explorer.jpg',
  '/assets/portrait-night.jpg',
  '/assets/portrait-rewind.jpg',
  '/assets/prize-slate.jpg',
  '/assets/prize-ticket.jpg',
  '/assets/prize-reel.jpg',
  '/assets/prize-camera.jpg',
  '/assets/prize-crown.jpg',
  '/assets/comfort-show.jpg', '/assets/rewatch-king.jpg',
  '/assets/graveyard-empty.jpg', '/assets/graveyard-lone.jpg', '/assets/graveyard.jpg',
  '/assets/graveyard-crowded.jpg', '/assets/graveyard-overflow.jpg',
  '/assets/transcode-relaxed.jpg', '/assets/transcode-balanced.jpg', '/assets/transcode-mild.jpg',
  '/assets/transcode.jpg', '/assets/transcode-overloaded.jpg',
]);
const server = createServer(async (req,res) => {
  const path = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  if (path.startsWith('/trailers/')) return serveTrailer(req, res, path);
  if (req.method !== 'GET' || !allowed.test(path)) return res.writeHead(404).end();
  try {
    const shared = chapterArt.has(path) || /^\/((cinema|collection|compare|credits|projector|studio|eras|quiz|warmup|rabbit|encore|reel|finale|playback|library|sharing)\.css|(cinema|card|atmosphere|collection|compare|credits|projector|studio|eras|quiz|warmup|rabbit|encore|reel|finale|playback|library|countries)\.js|favicon\.png|logo\.svg|assets\/(dunes\.jpg|[\w-]+\.woff2))$/.test(path);
    const data = await readFile(new URL((shared?'../../public':'.')+path,import.meta.url));
    res.writeHead(200, {
      'Content-Type': types[path.split('.').pop()],
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    });
    res.end(data);
  } catch {
    res.writeHead(404).end();
  }
});
server.listen(Number(process.argv[2] || 41827), '127.0.0.1', () => {
  console.log(`Re-View demo at http://127.0.0.1:${server.address().port}/`);
});
