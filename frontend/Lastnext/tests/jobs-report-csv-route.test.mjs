import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

async function loadRoute(backendFetch) {
  const exports = {};
  const source = await readFile(new URL('../app/api/jobs/report-csv/route.ts', import.meta.url), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports, URLSearchParams,
    require(name) {
      if (name === 'next/server') return { NextResponse: Response };
      if (name === '@/app/lib/backend-fetch') return { backendFetch };
      if (name === '@/app/lib/config') return { API_CONFIG: { baseUrl: 'http://backend:8000' } };
      if (name === '@/app/lib/session.server') {
        return { getServerSession: async () => ({ user: { accessToken: 'server-token' } }) };
      }
      throw new Error(name);
    },
  });
  return exports;
}

test('CSV export permits DRF JSON negotiation and forwards the CSV download unchanged', async () => {
  const csv = '\ufeffJob ID,Description\r\nJOB-1,ซ่อมแอร์\r\n';
  const route = await loadRoute(async (url, init) => {
    assert.equal(new URL(url).searchParams.get('property_id'), 'P123');
    assert.equal(new URL(url).searchParams.get('status'), 'completed');
    assert.equal(init.headers.Authorization, 'Bearer server-token');
    assert.equal(init.cache, 'no-store');
    // DRF rejects requests before the streaming action if JSON is unacceptable.
    if (!init.headers.Accept.split(',').map(value => value.trim()).includes('application/json')) {
      return Response.json({ detail: 'Could not satisfy the request Accept header.' }, { status: 406 });
    }
    return new Response(csv, { headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': 'attachment; filename="jobs-report-P123.csv"',
    } });
  });
  const response = await route.GET({ nextUrl: new URL('https://example.test/api/jobs/report-csv?property_id=P123&status=completed') });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'text/csv; charset=utf-8');
  assert.equal(response.headers.get('Content-Disposition'), 'attachment; filename="jobs-report-P123.csv"');
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), new TextEncoder().encode(csv));
});
