// Entry point. Static files in /public are served by Cloudflare directly;
// only requests that match no file reach this code.
export { MatchRoom } from './match.js';
export { Directory } from './directory.js';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/api/leaderboard') {
      const top = await env.DIRECTORY.getByName('main').top();
      return Response.json(top, { headers: { 'cache-control': 'public, max-age=30' } });
    }

    if (url.pathname === '/api/ws') {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
      // Stop other websites from spending your free quota.
      const origin = request.headers.get('Origin');
      if (origin && new URL(origin).host !== url.host) return new Response('Forbidden', { status: 403 });

      const code = (url.searchParams.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
      const room = code ? `private-${code}` : await env.DIRECTORY.getByName('main').publicRoom();
      const target = new URL(url);
      target.searchParams.set('name_of_room', room);
      return env.MATCH.getByName(room).fetch(new Request(target, request));
    }

    return new Response('Not found', { status: 404 });
  },
};
