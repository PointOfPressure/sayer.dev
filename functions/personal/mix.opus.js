// Serves the house mix as one seekable file, the same way functions/breakcore/
// mix.opus.js serves the other one. Pages caps assets at 25 MiB and will not
// answer a Range request on one, so the opus is stored as byte identical parts
// under /personal/audio/ and stitched back together here.
//
// Every ranged response is capped at MAX_SLICE. Handing back the whole
// remainder of the file in one open ended response makes Brave abort and retry
// in a loop, which stalls playback within a few seconds; short bounded
// responses let the player buffer normally and come back for the next piece.
//
// COUNT and TOTAL are rewritten by ~/Music/personal-mix/publish.py on every
// render. They are not to be edited here.
const PART_SIZE = 8 * 1048576;
const COUNT = 13;
const TOTAL = 101316398;
const MAX_SLICE = 2 * 1048576;
const TYPE = 'audio/ogg';

// The byte count is the version: a recut is a different length and nothing
// else about this address changes, so it is both the validator and what the
// page hangs its ?v= on.
const ETAG = `"mix-${TOTAL}"`;

const name = (i) => 'a' + String(i).padStart(3, '0');

function headers() {
  return {
    'Content-Type': TYPE,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=86400',
    'ETag': ETAG,
    'Access-Control-Allow-Origin': '*',
  };
}

const matches = (h) => !!h && h.split(',').some(t => t.trim().replace(/^W\//, '') === ETAG);

export async function onRequest(context) {
  const { request, env } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: {
      ...headers(), 'Access-Control-Allow-Headers': 'Range,If-None-Match,If-Range',
      'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS' } });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405 });
  }
  if (!TOTAL) {
    return new Response('The mix has not been published yet', { status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
  }

  // A revalidation after the day of cache runs out: the file is the same file
  // unless it has been recut, and this saves resending two and a half hours of
  // audio to say so.
  if (matches(request.headers.get('If-None-Match'))) {
    return new Response(null, { status: 304, headers: headers() });
  }

  const origin = new URL(request.url).origin;
  // If-Range is a player saying "only continue if it is still the same file".
  // A recut between two requests would otherwise splice two different mixes
  // together in the buffer, so a stale one loses its range and gets the file.
  const ifRange = request.headers.get('If-Range');
  const range = (ifRange && !matches(ifRange)) ? null : request.headers.get('Range');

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
    end = Math.min(end, start + MAX_SLICE - 1);   // keep each response short
    status = 206;
  }

  const length = end - start + 1;
  const h = new Headers(headers());
  h.set('Content-Length', String(length));
  if (status === 206) h.set('Content-Range', `bytes ${start}-${end}/${TOTAL}`);

  if (request.method === 'HEAD') return new Response(null, { status, headers: h });

  const first = Math.floor(start / PART_SIZE);
  const last = Math.min(COUNT - 1, Math.floor(end / PART_SIZE));

  // FixedLengthStream rather than a plain ReadableStream, as in
  // functions/dl/[name].js: the runtime drops Content-Length from a streamed
  // response and falls back to chunked encoding, and it also refuses to close
  // on the wrong number of bytes, which makes the arithmetic above self
  // checking. A runtime without one gets the plain stream.
  const pipe = typeof FixedLengthStream === 'function' ? new FixedLengthStream(length) : null;
  if (!pipe) {
    return new Response(body(env, origin, first, last, start, end), { status, headers: h });
  }
  const writer = pipe.writable.getWriter();
  const pump = (async () => {
    try {
      for await (const chunk of parts(env, origin, first, last, start, end)) {
        await writer.write(chunk);
      }
      await writer.close();
    } catch (err) {
      await writer.abort(err);
    }
  })();
  if (context.waitUntil) context.waitUntil(pump);
  return new Response(pipe.readable, { status, headers: h });
}

/* The parts that cover [start, end], each trimmed to the bit of it inside the
   range, so a seek three quarters of the way in reads the parts it needs and
   not one more. */
async function* parts(env, origin, first, last, start, end) {
  for (let i = first; i <= last; i++) {
    const res = await env.ASSETS.fetch(new Request(`${origin}/personal/audio/${name(i)}`));
    if (!res.ok) throw new Error(`${name(i)}: ${res.status}`);
    const buf = new Uint8Array(await res.arrayBuffer());
    const base = i * PART_SIZE;
    const from = Math.max(0, start - base);
    const to = Math.min(buf.length, end - base + 1);
    if (to > from) yield buf.subarray(from, to);
  }
}

/* the same bytes without the fixed length, for a runtime that has none */
function body(env, origin, first, last, start, end) {
  return new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of parts(env, origin, first, last, start, end)) {
          controller.enqueue(chunk);
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });
}
