"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import dynamic from "next/dynamic"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { DashboardLayout } from "@/components/dashboard-layout"
import {
  getDashboardSummary,
  getMe,
  isUnauthorizedError,
  type DashboardSummary,
} from "@/lib/api"
import {
  Activity,
  AlertCircle,
  ArrowUpRight,
  Database,
  FilePlus2,
  FileStack,
  FileText,
  Globe2,
  Package,
  RefreshCw,
  TrendingUp,
} from "lucide-react"

function StatSkeleton() {
  return (
    <Card className="border-border dark:border-slate-800/50 bg-card dark:bg-slate-900/50">
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-10 w-10 rounded-xl" />
      </CardHeader>
      <CardContent>
        <Skeleton className="h-8 w-20 mb-2" />
        <Skeleton className="h-3 w-32" />
      </CardContent>
    </Card>
  )
}

function ChartSkeleton() {
  return (
    <Card className="border-border dark:border-slate-800/50 bg-card dark:bg-slate-900/50">
      <CardHeader>
        <Skeleton className="h-5 w-40" />
      </CardHeader>
      <CardContent>
        <div className="h-[200px] flex items-center justify-center">
          <Skeleton className="h-32 w-32 rounded-full" />
        </div>
      </CardContent>
    </Card>
  )
}

const DashboardCharts = dynamic(
  () => import("@/components/dashboard-charts").then((m) => m.DashboardCharts),
  {
    ssr: false,
    loading: () => (
      <>
        <ChartSkeleton />
        <ChartSkeleton />
        <ChartSkeleton />
      </>
    ),
  }
)

function RecentSkeleton() {
  return (
    <div className="space-y-3">
      {[1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="flex items-center gap-4 p-3 rounded-xl bg-muted/50 dark:bg-slate-800/30">
          <Skeleton className="h-12 w-12 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-24" />
          </div>
          <Skeleton className="h-4 w-40" />
        </div>
      ))}
    </div>
  )
}

