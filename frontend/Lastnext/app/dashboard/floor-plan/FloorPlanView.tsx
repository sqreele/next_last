"use client";

import * as React from "react";
import { AlertTriangle, Map as MapIcon, RotateCcw } from "lucide-react";
import { Button } from "@/app/components/ui/button";
import { FeedbackState } from "@/app/components/feedback/FeedbackState";
import { Skeleton } from "@/app/components/ui/loading";
import { useProperties, useUser } from "@/app/lib/stores/mainStore";
import type {
  FloorPlanDefinition,
  FloorPlanMappedRoom,
  FloorPlanOperationalArea,
  FloorPlanPoint,
} from "@/app/lib/floorplans/runtime.mjs";
import { cn } from "@/app/lib/utils/cn";

type FloorPlanApiResponse = FloorPlanDefinition & {
  property: { property_id: string; name: string };
};

type SelectableMapping = FloorPlanMappedRoom | FloorPlanOperationalArea;
type Floor = FloorPlanDefinition["floors"][number];
type Activity = "" | "jobs" | "pm";

type RoomActivity = {
  room_id: number;
  year: number;
  category_id: number | null;
  category_title: string | null;
};

const filterClassName = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-50";

const polygonPoints = (points: FloorPlanPoint[]) =>
  points.map(([x, y]) => `${x},${y}`).join(" ");

const mappingLabel = (mapping: SelectableMapping) =>
  "zone_id" in mapping
    ? mapping.plan_label
    : `${mapping.plan_label} · ${mapping.name}`;

function FloorPlanCanvas({
  floor,
  matchingRooms,
}: {
  floor: Floor;
  matchingRooms: Set<number> | null;
}) {
  const [minX, minY, width, height] = floor.view_box;

  const renderMapping = (
    mapping: SelectableMapping,
    kind: "guest" | "operational",
  ) => (
    <a
      key={"zone_id" in mapping ? mapping.zone_id : `room-${mapping.room_id}`}
      href={`/dashboard/rooms/${mapping.room_id}`}
      aria-label={`Open ${mappingLabel(mapping)}`}
      className="group outline-hidden"
    >
      <title>{`${mappingLabel(mapping)} · Room ID ${mapping.room_id}`}</title>
      <polygon
        points={polygonPoints(mapping.polygon)}
        className={cn(
          "cursor-pointer stroke-[3] transition-[fill-opacity,stroke-width] focus-visible:stroke-[6] group-hover:stroke-[5]",
          kind === "operational"
            ? "fill-blue-500/20 stroke-blue-700 group-hover:fill-blue-500/35"
            : "fill-emerald-500/15 stroke-emerald-700 group-hover:fill-emerald-500/30",
          matchingRooms && !matchingRooms.has(mapping.room_id) &&
            "opacity-20 group-focus-visible:opacity-100 group-hover:opacity-100",
        )}
        vectorEffect="non-scaling-stroke"
      />
    </a>
  );

  return (
    <div className="overflow-auto rounded-xl border border-border bg-white shadow-inner">
      <svg
        viewBox={`${minX} ${minY} ${width} ${height}`}
        className="block h-auto min-w-[680px] w-full sm:min-w-0"
        role="img"
        aria-label={`${floor.id} interactive floor plan`}
      >
        <image
          href={floor.svg_url}
          x={minX}
          y={minY}
          width={width}
          height={height}
          preserveAspectRatio="xMidYMid meet"
        />
        {floor.guest_rooms.map((room) => renderMapping(room, "guest"))}
        {floor.operational_areas.map((area) =>
          renderMapping(area, "operational"),
        )}
      </svg>
    </div>
  );
}

