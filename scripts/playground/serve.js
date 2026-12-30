// A static server for the local preview. It answers this computer only.
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

export async function serve(root, port = 0) {
  const server = http.createServer(async (request, response) => {
    const answer = (status, body = '', headers = {}) => { response.writeHead(status, { 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'cache-control': 'no-store', ...headers }); response.end(request.method === 'HEAD' ? '' : body); };
    try {
      // Another website could point a name of its own at this address.
      if (!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(request.headers.host ?? '')) return answer(403);
      if (request.method !== 'GET' && request.method !== 'HEAD') return answer(405);
      const name = decodeURIComponent(new URL(request.url, 'http://x').pathname), file = path.join(root, name.endsWith('/') ? name + 'index.html' : name), type = TYPES[path.extname(file)];
      if (!type || !file.startsWith(root + path.sep) || name.includes('\0')) return answer(404, 'Not found');
      answer(200, await fs.readFile(file), { 'content-type': type, 'content-security-policy': "frame-ancestors 'none'" });
    } catch { answer(404, 'Not found'); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }) };
}
