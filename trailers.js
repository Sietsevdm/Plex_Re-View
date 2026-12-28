import fs from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

const trailers = new Set(['/trailers/re-view.mp4', '/trailers/re-view-mobile.mp4']);

// Safari probes the first two bytes before requesting the rest of the film.
// Ignore unsupported units and multipart requests, serving the full file.
function byteRange(header, size) {
  if (!/^bytes=/i.test(header) || header.includes(',')) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(header);
  if (!match) return false;
  const [, first, last] = match;
  const start = first ? Number(first) : Math.max(0, size - Number(last));
  const end = first && last ? Math.min(Number(last), size - 1) : size - 1;
  return start <= end ? { start, end } : false;
}

// These public videos are opened on demand, outside the in-memory asset cache.
export async function serveTrailer(req, res, path) {
  if (!trailers.has(path) || !['GET', 'HEAD'].includes(req.method)) {
    return res.writeHead(404).end();
  }
  let file;
  try {
    file = await fs.open(new URL('./public' + path, import.meta.url));
    const { size, mtimeMs, mtime } = await file.stat();
    const tag = `"${size}-${mtimeMs}"`;
    const modified = mtime.toUTCString();
    const headers = {
      'Content-Type': 'video/mp4', 'X-Content-Type-Options': 'nosniff',
      'Accept-Ranges': 'bytes', 'Cache-Control': 'public, max-age=86400',
      ETag: tag, 'Last-Modified': modified,
    };
    const validator = req.headers['if-none-match'];
    if (validator ? validator === tag || validator === '*' : req.headers['if-modified-since'] === modified) {
      return res.writeHead(304, headers).end();
    }
    const check = req.headers['if-range'];
    const range = req.method === 'GET' && (!check || check === tag || check === modified)
      ? byteRange(req.headers.range, size) : null;
    if (range === false) {
      return res.writeHead(416, { ...headers, 'Content-Range': `bytes */${size}` }).end();
    }
    if (range) headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`;
    headers['Content-Length'] = range ? range.end - range.start + 1 : size;
    res.writeHead(range ? 206 : 200, headers);
    if (req.method === 'HEAD') return res.end();
    // pipeline tears down the file stream if the player seeks or closes.
    await pipeline(file.createReadStream({ ...range, autoClose: false }), res);
  } catch (error) {
    if (!res.headersSent) res.writeHead(error.code === 'ENOENT' ? 404 : 500).end();
    else res.destroy();
  } finally {
    await file?.close();
  }
}
