"use client";
import { formatAppDate } from '@/app/lib/date-time.mjs';
import { useAppTimeZone } from '@/app/lib/hooks/useAppTimeZone';


import React, { useCallback, useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/app/lib/session.client";
import { useUser } from "@/app/lib/stores/mainStore";
import apiClient from "@/app/lib/api-client";
import MachineService from "@/app/lib/MachineService";
import { useMinLoaderTime } from "@/app/lib/hooks/useMinLoaderTime";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/app/components/ui/card";
import { Input } from "@/app/components/ui/input";
import { Badge } from "@/app/components/ui/badge";
import { Button } from "@/app/components/ui/button";
import { fixImageUrl } from "@/app/lib/utils/image-utils";
import { FeedbackState } from "@/app/components/feedback/FeedbackState";
import { PageContainer } from "@/app/components/layout/PageContainer";
import { PageLoader } from "@/app/components/ui/loading";
import {
  Wrench,
  Search,
  MapPin,
  Calendar,
  FileText,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  List,
  Filter,
} from "lucide-react";
import Link from "next/link";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/app/components/ui/select";

interface Machine {
  machine_id: string;
  name: string;
  model?: string;
  manufacturer?: string;
  serial_number?: string;
  location?: string;
  category?: string;
  group_id?: string | null;
  status?: string;
  image_url?: string | null;
  image?: {
    image_url?: string | null;
    url?: string | null;
  } | null;
  property?: {
    property_id: string;
    name: string;
  };
  property_name?: string; // API returns this as a string
  installation_date?: string;
  pm_count?: number; // Count of PM records
  last_maintenance?: string; // Last PM date
}

function normalizeCategory(value?: string | null): string {
  return (value ?? "").trim().toLowerCase();
}

interface PreventiveMaintenanceRow {
  scheduled_date?: string;
  machines?: Array<{ machine_id?: string }>;
}

export default function MachinesListPage() {
  const appTimeZone = useAppTimeZone();
  const { status } = useSession();
  const router = useRouter();
  const { selectedPropertyId: selectedProperty } = useUser();
  const [allMachines, setAllMachines] = useState<Machine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);
  const [totalCount, setTotalCount] = useState(0);
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedGroup, setSelectedGroup] = useState("");
  const requestIdRef = useRef(0);

  const { recordLoaderShown, clearLoadingAfterMinTime } =
    useMinLoaderTime(setLoading);

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/auth/login");
    }
  }, [status, router]);

  const fetchMachines = useCallback(async (
    propertyId: string,
    signal: AbortSignal,
    requestId: number,
  ) => {
    const loaderGeneration = recordLoaderShown();
    setLoading(true);
    setError(null);
    try {
      const machineService = new MachineService();
      const machineResponse = await machineService.getMachines(
        propertyId,
        signal,
      );

      if (!machineResponse.success || !machineResponse.data) {
        throw new Error(machineResponse.message || "Failed to load machines");
      }

      const allMachines = machineResponse.data as Machine[];
      if (requestId !== requestIdRef.current) return;
      setTotalCount(allMachines.length);

      // Fetch PM rows once, then aggregate by machine_id to avoid N+1 requests.
      const pmByMachine = new Map<
        string,
        { count: number; lastMaintenance?: string }
      >();
      try {
        const pmParams: Record<string, string | number> = { page_size: 1000 };
        pmParams.property_id = propertyId;
        const pmResponse = await apiClient.get(
          "/api/v1/preventive-maintenance/",
          {
            params: pmParams,
            signal,
          },
        );
        const pmRows: PreventiveMaintenanceRow[] = Array.isArray(
          pmResponse.data,
        )
          ? pmResponse.data
          : pmResponse.data?.results || [];

        pmRows.forEach((pm) => {
          const scheduled = pm.scheduled_date;
          (pm.machines || []).forEach((machineRef) => {
            const machineId = machineRef?.machine_id;
            if (!machineId) return;
            const current = pmByMachine.get(machineId) ?? {
              count: 0,
              lastMaintenance: undefined,
            };
            current.count += 1;
            if (
              scheduled &&
              (!current.lastMaintenance ||
                new Date(scheduled).getTime() >
                  new Date(current.lastMaintenance).getTime())
            ) {
              current.lastMaintenance = scheduled;
            }
            pmByMachine.set(machineId, current);
          });
        });
      } catch (pmError) {
        if (
          pmError instanceof Error &&
          (pmError.name === "AbortError" ||
            (pmError as any).code === "ERR_CANCELED")
        ) {
          throw pmError;
        }
        console.error(
          "Error fetching preventive maintenance aggregation:",
          pmError,
        );
      }

      const machinesWithCounts = allMachines.map((machine) => {
        const aggregated = pmByMachine.get(machine.machine_id);
        return {
          ...machine,
          pm_count:
            aggregated?.count ??
            (typeof machine.pm_count === "number" ? machine.pm_count : 0),
          last_maintenance:
            aggregated?.lastMaintenance ?? machine.last_maintenance,
        };
      });

      if (requestId === requestIdRef.current) {
        setAllMachines(machinesWithCounts);
      }
    } catch (err: any) {
      if (err?.name === "AbortError" || err?.code === "ERR_CANCELED") return;
      console.error("Error fetching machines:", err);
      if (requestId === requestIdRef.current) {
        setError(err.message || "Failed to load machines");
        setAllMachines([]);
      }
    } finally {
      if (requestId === requestIdRef.current) {
        clearLoadingAfterMinTime(loaderGeneration);
      }
    }
  }, [clearLoadingAfterMinTime, recordLoaderShown]);

  useEffect(() => {
    if (status !== "authenticated") return;
    const requestId = ++requestIdRef.current;
    const controller = new AbortController();
    setAllMachines([]);
    setTotalCount(0);
    setError(null);
    setPage(1);
    setSearchTerm("");
    setSelectedCategory("all");
    const group = new URLSearchParams(window.location.search).get("group");
    setSelectedGroup(group ? `group:${group}` : "");
    if (!selectedProperty) {
      setLoading(false);
      return;
    }
    void fetchMachines(selectedProperty, controller.signal, requestId);
    return () => {
      if (!controller.signal.aborted) {
        controller.abort(
          new DOMException("Machine request superseded", "AbortError"),
        );
      }
    };
  }, [fetchMachines, status, selectedProperty]);

  // Extract unique categories from machines
  const categories = useMemo(() => {
    const categoryMap = new Map<string, string>();
    allMachines.forEach((machine) => {
      const raw = machine.category?.trim();
      if (!raw) return;
      const key = normalizeCategory(raw);
      if (!key) return;
      if (!categoryMap.has(key)) categoryMap.set(key, raw);
    });
    return Array.from(categoryMap.entries())
      .sort((a, b) =>
        a[1].localeCompare(b[1], undefined, { sensitivity: "base" }),
      )
      .map(([value, label]) => ({ value, label }));
  }, [allMachines]);

  useEffect(() => {
    if (selectedCategory === "all") return;
    const exists = categories.some(
      (category) => category.value === selectedCategory,
    );
    if (!exists) {
      setSelectedCategory("all");
    }
  }, [categories, selectedCategory]);

  const groups = useMemo(() => Array.from(new Set(
    allMachines.map((machine) => machine.group_id?.trim()).filter((group): group is string => Boolean(group)),
  )).sort((a, b) => a.localeCompare(b)), [allMachines]);

  const filteredMachines = allMachines.filter((machine) => {
    const searchLower = searchTerm.toLowerCase();
    const matchesSearch =
      machine.name?.toLowerCase().includes(searchLower) ||
      machine.machine_id?.toLowerCase().includes(searchLower) ||
      machine.location?.toLowerCase().includes(searchLower) ||
      machine.category?.toLowerCase().includes(searchLower) ||
      machine.group_id?.toLowerCase().includes(searchLower);

    const matchesCategory =
      selectedCategory === "all" ||
      normalizeCategory(machine.category) === selectedCategory;

    const matchesGroup = !selectedGroup || `group:${machine.group_id?.trim()}` === selectedGroup;
    return matchesSearch && matchesCategory && matchesGroup;
  });

  useEffect(() => {
    setPage(1);
  }, [searchTerm, selectedCategory, selectedGroup]);

  const paginatedMachines = useMemo(() => {
    const startIndex = (page - 1) * pageSize;
    return filteredMachines.slice(startIndex, startIndex + pageSize);
  }, [filteredMachines, page, pageSize]);

  const getMachineImageUrl = (machine: Machine): string | null => {
    const candidate =
      machine.image_url || machine.image?.image_url || machine.image?.url;
    return candidate ? fixImageUrl(candidate) : null;
  };

  if (status === "loading" || loading) {
    return (
      <PageLoader
        label="Loading equipment"
        description="Preparing machine totals, filters, and records."
      />
    );
  }

  if (error) {
    return (
      <PageContainer>
        <FeedbackState
          variant="error"
          title="Unable to load equipment"
          description={error}
        />
      </PageContainer>
    );
  }

  if (!selectedProperty) {
    return (
      <PageContainer>
        <FeedbackState
          variant="empty"
          title="Select a property"
          description="Select a property to view machines."
          showRefresh={false}
        />
      </PageContainer>
    );
  }

  const visibleCount = filteredMachines.length;
  const totalPages = Math.ceil(visibleCount / pageSize);

  return (
    <div className="w-full max-w-none space-y-4 px-3 py-4 sm:px-6 sm:py-6 lg:mx-auto lg:max-w-7xl desktop:max-w-[96rem]">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex-1">
          <div className="flex items-center gap-3 mb-2">
            <h1 className="flex items-center gap-2 text-2xl font-bold text-foreground sm:gap-3 sm:text-3xl">
              <Wrench className="h-7 w-7 text-blue-600 sm:h-8 sm:w-8" />
              Machines
            </h1>
          </div>
          <p className="text-muted-foreground mt-1">
            {totalCount} machine{totalCount !== 1 ? "s" : ""} total
            {(searchTerm || selectedCategory !== "all" || selectedGroup) &&
              ` (${filteredMachines.length} filtered)`}
          </p>
        </div>
      </div>

      {/* Search and Filters */}
      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-col sm:flex-row sm:flex-wrap gap-4">
            {/* Search */}
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-5 w-5 text-muted-foreground" />
              <Input
                type="text"
                placeholder="Search by name, ID, location, category, or group..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="pl-10"
              />
            </div>

            {/* Category Filter */}
            <div className="grid gap-2 sm:flex sm:items-center">
              <Filter className="h-5 w-5 text-muted-foreground" />
              <Select
                value={selectedCategory}
                onValueChange={setSelectedCategory}
              >
                <SelectTrigger className="w-full sm:w-[180px]">
                  <SelectValue placeholder="All Categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Categories</SelectItem>
                  {categories.map((category) => (
                    <SelectItem key={category.value} value={category.value}>
                      {category.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <Select value={selectedGroup || "all"} onValueChange={(value) => setSelectedGroup(value === "all" ? "" : value)}>
              <SelectTrigger className="w-full sm:w-[200px]" aria-label="Group / System">
                <SelectValue placeholder="All Groups / Systems" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Groups / Systems</SelectItem>
                {selectedGroup && !groups.some((group) => `group:${group}` === selectedGroup) && (
                  <SelectItem value={selectedGroup}>{selectedGroup.slice(6)}</SelectItem>
                )}
                {groups.map((group) => <SelectItem key={group} value={`group:${group}`}>{group}</SelectItem>)}
              </SelectContent>
            </Select>

            {/* View Toggle */}
            <div className="flex items-center gap-2 border rounded-md p-1">
              <Button
                type="button"
                variant={viewMode === "grid" ? "default" : "ghost"}
                size="sm"
                onClick={() => setViewMode("grid")}
                className="h-9 px-3"
                aria-label="Grid view"
                aria-pressed={viewMode === "grid"}
              >
                <LayoutGrid className="h-4 w-4" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                variant={viewMode === "list" ? "default" : "ghost"}
                size="sm"
                onClick={() => setViewMode("list")}
                className="h-9 px-3"
                aria-label="List view"
                aria-pressed={viewMode === "list"}
              >
                <List className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Machines Grid/List */}
      {filteredMachines.length === 0 ? (
        <FeedbackState
          variant={
            searchTerm || selectedCategory !== "all" || selectedGroup ? "no-results" : "empty"
          }
          title="No equipment found"
          description={
            searchTerm || selectedCategory !== "all" || selectedGroup
              ? "Try adjusting your search or filter criteria."
              : "No equipment is available for this property."
          }
        />
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-6 lg:grid-cols-3">
          {paginatedMachines.map((machine) => {
            const machineImageUrl = getMachineImageUrl(machine);

            return (
              <Link
                key={machine.machine_id}
                href={`/dashboard/machines/${machine.machine_id}`}
                className="block group"
              >
                <Card variant="interactive" className="h-full">
                  <CardHeader className="pb-3">
                    <CardTitle className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 flex-1 items-start gap-3 sm:gap-4">
                        <div className="flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border bg-muted sm:h-32 sm:w-32">
                          {machineImageUrl ? (
                            <>
                              <img
                                loading="lazy"
                                decoding="async"
                                src={machineImageUrl}
                                alt={`${machine.name} image`}
                                className="w-full h-full object-cover"
                                onError={(e) => {
                                  const target = e.target as HTMLImageElement;
                                  target.style.display = "none";
                                  const fallback =
                                    target.nextElementSibling as HTMLElement | null;
                                  if (fallback) {
                                    fallback.style.display = "flex";
                                  }
                                }}
                              />
                              <div className="hidden h-full w-full items-center justify-center bg-muted text-muted-foreground">
                                <Wrench className="h-10 w-10" />
                              </div>
                            </>
                          ) : (
                            <div className="flex h-full w-full items-center justify-center bg-muted text-muted-foreground">
                              <Wrench className="h-10 w-10" />
                            </div>
                          )}
                        </div>
                        <div className="min-w-0 flex-1">
                          <h3 className="truncate font-semibold text-foreground">
                            {machine.name}
                          </h3>
                          <p className="font-mono text-xs text-muted-foreground">
                            {machine.machine_id}
                          </p>
                        </div>
                      </div>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {(machine.category || machine.status) && (
                      <div className="flex flex-wrap items-center gap-2">
                        {machine.category ? (
                          <Badge variant="secondary" className="text-xs">
                            {machine.category}
                          </Badge>
                        ) : null}
                        {machine.status ? (
                          <Badge
                            variant="outline"
                            className="text-xs capitalize"
                          >
                            {machine.status.replaceAll("_", " ")}
                          </Badge>
                        ) : null}
                      </div>
                    )}

                    {machine.group_id?.trim() && (
                      <p className="break-words text-sm text-muted-foreground">Group / System: <span className="font-medium text-foreground">{machine.group_id}</span></p>
                    )}

                    {machine.location && (
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        <MapPin className="h-4 w-4 text-muted-foreground shrink-0" />
                        <span className="truncate">{machine.location}</span>
                      </div>
                    )}

                    <div className="pt-3 border-t border-border space-y-2">
                      <div className="flex items-center justify-between text-sm">
                        <div className="flex items-center gap-2 text-muted-foreground">
                          <FileText className="h-4 w-4 text-purple-500" />
                          <span>PM Records</span>
                        </div>
                        <span className="font-semibold text-foreground">
                          {machine.pm_count || 0}
                        </span>
                      </div>

                      {machine.last_maintenance && (
                        <div className="flex items-center gap-2 text-xs text-muted-foreground">
                          <Calendar className="h-3 w-3" />
                          <span>
                            Last PM:{" "}
                            {formatAppDate(machine.last_maintenance, undefined, { timeZone: appTimeZone })}
                          </span>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>
              </Link>
            );
          })}
        </div>
      ) : (
        <Card>
          <CardContent className="p-0">
            <div className="grid gap-3 p-3 md:hidden">
              {paginatedMachines.map((machine) => {
                const machineImageUrl = getMachineImageUrl(machine);
                return (
                  <button
                    key={machine.machine_id}
                    type="button"
                    onClick={() =>
                      router.push(`/dashboard/machines/${machine.machine_id}`)
                    }
                    className="w-full rounded-xl border border-border bg-card p-3 text-left shadow-soft transition hover:border-blue-300"
                  >
                    <div className="flex gap-3">
                      <div className="flex h-20 w-20 flex-none items-center justify-center overflow-hidden rounded-xl border border-border bg-blue-50 text-blue-600">
                        {machineImageUrl ? (
                          <img
                            loading="lazy"
                            decoding="async"
                            src={machineImageUrl}
                            alt={`${machine.name} image`}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <Wrench className="h-8 w-8" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="truncate text-sm font-bold text-foreground">
                          {machine.name}
                        </h3>
                        <p className="mt-0.5 font-mono text-xs text-muted-foreground">
                          {machine.machine_id}
                        </p>
                        {machine.group_id?.trim() && <p className="mt-1 break-words text-xs text-muted-foreground">Group / System: {machine.group_id}</p>}
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {machine.category ? (
                            <Badge variant="secondary" className="text-xs">
                              {machine.category}
                            </Badge>
                          ) : null}
                          {machine.status ? (
                            <Badge
                              variant="outline"
                              className="text-xs capitalize"
                            >
                              {machine.status.replaceAll("_", " ")}
                            </Badge>
                          ) : null}
                          <Badge variant="outline" className="text-xs">
                            {machine.pm_count || 0} PM
                          </Badge>
                        </div>
                      </div>
                    </div>
                    <div className="mt-3 grid gap-1.5 border-t border-border pt-3 text-xs font-medium text-muted-foreground">
                      <span className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                        {machine.location || "No location"}
                      </span>
                      <span className="flex items-center gap-1.5">
                        <Calendar className="h-3.5 w-3.5 text-muted-foreground" />
                        {machine.last_maintenance
                          ? formatAppDate(machine.last_maintenance, undefined, { timeZone: appTimeZone })
                          : "No maintenance yet"}
                      </span>
                      <span>
                        {machine.property_name ||
                          machine.property?.name ||
                          "No property"}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-border bg-muted">
                    <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Image
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Machine
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Category
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">Group / System</th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Location
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      PM Records
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Last Maintenance
                    </th>
                    <th className="px-6 py-3 text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
                      Property
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-card divide-y divide-gray-200">
                  {paginatedMachines.map((machine) => {
                    const machineImageUrl = getMachineImageUrl(machine);

                    return (
                      <tr
                        key={machine.machine_id}
                        onClick={() =>
                          router.push(
                            `/dashboard/machines/${machine.machine_id}`,
                          )
                        }
                        className="hover:bg-blue-50 transition-colors cursor-pointer"
                      >
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="w-[150px] h-[150px] rounded-lg border border-border bg-muted overflow-hidden flex items-center justify-center">
                            {machineImageUrl ? (
                              <>
                                <img
                                  loading="lazy"
                                  decoding="async"
                                  src={machineImageUrl}
                                  alt={`${machine.name} image`}
                                  className="w-full h-full object-cover"
                                  onError={(e) => {
                                    const target = e.target as HTMLImageElement;
                                    target.style.display = "none";
                                    const fallback =
                                      target.nextElementSibling as HTMLElement | null;
                                    if (fallback) {
                                      fallback.style.display = "flex";
                                    }
                                  }}
                                />
                                <div className="hidden w-full h-full items-center justify-center bg-blue-50 text-blue-600">
                                  <Wrench className="h-10 w-10" />
                                </div>
                              </>
                            ) : (
                              <div className="w-full h-full flex items-center justify-center bg-blue-50 text-blue-600">
                                <Wrench className="h-10 w-10" />
                              </div>
                            )}
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="flex items-center gap-3">
                            <div className="p-2 bg-blue-100 rounded-lg shrink-0">
                              <Wrench className="h-4 w-4 text-blue-600" />
                            </div>
                            <div>
                              <div className="text-sm font-medium text-foreground">
                                {machine.name}
                              </div>
                              <div className="text-xs text-muted-foreground font-mono">
                                {machine.machine_id}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="flex flex-wrap gap-2">
                            {machine.category ? (
                              <Badge variant="secondary" className="text-xs">
                                {machine.category}
                              </Badge>
                            ) : (
                              <span className="text-sm text-muted-foreground">
                                —
                              </span>
                            )}
                            {machine.status ? (
                              <Badge
                                variant="outline"
                                className="text-xs capitalize"
                              >
                                {machine.status.replaceAll("_", " ")}
                              </Badge>
                            ) : null}
                          </div>
                        </td>
                        <td className="px-6 py-4 text-sm break-words">{machine.group_id?.trim() || "—"}</td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          {machine.location ? (
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                              <MapPin className="h-4 w-4 text-muted-foreground" />
                              <span>{machine.location}</span>
                            </div>
                          ) : (
                            <span className="text-sm text-muted-foreground">
                              —
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <div className="flex items-center gap-2 text-sm">
                            <FileText className="h-4 w-4 text-purple-500" />
                            <span className="font-semibold text-foreground">
                              {machine.pm_count || 0}
                            </span>
                          </div>
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          {machine.last_maintenance ? (
                            <div className="flex items-center gap-2 text-sm text-muted-foreground">
                              <Calendar className="h-4 w-4 text-muted-foreground" />
                              <span>
                                {formatAppDate(machine.last_maintenance, undefined, { timeZone: appTimeZone })}
                              </span>
                            </div>
                          ) : (
                            <span className="text-sm text-muted-foreground">
                              —
                            </span>
                          )}
                        </td>
                        <td className="px-6 py-4 whitespace-nowrap">
                          <span className="text-sm text-muted-foreground">
                            {machine.property_name ||
                              machine.property?.name ||
                              "—"}
                          </span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* Pagination */}
      {filteredMachines.length > 0 && totalPages > 1 && (
        <Card>
          <CardContent className="pt-6">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="text-sm text-muted-foreground">
                Showing {(page - 1) * pageSize + 1} to{" "}
                {Math.min(page * pageSize, visibleCount)} of {visibleCount}{" "}
                machine{visibleCount !== 1 ? "s" : ""}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage(page - 1)}
                  disabled={page <= 1}
                >
                  <ChevronLeft className="h-4 w-4 mr-1" />
                  Previous
                </Button>

                <div className="flex items-center gap-1">
                  {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                    let pageNum;
                    if (totalPages <= 5) {
                      pageNum = i + 1;
                    } else if (page <= 3) {
                      pageNum = i + 1;
                    } else if (page >= totalPages - 2) {
                      pageNum = totalPages - 4 + i;
                    } else {
                      pageNum = page - 2 + i;
                    }

                    return (
                      <Button
                        key={pageNum}
                        variant={page === pageNum ? "default" : "outline"}
                        size="sm"
                        onClick={() => setPage(pageNum)}
                        className="min-w-[2.5rem]"
                      >
                        {pageNum}
                      </Button>
                    );
                  })}
                </div>

                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setPage(page + 1)}
                  disabled={page >= totalPages}
                >
                  Next
                  <ChevronRight className="h-4 w-4 ml-1" />
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <label className="text-sm text-muted-foreground">
                  Per page:
                </label>
                <select
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setPage(1); // Reset to first page when changing page size
                  }}
                  className="border border-border rounded-md px-3 py-1 text-sm"
                >
                  <option value={12}>12</option>
                  <option value={24}>24</option>
                  <option value={48}>48</option>
                  <option value={100}>100</option>
                </select>
              </div>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
