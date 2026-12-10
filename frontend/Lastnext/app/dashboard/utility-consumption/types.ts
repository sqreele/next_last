export type MonthName =
  | 'January'
  | 'February'
  | 'March'
  | 'April'
  | 'May'
  | 'June'
  | 'July'
  | 'August'
  | 'September'
  | 'October'
  | 'November'
  | 'December';

export type MetricKey =
  | 'totalkwh'
  | 'onpeakkwh'
  | 'offpeakkwh'
  | 'totalelectricity'
  | 'water'
  | 'water_unit'
  | 'nightsale';

export interface UtilityConsumptionRow {
  month: MonthName;
  year: number;
  totalkwh: number;
  onpeakkwh: number;
  offpeakkwh: number;
  totalelectricity: number;
  electricity_cost_budget: number;
  water: number;
  water_unit: number;
  nightsale: number;
}
