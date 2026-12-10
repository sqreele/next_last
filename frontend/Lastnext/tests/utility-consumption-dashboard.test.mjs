import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8");
const view = source("../app/dashboard/utility-consumption/UtilityConsumptionView.tsx");
const filters = source("../app/dashboard/utility-consumption/components/FiltersBar.tsx");
const summary = source("../app/dashboard/utility-consumption/components/SummaryCards.tsx");
const trend = source("../app/dashboard/utility-consumption/components/YoYLineChart.tsx");
const table = source("../app/dashboard/utility-consumption/components/UtilityRecordsTable.tsx");
const breakdown = source("../app/dashboard/utility-consumption/components/UtilityBreakdown.tsx");
const metricChart = source("../app/dashboard/utility-consumption/components/MetricLineChart.tsx");
const costChart = source("../app/dashboard/utility-consumption/components/ActualVsBudgetChart.tsx");
const utilityData = source("../app/dashboard/utility-consumption/utils/data.ts");
const dictionary = source("../app/lib/i18n/dictionary.ts");

test("page renders the professional header and KPI summary", () => {
  assert.match(view, /t\("utility\.title"\)/);
  assert.match(view, /<SummaryCards/);
  assert.match(summary, /utility\.electricityCost/);
  assert.match(summary, /utility\.electricityConsumption/);
  assert.match(summary, /utility\.waterUnit/);
  assert.match(summary, /utility\.budgetVariance/);
});

test("electricity, water, and actual comparison data remain visible", () => {
  assert.match(breakdown, /utility\.electricity/);
  assert.match(breakdown, /utility\.water/);
  assert.match(summary, /CardComparisonLine/);
  assert.match(summary, /insight\.headline/);
  assert.match(table, /change\(row\.totalelectricity, previousCost\(row\)\)/);
});

test("existing year, month, and metric filters remain usable", () => {
  assert.match(filters, /onYearsChange/);
  assert.match(filters, /onPrimaryYearChange/);
  assert.match(filters, /onMonthChange/);
  assert.match(filters, /onMetricChange/);
  assert.match(filters, /aria-pressed/);
});

