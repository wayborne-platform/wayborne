// Q9. The route as an HTTP action: GET /route?tripId=... with an `x-user` header standing in for
// the session (auth is out of scope). Answers the file's bytes with `Cache-Control: no-store`.
import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";

const http = httpRouter();

http.route({
  path: "/route",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const userId = request.headers.get("x-user");
    const tripId = new URL(request.url).searchParams.get("tripId");
    if (!userId || !tripId) return new Response("Missing caller or trip.", { status: 400 });
    const file = await ctx.runQuery(internal.routes.routeFileOf, { userId, tripId, now: Date.now() });
    if (file === null) return new Response("No route.", { status: 404 });
    const blob = await ctx.storage.get(file);
    if (!blob) return new Response("No route.", { status: 404 });
    return new Response(blob, {
      headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" },
    });
  }),
});

export default http;
