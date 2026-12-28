import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const MiB = 1024 * 1024;
export const imageLimit = 16 * MiB;
export const tmdbImage = /^https:\/\/image\.tmdb\.org\/t\/p\/(w185|w500|w1280|original)\/[\w-]{1,255}\.(?:jpe?g|webp|png)$/i;
const lifetime = 30 * 86400000, maxFiles = 4096;
const filename = /^([a-f0-9]{64})\.([a-f0-9]{64})\.img$/;
const temporary = /^tmdb-[a-f0-9-]{36}\.tmp$/;
const digest = value => createHash('sha256').update(value).digest('hex');

// Check the bytes on both paths. A proxy can label a JPEG as PNG, and an
// interrupted CDN response can contain the magic bytes but no end marker.
export function imageType(data) {
  if (data.length > 32 && data[0] === 255 && data[1] === 216 && data[2] === 255 &&
      data.includes(Buffer.from([255, 217]), -256)) return 'image/jpeg';
  if (data.length > 32 && data.toString('hex', 0, 8) === '89504e470d0a1a0a' &&
      data.toString('ascii', 12, 16) === 'IHDR' && data.includes('IEND', -32)) return 'image/png';
  if (data.length > 24 && data.toString('ascii', 0, 4) === 'RIFF' && data.readUInt32LE(4) + 8 === data.length &&
      /^WEBPVP8[ LX]$/.test(data.toString('ascii', 8, 16)) && data.readUInt32LE(16) <= data.length - 20)
    return 'image/webp';
  return null;
}

// One process owns the data volume. Keep only a small index in memory.
// One digest identifies the exact public CDN URL (including its size),
// the second detects damaged bytes without storing a manifest or secrets.
function diskStore(directory, budget) {
  const root = join(directory, 'tmdb-artwork-v1');
  const files = new Map();
  let bytes = 0, nextSweep = 0;
  const expired = entry => entry.time + lifetime <= Date.now();

  async function remove(key) {
    const entry = files.get(key);
    if (!entry) return;
    await rm(entry.path, {force:true});
    files.delete(key);
    bytes -= entry.size;
  }

  async function reserve(size) {
    if (Date.now() >= nextSweep) {
      nextSweep = Date.now() + 3600000;
      for (const [key, entry] of files) if (expired(entry)) await remove(key);
    }
    while (bytes + size > budget || files.size + (size ? 1 : 0) > maxFiles)
      await remove(files.keys().next().value);
  }

  // Recover once, on first use. Never scan or clean the rest of the volume.
  async function start() {
    await mkdir(root, {recursive:true, mode:0o700});
    if (!(await lstat(root)).isDirectory()) throw new Error('Invalid artwork cache directory');
    const entries = [];
    const names = await readdir(root, {withFileTypes:true});
    async function inspect(file) {
      if (!file.isFile()) return;
      const path = join(root, file.name);
      if (temporary.test(file.name)) return rm(path, {force:true});
      const match = filename.exec(file.name);
      if (!match) return;
      const {size, mtimeMs:time} = await lstat(path);
      if (!size || size > Math.min(imageLimit, budget) || expired({time}))
        return rm(path, {force:true});
      entries.push({key:match[1], checksum:match[2], path, size, time});
    }
    for (let i = 0; i < names.length; i += 32)
      await Promise.all(names.slice(i, i + 32).map(inspect));
    for (const entry of entries.sort((a,b) => a.time - b.time)) {
      if (files.has(entry.key)) await remove(entry.key);
      files.set(entry.key, entry);
      bytes += entry.size;
    }
    await reserve(0);
  }

  async function read(key, entry) {
    if (expired(entry)) return null;
    // Open before checking the size, so replacement cannot redirect a read.
    const handle = await open(entry.path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.nlink !== 1 || stat.size !== entry.size) return null;
      const data = await handle.readFile({signal:AbortSignal.timeout(1000)});
      const type = imageType(data);
      if (!type || digest(data) !== entry.checksum) return null;
      if (files.get(key) === entry) {
        files.delete(key);
        files.set(key, entry); // Prefer recently used files for this process.
      }
      return {data, type};
    } finally { await handle.close(); }
  }

  async function write(key, data) {
    await remove(key);
    await reserve(data.length);
    const checksum = digest(data);
    const path = join(root, key + '.' + checksum + '.img');
    const tmp = join(root, 'tmdb-' + randomUUID() + '.tmp');
    try {
      await writeFile(tmp, data, {flag:'wx', mode:0o600, signal:AbortSignal.timeout(1500)});
      await rename(tmp, path);
    } catch (error) {
      await rm(tmp, {force:true});
      throw error;
    }
    files.set(key, {path, checksum, time:Date.now(), size:data.length});
    bytes += data.length;
  }

  // Reads and network fetches run in parallel. Serialize reservations and
  // atomic writes so simultaneous misses cannot overbook the volume.
  let ready, writing = Promise.resolve(), queued = 0;
  function change(operation) {
    const job = writing.then(operation);
    writing = job.catch(() => {});
    return job;
  }
  return {
    async get(key) {
      await (ready ??= start());
      const entry = files.get(key);
      if (!entry) return null;
      try {
        const hit = await read(key, entry);
        if (hit) return hit;
      }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      // Discard damaged files even when a replacement is unavailable.
      await change(() => files.get(key) === entry && remove(key));
      return null;
    },
    async put(key, data) {
      if (data.length > budget || queued + data.length > 32 * MiB) return;
      queued += data.length;
      try { await change(() => write(key, data)); }
      finally { queued -= data.length; }
    },
  };
}

// This sits after viewer authorization and TMDB matching. No private Plex
// image, profile identifier, token or title lookup enters the disk cache.
export function createArtworkCache({directory, cacheMB, download}) {
  const value = String(cacheMB ?? '').trim();
  const budget = (/^\d+$/.test(value) && Number(value) <= 16384 ? Number(value) : 512) * MiB;
  let store = directory && budget && diskStore(directory, budget);
  const pending = new Map();

  async function cached(operation) {
    let timer;
    try {
      return await Promise.race([operation(), new Promise((_, reject) => {
        timer = setTimeout(reject, 2000);
      })]);
    } catch {
      if (store) console.warn('TMDB artwork cache unavailable. Check the Re-View data volume.');
      store = null; // Skip a failed or stalled volume for the rest of this run.
    } finally { clearTimeout(timer); }
  }

  async function load(url, size) {
    const key = store && digest(url);
    const hit = store && await cached(() => store.get(key));
    if (hit) return hit;
    const result = await download(url, {timeout:size === 'original' ? 10000 : 4500});
    if (!result?.type || !Buffer.isBuffer(result.data) || result.data.length > imageLimit ||
        imageType(result.data) !== result.type) return null;
    if (store) await cached(() => store.put(key, result.data));
    return result;
  }

  return url => {
    const size = tmdbImage.exec(url)?.[1];
    if (!size) return null;
    if (!pending.has(url)) pending.set(url, load(url, size).finally(() => pending.delete(url)));
    return pending.get(url);
  };
}
