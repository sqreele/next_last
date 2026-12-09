import type { DemoMachine, DemoSnapshot } from "./types";

export function mergeDemoMachine(snapshot: DemoSnapshot, machine?: DemoMachine | null): DemoSnapshot;