export default function DashboardPage() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()
  const [refreshState, setRefreshState] = useState({ nonce: 0, force: false })
  const [loadedNonce, setLoadedNonce] = useState(-1)
  const loading = loadedNonce !== refreshState.nonce

  useEffect(() => {
    let active = true

    Promise.all([getMe(), getDashboardSummary(refreshState.force)])
      .then(([, data]) => {
        if (!active) return
        setSummary(data)
        setError(null)
        setLoadedNonce(refreshState.nonce)
      })
      .catch((err) => {
        if (!active) return
        if (isUnauthorizedError(err)) {
          router.push("/login")
          return
        }
        setError(err instanceof Error ? err.message : "Failed to load dashboard summary")
        setLoadedNonce(refreshState.nonce)
      })

    return () => {
      active = false
    }
  }, [refreshState, router])

  const triggerRefresh = useCallback(() => {
    setError(null)
    setRefreshState((prev) => ({ nonce: prev.nonce + 1, force: true }))
  }, [])

  const {
    totalPolicies,
    recentPolicies,
    zmPolicies,
    zwPolicies,
    thisMonthCount,
    monthTrendDesc,
    pieData,
    barData,
    monthlyData,
  } = useMemo(() => {
    const total = summary?.total ?? 0
    const prefixes = summary?.prefixes ?? []
    const prefixMap = new Map(prefixes.map((p) => [p.name, p.count]))

    const zm = prefixMap.get("ZM") ?? 0
    const zw = prefixMap.get("ZW") ?? 0
    const tz = prefixMap.get("TZ") ?? 0
    const other = Math.max(0, total - zm - zw - tz)

    const pie = [
      { name: "Zambia", value: zm, color: "#3b82f6" },
      { name: "Zimbabwe", value: zw, color: "#6366f1" },
      { name: "Tanzania", value: tz, color: "#8b5cf6" },
      { name: "Other", value: other, color: "#1e40af" },
    ].filter((d) => d.value > 0)

    const bar = [...prefixes].sort((a, b) => b.count - a.count).slice(0, 6)

    const monthly =
      summary?.monthly && summary.monthly.length > 0
        ? summary.monthly.map((m) => ({ month: m.month, policies: m.policies }))
        : [
            { month: "Jul", policies: 0 },
            { month: "Aug", policies: 0 },
            { month: "Sep", policies: 0 },
            { month: "Oct", policies: 0 },
            { month: "Nov", policies: 0 },
            { month: "Dec", policies: 0 },
          ]

    const cur = summary?.thisMonth ?? (monthly.length > 0 ? monthly[monthly.length - 1].policies : 0)
    const prev = summary?.lastMonth ?? (monthly.length > 1 ? monthly[monthly.length - 2].policies : 0)
    let trendLabel = "No prior month data"
    if (prev > 0) {
      const pct = Math.round(((cur - prev) / prev) * 100)
      trendLabel = `${pct >= 0 ? "+" : ""}${pct}% vs last month (${prev})`
    } else if (cur > 0) {
      trendLabel = `${cur} issued this month`
    }

    return {
      totalPolicies: total,
      recentPolicies: summary?.recent ?? [],
      zmPolicies: zm,
      zwPolicies: zw,
      thisMonthCount: cur,
      monthTrendDesc: trendLabel,
      pieData: pie,
      barData: bar,
      monthlyData: monthly,
    }
  }, [summary])

  const stats = [
    {
      title: "Total Policies",
      value: totalPolicies,
      description: "All registered policies",
      icon: Database,
      gradient: "from-blue-500 to-blue-600",
      shadow: "shadow-blue-500/20",
    },
    {
      title: "Zambian (ZM)",
      value: zmPolicies,
      description: "ZM prefix policies",
      icon: Globe2,
      gradient: "from-indigo-500 to-indigo-600",
      shadow: "shadow-indigo-500/20",
    },
    {
      title: "Zimbabwean (ZW)",
      value: zwPolicies,
      description: "ZW prefix policies",
      icon: Activity,
      gradient: "from-violet-500 to-violet-600",
      shadow: "shadow-violet-500/20",
    },
    {
      title: "This Month",
      value: thisMonthCount,
      description: monthTrendDesc,
      icon: TrendingUp,
      gradient: "from-cyan-500 to-cyan-600",
      shadow: "shadow-cyan-500/20",
    },
  ]

  return (
    <DashboardLayout title="Dashboard">
      <div className="space-y-6">
        {/* Quick Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              asChild
              className="h-9 bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 shadow-md shadow-blue-500/20 rounded-xl text-xs"
            >
              <Link href="/policies/new">
                <FilePlus2 className="mr-1.5 h-3.5 w-3.5" /> Add Policy
              </Link>
            </Button>
            <Button variant="outline" asChild className="h-9 rounded-xl text-xs">
              <Link href="/policies">
                <FileStack className="mr-1.5 h-3.5 w-3.5" /> Manage Policies
              </Link>
            </Button>
            <Button variant="outline" asChild className="h-9 rounded-xl text-xs">
              <Link href="/policies/export">
                <Package className="mr-1.5 h-3.5 w-3.5" /> Batch QR Export
              </Link>
            </Button>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={triggerRefresh}
            disabled={loading}
            className="h-9 rounded-xl text-xs gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </Button>
        </div>

        {/* Error Alert */}
        {error && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            <Button size="sm" variant="outline" onClick={triggerRefresh} className="h-7 text-xs rounded-lg">
              Retry
            </Button>
          </div>
        )}

        {/* Stats Grid */}
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4">
          {loading ? (
            <>
              <StatSkeleton />
              <StatSkeleton />
              <StatSkeleton />
              <StatSkeleton />
            </>
          ) : (
            stats.map((stat) => (
              <Card
                key={stat.title}
                className="border-border dark:border-slate-800/50 bg-card dark:bg-slate-900/50 hover:bg-accent/50 dark:hover:bg-slate-900/80 transition-colors duration-200 hover:shadow-lg group"
              >
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <CardTitle className="text-sm font-medium text-muted-foreground">{stat.title}</CardTitle>
                  <div className={`rounded-xl p-2.5 bg-gradient-to-br ${stat.gradient} shadow-lg ${stat.shadow} group-hover:scale-105 transition-transform duration-200`}>
                    <stat.icon className="h-4 w-4 text-white" />
                  </div>
                </CardHeader>
                <CardContent>
                  <div className="text-3xl font-bold tracking-tight text-foreground">{stat.value}</div>
                  <p className="text-xs text-muted-foreground mt-1">{stat.description}</p>
                </CardContent>
              </Card>
            ))
          )}
        </div>

        {/* Charts Row */}
        <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
          {loading ? (
            <>
              <ChartSkeleton />
              <ChartSkeleton />
              <ChartSkeleton />
            </>
          ) : (
            <DashboardCharts pieData={pieData} barData={barData} monthlyData={monthlyData} />
          )}
        </div>

        {/* Recent Policies */}
        <Card className="border-border dark:border-slate-800/50 bg-card dark:bg-slate-900/50">
          <CardHeader className="flex flex-row items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-500/20">
                <FileText className="h-4 w-4 text-white" />
              </div>
              <CardTitle className="text-lg font-semibold text-foreground">Recent Policies</CardTitle>
            </div>
            <Link
              href="/policies"
              className="flex items-center gap-1 text-sm text-blue-500 hover:text-blue-600 dark:text-blue-400 dark:hover:text-blue-300 transition-colors group"
            >
              View all <ArrowUpRight className="h-4 w-4 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 transition-transform" />
            </Link>
          </CardHeader>
          <CardContent>
            {loading ? (
              <RecentSkeleton />
            ) : recentPolicies.length === 0 ? (
              <p className="text-center py-8 text-muted-foreground">No policies found</p>
            ) : (
              <div className="space-y-2">
                {recentPolicies.map((policy) => (
                  <Link
                    key={policy.id}
                    href={`/policies/${policy.id}/view`}
                    prefetch={false}
                    className="flex items-center justify-between p-3 rounded-xl bg-muted/50 dark:bg-slate-800/30 hover:bg-muted dark:hover:bg-slate-800/50 transition-colors duration-200 group"
                  >
                    <div className="flex items-center gap-4">
                      <div
                        className={`h-12 w-12 rounded-xl flex items-center justify-center text-sm font-bold shadow-lg transition-transform group-hover:scale-105 ${
                          policy.yellow_card_number?.startsWith("ZM")
                            ? "bg-gradient-to-br from-blue-500 to-blue-600 text-white shadow-blue-500/20"
                            : policy.yellow_card_number?.startsWith("ZW")
                            ? "bg-gradient-to-br from-indigo-500 to-indigo-600 text-white shadow-indigo-500/20"
                            : "bg-gradient-to-br from-violet-500 to-violet-600 text-white shadow-violet-500/20"
                        }`}
                      >
                        {policy.yellow_card_number?.substring(0, 2)}
                      </div>
                      <div>
                        <p className="font-semibold text-foreground">{policy.yellow_card_number}</p>
                        <p className="text-sm text-muted-foreground">{policy.customer_name || "N/A"}</p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-sm text-muted-foreground">
                        {policy.valid_from} <span className="text-muted-foreground/50">→</span> {policy.valid_upto}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  )
}