function FloorPlanActivityMap({
  plan,
  floor,
}: {
  plan: FloorPlanApiResponse;
  floor: Floor;
}) {
  const [activity, setActivity] = React.useState<Activity>("");
  const [year, setYear] = React.useState("");
  const [category, setCategory] = React.useState("");
  const [rows, setRows] = React.useState<RoomActivity[] | null>(null);
  const [error, setError] = React.useState(false);
  const [retry, setRetry] = React.useState(0);
  const propertyId = plan.property.property_id;

  React.useEffect(() => {
    if (!activity) return;

    const controller = new AbortController();
    const load = async () => {
      try {
        const response = await fetch(
          `/api/floorplans/${encodeURIComponent(propertyId)}?activity=${activity}`,
          { cache: "no-store", signal: controller.signal },
        );
        if (!response.ok) throw new Error("Unable to load floor plan activity");
        const data: RoomActivity[] = await response.json();
        if (!controller.signal.aborted) setRows(data);
      } catch {
        if (!controller.signal.aborted) setError(true);
      }
    };

    void load();
    return () => controller.abort();
  }, [activity, propertyId, retry]);

  const { years, categories, hasUncategorized, matchingRooms } = React.useMemo(() => {
    const years = new Set<number>();
    const categories = new Map<number, string>();
    const matchingRooms = rows ? new Set<number>() : null;
    let hasUncategorized = false;
    const mappedRooms = new Set(plan.floors.flatMap(({ guest_rooms, operational_areas }) =>
      [...guest_rooms, ...operational_areas].map(({ room_id }) => room_id),
    ));

    for (const row of rows ?? []) {
      if (!mappedRooms.has(row.room_id)) continue;
      years.add(row.year);
      if (row.category_id === null) {
        hasUncategorized = true;
      } else if (row.category_title !== null) {
        categories.set(row.category_id, row.category_title);
      }
      const rowCategory = row.category_id === null ? "uncategorized" : String(row.category_id);
      if ((!year || year === String(row.year)) && (!category || category === rowCategory)) {
        matchingRooms?.add(row.room_id);
      }
    }

    return { years, categories, hasUncategorized, matchingRooms };
  }, [rows, plan.floors, year, category]);

  const floorMappings = [...floor.guest_rooms, ...floor.operational_areas];
  const matchCount = floorMappings.filter(({ room_id }) => matchingRooms?.has(room_id)).length;

  return (
    <>
      <div className="pcms-section-card space-y-3 p-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-sm font-medium">
            Activity
            <select
              className={filterClassName}
              value={activity}
              onChange={(event) => {
                setActivity(event.target.value as Activity);
                setYear("");
                setCategory("");
                setRows(null);
                setError(false);
              }}
            >
              <option value="">All rooms</option>
              <option value="jobs">Jobs</option>
              <option value="pm">Preventive maintenance</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            {activity === "jobs" ? "Created year" : activity === "pm" ? "Scheduled year" : "Year"}
            <select className={filterClassName} disabled={!rows} value={year} onChange={(event) => setYear(event.target.value)}>
              <option value="">All years</option>
              {[...years].sort((a, b) => b - a).map((value) => <option key={value}>{value}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-medium">
            Category
            <select className={filterClassName} disabled={!rows} value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="">All categories</option>
              {hasUncategorized && <option value="uncategorized">Uncategorized</option>}
              {[...categories].sort((a, b) => a[1].localeCompare(b[1])).map(([id, title]) => (
                <option key={id} value={id}>{title}</option>
              ))}
            </select>
          </label>
        </div>
        {activity && (
          <div className="flex items-center gap-2">
            <p role="status" className="text-sm text-muted-foreground">
              {error
                ? "Unable to load maintenance activity."
                : !matchingRooms
                  ? "Loading maintenance activity…"
                  : matchCount === 0
                    ? "No matching rooms or areas on this floor."
                    : `${matchCount} of ${floorMappings.length} rooms and areas match on this floor.`}
            </p>
            {error && (
              <Button type="button" variant="outline" size="sm" onClick={() => {
                setError(false);
                setRetry((previous) => previous + 1);
              }}>
                Try again
              </Button>
            )}
          </div>
        )}
      </div>
      <FloorPlanCanvas floor={floor} matchingRooms={matchingRooms} />
    </>
  );
}

export function FloorPlanView() {
  const { selectedPropertyId } = useUser();
  const { properties } = useProperties();
  const [plan, setPlan] = React.useState<FloorPlanApiResponse | null>(null);
  const [selectedFloorId, setSelectedFloorId] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [reloadKey, setReloadKey] = React.useState(0);

  const propertyName = React.useMemo(
    () => properties.find((property) => property.property_id === selectedPropertyId)?.name,
    [properties, selectedPropertyId],
  );

  React.useEffect(() => {
    setPlan(null);
    setSelectedFloorId(null);
    setError(null);

    if (!selectedPropertyId) return;

    const controller = new AbortController();
    const load = async () => {
      setLoading(true);
      try {
        const response = await fetch(
          `/api/floorplans/${encodeURIComponent(selectedPropertyId)}`,
          {
            credentials: "same-origin",
            cache: "no-store",
            signal: controller.signal,
          },
        );
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(payload?.error || "Unable to load this floor plan");
        }
        const nextPlan = payload as FloorPlanApiResponse;
        setPlan(nextPlan);
        setSelectedFloorId(nextPlan.floors[0]?.id || null);
      } catch (loadError) {
        if (controller.signal.aborted) return;
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Unable to load this floor plan",
        );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    };

    void load();
    return () => controller.abort();
  }, [selectedPropertyId, reloadKey]);

  const selectedFloor = plan?.floors.find((floor) => floor.id === selectedFloorId) || null;

  if (!selectedPropertyId) {
    return (
      <div className="px-3 py-3 sm:px-4 md:px-5">
        <FeedbackState
          variant="unavailable"
          title="Select a property"
          description="Choose an active property from the header to open its floor plan."
          showRefresh={false}
        />
      </div>
    );
  }

  return (
    <div className="w-full max-w-none space-y-5 px-3 py-3 sm:px-4 md:px-5 lg:mx-auto lg:max-w-[1600px]">
      <header className="pcms-page-header">
        <div>
          <p className="pcms-eyebrow">Property map</p>
          <h1>Floor Plan</h1>
          <p className="pcms-page-description">
            {propertyName || selectedPropertyId} · Select a floor, then tap a room or operational area.
          </p>
        </div>
      </header>

      {loading ? (
        <div className="space-y-4" aria-label="Loading floor plan">
          <Skeleton className="h-12 rounded-xl" />
          <Skeleton className="h-[60dvh] min-h-96 rounded-xl" />
        </div>
      ) : error ? (
        <FeedbackState
          variant="error"
          title="Floor plan unavailable"
          description={error}
          action={
            <Button type="button" variant="outline" onClick={() => setReloadKey((key) => key + 1)}>
              <RotateCcw className="mr-2 h-4 w-4" aria-hidden="true" />
              Try again
            </Button>
          }
          showRefresh={false}
        />
      ) : plan && selectedFloor ? (
        <>
          <section className="pcms-section-card flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <MapIcon className="h-5 w-5 text-primary" aria-hidden="true" />
              {plan.property.name}
            </div>
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Floor selection">
              {plan.floors.map((floor) => {
                const active = floor.id === selectedFloor.id;
                return (
                  <Button
                    key={floor.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    variant={active ? "default" : "outline"}
                    className="h-11 min-w-16 shrink-0"
                    onClick={() => setSelectedFloorId(floor.id)}
                  >
                    {floor.id}
                  </Button>
                );
              })}
            </div>
          </section>

          <section className="space-y-3" role="tabpanel" aria-label={`${selectedFloor.id} floor plan`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-foreground">{selectedFloor.id}</h2>
                <p className="text-sm text-muted-foreground">
                  {selectedFloor.guest_rooms.length} rooms · {selectedFloor.operational_areas.length} operational areas
                </p>
              </div>
              <div className="flex flex-wrap gap-3 text-xs font-semibold text-muted-foreground" aria-label="Map legend">
                <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm border-2 border-emerald-700 bg-emerald-500/20" />Guest room</span>
                <span className="flex items-center gap-1.5"><span className="h-3 w-3 rounded-sm border-2 border-blue-700 bg-blue-500/25" />Operational area</span>
              </div>
            </div>
            <FloorPlanActivityMap key={plan.property.property_id} plan={plan} floor={selectedFloor} />
            <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground sm:hidden">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              Swipe horizontally to inspect the full drawing. Tap a highlighted zone to open its room.
            </p>
          </section>
        </>
      ) : (
        <FeedbackState
          variant="unavailable"
          title="No floor plan available"
          description="This property does not have a prepared floor plan yet."
          showRefresh={false}
        />
      )}
    </div>
  );
}

