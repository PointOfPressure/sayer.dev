// sayer.dev opens the 3D landing page (src/standalone/home); sayer.pages.dev keeps the plain page it has always had.
export async function onRequest({ request, env, next }) {
  const u = new URL(request.url);
  if (u.hostname === "www.sayer.dev") return Response.redirect("https://sayer.dev" + u.pathname + u.search, 301);
  if (u.hostname !== "sayer.dev") return next();
  const page = await env.ASSETS.fetch(new Request(new URL("/home/", u), request));
  return new Response(page.body, page);
}
