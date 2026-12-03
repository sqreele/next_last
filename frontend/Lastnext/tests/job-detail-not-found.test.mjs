import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

async function loadPage({ fetchJob, fetchProperties, notFound }) {
  const exports = {};
  const source = await readFile(new URL('../app/dashboard/jobs/[jobId]/page.tsx', import.meta.url), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText, {
    exports, console: { error() {} },
    require(name) {
      if (name === 'next/navigation') return { notFound };
      if (name === '@/app/lib/data.server') return { fetchJob, fetchProperties };
      if (name === 'react/jsx-runtime') {
        const element = (type, props) => ({ type, props });
        return { jsx: element, jsxs: element };
      }
      if (name === '@/app/lib/date-time.mjs') {
        return { resolveTimeZone: () => 'UTC', formatAppDateTime: value => value };
      }
      return {};
    },
  });
  return exports.default;
}

const props = {
  params: Promise.resolve({ jobId: 'EMAIL-JOB-123' }),
  searchParams: Promise.resolve({ property_id: 'P123' }),
};

test('missing email-linked job preserves Next.js notFound instead of becoming a render error', async () => {
  const notFoundSignal = new Error('NEXT_HTTP_ERROR_FALLBACK;404');
  const page = await loadPage({
    fetchJob: async (...args) => {
      assert.deepEqual(args, ['EMAIL-JOB-123', undefined, 'P123']);
      return null;
    },
    fetchProperties: async () => { assert.fail('Missing jobs should stop before fetching properties'); },
    notFound: () => { throw notFoundSignal; },
  });
  await assert.rejects(page(props), error => error === notFoundSignal);
});

test('authorized email-linked job still renders its details', async () => {
  const page = await loadPage({
    fetchJob: async () => ({
      job_id: 'EMAIL-JOB-123', property_id: 'P123', description: 'Repair lamp',
      status: 'pending', priority: 'medium', rooms: [], topics: [], images: [],
      image_urls: [], created_at: '2026-12-03T00:00:00Z',
    }),
    fetchProperties: async () => [{ property_id: 'P123', name: 'Hotel', timezone: 'UTC' }],
    notFound: () => { assert.fail('Existing job should render'); },
  });
  const tree = await page(props);
  assert.equal(tree.props.jobPropertyId, 'P123');
  assert.ok(tree.props.children);
});
