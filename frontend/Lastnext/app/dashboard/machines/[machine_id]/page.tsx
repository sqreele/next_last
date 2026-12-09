"use client";
import { formatAppDate, formatAppDateTime } from '@/app/lib/date-time.mjs';
import { useAppTimeZone } from '@/app/lib/hooks/useAppTimeZone';


import React, { useState, useEffect, useCallback, use, useRef } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "@/app/lib/session.client";
import apiClient from "@/app/lib/api-client";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "@/app/components/ui/card";
import { Button } from "@/app/components/ui/button";
import { Badge } from "@/app/components/ui/badge";
import {
  ArrowLeft,
  Wrench,
  Calendar,
  CheckCircle2,
  Clock,
  Users,
  Building,
  MapPin,
  FileText,
  History,
  AlertCircle,
  QrCode,
  Download,
  Printer,
  AlertTriangle,
  FilePlus2,
  Hash,
  ImageIcon,
} from "lucide-react";
import { fixImageUrl } from "@/app/lib/utils/image-utils";
import Link from "next/link";
import { useUser } from "@/app/lib/stores/mainStore";
import { useMinLoaderTime } from "@/app/lib/hooks/useMinLoaderTime";
import { getDisplayName } from "@/app/lib/utils/display-name";
import dynamic from "next/dynamic";
import { DetailPageSkeleton } from "@/app/components/ui/loading";
import { BouncingDotsLoader } from "@/app/components/ui/BouncingDotsLoader";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/app/components/ui/dialog";

// Dynamically import QRCode to avoid SSR issues
const QRCode = dynamic(
  () => import("react-qr-code").then((mod: any) => mod.default || mod),
  {
    ssr: false,
    loading: () => (
      <div className="w-[200px] h-[200px] flex items-center justify-center text-muted-foreground">
        <BouncingDotsLoader size="md" />
      </div>
    ),
  },
) as React.ComponentType<{
  value: string;
  size?: number;
  level?: string;
  fgColor?: string;
  bgColor?: string;
}>;

interface Machine {
  id: number;
  machine_id: string;
  name: string;
  brand?: string;
  model?: string;
  manufacturer?: string;
  serial_number?: string;
  description?: string;
  location?: string;
  category?: string;
  group_id?: string | null;
  status?: string;
  property: {
    property_id: string;
    name: string;
  };
  installation_date?: string;
  last_maintenance_date?: string;
  next_maintenance_date?: string | null;
  warranty_expiry?: string;
  notes?: string;
  preventive_maintenances?: PMHistory[];
  created_at?: string;
  updated_at?: string;
  image?: string | null;
  image_url?: string | null;
}

interface PMHistory {
  pm_id: string;
  pmtitle: string;
  scheduled_date: string;
  completed_date?: string;
  status: string;
  frequency: string;
  notes?: string;
  procedure_template_name?: string;
  created_by_details?: {
    id: number;
    username: string;
    email?: string;
    first_name?: string;
    last_name?: string;
    full_name?: string;
  };
}

const getUserDisplayName = (userDetails?: {
  id: number;
  username: string;
  email?: string;
  first_name?: string;
  last_name?: string;
  full_name?: string;
}) => {
  return getDisplayName(userDetails, "Unknown Technician");
};

