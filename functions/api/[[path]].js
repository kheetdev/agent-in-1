const UPSTREAM = 'https://8111-agriccvo2esbaz2qlzhdjw3pxy.instabox.tech';

function rewriteCookie(c) {
  return c
    .replace(/;\s*Domain=[^;]*/gi, '')
    .replace(/;\s*Path=[^;]*/gi, '')
    .replace(/;\s*SameSite=[^;]*/gi, '')
    .concat('; Path=/; SameSite=Lax; Secure');
}

export async function onRequest(context) {
  const { request, params } = context;
  const url = new URL(request.url);
  const seg = params && params.path;
  const path = '/' + (Array.isArray(seg) ? seg.join('/') : (seg || ''));
  const target = UPSTREAM + '/api' + path + url.search;

  const headers = new Headers(request.headers);
  headers.delete('host');
  headers.delete('cf-connecting-ip');
  headers.delete('cf-ray');

  const init = { method: request.method, headers, redirect: 'manual' };
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    init.body = await request.arrayBuffer();
  }

  let res;
  try {
    res = await fetch(target, init);
  } catch (e) {
    return new Response(JSON.stringify({ error: { code: 'upstream_unreachable', message: 'upstream_unreachable' } }), {
      status: 502,
      headers: { 'content-type': 'application/json', 'access-control-allow-origin': url.origin, 'access-control-allow-credentials': 'true' },
    });
  }

  const out = new Headers();
  for (const [k, v] of res.headers) {
    const lk = k.toLowerCase();
    if (lk === 'set-cookie' || lk === 'content-encoding' || lk === 'content-length') continue;
    out.set(k, v);
  }
  out.set('access-control-allow-origin', url.origin);
  out.set('access-control-allow-credentials', 'true');

  const cookies = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  for (const c of cookies) out.append('set-cookie', rewriteCookie(c));

  return new Response(res.body, { status: res.status, headers: out });
}
