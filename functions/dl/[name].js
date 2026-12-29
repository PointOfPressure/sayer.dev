/* Serves a download that is too big to be one file on Pages.

   Pages will not serve an asset over 25 MiB and will not answer a Range
   request on one. The Claude OS installer is 754 MiB and Feathercord's exe is
   63 MiB, so tools/fetch-downloads.mjs writes each of them as byte identical
   8 MiB parts under /downloads/parts/<file>/, with a sidecar beside them
   naming the whole file's length and sha256 and every part's. This stitches
   them back into one download.

   The site already does this: functions/asmr/stream/[slug].js has been
   serving a 660 MB recording out of 8 MiB parts for weeks. The difference is
   that a download is not a media player. There is no cap on the size of a
   response here, because a person clicking Download wants the whole file in
   one go and a browser has no trouble with that; the audio function caps its
   slices only because Chromium aborts and retries an open ended response
   during playback.

   Range matters more here than anywhere else on the site. 754 MB over a
   domestic line is minutes, and a resumed transfer or a download manager asks
   for a byte range: the offsets are arithmetic on the part size, so a resume
   from the middle reads the parts it needs and not one more.

   GET and HEAD only; nothing else is exported, so Pages answers the rest with
   a 405 of its own. */

/* The name in the path is the file name and nothing else: no directories, no
   traversal, and the same shape the fetcher writes. */
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;

const partName = i => "a" + String(i).padStart(4, "0");

function baseHeaders(side) {
  const h = new Headers();
  h.set("Content-Type", "application/octet-stream");
  h.set("Content-Disposition", `attachment; filename="${side.file}"`);
  h.set("Accept-Ranges", "bytes");
  /* the file name carries the version and the page carries the sha256, so an
     artefact never changes under its own name */
  h.set("Cache-Control", "public, max-age=31536000, immutable");
  /* the recorded whole-file sha256, which is a stronger etag than anything
     this could compute at request time, and the same string the page prints */
  h.set("ETag", `"${side.sha256}"`);
  h.set("X-Content-Type-Options", "nosniff");
  return h;
}

export async function onRequestGet(context) { return serve(context, true); }
export async function onRequestHead(context) { return serve(context, false); }

async function serve(ctx, withBody) {
  const { request, env, params } = ctx;
  const name = String(params.name || "");
  if (!NAME.test(name)) { return new Response("Not found\n", { status: 404 }); }

  const origin = new URL(request.url).origin;
  const res = await env.ASSETS.fetch(new Request(`${origin}/downloads/parts/${name}.json`));
  if (!res.ok) { return new Response("Not found\n", { status: 404 }); }
  const side = await res.json();
  const total = side.bytes;
  const size = side.part;

  let start = 0, end = total - 1, status = 200;
  const range = request.headers.get("Range");
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
    if (!m || (m[1] === "" && m[2] === "")) {
      return unsatisfiable(side, total);
    }
    if (m[1] === "") {
      start = Math.max(0, total - parseInt(m[2], 10));
    } else {
      start = parseInt(m[1], 10);
      if (m[2] !== "") { end = parseInt(m[2], 10); }
    }
    end = Math.min(end, total - 1);
    /* a range that starts past the end is unsatisfiable, and the answer is
       416 carrying the real length so a download manager resuming from a
       stale one corrects itself rather than being handed the file again */
    if (!(start >= 0) || start > end || start >= total) { return unsatisfiable(side, total); }
    status = 206;
  }

  /* a conditional request that already has this exact file */
  const inm = request.headers.get("If-None-Match");
  if (inm && inm.split(",").some(t => t.trim().replace(/^W\//, "") === `"${side.sha256}"`)) {
    return new Response(null, { status: 304, headers: baseHeaders(side) });
  }

  const length = end - start + 1;
  const h = baseHeaders(side);
  h.set("Content-Length", String(length));
  if (status === 206) { h.set("Content-Range", `bytes ${start}-${end}/${total}`); }
  if (!withBody) { return new Response(null, { status, headers: h }); }

  const first = Math.floor(start / size);
  const last = Math.min(side.parts - 1, Math.floor(end / size));

  /* FixedLengthStream rather than a plain ReadableStream. The runtime drops
     Content-Length from a streamed response and falls back to chunked
     encoding, and a browser downloading 754 MB with no length shows no
     progress and no estimate at all. A fixed length stream keeps the header,
     and it also refuses to close on the wrong number of bytes, which makes
     the arithmetic below self checking. */
  const pipe = typeof FixedLengthStream === "function" ? new FixedLengthStream(length) : null;
  if (!pipe) {
    return new Response(body(env, origin, name, side, first, last, start, end),
      { status, headers: h });
  }
  const writer = pipe.writable.getWriter();
  const pump = (async () => {
    try {
      for await (const chunk of parts(env, origin, name, side, first, last, start, end)) {
        await writer.write(chunk);
      }
      await writer.close();
    } catch (err) {
      await writer.abort(err);
    }
  })();
  if (ctx.waitUntil) { ctx.waitUntil(pump); }
  return new Response(pipe.readable, { status, headers: h });
}

/* The parts that cover [start, end], each trimmed to the bit of it that is
   inside the range. A resume from the middle therefore reads the parts it
   needs and not one more. */
async function* parts(env, origin, name, side, first, last, start, end) {
  for (let i = first; i <= last; i++) {
    const res = await env.ASSETS.fetch(
      new Request(`${origin}/downloads/parts/${name}/${partName(i)}`));
    if (!res.ok) { throw new Error(`${name}/${partName(i)}: ${res.status}`); }
    const buf = new Uint8Array(await res.arrayBuffer());
    const base = i * side.part;
    const from = Math.max(0, start - base);
    const to = Math.min(buf.length, end - base + 1);
    if (to > from) { yield buf.subarray(from, to); }
  }
}

/* the same bytes without the fixed length, for a runtime that has no
   FixedLengthStream */
function body(env, origin, name, side, first, last, start, end) {
  return new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of parts(env, origin, name, side, first, last, start, end)) {
          controller.enqueue(chunk);
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    }
  });
}

function unsatisfiable(side, total) {
  const h = baseHeaders(side);
  h.set("Content-Range", `bytes */${total}`);
  return new Response(null, { status: 416, headers: h });
}
