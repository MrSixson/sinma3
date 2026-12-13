export async function onRequest({ request }: { request: Request }): Promise<Response> {
  const upstream = new URL(request.url);
  upstream.hostname = "sinma3-school-cinema.aminjodaie314.workers.dev";
  upstream.protocol = "https:";
  return fetch(new Request(upstream, request));
}
