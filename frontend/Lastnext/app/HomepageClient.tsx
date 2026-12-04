"use client";

import React from "react";
import Link from "next/link";
import { useSessionGuard } from "@/app/lib/hooks/useSessionGuard";
import {
  Building,
  Wrench,
  Shield,
  Users,
  BarChart3,
  CheckCircle,
  ArrowRight,
  Play,
  Zap,
} from "lucide-react";
import { Button } from "@/app/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/app/components/ui/card";
import { getDisplayName } from "@/app/lib/utils/display-name";
import { relatedMarketingLinks } from "@/app/lib/marketing-pages";
import { ProductEvidence } from "@/app/components/marketing/ProductEvidence";
import { PublicAnalytics } from "@/app/components/marketing/PublicAnalytics";
import { Logo } from "@/app/components/branding/Logo";
import { FooterSocialLinks } from "@/app/components/marketing/FooterSocialLinks";
import { useT } from "@/app/lib/i18n/LocaleProvider";

const features = [
  {
    icon: Building,
    iconClass: "text-blue-600 bg-blue-50",
    title: "Property Management",
    description:
      "Manage multiple properties and facilities from a single, unified workspace.",
  },
  {
    icon: Wrench,
    iconClass: "text-emerald-600 bg-emerald-50",
    title: "Preventive Maintenance",
    description:
      "Schedule and track maintenance tasks before issues become costly breakdowns.",
  },
  {
    icon: Shield,
    iconClass: "text-purple-600 bg-purple-50",
    title: "Security & Access",
    description:
      "Control access to property data with user roles and permissions.",
  },
  {
    icon: Users,
    iconClass: "text-orange-600 bg-orange-50",
    title: "Team Collaboration",
    description:
      "Coordinate technicians and managers with work-order status, notes and photos.",
  },
  {
    icon: BarChart3,
    iconClass: "text-rose-600 bg-rose-50",
    title: "Analytics & Reporting",
    description: "Review work order status, preventive maintenance and technician activity.",
  },
  {
    icon: CheckCircle,
    iconClass: "text-teal-600 bg-teal-50",
    title: "Maintenance Evidence",
    description:
      "Keep before-and-after photos, notes and job status together for review.",
  },
];

const benefits = [
  "Track work orders by property, room and equipment",
  "Plan preventive maintenance with recurring schedules",
  "Keep before-and-after photos with each work order",
  "Review technician assignments and job status",
  "Use maintenance history to prepare engineering reports",
  "Update work from a phone, tablet or desktop",
];

