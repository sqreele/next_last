import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as capabilities from '../app/lib/plan-capabilities.mjs';
import { filterBillingNavigationItems } from '../app/lib/billing-access.mjs';

async function load(path, dependencies, globals = {}) {
  const exports = {};
  const source = await readFile(new URL(`../${path}`, import.meta.url), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true,
    },
  }).outputText, {
    exports, ...globals,
    require(name) {
      if (name in dependencies) return dependencies[name];
      throw new Error(`Unexpected import: ${name}`);
    },
  });
  return exports;
}

async function loadHook({ propertyId = 'P123', result = {}, fetch = () => assert.fail('Unexpected fetch') } = {}) {
  let request;
  const hook = await load('app/lib/hooks/usePlanCapabilities.ts', {
    swr: (key, fetcher, options) => { request = { key, fetcher, options }; return result; },
    '@/app/lib/stores/mainStore': { useMainStore: selector => selector({ selectedPropertyId: propertyId }) },
    '@/app/lib/plan-capabilities.mjs': capabilities,
  }, { fetch });
  const value = hook.usePlanCapabilities();
  return { value, request };
}

test('menu feature access uses the property-scoped endpoint available without billing permission', async () => {
  const { request } = await loadHook({
    propertyId: 'P 123',
    fetch: async (url, options) => {
      assert.equal(url, '/api/v1/tenant-subscriptions/capabilities/?property_id=P%20123');
      assert.equal(options.credentials, 'include');
      assert.equal(options.cache, 'no-store');
      return Response.json({ features: { advanced_reports: true } });
    },
  });
  assert.equal((await request.fetcher(request.key)).features.advanced_reports, true);
  assert.equal(request.options.revalidateOnFocus, true);
});

test('authorized feature flags restore Reports, PM and Schedule while Billing remains restricted', async () => {
  const navigation = await load('app/design-system/navigation-config.ts', { 'lucide-react': {} });
  const { value } = await loadHook({ result: {
    data: { features: { advanced_reports: true, preventive_maintenance: true, pm_schedules: true } },
    isLoading: false,
  } });
  const items = capabilities.filterPlanNavigationItems(
    filterBillingNavigationItems(navigation.navigationItems, false), value.features,
  );
  for (const name of ['Reports', 'Preventive Maintenance', 'PM Schedule', 'Maintenance Jobs', 'Inventory']) {
    assert.ok(items.some(item => item.name === name), name);
  }
  assert.equal(items.some(item => item.name === 'Billing'), false);
  assert.equal(value.canUseFeature('advanced_reports'), true);
});

test('failed feature access stays distinguishable from denied features and supports retry', async () => {
  const error = new Error('Unable to load plan capabilities');
  let retried = false;
  const { value } = await loadHook({ result: {
    error, isLoading: false, mutate: async () => { retried = true; },
  } });
  assert.equal(value.error, error);
  assert.equal(value.canUseFeature('advanced_reports'), false);
  await value.retry();
  assert.equal(retried, true);
});

test('no selected property makes no capability request', async () => {
  const { request } = await loadHook({ propertyId: null });
  assert.equal(request.key, null);
});

test('failed capability API requests reject instead of masquerading as an empty plan', async () => {
  const { request } = await loadHook({ fetch: async () => new Response(null, { status: 503 }) });
  await assert.rejects(request.fetcher(request.key), /Unable to load plan capabilities/);
});

test('report route shows a retry action for failed feature requests instead of pricing denial', async () => {
  let retried = false;
  const element = (type, props) => ({ type, props });
  const { PlanFeatureGate } = await load('app/components/subscription/PlanFeatureGate.tsx', {
    'next/link': {},
    'next/navigation': { usePathname: () => '/dashboard/jobs-report' },
    'react/jsx-runtime': { jsx: element, jsxs: element },
    '@/app/lib/hooks/usePlanCapabilities': { usePlanCapabilities: () => ({
      canUseFeature: () => false, isLoading: false, error: new Error('Unavailable'),
      retry: () => { retried = true; },
    }) },
  });
  const tree = PlanFeatureGate({ children: null });
  assert.equal(tree.props.role, 'alert');
  assert.match(JSON.stringify(tree), /Unable to load feature access/);
  assert.doesNotMatch(JSON.stringify(tree), /View pricing/);
  tree.props.children.find(child => child.type === 'button').props.onClick();
  assert.equal(retried, true);
});
