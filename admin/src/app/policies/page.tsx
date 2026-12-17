"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { DashboardLayout } from "@/components/dashboard-layout"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Progress } from "@/components/ui/progress"
import { Skeleton } from "@/components/ui/skeleton"
import {
  deletePoliciesBatch,
  deletePolicy,
  getMe,
  getPoliciesForExport,
  getPoliciesPaginated,
  isUnauthorizedError,
  type PolicyListItem,
  type QrExportPolicy,
} from "@/lib/api"
import {
  buildPoliciesCsvBlob,
  buildQrZip,
  DEFAULT_VERIFY_URL,
  downloadQrPng,
  downloadQrSvg,
  getVerifyUrl,
  triggerBlobDownload,
  type QrExportFormat,
} from "@/lib/qr"
import {
  AlertCircle,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Copy,
  Download,
  Eye,
  FileCode2,
  FileSpreadsheet,
  FileStack,
  Layers,
  Loader2,
  Package,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  Search,
  Trash2,
  X,
} from "lucide-react"

const PREFIX_FILTERS = ["ALL", "ZM", "ZW", "TZ", "MW"] as const
const PAGE_SIZES = [25, 50, 100] as const

function TableSkeleton() {
  return (
    <div className="space-y-3 p-2">
      {[1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="flex items-center gap-4 p-3">
          <Skeleton className="h-4 w-4 rounded" />
          <Skeleton className="h-6 w-28" />
          <Skeleton className="h-4 w-36 flex-1" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-32" />
        </div>
      ))}
    </div>
  )
}