test("single-year charts follow the selected comparison years", () => {
  assert.match(filters, /onPrimaryYearChange\(year\)/);
  assert.match(filters, /primaryYear === year/);
  assert.match(filters, /selectedYears\.map\(\(year\) =>/);
});

test("monthly trend and engineering records table render", () => {
  assert.match(view, /<YoYLineChart/);
  assert.match(trend, /utility\.monthlyTrend/);
  assert.match(view, /<UtilityRecordsTable/);
  assert.match(table, /utility\.monthlyRecords/);
  assert.match(table, /sticky top-0/);
});

test("electricity and water consumption use separate unit-specific charts", () => {
  assert.match(view, /data=\{electricitySeries\}[\s\S]*?unit="kWh"/);
  assert.match(view, /data=\{waterSeries\}[\s\S]*?unit="m³"/);
  assert.doesNotMatch(metricChart, /electricitySeries[\s\S]*waterSeries|kWh[\s\S]*m³/);
  assert.match(metricChart, /unit=\{` \$\{unit\}`\}/);
});

test("cost comparison uses only the common THB currency", () => {
  assert.match(costChart, /<LineChart/);
  assert.doesNotMatch(costChart, /<BarChart/);
  assert.match(costChart, /dataKey="totalelectricity"/);
  assert.match(costChart, /dataKey="electricity_cost_budget"/);
  assert.match(costChart, /unit=" THB"/);
  assert.doesNotMatch(costChart, /kWh|m³/);
});

test("table headings carry engineering units while cells preserve raw values", () => {
  assert.match(table, /utility\.totalKwh[\s\S]*\(kWh\)/);
  assert.match(table, /utility\.water[\s\S]*\(THB\)/);
  assert.match(table, /utility\.waterUnit[\s\S]*\(m³\)/);
  assert.match(table, /utility\.electricityCost[\s\S]*\(THB\)/);
  assert.match(table, /number\.format\(row\.totalkwh\)/);
  assert.match(table, /number\.format\(row\.water\)/);
  assert.match(table, /number\.format\(row\.water_unit\)/);
});

test("unsupported utility types and fabricated occupancy KPIs are absent", () => {
  const active = `${view}\n${summary}\n${breakdown}\n${table}`;
  assert.doesNotMatch(active, /Gas|Diesel|LPG|efficiency score|performance rating/i);
  assert.doesNotMatch(view, /occupiedRoom|roomsSold|costPerRoom|kwhPerRoom/i);
  assert.match(view, /utility\.futureEnhancement/);
});

test("loading, empty, property-required, and safe error states render", () => {
  assert.match(view, /DashboardKpiSkeleton/);
  assert.match(view, /SkeletonTable/);
  assert.match(view, /utility\.noData/);
  assert.match(view, /utility\.selectPropertyHint/);
  assert.match(view, /utility\.loadError/);
  assert.doesNotMatch(view, /\{error\}/);
});

test("English and Thai utility labels are present", () => {
  assert.match(dictionary, /'utility\.title': 'Utility Consumption'/);
  assert.match(dictionary, /'utility\.title': 'การใช้สาธารณูปโภค'/);
  assert.match(dictionary, /'utility\.monthlyTrend': 'Monthly trend'/);
  assert.match(dictionary, /'utility\.monthlyTrend': 'แนวโน้มรายเดือน'/);
  assert.match(dictionary, /'utility\.noData': 'No utility data available'/);
  assert.match(dictionary, /'utility\.noData': 'ไม่มีข้อมูลสาธารณูปโภค'/);
  assert.match(dictionary, /'utility\.consumptionTrends': 'Consumption trends'/);
  assert.match(dictionary, /'utility\.consumptionTrends': 'แนวโน้มการใช้งาน'/);
});

test("filters and records localize metric and month labels", () => {
  assert.match(utilityData, /utility\.metricTotalKwh/);
  assert.match(filters, /utility\.monthJanuary/);
  assert.match(table, /monthLabelKeys/);
  assert.match(table, /t\(monthLabelKeys\[row\.month\]\)/);
});

test("mobile layout keeps filters and records available without accidental overflow", () => {
  assert.match(filters, /grid-cols-1/);
  assert.match(filters, /sm:grid-cols-2/);
  assert.match(table, /md:hidden/);
  assert.match(table, /hidden max-h-\[32rem\] overflow-auto md:block/);
  assert.doesNotMatch(view, /overflow-x-auto/);
});

const ts = (await import("typescript")).default;
const { outputText } = ts.transpileModule(utilityData, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
});
const helpers = await import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);

test("water amount and unit are normalized, summed, and charted independently", () => {
  const rows = [
    helpers.coerceUtilityConsumptionRow({ month: "January", year: 2026, water: "1500.50", water_unit: "30.25" }),
    helpers.coerceUtilityConsumptionRow({ month: "February", year: 2026, water: "2000", water_unit: "40" }),
  ];
  const totals = helpers.calculateSummary(rows);
  assert.equal(totals.water, 3500.5);
  assert.equal(totals.water_unit, 70.25);
  const [january] = helpers.buildPrimaryYearSeries(rows, 2026);
  assert.equal(january.water, 1500.5);
  assert.equal(january.water_unit, 30.25);
  assert.equal(helpers.buildYoYSeries(rows, [2026], "water_unit")[0]["2026"], 30.25);
  assert.match(view, /value: point\.water_unit/);
});

test("legacy records without water units do not treat the water amount as volume", () => {
  const row = helpers.coerceUtilityConsumptionRow({ month: "January", year: 2026, water: "1500" });
  assert.equal(row.water, 1500);
  assert.equal(row.water_unit, 0);
  assert.equal(helpers.calculateSummary([row]).water_unit, 0);
});
