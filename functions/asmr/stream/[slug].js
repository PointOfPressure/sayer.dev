// Serves a recording as one seekable Ogg Opus file. Pages caps an asset at
// 25 MiB and will not answer a Range request on one, so each recording is
// stored as byte-identical parts and stitched back together here - nothing is
// re-encoded on the way through. The part size is the manifest's to state:
// they were 1 MiB, which made the audio 9,587 of the 20,000 files a Pages
// site may hold, and are 8 MiB now. A slice still costs one or two part reads.
//
// Every response is capped at MAX_SLICE. Handing back the whole remainder of a
// six-hour file in one open-ended response makes Chromium abort and retry in a
// loop, which stalls playback within seconds; short bounded responses let the
// player buffer normally and come back for the next piece.
const MAX_SLICE = 2 * 1048576;
const TYPE = 'audio/ogg';

const name = (i) => 'a' + String(i).padStart(4, '0');

function headers() {
  return {
    'Content-Type': TYPE,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=604800',
    'Access-Control-Allow-Origin': '*',
  };
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const origin = new URL(request.url).origin;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: {
      ...headers(), 'Access-Control-Allow-Headers': 'Range',
      'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS' } });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405 });
  }

  const slug = String(params.slug || '').replace(/\.opus$/, '');
  const man = await env.ASSETS.fetch(new Request(`${origin}/asmr/streams.json`));
  if (!man.ok) return new Response('No manifest', { status: 500 });
  const entry = (await man.json())[slug];
  if (!entry) return new Response('Unknown recording', { status: 404 });

  const TOTAL = entry.bytes;
  const PART_SIZE = entry.part || 1048576;
  const range = request.headers.get('Range');
  let start = 0;
  let end = TOTAL - 1;
  let status = 200;

  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m || (m[1] === '' && m[2] === '')) {
      return new Response('Bad range', { status: 416,
        headers: { ...headers(), 'Content-Range': `bytes */${TOTAL}` } });
    }
    if (m[1] === '') {
      start = Math.max(0, TOTAL - parseInt(m[2], 10));
    } else {
      start = parseInt(m[1], 10);
      if (m[2] !== '') end = parseInt(m[2], 10);
    }
    end = Math.min(end, TOTAL - 1);
    if (!(start >= 0) || start > end || start >= TOTAL) {
      return new Response('Range not satisfiable', { status: 416,
        headers: { ...headers(), 'Content-Range': `bytes */${TOTAL}` } });
    }
    end = Math.min(end, start + MAX_SLICE - 1);
    status = 206;
  }

  const length = end - start + 1;
  const h = new Headers(headers());
  h.set('Content-Length', String(length));
  if (status === 206) h.set('Content-Range', `bytes ${start}-${end}/${TOTAL}`);
  if (request.method === 'HEAD') return new Response(null, { status, headers: h });

  const first = Math.floor(start / PART_SIZE);
  const last = Math.min(entry.parts - 1, Math.floor(end / PART_SIZE));

  const stream = new ReadableStream({
    async start(controller) {
      try {
        for (let i = first; i <= last; i++) {
          const res = await env.ASSETS.fetch(
            new Request(`${origin}/asmr/parts/${slug}/${name(i)}`));
          if (!res.ok) throw new Error(`${slug}/${name(i)}: ${res.status}`);
          const buf = new Uint8Array(await res.arrayBuffer());
          const base = i * PART_SIZE;
          const from = Math.max(0, start - base);
          const to = Math.min(buf.length, end - base + 1);
          if (to > from) controller.enqueue(buf.subarray(from, to));
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });

  return new Response(stream, { status, headers: h });
}