export default function PoliciesPage() {
  const [policies, setPolicies] = useState<PolicyListItem[]>([])
  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [prefix, setPrefix] = useState<string>("ALL")
  const [sort, setSort] = useState<string>("newest")
  const [pageSize, setPageSize] = useState<number>(25)
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [forceNextFetch, setForceNextFetch] = useState(false)
  const [loadedKey, setLoadedKey] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [downloadingQR, setDownloadingQR] = useState<number | null>(null)
  const [copiedId, setCopiedId] = useState<number | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)

  // Persistent multi-page selection map keyed by policy ID
  const [selectedMap, setSelectedMap] = useState<Map<number, QrExportPolicy>>(() => new Map())
  const [selectingAllFiltered, setSelectingAllFiltered] = useState(false)

  // Batch export / delete state
  const [batchBusy, setBatchBusy] = useState<string | null>(null)
  const [batchProgress, setBatchProgress] = useState(0)
  const [batchMessage, setBatchMessage] = useState<string | null>(null)
  const batchAbortRef = useRef<AbortController | null>(null)

  const router = useRouter()

  const requestKey = `${page}:${pageSize}:${prefix}:${sort}:${debouncedSearch}:${refreshNonce}`
  const loading = loadedKey !== requestKey

  useEffect(() => {
    getMe().catch((err) => {
      if (isUnauthorizedError(err)) {
        router.push("/login")
      }
    })
  }, [router])

  useEffect(() => {
    const timer = setTimeout(() => {
      setPage(1)
      setDebouncedSearch(search)
    }, 250)
    return () => clearTimeout(timer)
  }, [search])

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    getPoliciesPaginated(
      {
        page,
        limit: pageSize,
        search: debouncedSearch,
        prefix,
        sort,
        force: forceNextFetch,
      },
      controller.signal
    )
      .then((data) => {
        if (!active) return
        const nextTotalPages = Math.max(1, data.totalPages || 1)
        if (page > nextTotalPages) {
          setPage(nextTotalPages)
          return
        }
        setPolicies(data.items)
        setTotal(data.total)
        setTotalPages(data.totalPages)
        setError(null)
        setForceNextFetch(false)
        setLoadedKey(requestKey)
      })
      .catch((err) => {
        if ((err as Error).name === "AbortError") return
        if (!active) return
        if (isUnauthorizedError(err)) {
          router.push("/login")
          return
        }
        setForceNextFetch(false)
        setError(err instanceof Error ? err.message : "Failed to load policies")
        setLoadedKey(requestKey)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [page, pageSize, prefix, sort, debouncedSearch, requestKey, forceNextFetch, router])

  const selectedList = useMemo(() => Array.from(selectedMap.values()), [selectedMap])
  const selectedIds = useMemo(() => selectedList.map((p) => p.id), [selectedList])
  const allCurrentPageSelected =
    policies.length > 0 && policies.every((p) => selectedMap.has(p.id))

  const toggleRowSelection = useCallback((policy: PolicyListItem) => {
    setSelectedMap((prev) => {
      const next = new Map(prev)
      if (next.has(policy.id)) {
        next.delete(policy.id)
      } else {
        next.set(policy.id, {
          id: policy.id,
          yellow_card_number: policy.yellow_card_number,
          customer_name: policy.customer_name,
          vehicle_reg_number: policy.vehicle_reg_number,
          valid_from: policy.valid_from,
          valid_upto: policy.valid_upto,
        })
      }
      return next
    })
  }, [])

  const toggleCurrentPageSelection = useCallback(() => {
    setSelectedMap((prev) => {
      const next = new Map(prev)
      if (allCurrentPageSelected) {
        policies.forEach((p) => next.delete(p.id))
      } else {
        policies.forEach((p) => {
          next.set(p.id, {
            id: p.id,
            yellow_card_number: p.yellow_card_number,
            customer_name: p.customer_name,
            vehicle_reg_number: p.vehicle_reg_number,
            valid_from: p.valid_from,
            valid_upto: p.valid_upto,
          })
        })
      }
      return next
    })
  }, [allCurrentPageSelected, policies])

  const handleSelectAllMatching = async () => {
    setSelectingAllFiltered(true)
    setError(null)
    try {
      const rows = (await getPoliciesForExport({
        prefix,
        search: debouncedSearch,
        limit: Math.min(total || 5000, 5000),
        fields: "qr",
      })) as QrExportPolicy[]
      setSelectedMap((prev) => {
        const next = new Map(prev)
        rows.forEach((r) => next.set(r.id, r))
        return next
      })
      setBatchMessage(`Selected ${rows.length} matching policies`)
    } catch (err) {
      if (isUnauthorizedError(err)) {
        router.push("/login")
        return
      }
      setError(err instanceof Error ? err.message : "Failed to select matching policies")
    } finally {
      setSelectingAllFiltered(false)
    }
  }

  const clearSelection = () => {
    setSelectedMap(new Map())
    setBatchMessage(null)
  }

  const handleDelete = async (id: number, cardNo: string) => {
    if (!confirm(`Delete policy ${cardNo}? This action cannot be undone.`)) return
    setDeletingId(id)
    setError(null)
    try {
      await deletePolicy(id)
      setSelectedMap((prev) => {
        const next = new Map(prev)
        next.delete(id)
        return next
      })
      setForceNextFetch(true)
      setRefreshNonce((n) => n + 1)
    } catch (err) {
      if (isUnauthorizedError(err)) {
        router.push("/login")
        return
      }
      setError(err instanceof Error ? err.message : "Failed to delete policy")
    } finally {
      setDeletingId(null)
    }
  }

  const handleDownloadQR = async (yellowCardNumber: string, id: number, mode: "transparent" | "white" | "svg" = "transparent") => {
    setDownloadingQR(id)
    setError(null)
    try {
      if (mode === "svg") {
        downloadQrSvg(yellowCardNumber, { transparent: true })
      } else {
        await downloadQrPng(yellowCardNumber, {
          transparent: mode === "transparent",
          suffix: mode === "transparent" ? "" : "-white",
        })
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate QR code")
    } finally {
      setDownloadingQR(null)
    }
  }

  const handleCopyVerifyUrl = async (yellowCardNumber: string, id: number) => {
    try {
      await navigator.clipboard.writeText(getVerifyUrl(yellowCardNumber, DEFAULT_VERIFY_URL))
      setCopiedId(id)
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500)
    } catch {
      // Ignore clipboard failure
    }
  }

  const handleBatchQrZip = async (format: QrExportFormat) => {
    if (selectedList.length === 0) return
    const controller = new AbortController()
    batchAbortRef.current = controller
    setBatchBusy(format)
    setBatchProgress(0)
    setBatchMessage(null)
    setError(null)

    try {
      const result = await buildQrZip(selectedList, {
        format,
        filenamePrefix: `selected-${selectedList.length}-qr`,
        signal: controller.signal,
        onProgress: (_done, _total, pct) => setBatchProgress(pct),
      })
      triggerBlobDownload(result.blob, result.filename)
      setBatchMessage(
        `Downloaded ${result.count} QR code${result.count === 1 ? "" : "s"} in ${(result.durationMs / 1000).toFixed(2)}s`
      )
    } catch (err) {
      if ((err as Error).name === "AbortError") {
        setBatchMessage("Batch export cancelled")
      } else {
        setError(err instanceof Error ? err.message : "Batch QR download failed")
      }
    } finally {
      batchAbortRef.current = null
      setBatchBusy(null)
    }
  }

  const handleBatchCsv = async () => {
    if (selectedIds.length === 0) return
    setBatchBusy("csv")
    setBatchMessage(null)
    setError(null)
    try {
      const rows = (await getPoliciesForExport({
        ids: selectedIds,
        fields: "export",
      })) as Record<string, unknown>[]
      const blob = buildPoliciesCsvBlob(rows)
      triggerBlobDownload(blob, `policies-selected-${rows.length}.csv`)
      setBatchMessage(`Exported CSV for ${rows.length} selected polic${rows.length === 1 ? "y" : "ies"}`)
    } catch (err) {
      if (isUnauthorizedError(err)) {
        router.push("/login")
        return
      }
      setError(err instanceof Error ? err.message : "Failed to export CSV")
    } finally {
      setBatchBusy(null)
    }
  }

  const handleBatchDelete = async () => {
    if (selectedIds.length === 0) return
    if (
      !confirm(
        `Delete ${selectedIds.length} selected polic${selectedIds.length === 1 ? "y" : "ies"}? This action cannot be undone.`
      )
    ) {
      return
    }
    setBatchBusy("delete")
    setBatchMessage(null)
    setError(null)
    try {
      const res = await deletePoliciesBatch(selectedIds)
      setSelectedMap(new Map())
      setForceNextFetch(true)
      setRefreshNonce((n) => n + 1)
      setBatchMessage(`Deleted ${res.deletedCount} polic${res.deletedCount === 1 ? "y" : "ies"}`)
    } catch (err) {
      if (isUnauthorizedError(err)) {
        router.push("/login")
        return
      }
      setError(err instanceof Error ? err.message : "Failed to delete selected policies")
    } finally {
      setBatchBusy(null)
    }
  }

  const startItem = total === 0 ? 0 : (page - 1) * pageSize + 1
  const endItem = Math.min(total, page * pageSize)

  return (
    <DashboardLayout title="Policies">
      <div className="space-y-4">
        {/* Top Controls */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative w-full sm:w-72">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Search card #, customer, reg #..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="pl-10 pr-8 h-10 bg-muted/50 dark:bg-slate-800/50 border-border dark:border-slate-700/50 rounded-xl"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch("")}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            {/* Prefix Quick Filters */}
            <div className="flex items-center gap-1 bg-muted/50 dark:bg-slate-800/40 p-1 rounded-xl border border-border dark:border-slate-800">
              {PREFIX_FILTERS.map((pfx) => (
                <button
                  key={pfx}
                  type="button"
                  onClick={() => {
                    setPage(1)
                    setPrefix(pfx)
                  }}
                  className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors ${
                    prefix === pfx
                      ? "bg-blue-500 text-white shadow-sm"
                      : "text-muted-foreground hover:text-foreground"
                  }`}
                >
                  {pfx}
                </button>
              ))}
            </div>

            {/* Sort & Page Size */}
            <select
              value={sort}
              onChange={(e) => {
                setPage(1)
                setSort(e.target.value)
              }}
              aria-label="Sort policies"
              className="h-10 px-3 text-xs font-medium rounded-xl border border-border dark:border-slate-700/60 bg-muted/50 dark:bg-slate-800/50 text-foreground"
            >
              <option value="newest">Newest first</option>
              <option value="oldest">Oldest first</option>
              <option value="card">Card # (A-Z)</option>
              <option value="customer">Customer (A-Z)</option>
            </select>

            <select
              value={pageSize}
              onChange={(e) => {
                setPage(1)
                setPageSize(Number(e.target.value))
              }}
              aria-label="Rows per page"
              className="h-10 px-3 text-xs font-medium rounded-xl border border-border dark:border-slate-700/60 bg-muted/50 dark:bg-slate-800/50 text-foreground"
            >
              {PAGE_SIZES.map((sz) => (
                <option key={sz} value={sz}>
                  {sz} / page
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="icon"
              onClick={() => {
                setForceNextFetch(true)
                setRefreshNonce((n) => n + 1)
              }}
              disabled={loading}
              className="h-10 w-10 rounded-xl"
              title="Refresh list"
              aria-label="Refresh policies"
            >
              <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            </Button>
            <Button variant="outline" asChild className="h-10 rounded-xl gap-2">
              <Link href="/policies/export">
                <Package className="h-4 w-4" />
                <span>Batch Export</span>
              </Link>
            </Button>
            <Button
              asChild
              className="h-10 bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 shadow-lg shadow-blue-500/25 rounded-xl"
            >
              <Link href="/policies/new">
                <Plus className="mr-2 h-4 w-4" /> Add Policy
              </Link>
            </Button>
          </div>
        </div>

        {/* Batch Action Bar */}
        {(selectedList.length > 0 || batchMessage) && (
          <Card className="border-blue-500/30 bg-blue-500/5 dark:bg-blue-950/20">
            <CardContent className="p-3 sm:p-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  {selectedList.length > 0 && (
                    <>
                      <Badge className="bg-blue-500 text-white hover:bg-blue-500">
                        {selectedList.length} selected
                      </Badge>
                      {total > selectedList.length && total <= 5000 && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={handleSelectAllMatching}
                          disabled={selectingAllFiltered || batchBusy !== null}
                          className="h-7 px-2.5 text-xs text-blue-600 dark:text-blue-400"
                        >
                          {selectingAllFiltered ? "Selecting..." : `Select all ${total} matching`}
                        </Button>
                      )}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={clearSelection}
                        disabled={batchBusy !== null}
                        className="h-7 px-2 text-xs text-muted-foreground"
                      >
                        Clear
                      </Button>
                    </>
                  )}
                  {batchMessage && (
                    <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                      {batchMessage}
                    </span>
                  )}
                </div>

                {selectedList.length > 0 && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={batchBusy !== null}
                      onClick={() => handleBatchQrZip("png-transparent")}
                      className="h-8 rounded-lg text-xs gap-1.5"
                    >
                      {batchBusy === "png-transparent" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Layers className="h-3.5 w-3.5" />
                      )}
                      QR ZIP (Transparent)
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={batchBusy !== null}
                      onClick={() => handleBatchQrZip("png-white")}
                      className="h-8 rounded-lg text-xs gap-1.5"
                    >
                      {batchBusy === "png-white" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Download className="h-3.5 w-3.5" />
                      )}
                      QR ZIP (White)
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={batchBusy !== null}
                      onClick={() => handleBatchQrZip("svg")}
                      className="h-8 rounded-lg text-xs gap-1.5"
                    >
                      {batchBusy === "svg" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileCode2 className="h-3.5 w-3.5" />
                      )}
                      SVG ZIP
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={batchBusy !== null}
                      onClick={handleBatchCsv}
                      className="h-8 rounded-lg text-xs gap-1.5"
                    >
                      {batchBusy === "csv" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileSpreadsheet className="h-3.5 w-3.5" />
                      )}
                      Export CSV
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={batchBusy !== null}
                      onClick={handleBatchDelete}
                      className="h-8 rounded-lg text-xs gap-1.5 text-red-600 dark:text-red-400 border-red-500/30 hover:bg-red-500/10"
                    >
                      {batchBusy === "delete" ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                      Delete
                    </Button>
                    {batchBusy && batchBusy !== "csv" && batchBusy !== "delete" && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => batchAbortRef.current?.abort()}
                        className="h-8 rounded-lg text-xs"
                      >
                        Cancel
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {batchBusy && batchBusy !== "csv" && batchBusy !== "delete" && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] text-muted-foreground">
                    <span>Generating {selectedList.length} QR codes...</span>
                    <span>{batchProgress}%</span>
                  </div>
                  <Progress value={batchProgress} className="h-1.5" />
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Error Banner */}
        {error && (
          <div className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setForceNextFetch(true)
                setRefreshNonce((n) => n + 1)
              }}
              className="h-7 text-xs rounded-lg"
            >
              Retry
            </Button>
          </div>
        )}

        {/* Table */}
        <Card className="border-border dark:border-slate-800/50 bg-card dark:bg-slate-900/50 overflow-hidden">
          <CardHeader className="border-b border-border dark:border-slate-800/50 bg-muted/30 dark:bg-slate-800/30">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-500/20">
                  <FileStack className="h-4 w-4 text-white" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <CardTitle className="text-base font-semibold text-foreground">Policies</CardTitle>
                    <Badge variant="secondary" className="bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20">
                      {total}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    Showing {startItem}–{endItem} of {total}
                  </p>
                </div>
              </div>

              {totalPages > 1 && (
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 rounded-lg"
                    disabled={page <= 1 || loading}
                    onClick={() => setPage(1)}
                    aria-label="First page"
                  >
                    <ChevronsLeft className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 rounded-lg"
                    disabled={page <= 1 || loading}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </Button>
                  <span className="px-2 font-medium text-foreground">
                    {page} / {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 rounded-lg"
                    disabled={page >= totalPages || loading}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    aria-label="Next page"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    className="h-8 w-8 rounded-lg"
                    disabled={page >= totalPages || loading}
                    onClick={() => setPage(totalPages)}
                    aria-label="Last page"
                  >
                    <ChevronsRight className="h-4 w-4" />
                  </Button>
                </div>
              )}
            </div>
          </CardHeader>
          <CardContent className="p-0">
            {loading ? (
              <TableSkeleton />
            ) : (
              <Table>
                <TableHeader>
                  <TableRow className="border-border dark:border-slate-800/50 hover:bg-transparent">
                    <TableHead className="w-10 pl-4">
                      <input
                        type="checkbox"
                        checked={allCurrentPageSelected}
                        onChange={toggleCurrentPageSelection}
                        aria-label="Select all policies on page"
                        className="h-4 w-4 rounded border-border accent-blue-600 cursor-pointer"
                      />
                    </TableHead>
                    <TableHead className="font-semibold text-foreground">Yellow Card #</TableHead>
                    <TableHead className="font-semibold text-foreground">Customer</TableHead>
                    <TableHead className="font-semibold text-foreground">Vehicle Reg</TableHead>
                    <TableHead className="font-semibold text-foreground">Valid From</TableHead>
                    <TableHead className="font-semibold text-foreground">Valid Upto</TableHead>
                    <TableHead className="w-48 font-semibold text-foreground">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {policies.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                        No policies found
                      </TableCell>
                    </TableRow>
                  ) : (
                    policies.map((policy) => {
                      const isSelected = selectedMap.has(policy.id)
                      return (
                        <TableRow
                          key={policy.id}
                          data-state={isSelected ? "selected" : undefined}
                          className="border-border dark:border-slate-800/50 hover:bg-muted/50 dark:hover:bg-slate-800/50"
                        >
                          <TableCell className="pl-4">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => toggleRowSelection(policy)}
                              aria-label={`Select ${policy.yellow_card_number}`}
                              className="h-4 w-4 rounded border-border accent-blue-600 cursor-pointer"
                            />
                          </TableCell>
                          <TableCell>
                            <Link href={`/policies/view?id=${policy.id}`} prefetch={false}>
                              <Badge
                                variant="outline"
                                className={
                                  policy.yellow_card_number?.startsWith("ZM")
                                    ? "border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400 hover:bg-blue-500/20"
                                    : policy.yellow_card_number?.startsWith("ZW")
                                    ? "border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20"
                                    : "border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400 hover:bg-violet-500/20"
                                }
                              >
                                {policy.yellow_card_number}
                              </Badge>
                            </Link>
                          </TableCell>
                          <TableCell className="font-medium text-foreground max-w-[240px] truncate">
                            {policy.customer_name || "-"}
                          </TableCell>
                          <TableCell className="text-muted-foreground">{policy.vehicle_reg_number || "-"}</TableCell>
                          <TableCell className="text-muted-foreground">{policy.valid_from || "-"}</TableCell>
                          <TableCell className="text-muted-foreground">{policy.valid_upto || "-"}</TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1">
                              <Link
                                href={`/policies/view?id=${policy.id}`}
                                prefetch={false}
                                className="inline-flex items-center justify-center h-8 w-8 rounded-lg hover:bg-blue-500/10 text-muted-foreground hover:text-blue-500 transition-colors"
                                title="View policy"
                              >
                                <Eye className="h-4 w-4" />
                              </Link>
                              <button
                                type="button"
                                onClick={() => handleDownloadQR(policy.yellow_card_number, policy.id, "transparent")}
                                disabled={downloadingQR === policy.id}
                                className="inline-flex items-center justify-center h-8 w-8 rounded-lg hover:bg-emerald-500/10 text-muted-foreground hover:text-emerald-500 transition-colors disabled:opacity-50"
                                title="Instant QR PNG download (transparent)"
                              >
                                {downloadingQR === policy.id ? (
                                  <div className="h-4 w-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                ) : (
                                  <QrCode className="h-4 w-4" />
                                )}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleCopyVerifyUrl(policy.yellow_card_number, policy.id)}
                                className="inline-flex items-center justify-center h-8 w-8 rounded-lg hover:bg-violet-500/10 text-muted-foreground hover:text-violet-500 transition-colors"
                                title="Copy public verify link"
                              >
                                {copiedId === policy.id ? (
                                  <Check className="h-4 w-4 text-emerald-500" />
                                ) : (
                                  <Copy className="h-4 w-4" />
                                )}
                              </button>
                              <Link
                                href={`/policies/edit?id=${policy.id}`}
                                prefetch={false}
                                className="inline-flex items-center justify-center h-8 w-8 rounded-lg hover:bg-amber-500/10 text-muted-foreground hover:text-amber-500 transition-colors"
                                title="Edit policy"
                              >
                                <Pencil className="h-4 w-4" />
                              </Link>
                              <button
                                type="button"
                                onClick={() => handleDelete(policy.id, policy.yellow_card_number)}
                                disabled={deletingId === policy.id}
                                className="inline-flex items-center justify-center h-8 w-8 rounded-lg hover:bg-red-500/10 text-muted-foreground hover:text-red-500 transition-colors disabled:opacity-50"
                                title="Delete policy"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </TableCell>
                        </TableRow>
                      )
                    })
                  )}
                </TableBody>
              </Table>
            )}
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  )
}
