"use client";

import { Calendar } from "lucide-react";
import { Bar, BarChart, CartesianGrid, LabelList, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/app/components/ui/card";
import type { JobsByYearAndMonth } from "@/app/lib/jobs-report-data";
import { formatChartCount, LABEL_TEXT_STYLE } from "./jobs-report-config";

const YEAR_COLORS = ["#2563eb", "#d97706", "#16a34a", "#9333ea", "#dc2626", "#0891b2", "#db2777", "#475569"];
const yearColor = (year: number) => YEAR_COLORS[year % YEAR_COLORS.length];

export function JobsReportMonthlyChart({ comparison }: { comparison: JobsByYearAndMonth }) {
  const { years, rows, totals } = comparison;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Calendar className="h-5 w-5" />
          Jobs per month — year comparison
        </CardTitle>
        <p className="text-sm font-normal text-muted-foreground">
          Compare jobs created in the same month across years. Each color represents one year.
          Counts follow the current filters and Property timezone.
        </p>
        {years.length === 1 && (
          <p className="text-sm text-muted-foreground">
            Only {years[0]} matches the filters. Choose All years and a date range covering multiple years to compare them.
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-4 pt-0">
        {years.length === 0 ? (
          <div className="flex h-72 items-center justify-center text-sm text-muted-foreground">
            No jobs match the filters.
          </div>
        ) : (
          <>
            <div className="w-full overflow-x-auto">
              <div className="h-80" style={{ minWidth: 12 * Math.max(72, years.length * 28) }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={rows} accessibilityLayer margin={{ top: 28, right: 16, left: 8, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                    <XAxis dataKey="label" interval={0} tick={{ fontSize: 11 }} stroke="#6b7280" />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} stroke="#6b7280" />
                    <Tooltip cursor={{ fill: "#eff6ff" }} />
                    <Legend />
                    {years.map(year => (
                      <Bar key={year} dataKey={`counts.${year}`} name={String(year)} fill={yearColor(year)} radius={[4, 4, 0, 0]} maxBarSize={32}>
                        <LabelList dataKey={`counts.${year}`} position="top" formatter={formatChartCount} fill="#374151" style={LABEL_TEXT_STYLE} />
                      </Bar>
                    ))}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-sm tabular-nums">
                <caption className="sr-only">Monthly job counts by year for the current filters</caption>
                <thead className="bg-muted/50">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-left font-semibold">Month</th>
                    {years.map(year => (
                      <th key={year} scope="col" className="px-3 py-2 text-right font-semibold">
                        <span aria-hidden="true" className="mr-1.5 inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: yearColor(year) }} />
                        {year}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(row => (
                    <tr key={row.month} className="border-t border-border">
                      <th scope="row" className="px-3 py-1.5 text-left font-medium">{row.label}</th>
                      {years.map(year => <td key={year} className="px-3 py-1.5 text-right">{row.counts[year].toLocaleString()}</td>)}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="border-t border-border bg-muted/50 font-semibold">
                  <tr>
                    <th scope="row" className="whitespace-nowrap px-3 py-2 text-left">Total (filtered)</th>
                    {years.map(year => <td key={year} className="px-3 py-2 text-right">{totals[year].toLocaleString()}</td>)}
                  </tr>
                </tfoot>
              </table>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
