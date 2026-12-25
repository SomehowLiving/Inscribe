// Cloudflare Worker for the studio. The page is static; this runs the same
// api/ handlers that ran as Vercel functions, through a small req/res adapter.
//
// Keys are optional, set with `wrangler secret put GROQ_API_KEY` and so on.
// Without them the scripted demo works and the model list is empty.

import agent from './api/agent.mjs';
import image from './api/image.mjs';

const MAX_BODY_BYTES = 2 * 1024 * 1024;

const json = (status, body) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store' } });

// Both used Vercel-only services. deploy's 501 makes the studio export the
// files instead; exec's message is printed in its terminal.
const off = {
  '/api/deploy': 'Deploying from the studio is off on this copy.',
  '/api/exec': 'Shell commands are off on this copy of the studio.',
};

async function run(handler, request) {
  let body;
  if (request.method === 'POST') {
    const text = await request.text();
    if (text.length > MAX_BODY_BYTES) {
      return json(413, { error: 'too_large', message: 'Request is too large.' });
    }
    try {
      body = JSON.parse(text);
    } catch {
      return json(400, { error: 'bad_request', message: 'Body must be JSON.' });
    }
  }
  let response = json(500, { error: 'no_response', message: 'No response.' });
  const res = {
    code: 200,
    status(code) {
      this.code = code;
      return this;
    },
    json(data) {
      response = json(this.code, data);
    },
  };
  await handler({ method: request.method, body }, res);
  return response;
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url);
    if (off[pathname]) return json(501, { error: 'not_configured', message: off[pathname] });

    const handler = { '/api/agent': agent, '/api/image': image }[pathname];
    if (!handler) return env.ASSETS.fetch(request);

    if (request.method === 'POST') {
      const key = request.headers.get('cf-connecting-ip') ?? 'unknown';
      const { success } = await env.API_LIMIT.limit({ key });
      if (!success) {
        return json(429, { error: 'rate_limited', message: 'Too many requests, try again in a minute.' });
      }
    }
    return run(handler, request);
  },
};