export default function HomepageClient() {
  const t = useT();
  const { isAuthenticated, user } = useSessionGuard({
    requireAuth: false,
    showToast: false,
  });
  const demoHref = "/demo";

  return (
    <div className="min-h-screen bg-[var(--pcms-app-bg)]">
      {/* Navigation */}
      <nav className="sticky top-0 z-50 border-b border-[var(--pcms-border)] bg-white/90 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
          <Link
            href="/"
            className="flex items-center gap-2 focus:outline-hidden focus-visible:ring-2 focus-visible:ring-blue-500 rounded-md"
          >
            <Logo variant="horizontal" markClassName="size-9" />
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            <Button
              variant="ghost"
              size="sm"
              asChild
              className="hidden md:inline-flex"
            >
              <Link href={demoHref} data-conversion="walkthrough_open" data-location="navigation">
                <Play className="mr-1.5 h-4 w-4" />
                Live Demo
              </Link>
            </Button>
            <Button variant="ghost" size="sm" asChild>
              <Link href="/pricing/" data-conversion="pricing_click" data-location="navigation">{t("nav.pricing")}</Link>
            </Button>
            {isAuthenticated ? (
              <>
                <span className="hidden text-sm text-slate-600 sm:block">
                  Welcome back, {getDisplayName(user, "User")}
                </span>
                <Button asChild size="sm">
                  <Link href="/dashboard">
                    Dashboard
                    <ArrowRight className="ml-1.5 h-4 w-4" />
                  </Link>
                </Button>
              </>
            ) : (
              <>
                <Button
                  variant="ghost"
                  size="sm"
                  asChild
                  className="hidden sm:inline-flex"
                >
                  <Link href="/auth/login">Sign In</Link>
                </Button>
                <Button size="sm" asChild>
                  <Link href="/auth/register" data-conversion="trial_signup_click" data-location="navigation">Get Started</Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </nav>

      {/* Hero Section */}
      <section className="px-4 py-14 sm:px-6 sm:py-18 lg:px-8 lg:py-20">
        <div className="mx-auto max-w-5xl text-center">
          <span className="mb-6 inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-white/85 px-3 py-1.5 text-xs font-semibold text-blue-800 shadow-[var(--pcms-shadow-sm)] sm:text-sm">
            <Zap className="h-3.5 w-3.5" />
            Work orders, preventive maintenance and engineering reports
          </span>

          <p className="mb-3 text-sm font-semibold uppercase tracking-wider text-[var(--pcms-primary-strong)]">
            StayMaint
          </p>
          <h1 className="mb-6 text-balance text-4xl font-bold leading-tight text-[var(--pcms-text)] sm:text-5xl lg:text-6xl">
            Hotel Maintenance Management Software for Engineering Teams
          </h1>

          <p className="mx-auto mb-10 max-w-2xl text-balance text-base text-[var(--pcms-text-muted)] sm:text-lg lg:text-xl">
            Manage work orders, preventive maintenance, assets, rooms,
            technicians and engineering reports in one platform.
          </p>

          <div className="flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
            {isAuthenticated ? (
              <Button size="lg" asChild className="text-base">
                <Link href="/dashboard">
                  Continue to Dashboard
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
            ) : (
              <>
                <Button size="lg" asChild className="text-base">
                  <Link href="/auth/register" data-conversion="trial_signup_click" data-location="hero">
                    Start Free Trial
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Link>
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  asChild
                  className="text-base"
                >
                  <Link href={demoHref} data-conversion="walkthrough_open" data-location="hero">
                    <Play className="mr-2 h-4 w-4" />
                    Try Live Demo
                  </Link>
                </Button>
              </>
            )}
          </div>

          {/* Trust strip */}
          <div className="mt-12 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-xs text-slate-500 sm:text-sm">
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle className="h-4 w-4 text-emerald-500" />
              Public demo available without login
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle className="h-4 w-4 text-emerald-500" />
              Explore the workflow before rollout
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CheckCircle className="h-4 w-4 text-emerald-500" />
              Mobile-first
            </span>
          </div>
        </div>
      </section>

      {/* Features Section */}
      <section
        id="features"
        className="px-4 py-14 sm:px-6 sm:py-18 lg:px-8 lg:py-20"
      >
        <div className="mx-auto max-w-7xl">
          <div className="mb-12 text-center sm:mb-16">
            <h2 className="mb-4 text-balance text-3xl font-bold text-[var(--pcms-text)] sm:text-4xl">
              Everything you need for hotel engineering management
            </h2>
            <p className="mx-auto max-w-2xl text-balance text-base text-[var(--pcms-text-muted)] sm:text-lg">
              From preventive maintenance to team coordination, StayMaint
              has the tools your engineering team needs every day.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 sm:gap-6 lg:grid-cols-3">
            {features.map((feature) => {
              const Icon = feature.icon;
              return (
                <Card
                  key={feature.title}
                  className="border border-[var(--pcms-border)] transition-all duration-200 hover:border-slate-300 hover:shadow-[var(--pcms-shadow)]"
                >
                  <CardHeader>
                    <div
                      className={`pcms-icon-box mb-3 rounded-xl ${feature.iconClass}`}
                    >
                      <Icon aria-hidden="true" />
                    </div>
                    <CardTitle className="text-lg sm:text-xl">
                      {feature.title}
                    </CardTitle>
                  </CardHeader>
                  <CardContent>
                    <p className="text-sm leading-relaxed text-slate-600 sm:text-base">
                      {feature.description}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      {/* Benefits Section */}
      <section
        id="demo"
        className="px-4 py-14 sm:px-6 sm:py-18 lg:px-8 lg:py-20"
      >
        <div className="mx-auto max-w-7xl">
          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-2 lg:gap-16">
            <div>
              <h2 className="mb-5 text-balance text-3xl font-bold text-[var(--pcms-text)] sm:text-4xl">
                Transform your hotel engineering operations
              </h2>
              <p className="mb-8 text-balance text-base text-[var(--pcms-text-muted)] sm:text-lg">
                Bring work orders, preventive maintenance and equipment records
                together so your team can review the work behind each report.
              </p>

              <ul className="space-y-3">
                {benefits.map((benefit) => (
                  <li
                    key={benefit}
                    className="flex items-start gap-3 text-slate-700"
                  >
                    <CheckCircle
                      className="mt-0.5 h-5 w-5 shrink-0 text-emerald-500"
                      aria-hidden
                    />
                    <span className="text-sm sm:text-base">{benefit}</span>
                  </li>
                ))}
              </ul>
            </div>

            <Card className="overflow-hidden border border-[var(--pcms-border)] bg-[var(--pcms-primary)] text-white shadow-[var(--pcms-shadow)]">
              <CardContent className="p-8 sm:p-10">
                <Play className="mx-auto mb-4 h-10 w-10 sm:h-12 sm:w-12" aria-hidden />
                <h3 className="mb-2 text-center text-xl font-bold sm:text-2xl">
                  Explore a sample hotel workflow
                </h3>
                <p className="mb-8 text-center text-sm text-blue-100 sm:text-base">
                  This interactive walkthrough uses sample hotel data. Explore
                  work orders, photo evidence and reports before setting up your own property.
                </p>
                <ol className="space-y-3 text-base text-blue-50">
                  <li>Open a sample work order and review its location and priority.</li>
                  <li>Follow job status, technician notes and photo evidence.</li>
                  <li>Review the sample maintenance report.</li>
                </ol>
                <div className="mt-7 flex flex-wrap gap-3">
                  <Button variant="secondary" asChild>
                    <Link href="/demo/jobs">Explore demo jobs</Link>
                  </Button>
                  <Button variant="secondary" asChild>
                    <Link href="/demo/report">View sample report</Link>
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      </section>

      {/* CTA Section */}
      <section className="bg-slate-900 px-4 py-16 sm:px-6 sm:py-20 lg:px-8">
        <div className="mx-auto max-w-4xl text-center">
          <h2 className="mb-4 text-balance text-3xl font-bold tracking-tight text-white sm:text-4xl">
            Ready to get started?
          </h2>
          <p className="mb-8 text-balance text-base text-slate-300 sm:text-lg">
            Explore the demo, review the plans, or discuss your hotel’s
            maintenance workflow with our team.
          </p>

          <div className="flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
            {isAuthenticated ? (
              <Button size="lg" variant="secondary" asChild>
                <Link href="/dashboard">
                  Go to Dashboard
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Link>
              </Button>
            ) : (
              <>
                <Button size="lg" variant="secondary" asChild>
                  <Link href="/auth/register" data-conversion="trial_signup_click" data-location="footer">
                    Start Free Trial
                    <ArrowRight className="ml-2 h-4 w-4" />
                  </Link>
                </Button>
                <Button
                  size="lg"
                  variant="outline"
                  asChild
                  className="border-slate-600 bg-transparent text-white hover:bg-white/10"
                >
                  <Link href="/auth/login">Sign In</Link>
                </Button>
              </>
            )}
          </div>
        </div>
      </section>

      <ProductEvidence locale="en" />
      <section className="mx-auto max-w-5xl space-y-4 px-4 py-12"><h2 className="text-2xl font-semibold">Build a repeatable hotel maintenance process</h2><p>Start with the <Link className="text-primary underline" href="/knowledge/">hotel engineering knowledge hub</Link> for maintenance plans, work-order handovers and KPI definitions. Then explore the <Link className="text-primary underline" href="/hotel-maintenance-software/">daily hotel maintenance software workflow</Link> or <Link className="text-primary underline" href="/hotel-cmms/">connected hotel CMMS records</Link>.</p><Link className="inline-flex min-h-11 items-center rounded-md bg-primary px-5 font-semibold text-primary-foreground" href="/contact/?intent=demo" data-conversion="demo_request_click" data-location="body">Request a Free Demo</Link></section>
      <PublicAnalytics locale="en" />
      {/* Footer */}
      <footer className="bg-slate-900 px-4 py-12 text-slate-400 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl">
          <div className="grid grid-cols-2 gap-8 md:grid-cols-4">
            <div className="col-span-2 md:col-span-1">
              <div className="mb-4 flex items-center gap-2">
                <Logo
                  variant="horizontal"
                  tone="light"
                  markClassName="size-7"
                />
              </div>
              <p className="text-sm leading-relaxed">
                The complete hotel engineering and maintenance solution for
                modern hotels.
              </p>
              <FooterSocialLinks
                facebookUrl="https://www.facebook.com/staymaint"
                youtubeUrl="https://www.youtube.com/channel/UCej1SgnIzPCz-xZIdn2G5Vg"
              />
            </div>

            <div>
              <h4 className="mb-4 text-sm font-semibold uppercase tracking-wide text-white">
                Product
              </h4>
              <ul className="space-y-2 text-sm">
                <li>
                  <Link href="#features" className="hover:text-white">
                    Features
                  </Link>
                </li>
                <li>
                  <Link href="/pricing/" className="hover:text-white">
                    {t("nav.pricing")}
                  </Link>
                </li>
                <li>
                  <Link href={demoHref} className="hover:text-white">
                    Live Demo
                  </Link>
                </li>
              </ul>
            </div>

            <div>
              <h4 className="mb-4 text-sm font-semibold uppercase tracking-wide text-white">
                Solutions
              </h4>
              <ul className="space-y-2 text-sm">
                {relatedMarketingLinks.slice(0, 5).map((link) => (
                  <li key={link.href}>
                    <Link href={link.href.endsWith("/") ? link.href : `${link.href}/`} className="hover:text-white">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <h4 className="mb-4 text-sm font-semibold uppercase tracking-wide text-white">
                Support
              </h4>
              <ul className="space-y-2 text-sm">
                <li>
                  <Link href="/contact/" className="hover:text-white">
                    {t("contact.title")}
                  </Link>
                </li>
                {relatedMarketingLinks.slice(5).map((link) => (
                  <li key={link.href}>
                    <Link href={link.href.endsWith("/") ? link.href : `${link.href}/`} className="hover:text-white">
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          <div className="mt-10 border-t border-slate-800 pt-6 text-center text-xs sm:text-sm">
            <p>
              &copy; {new Date().getFullYear()} StayMaint. All rights
              reserved.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
