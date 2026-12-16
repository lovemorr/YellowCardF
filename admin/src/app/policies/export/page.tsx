"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { DashboardLayout } from "@/components/dashboard-layout"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Progress } from "@/components/ui/progress"
import {
  getDashboardSummary,
  getMe,
  getPoliciesForExport,
  isUnauthorizedError,
  type QrExportPolicy,
} from "@/lib/api"
import {
  buildPoliciesCsvBlob,
  buildQrZip,
  triggerBlobDownload,
  type QrExportFormat,
} from "@/lib/qr"
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle,
  Download,
  FileCode2,
  FileSpreadsheet,
  Layers,
  Loader2,
  Package,
  Search,
  X,
} from "lucide-react"

const LIMIT_PRESETS = [
  { label: "All Matching", value: 0 },
  { label: "Latest 10", value: 10 },
  { label: "Latest 25", value: 25 },
  { label: "Latest 50", value: 50 },
  { label: "Latest 100", value: 100 },
  { label: "Latest 250", value: 250 },
] as const

const RESOLUTION_OPTIONS = [
  { label: "Print Crisp (~1000 px)", value: 1000 },
  { label: "Standard (~600 px)", value: 600 },
  { label: "Compact (~400 px)", value: 400 },
] as const

export default function ExportQRCodesPage() {
  const [policies, setPolicies] = useState<QrExportPolicy[]>([])
  const [prefixCounts, setPrefixCounts] = useState<{ name: string; count: number }[]>([])
  const [prefix, setPrefix] = useState<string>("ALL")
  const [search, setSearch] = useState<string>("")
  const [debouncedSearch, setDebouncedSearch] = useState<string>("")
  const [limit, setLimit] = useState<number>(0)
  const [resolution, setResolution] = useState<number>(1000)

  const [loadedKey, setLoadedKey] = useState("")
  const [exportingFormat, setExportingFormat] = useState<string | null>(null)
  const [progress, setProgress] = useState(0)
  const [progressText, setProgressText] = useState("")
  const [statusMessage, setStatusMessage] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const router = useRouter()

  const exportQueryKey = `${prefix}:${debouncedSearch}:${limit}`
  const loading = loadedKey !== exportQueryKey

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 250)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    let active = true
    Promise.all([getMe(), getDashboardSummary()])
      .then(([, summary]) => {
        if (!active) return
        setPrefixCounts(summary.prefixes || [])
      })
      .catch((err) => {
        if (!active) return
        if (isUnauthorizedError(err)) {
          router.push("/login")
          return
        }
        setError(err instanceof Error ? err.message : "Failed to load summary")
      })

    return () => {
      active = false
    }
  }, [router])

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    getPoliciesForExport(
      {
        prefix,
        search: debouncedSearch,
        limit: limit > 0 ? limit : undefined,
        fields: "qr",
      },
      controller.signal
    )
      .then((rows) => {
        if (!active) return
        setPolicies(rows as QrExportPolicy[])
        setError(null)
        setLoadedKey(exportQueryKey)
      })
      .catch((err) => {
        if ((err as Error).name === "AbortError" || !active) return
        if (isUnauthorizedError(err)) {
          router.push("/login")
          return
        }
        setError(err instanceof Error ? err.message : "Failed to load policies for export")
        setLoadedKey(exportQueryKey)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [prefix, debouncedSearch, limit, exportQueryKey, router])

  const handleQrZipExport = async (format: QrExportFormat) => {
    if (policies.length === 0) return
    const controller = new AbortController()
    abortRef.current = controller
    setExportingFormat(format)
    setProgress(0)
    setProgressText(`0 / ${policies.length}`)
    setStatusMessage(null)
    setError(null)

    const prefixLabel = prefix === "ALL" ? "all" : prefix.toLowerCase()

    try {
      const result = await buildQrZip(policies, {
        format,
        size: resolution,
        filenamePrefix: `qr-${prefixLabel}-${policies.length}`,
        signal: controller.signal,
        onProgress: (done, total, pct) => {
          setProgress(pct)
          setProgressText(`${done} / ${total}`)
        },
      })
      triggerBlobDownload(result.blob, result.filename)
      const mb = (result.blob.size / (1024 * 1024)).toFixed(2)
      setStatusMessage(
        `Ready! Exported ${result.count} QR codes (${mb} MB) in ${(result.durationMs / 1000).toFixed(2)}s.`
      )
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        setStatusMessage("Export cancelled.")
      } else {
        setError(err instanceof Error ? err.message : "Failed to build QR archive")
      }
    } finally {
      abortRef.current = null
      setExportingFormat(null)
    }
  }

  const handleCsvExport = async () => {
    setExportingFormat("csv")
    setStatusMessage(null)
    setError(null)
    try {
      const started = performance.now()
      const rows = (await getPoliciesForExport({
        prefix,
        search: debouncedSearch,
        limit: limit > 0 ? limit : undefined,
        fields: "export",
      })) as Record<string, unknown>[]
      const blob = buildPoliciesCsvBlob(rows)
      const prefixLabel = prefix === "ALL" ? "all" : prefix.toLowerCase()
      triggerBlobDownload(blob, `policies-${prefixLabel}-${rows.length}.csv`)
      const secs = ((performance.now() - started) / 1000).toFixed(2)
      setStatusMessage(`Exported ${rows.length} policy records to CSV in ${secs}s.`)
    } catch (err) {
      if (isUnauthorizedError(err)) {
        router.push("/login")
        return
      }
      setError(err instanceof Error ? err.message : "Failed to export CSV")
    } finally {
      setExportingFormat(null)
    }
  }

  const prefixButtons = ["ALL", ...prefixCounts.map((p) => p.name).filter((n) => n !== "XX")]

  return (
    <DashboardLayout title="Batch QR & Data Export">
      <div className="space-y-6 max-w-3xl">
        <Button variant="ghost" asChild className="gap-2 text-muted-foreground hover:text-foreground rounded-xl">
          <Link href="/policies">
            <ArrowLeft className="h-4 w-4" /> Back to Policies
          </Link>
        </Button>

        <Card className="border-border dark:border-slate-800/50 bg-card dark:bg-slate-900/50">
          <CardHeader>
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-xl bg-gradient-to-br from-emerald-500 to-teal-600 flex items-center justify-center shadow-lg shadow-emerald-500/20">
                <Package className="h-6 w-6 text-white" />
              </div>
              <div>
                <CardTitle className="text-lg font-semibold text-foreground">Batch QR & Policy Exporter</CardTitle>
                <CardDescription>
                  High-speed 1-bit PNG, vector SVG archives, and full CSV exports with custom filtering
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-6">
            {/* Filters */}
            <div className="space-y-4 rounded-xl border border-border dark:border-slate-800 bg-muted/30 dark:bg-slate-800/30 p-4">
              <div className="space-y-2">
                <Label className="text-xs font-medium text-muted-foreground">Country Prefix Filter</Label>
                <div className="flex flex-wrap gap-1.5">
                  {prefixButtons.map((pfx) => {
                    const count = prefixCounts.find((c) => c.name === pfx)?.count
                    return (
                      <button
                        key={pfx}
                        type="button"
                        onClick={() => setPrefix(pfx)}
                        disabled={exportingFormat !== null}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                          prefix === pfx
                            ? "bg-blue-500 text-white border-blue-500"
                            : "bg-card dark:bg-slate-900 text-muted-foreground border-border dark:border-slate-700 hover:text-foreground"
                        }`}
                      >
                        {pfx}
                        {count !== undefined ? ` (${count})` : ""}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <Label htmlFor="exportSearch" className="text-xs font-medium text-muted-foreground">
                    Filter by Keyword
                  </Label>
                  <div className="relative">
                    <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                    <Input
                      id="exportSearch"
                      placeholder="Customer, card #, reg..."
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      className="h-9 pl-8 pr-7 text-xs rounded-lg"
                    />
                    {search && (
                      <button
                        type="button"
                        onClick={() => setSearch("")}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        aria-label="Clear filter"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="batchLimit" className="text-xs font-medium text-muted-foreground">
                    Quantity Limit
                  </Label>
                  <select
                    id="batchLimit"
                    value={limit}
                    onChange={(e) => setLimit(Number(e.target.value))}
                    className="h-9 w-full px-2.5 text-xs rounded-lg border border-border dark:border-slate-700 bg-card dark:bg-slate-900 text-foreground"
                  >
                    {LIMIT_PRESETS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="pngResolution" className="text-xs font-medium text-muted-foreground">
                    PNG Resolution
                  </Label>
                  <select
                    id="pngResolution"
                    value={resolution}
                    onChange={(e) => setResolution(Number(e.target.value))}
                    className="h-9 w-full px-2.5 text-xs rounded-lg border border-border dark:border-slate-700 bg-card dark:bg-slate-900 text-foreground"
                  >
                    {RESOLUTION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            {/* Matching Count & Preview */}
            <div className="p-4 rounded-xl bg-muted/50 dark:bg-slate-800/50 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Matching Policies Ready</span>
                <span className="text-2xl font-bold text-foreground">
                  {loading ? "..." : policies.length}
                </span>
              </div>
              {!loading && policies.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {policies.slice(0, 6).map((p) => (
                    <Badge key={p.id} variant="outline" className="text-[11px] font-mono">
                      {p.yellow_card_number}
                    </Badge>
                  ))}
                  {policies.length > 6 && (
                    <span className="text-xs text-muted-foreground">
                      +{policies.length - 6} more
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Progress */}
            {exportingFormat && exportingFormat !== "csv" && (
              <div className="space-y-2 rounded-xl border border-blue-500/20 bg-blue-500/5 p-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted-foreground">
                    Building {exportingFormat.toUpperCase()} archive ({progressText})...
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="font-medium text-foreground">{progress}%</span>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => abortRef.current?.abort()}
                      className="h-6 px-2 text-xs text-red-500"
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
                <Progress value={progress} className="h-2" />
              </div>
            )}

            {/* Status / Error */}
            {error && (
              <div className="flex items-center gap-3 p-4 rounded-xl bg-red-500/10 border border-red-500/20 text-sm text-red-600 dark:text-red-400">
                <AlertCircle className="h-5 w-5 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {statusMessage && !exportingFormat && (
              <div className="flex items-center gap-3 p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                <CheckCircle className="h-5 w-5 text-emerald-500 shrink-0" />
                <span className="text-sm text-emerald-600 dark:text-emerald-400">{statusMessage}</span>
              </div>
            )}

            {/* Export Format Buttons */}
            <div className="grid sm:grid-cols-2 gap-3">
              <Button
                onClick={() => handleQrZipExport("png-transparent")}
                disabled={loading || exportingFormat !== null || policies.length === 0}
                className="h-auto py-4 bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 shadow-lg shadow-blue-500/25 rounded-xl"
              >
                <div className="flex flex-col items-center gap-1.5">
                  {exportingFormat === "png-transparent" ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <Layers className="h-5 w-5" />
                  )}
                  <span className="font-medium">Transparent PNG ZIP</span>
                  <span className="text-xs opacity-80">Best for CorelDRAW & overlays</span>
                </div>
              </Button>

              <Button
                onClick={() => handleQrZipExport("png-white")}
                disabled={loading || exportingFormat !== null || policies.length === 0}
                variant="outline"
                className="h-auto py-4 rounded-xl border-border dark:border-slate-700"
              >
                <div className="flex flex-col items-center gap-1.5">
                  {exportingFormat === "png-white" ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <Download className="h-5 w-5" />
                  )}
                  <span className="font-medium">White BG PNG ZIP</span>
                  <span className="text-xs text-muted-foreground">Crisp print-ready bitmaps</span>
                </div>
              </Button>

              <Button
                onClick={() => handleQrZipExport("svg")}
                disabled={loading || exportingFormat !== null || policies.length === 0}
                variant="outline"
                className="h-auto py-4 rounded-xl border-border dark:border-slate-700"
              >
                <div className="flex flex-col items-center gap-1.5">
                  {exportingFormat === "svg" ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <FileCode2 className="h-5 w-5" />
                  )}
                  <span className="font-medium">SVG Vector ZIP</span>
                  <span className="text-xs text-muted-foreground">Lossless vector graphics</span>
                </div>
              </Button>

              <Button
                onClick={handleCsvExport}
                disabled={loading || exportingFormat !== null || policies.length === 0}
                variant="outline"
                className="h-auto py-4 rounded-xl border-border dark:border-slate-700"
              >
                <div className="flex flex-col items-center gap-1.5">
                  {exportingFormat === "csv" ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="h-5 w-5" />
                  )}
                  <span className="font-medium">Policy Data CSV</span>
                  <span className="text-xs text-muted-foreground">Spreadsheet of matching fields</span>
                </div>
              </Button>
            </div>

            <p className="text-xs text-muted-foreground text-center">
              Files are named by Yellow Card number (e.g., ZM2009876.png / ZM2009876.svg) and zipped locally in ~1 second.
            </p>
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  )
}