export default function MachineDetailPage({
  params,
}: {
  params: Promise<{ machine_id: string }>;
}) {
  const appTimeZone = useAppTimeZone();
  const unwrappedParams = use(params);
  const { status } = useSession();
  const router = useRouter();
  const { selectedPropertyId: selectedProperty } = useUser();
  const [machine, setMachine] = useState<Machine | null>(null);
  const [createWorkOpen, setCreateWorkOpen] = useState(false);
  const [pmHistory, setPMHistory] = useState<PMHistory[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const qrCodeRef = useRef<HTMLDivElement>(null);
  const requestIdRef = useRef(0);

  const { recordLoaderShown, clearLoadingAfterMinTime } =
    useMinLoaderTime(setLoading);

  // Verify equipment location against selected property
  const verifyMachineProperty = (): { matches: boolean; message: string } => {
    if (!selectedProperty || !machine) {
      return {
        matches: true,
        message: "No property selected or machine not loaded",
      };
    }

    const machinePropertyId = machine.property?.property_id;
    const matches = machinePropertyId === selectedProperty;

    if (matches) {
      return {
        matches: true,
        message: `Equipment is verified to be at ${machine.property?.name || "selected property"}`,
      };
    } else {
      return {
        matches: false,
        message: `Equipment is located at ${machine.property?.name || "different property"}, not the selected property`,
      };
    }
  };

  const fetchPMHistory = useCallback(async (
    propertyId: string,
    signal: AbortSignal,
    requestId: number,
  ) => {
    setLoadingHistory(true);
    try {
      const response = await apiClient.get("/api/v1/preventive-maintenance/", {
        params: {
          machine_id: unwrappedParams.machine_id,
          page_size: 100,
          property_id: propertyId,
        },
        signal,
      });

      let historyData: PMHistory[] = [];
      if (Array.isArray(response.data)) {
        historyData = response.data;
      } else if (response.data && "results" in response.data) {
        historyData = response.data.results || [];
      }

      // Sort by scheduled date (most recent first)
      historyData.sort(
        (a, b) =>
          new Date(b.scheduled_date).getTime() -
          new Date(a.scheduled_date).getTime(),
      );

      if (requestId === requestIdRef.current) setPMHistory(historyData);
    } catch (err: any) {
      if (err?.code === "ERR_CANCELED") return;
      console.error("Error fetching PM history:", err);
      // Don't set error, just leave history empty
      if (requestId === requestIdRef.current) setPMHistory([]);
    } finally {
      if (requestId === requestIdRef.current) setLoadingHistory(false);
    }
  }, [unwrappedParams.machine_id]);

  const fetchMachineDetails = useCallback(async (
    propertyId: string,
    signal: AbortSignal,
    requestId: number,
  ) => {
    const loaderGeneration = recordLoaderShown();
    setLoading(true);
    setLoadingHistory(true);
    setError(null);
    try {
      const response = await apiClient.get(
        `/api/v1/machines/${unwrappedParams.machine_id}/`,
        {
          params: { property_id: propertyId },
          signal,
        },
      );
      if (requestId !== requestIdRef.current) return;
      setMachine(response.data);

      // Extract PM history from the machine data
      if (response.data.preventive_maintenances) {
        const historyData = [...response.data.preventive_maintenances];
        // Sort by scheduled date (most recent first)
        historyData.sort(
          (a: PMHistory, b: PMHistory) =>
            new Date(b.scheduled_date).getTime() -
            new Date(a.scheduled_date).getTime(),
        );
        setPMHistory(historyData);
      } else {
        // Fallback: fetch PM history separately
        void fetchPMHistory(propertyId, signal, requestId);
        return;
      }
      setLoadingHistory(false);
    } catch (err: any) {
      if (err?.code === "ERR_CANCELED") return;
      console.error("Error fetching machine details:", err);
      if (requestId === requestIdRef.current) {
        setError(err.message || "Failed to load machine details");
        setLoadingHistory(false);
      }
    } finally {
      if (requestId === requestIdRef.current) {
        clearLoadingAfterMinTime(loaderGeneration);
      }
    }
  }, [unwrappedParams.machine_id, fetchPMHistory, recordLoaderShown, clearLoadingAfterMinTime]);

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/auth/login");
    }
  }, [status, router]);

  useEffect(() => {
    if (status !== "authenticated") return;
    const controller = new AbortController();
    const requestId = ++requestIdRef.current;
    setMachine(null);
    setPMHistory([]);
    setError(null);
    if (!selectedProperty) {
      setLoading(false);
      return () => controller.abort();
    }
    void fetchMachineDetails(selectedProperty, controller.signal, requestId);
    return () => controller.abort();
  }, [status, unwrappedParams.machine_id, selectedProperty, fetchMachineDetails]);

  const getStatusColor = (status: string) => {
    switch (status?.toLowerCase()) {
      case "completed":
        return "bg-green-100 text-green-800 border-green-300";
      case "overdue":
        return "bg-red-100 text-red-800 border-red-300";
      case "in_progress":
        return "bg-blue-100 text-blue-800 border-blue-300";
      default:
        return "bg-muted text-foreground border-border";
    }
  };

  // Generate machine URL for QR code
  const getMachineUrl = () => {
    if (typeof window !== "undefined" && machine?.machine_id) {
      return `${window.location.origin}/dashboard/machines/${machine.machine_id}`;
    }
    return "";
  };

  // Get machine image URL
  const getMachineImageUrl = (): string | null => {
    if (!machine) return null;
    const candidate = machine.image_url || machine.image;
    return candidate ? fixImageUrl(candidate) : null;
  };

  // Download QR code as PNG
  const downloadQRCode = async () => {
    if (!qrCodeRef.current || !machine) return;

    try {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d");
      if (!ctx) return;

      // Get SVG element
      const svgElement = qrCodeRef.current.querySelector("svg");
      if (!svgElement) return;

      // Convert SVG to data URL
      const svgData = new XMLSerializer().serializeToString(svgElement);
      const svgBlob = new Blob([svgData], {
        type: "image/svg+xml;charset=utf-8",
      });
      const svgUrl = URL.createObjectURL(svgBlob);

      // Create image from SVG
      const img = new Image();
      img.onload = () => {
        canvas.width = img.width;
        canvas.height = img.height;
        ctx.fillStyle = "white";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);

        // Convert to blob and download
        canvas.toBlob((blob) => {
          if (blob) {
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `machine-${machine.machine_id}-qr-code.png`;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            URL.revokeObjectURL(url);
          }
          URL.revokeObjectURL(svgUrl);
        });
      };
      img.src = svgUrl;
    } catch (error) {
      console.error("Error downloading QR code:", error);
    }
  };

  // Print QR code
  const printQRCode = () => {
    if (!qrCodeRef.current) return;

    const printWindow = window.open("", "_blank");
    if (!printWindow) return;

    const qrContent = qrCodeRef.current.innerHTML;
    printWindow.document.write(`
      <html>
        <head>
          <title>Machine QR Code - ${machine?.machine_id}</title>
          <style>
            body {
              display: flex;
              flex-direction: column;
              align-items: center;
              justify-content: center;
              min-height: 100vh;
              margin: 0;
              font-family: Arial, sans-serif;
            }
            h1 {
              margin-bottom: 20px;
              color: #333;
            }
            .qr-container {
              background: white;
              padding: 20px;
              border-radius: 8px;
            }
            .machine-info {
              margin-top: 20px;
              text-align: center;
              color: #666;
            }
          </style>
        </head>
        <body>
          <h1>Machine QR Code</h1>
          <div class="qr-container">
            ${qrContent}
          </div>
          <div class="machine-info">
            <p><strong>Machine ID:</strong> ${machine?.machine_id}</p>
            <p><strong>Name:</strong> ${machine?.name}</p>
            <p><strong>URL:</strong> ${getMachineUrl()}</p>
          </div>
        </body>
      </html>
    `);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
      printWindow.close();
    }, 250);
  };

  const machineOutsideActiveProperty = Boolean(
    machine &&
      selectedProperty &&
      machine.property?.property_id !== selectedProperty,
  );

  if (status === "loading" || loading || machineOutsideActiveProperty) {
    return <DetailPageSkeleton className="px-3 py-4 sm:px-6 sm:py-6" />;
  }

  if (!selectedProperty) {
    return (
      <div className="mx-auto w-full max-w-3xl px-3 py-10 text-center">
        <h1 className="text-2xl font-semibold text-foreground">
          Select a property
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Select a property to view machine details.
        </p>
      </div>
    );
  }

  if (error || !machine) {
    return (
      <div className="w-full max-w-none px-3 py-4 sm:px-6 sm:py-6 lg:mx-auto lg:max-w-7xl desktop:max-w-[96rem]">
        <Card className="border-red-200 bg-red-50">
          <CardContent className="pt-6">
            <div className="flex items-center gap-3 mb-4">
              <AlertCircle className="h-6 w-6 text-red-600" />
              <p className="text-red-800 font-semibold">
                {error || "Machine not found"}
              </p>
            </div>
            <Button asChild variant="outline">
              <Link href="/dashboard/machines">
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back to Machines
              </Link>
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  const propertyVerification = verifyMachineProperty();
  const createPreventiveLink = machine
    ? `/dashboard/preventive-maintenance/create?machine_id=${encodeURIComponent(machine.machine_id)}${
        machine.property?.property_id
          ? `&property_id=${encodeURIComponent(machine.property.property_id)}`
          : ""
      }`
    : "/dashboard/preventive-maintenance/create";

  return (
    <div className="w-full min-w-0 max-w-none space-y-4 [overflow-wrap:anywhere] px-3 py-4 sm:px-6 sm:py-6 lg:mx-auto lg:max-w-7xl desktop:max-w-[96rem]">
      {/* Header */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start">
        <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-center sm:gap-4 lg:flex-1">
          <Button asChild variant="outline" size="sm" className="self-start">
            <Link href="/dashboard/machines">
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back
            </Link>
          </Button>
          <div className="min-w-0 flex-1">
            <div className="mb-2 min-w-0">
              <h1 className="flex min-w-0 items-start gap-2 text-xl font-bold text-foreground sm:items-center sm:gap-3 sm:text-3xl">
                <span className="shrink-0 rounded-lg bg-blue-100 p-2">
                  <Wrench className="h-5 w-5 text-blue-600 sm:h-6 sm:w-6" />
                </span>
                <span className="min-w-0 [overflow-wrap:anywhere]">{machine.name}</span>
              </h1>
            </div>
            <p className="mt-1 break-all font-mono text-xs text-muted-foreground sm:text-sm">
              ID: {machine.machine_id}
            </p>
          </div>
        </div>
        <Dialog open={createWorkOpen} onOpenChange={setCreateWorkOpen}>
          <DialogTrigger asChild>
            <Button size="sm" className="w-full sm:w-auto"><FilePlus2 className="h-4 w-4 mr-2" />Create work</Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create work for {machine.name}</DialogTitle>
              <DialogDescription>Choose a repair job or preventive maintenance. The selected machine and property will be carried into the form.</DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 sm:grid-cols-2">
              <Button asChild variant="outline" className="h-auto justify-start whitespace-normal p-4 text-left" onClick={() => setCreateWorkOpen(false)}>
                <Link href={`/dashboard/create-job?property_id=${encodeURIComponent(machine.property.property_id)}&machine_id=${encodeURIComponent(machine.machine_id)}`}>
                  <Wrench className="mr-3 h-5 w-5 shrink-0" /><span><strong className="block">Repair job</strong><span className="text-xs text-muted-foreground">Create a maintenance work order</span></span>
                </Link>
              </Button>
              <Button asChild variant="outline" className="h-auto justify-start whitespace-normal p-4 text-left" onClick={() => setCreateWorkOpen(false)}>
                <Link href={createPreventiveLink}>
                  <Calendar className="mr-3 h-5 w-5 shrink-0" /><span><strong className="block">Preventive maintenance</strong><span className="text-xs text-muted-foreground">Choose a PM template and schedule</span></span>
                </Link>
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      </div>

      {/* Property Verification Alert */}
      {selectedProperty && machine && (
        <Card
          className={
            propertyVerification.matches
              ? "border-green-200 bg-green-50"
              : "border-orange-200 bg-orange-50"
          }
        >
          <CardContent className="pt-6">
            <div className="flex items-start gap-3">
              {propertyVerification.matches ? (
                <CheckCircle2 className="h-5 w-5 text-green-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="h-5 w-5 text-orange-600 shrink-0 mt-0.5" />
              )}
              <div className="min-w-0 flex-1">
                <h3
                  className={`font-semibold mb-1 ${propertyVerification.matches ? "text-green-900" : "text-orange-900"}`}
                >
                  Location Verification
                </h3>
                <p
                  className={`text-sm ${propertyVerification.matches ? "text-green-800" : "text-orange-800"}`}
                >
                  {propertyVerification.message}
                </p>
                {!propertyVerification.matches && (
                  <p className="text-xs text-orange-700 mt-2">
                    This equipment belongs to a different property. Please
                    verify the location before performing maintenance.
                  </p>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* QR Code Card */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <QrCode className="h-5 w-5" />
            Machine QR Code
          </CardTitle>
          <CardDescription>
            Scan this QR code to quickly access this machine&apos;s details
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 sm:px-6">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:gap-6">
            <div
              ref={qrCodeRef}
              className="mx-auto shrink-0 rounded-lg border-2 border-border bg-card p-4 md:mx-0"
              style={{ display: "inline-block" }}
            >
              {machine?.machine_id && getMachineUrl() ? (
                <QRCode
                  value={getMachineUrl()}
                  size={100}
                  level="H"
                  fgColor="#1f2937"
                  bgColor="#ffffff"
                />
              ) : (
                <div className="w-[100px] h-[100px] flex items-center justify-center text-muted-foreground">
                  <BouncingDotsLoader size="md" />
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-4">
              <div>
                <p className="text-sm font-medium text-muted-foreground mb-2">
                  Machine Information
                </p>
                <div className="space-y-1 text-sm text-muted-foreground">
                  <p className="break-all">
                    <span className="font-medium">ID:</span>{" "}
                    {machine.machine_id}
                  </p>
                  <p className="break-words">
                    <span className="font-medium">Name:</span> {machine.name}
                  </p>
                  {machine.location && (
                    <p>
                      <span className="font-medium">Location:</span>{" "}
                      {machine.location}
                    </p>
                  )}
                </div>
              </div>
              <div>
                <p className="text-sm font-medium text-muted-foreground mb-2">
                  Quick Access URL
                </p>
                <p className="text-xs text-muted-foreground break-all font-mono bg-muted p-2 rounded-sm">
                  {getMachineUrl()}
                </p>
              </div>
              <div className="grid grid-cols-1 gap-2 pt-2 sm:flex">
                <Button
                  onClick={downloadQRCode}
                  variant="outline"
                  size="sm"
                  className="w-full items-center gap-2 sm:w-auto"
                >
                  <Download className="h-4 w-4" />
                  Download QR Code
                </Button>
                <Button
                  onClick={printQRCode}
                  variant="outline"
                  size="sm"
                  className="w-full items-center gap-2 sm:w-auto"
                >
                  <Printer className="h-4 w-4" />
                  Print QR Code
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Machine Details */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="h-5 w-5" />
            Machine Information
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 px-4 sm:px-6">
          {/* Machine Image */}
          {getMachineImageUrl() && (
            <div className="pb-4 border-b border-border">
              <p className="text-sm text-muted-foreground mb-3 flex items-center gap-1">
                <ImageIcon className="h-4 w-4" />
                Equipment Photo
              </p>
              <div className="w-full">
                <div className="relative aspect-video rounded-lg border-2 border-border bg-muted overflow-hidden">
                  <img
                    loading="lazy"
                    decoding="async"
                    src={getMachineImageUrl()!}
                    alt={`${machine.name} image`}
                    className="w-full h-full object-contain"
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
                  <div className="hidden w-full h-full items-center justify-center bg-blue-50 text-blue-600 absolute inset-0">
                    <Wrench className="h-16 w-16" />
                  </div>
                </div>
              </div>
            </div>
          )}

          {machine.description && (
            <div className="pb-4">
              <p className="text-sm text-muted-foreground mb-2">Description</p>
              <p className="text-foreground">{machine.description}</p>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 sm:gap-6">
            {machine.category && (
              <div>
                <p className="text-sm text-muted-foreground mb-1">Category</p>
                <Badge variant="secondary" className="text-sm">
                  {machine.category}
                </Badge>
              </div>
            )}

            {machine.group_id?.trim() && (
              <div className="min-w-0">
                <p className="text-sm text-muted-foreground mb-1">Group / System</p>
                <p className="break-words font-medium text-foreground">{machine.group_id}</p>
                <Link href={`/dashboard/machines?group=${encodeURIComponent(machine.group_id.trim())}`} className="mt-1 inline-block text-sm text-blue-600 underline">
                  View equipment in this group
                </Link>
              </div>
            )}

            {machine.brand && (
              <div>
                <p className="text-sm text-muted-foreground mb-1">Brand</p>
                <p className="font-medium text-foreground">{machine.brand}</p>
              </div>
            )}

            {machine.status && (
              <div>
                <p className="text-sm text-muted-foreground mb-1">Status</p>
                <Badge
                  className={
                    machine.status === "active"
                      ? "bg-green-100 text-green-800"
                      : machine.status === "maintenance"
                        ? "bg-yellow-100 text-yellow-800"
                        : machine.status === "repair"
                          ? "bg-orange-100 text-orange-800"
                          : machine.status === "inactive"
                            ? "bg-muted text-foreground"
                            : "bg-red-100 text-red-800"
                  }
                >
                  {machine.status.toUpperCase()}
                </Badge>
              </div>
            )}

            {machine.serial_number && (
              <div>
                <p className="text-sm text-muted-foreground mb-1">
                  Serial Number
                </p>
                <p className="break-all font-mono font-medium text-foreground">
                  {machine.serial_number}
                </p>
              </div>
            )}

            {machine.location && (
              <div>
                <p className="text-sm text-muted-foreground mb-1 flex items-center gap-1">
                  <MapPin className="h-4 w-4" />
                  Location
                </p>
                <p className="font-medium text-foreground">
                  {machine.location}
                </p>
              </div>
            )}

            {machine.property && (
              <div>
                <p className="text-sm text-muted-foreground mb-1 flex items-center gap-1">
                  <Building className="h-4 w-4" />
                  Property
                </p>
                <p className="font-medium text-foreground">
                  {machine.property.name}
                </p>
              </div>
            )}

            {machine.installation_date && (
              <div>
                <p className="text-sm text-muted-foreground mb-1 flex items-center gap-1">
                  <Calendar className="h-4 w-4" />
                  Installation Date
                </p>
                <p className="font-medium text-foreground">
                  {formatAppDate(machine.installation_date, undefined, { timeZone: appTimeZone })}
                </p>
              </div>
            )}

            {machine.last_maintenance_date && (
              <div>
                <p className="text-sm text-muted-foreground mb-1 flex items-center gap-1">
                  <Clock className="h-4 w-4" />
                  Last Maintenance
                </p>
                <p className="font-medium text-foreground">
                  {formatAppDate(machine.last_maintenance_date, undefined, { timeZone: appTimeZone })}
                </p>
              </div>
            )}
            <div>
              <p className="text-sm text-muted-foreground mb-1 flex items-center gap-1">
                <Calendar className="h-4 w-4" />
                Next PM due / PM ครั้งถัดไป
              </p>
              <p className="font-medium text-foreground">
                {machine.next_maintenance_date
                  ? formatAppDate(machine.next_maintenance_date, undefined, { timeZone: appTimeZone })
                  : "ยังไม่มีแผนหรือวันที่บำรุงรักษาสำหรับคำนวณ"}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* PM History */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <History className="h-5 w-5" />
            Preventive Maintenance History
          </CardTitle>
          <CardDescription>
            {pmHistory.length} maintenance record
            {pmHistory.length !== 1 ? "s" : ""} found
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 sm:px-6">
          {loadingHistory ? (
            <BouncingDotsLoader
              size="md"
              label="Loading maintenance history..."
              className="w-full py-12 text-muted-foreground"
            />
          ) : pmHistory.length === 0 ? (
            <div className="text-center py-12">
              <History className="h-16 w-16 text-muted-foreground mx-auto mb-4" />
              <p className="text-muted-foreground font-medium mb-2">
                No maintenance history found
              </p>
              <p className="text-sm text-muted-foreground">
                This machine has no preventive maintenance records yet
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {pmHistory.map((record) => (
                <div
                  key={record.pm_id}
                  className="rounded-lg border border-border p-3 transition-colors hover:bg-muted sm:p-4"
                >
                  <div className="flex flex-col lg:flex-row gap-4">
                    {/* Main Info */}
                    <div className="flex-1 space-y-3">
                      <div className="flex flex-col items-start gap-2 sm:flex-row sm:justify-between sm:gap-3">
                        <div className="min-w-0 flex-1">
                          <Link
                            href={`/dashboard/preventive-maintenance/${record.pm_id}`}
                            className="block break-words text-base font-semibold text-foreground transition-colors hover:text-blue-600 sm:text-lg"
                          >
                            {record.pmtitle || "Untitled Maintenance"}
                          </Link>
                          {record.procedure_template_name && (
                            <p className="text-sm text-muted-foreground mt-1">
                              Template: {record.procedure_template_name}
                            </p>
                          )}
                        </div>
                        <Badge
                          className={`shrink-0 ${getStatusColor(record.status)}`}
                        >
                          {record.status
                            ? record.status.replace("_", " ").toUpperCase()
                            : "SCHEDULED"}
                        </Badge>
                      </div>

                      {/* Details Grid */}
                      <div className="grid grid-cols-1 gap-3 text-sm min-[390px]:grid-cols-2 lg:grid-cols-4">
                        {record.pm_id && (
                          <div className="flex items-center gap-2">
                            <Hash className="h-4 w-4 text-muted-foreground shrink-0" />
                            <div>
                              <p className="text-xs text-muted-foreground">
                                PM ID
                              </p>
                              <Link
                                href={`/dashboard/preventive-maintenance/${record.pm_id}`}
                                className="break-all font-mono text-sm text-foreground transition-colors hover:text-blue-600 hover:underline"
                              >
                                {record.pm_id}
                              </Link>
                            </div>
                          </div>
                        )}
                        <div className="flex items-center gap-2">
                          <Calendar className="h-4 w-4 text-blue-500 shrink-0" />
                          <div>
                            <p className="text-xs text-muted-foreground">
                              Scheduled
                            </p>
                            <p className="font-medium text-foreground">
                              {formatAppDate(record.scheduled_date, undefined, { timeZone: appTimeZone })}
                            </p>
                          </div>
                        </div>

                        {record.completed_date && (
                          <div className="flex items-center gap-2">
                            <CheckCircle2 className="h-4 w-4 text-green-500 shrink-0" />
                            <div>
                              <p className="text-xs text-muted-foreground">
                                Completed
                              </p>
                              <p className="font-medium text-green-700">
                                {formatAppDate(record.completed_date, undefined, { timeZone: appTimeZone })}
                              </p>
                            </div>
                          </div>
                        )}

                        {record.created_by_details && (
                          <div className="flex items-center gap-2">
                            <Users className="h-4 w-4 text-purple-500 shrink-0" />
                            <div>
                              <p className="text-xs text-muted-foreground">
                                Created By
                              </p>
                              <p className="font-medium text-foreground">
                                {getUserDisplayName(record.created_by_details)}
                              </p>
                            </div>
                          </div>
                        )}
                      </div>

                      {record.notes && (
                        <div className="pt-2 border-t border-border">
                          <p className="text-xs text-muted-foreground mb-1">
                            Notes:
                          </p>
                          <p className="text-sm text-muted-foreground">
                            {record.notes}
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Timestamps */}
      {(machine.created_at || machine.updated_at) && (
        <Card>
          <CardContent className="pt-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm text-muted-foreground">
              {machine.created_at && (
                <div>
                  <p>
                    Created: {formatAppDateTime(machine.created_at, undefined, { timeZone: appTimeZone })}
                  </p>
                </div>
              )}
              {machine.updated_at && (
                <div>
                  <p>
                    Updated: {formatAppDateTime(machine.updated_at, undefined, { timeZone: appTimeZone })}
                  </p>
                </div>
              )}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
