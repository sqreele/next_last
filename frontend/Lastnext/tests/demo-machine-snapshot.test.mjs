import assert from "node:assert/strict";
import test from "node:test";
import { mergeDemoMachine } from "../app/demo/machine-snapshot.mjs";

test("completion updates the machine list and every related job without changing other machines", () => {
  const previous = { machine_id: "HVAC", last_maintenance_date: "2026-10-27T06:30:00Z" };
  const updated = { ...previous, last_maintenance_date: "2026-11-06T06:30:00Z" };
  const other = { machine_id: "PUMP" };
  const snapshot = { machines: [previous, other], jobs: [
    { id: "1", machine: previous }, { id: "2", machine: previous },
    { id: "3", machine: other }, { id: "4", machine: null },
  ] };
  const result = mergeDemoMachine(snapshot, updated);
  assert.equal(result.machines[0], updated);
  assert.equal(result.jobs[0].machine, updated);
  assert.equal(result.jobs[1].machine, updated);
  assert.equal(result.machines[1], other);
  assert.equal(result.jobs[2], snapshot.jobs[2]);
  assert.equal(result.jobs[3], snapshot.jobs[3]);
  assert.equal(snapshot.machines[0], previous);
  assert.equal(snapshot.jobs[0].machine, previous);
});

test("room jobs do not change machine data", () => {
  const snapshot = { machines: [], jobs: [] };
  assert.equal(mergeDemoMachine(snapshot, null), snapshot);
  assert.equal(mergeDemoMachine(snapshot, undefined), snapshot);
});
