// Isolated SEO preview: only public plan data is stubbed; all other backend reads fail closed.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const plans = readFileSync(new URL('../../../docs/seo/evidence/public-plans.fixture.json', import.meta.url));
const port = Number(process.env.SEO_PREVIEW_PORT || 3170);
const backendPort = port + 1;
const fixture = http.createServer((request, response) => {
  const allowed = request.method === 'GET' && request.url === '/api/v1/commercial-plans/';
  response.writeHead(allowed ? 200 : 401, { 'content-type': 'application/json', 'cache-control': 'no-store' });
  response.end(allowed ? plans : '{"detail":"SEO preview has no private backend access."}');
});
fixture.listen(backendPort, '127.0.0.1', () => {
  const child = spawn(process.execPath, [require.resolve('next/dist/bin/next'), 'start', '-H', '127.0.0.1', '-p', String(port)], {
    stdio: 'inherit', env: { ...process.env, NEXT_PRIVATE_API_URL: `http://127.0.0.1:${backendPort}`, API_URL: `http://127.0.0.1:${backendPort}`, AUTH0_BASE_URL: `http://127.0.0.1:${port}`, APP_BASE_URL: `http://127.0.0.1:${port}`, NEXT_TELEMETRY_DISABLED: '1' },
  });
  const stop = () => { child.kill('SIGTERM'); fixture.close(); };
  process.on('SIGTERM', stop); process.on('SIGINT', stop);
  child.on('exit', code => { fixture.close(); process.exitCode = code || 0; });
});
