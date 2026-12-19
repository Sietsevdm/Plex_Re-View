// Static loopback preview only. No production environment, credentials, or network APIs.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const types = { html:'text/html; charset=utf-8', js:'text/javascript; charset=utf-8', css:'text/css', jpg:'image/jpeg', woff2:'font/woff2', png:'image/png', svg:'image/svg+xml' };
const allowed = /^\/(index\.html|cinema\.css|(cinema|card|sample)\.js|favicon\.png|logo\.svg|assets\/[\w-]+\.(woff2|jpg))$/;
const server = createServer(async (req,res) => {
  const path = req.url === '/' ? '/index.html' : req.url.split('?')[0];
  if (req.method !== 'GET' || !allowed.test(path)) return res.writeHead(404).end();
  try {
    const shared = /^\/(cinema\.css|cinema\.js|card\.js|favicon\.png|logo\.svg|assets\/((dunes|transcode(?:-(?:relaxed|balanced|mild|overloaded))?|graveyard)\.jpg|[\w-]+\.woff2))$/.test(path);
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
