"use client";

import useSWR from "swr";
import { useMainStore } from "@/app/lib/stores/mainStore";
import type { PlanFeature } from "@/app/design-system/navigation-config";
import { canUseFeature, type PlanCapabilities } from "@/app/lib/plan-capabilities.mjs";

type CapabilityResponse = { features?: Partial<PlanCapabilities> };

async function fetchCapabilities(url: string): Promise<CapabilityResponse> {
  const response = await fetch(url, { credentials: "include", cache: "no-store" });
  if (!response.ok) throw new Error("Unable to load plan capabilities.");
  return response.json() as Promise<CapabilityResponse>;
}

export function usePlanCapabilities() {
  const propertyId = useMainStore((state) => state.selectedPropertyId);
  const key = propertyId
    ? `/api/v1/tenant-subscriptions/capabilities/?property_id=${encodeURIComponent(propertyId)}`
    : null;
  const { data, error, isLoading, mutate } = useSWR<CapabilityResponse>(key, fetchCapabilities, {
    revalidateOnFocus: true,
    dedupingInterval: 10_000,
  });
  const features = data?.features;
  return {
    features,
    canUseFeature: (feature: PlanFeature) => canUseFeature(features, feature),
    isLoading,
    error,
    retry: () => mutate(),
  };
}
