// A machine update must reach both the dashboard list and all linked job details.
export function mergeDemoMachine(snapshot, machine) {
  if (!machine) return snapshot;
  return {
    ...snapshot,
    machines: snapshot.machines?.map((item) => item.machine_id === machine.machine_id ? machine : item),
    jobs: snapshot.jobs.map((job) => job.machine?.machine_id === machine.machine_id ? { ...job, machine } : job),
  };
}
