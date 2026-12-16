"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { DashboardLayout } from "@/components/dashboard-layout"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { getPoliciesPaginated, deletePolicy, getMe, type PolicyListItem } from "@/lib/api"
import { downloadQrPng } from "@/lib/qr"
import { Pencil, Trash2, Plus, Search, FileStack, Eye, QrCode, ChevronLeft, ChevronRight } from "lucide-react"

const PAGE_SIZE = 25

function TableSkeleton() {
  return (
    <div className="space-y-3">
      {[1, 2, 3, 4, 5].map((i) => (
        <div key={i} className="flex items-center gap-4 p-4">
          <Skeleton className="h-6 w-28" />
          <Skeleton className="h-4 w-32 flex-1" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-8 w-28" />
        </div>
      ))}
    </div>
  )
}

export default function PoliciesPage() {
  const [policies, setPolicies] = useState<PolicyListItem[]>([])
  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [page, setPage] = useState(1)
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [loadedKey, setLoadedKey] = useState("")
  const [downloadingQR, setDownloadingQR] = useState<number | null>(null)
  const router = useRouter()

  const requestKey = `${page}:${debouncedSearch}:${refreshNonce}`
  const loading = loadedKey !== requestKey

  useEffect(() => {
    getMe().catch(() => router.push("/login"))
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
      { page, limit: PAGE_SIZE, search: debouncedSearch },
      controller.signal
    )
      .then((data) => {
        if (!active) return
        setPolicies(data.items)
        setTotal(data.total)
        setTotalPages(data.totalPages)
        setLoadedKey(requestKey)
      })
      .catch((err) => {
        if ((err as Error).name !== "AbortError") {
          console.error(err)
          if (active) setLoadedKey(requestKey)
        }
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [page, debouncedSearch, requestKey])

  const handleDelete = async (id: number) => {
    if (!confirm("Are you sure you want to delete this policy?")) return
    await deletePolicy(id)
    setRefreshNonce((n) => n + 1)
  }

  const handleDownloadQR = async (yellowCardNumber: string, id: number) => {
    setDownloadingQR(id)
    try {
      await downloadQrPng(yellowCardNumber, { transparent: true, suffix: "" })
    } finally {
      setDownloadingQR(null)
    }
  }

  return (
    <DashboardLayout title="Policies">
      <div className="space-y-6">
        {/* Header */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              placeholder="Search policies..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-10 h-10 bg-muted/50 dark:bg-slate-800/50 border-border dark:border-slate-700/50 rounded-xl"
            />
          </div>
          <Button asChild className="bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 shadow-lg shadow-blue-500/25 rounded-xl">
            <Link href="/policies/new">
              <Plus className="mr-2 h-4 w-4" /> Add Policy
            </Link>
          </Button>
        </div>

        {/* Table */}
        <Card className="border-border dark:border-slate-800/50 bg-card dark:bg-slate-900/50 overflow-hidden">
          <CardHeader className="border-b border-border dark:border-slate-800/50 bg-muted/30 dark:bg-slate-800/30">
            <div className="flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="h-9 w-9 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-500/20">
                  <FileStack className="h-4 w-4 text-white" />
                </div>
                <CardTitle className="text-base font-semibold text-foreground">All Policies</CardTitle>
                <Badge variant="secondary" className="ml-2 bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20">
                  {total}
                </Badge>
              </div>
              {totalPages > 1 && (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span>Page {page} of {totalPages}</span>
                  <div className="flex items-center gap-1">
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
                  </div>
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
                    <TableHead className="font-semibold text-foreground">Yellow Card #</TableHead>
                    <TableHead className="font-semibold text-foreground">Customer</TableHead>
                    <TableHead className="font-semibold text-foreground">Vehicle Reg</TableHead>
                    <TableHead className="font-semibold text-foreground">Valid From</TableHead>
                    <TableHead className="font-semibold text-foreground">Valid Upto</TableHead>
                    <TableHead className="w-44 font-semibold text-foreground">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {policies.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={6} className="text-center py-8 text-muted-foreground">
                        No policies found
                      </TableCell>
                    </TableRow>
                  ) : (
                    policies.map((policy) => (
                      <TableRow key={policy.id} className="border-border dark:border-slate-800/50 hover:bg-muted/50 dark:hover:bg-slate-800/50">
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={policy.yellow_card_number?.startsWith('ZM')
                              ? 'border-blue-500/30 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                              : policy.yellow_card_number?.startsWith('ZW')
                              ? 'border-indigo-500/30 bg-indigo-500/10 text-indigo-600 dark:text-indigo-400'
                              : 'border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-400'
                            }
                          >
                            {policy.yellow_card_number}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-medium text-foreground">{policy.customer_name || "-"}</TableCell>
                        <TableCell className="text-muted-foreground">{policy.vehicle_reg_number || "-"}</TableCell>
                        <TableCell className="text-muted-foreground">{policy.valid_from || "-"}</TableCell>
                        <TableCell className="text-muted-foreground">{policy.valid_upto || "-"}</TableCell>
                        <TableCell>
                          <div className="flex items-center gap-1">
                            <Link
                              href={`/policies/${policy.id}/view`}
                              prefetch={false}
                              className="inline-flex items-center justify-center h-8 w-8 rounded-lg hover:bg-blue-500/10 text-muted-foreground hover:text-blue-500 transition-colors"
                              title="View"
                            >
                              <Eye className="h-4 w-4" />
                            </Link>
                            <button
                              onClick={() => handleDownloadQR(policy.yellow_card_number, policy.id)}
                              disabled={downloadingQR === policy.id}
                              className="inline-flex items-center justify-center h-8 w-8 rounded-lg hover:bg-emerald-500/10 text-muted-foreground hover:text-emerald-500 transition-colors disabled:opacity-50"
                              title="Download QR"
                            >
                              {downloadingQR === policy.id ? (
                                <div className="h-4 w-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                              ) : (
                                <QrCode className="h-4 w-4" />
                              )}
                            </button>
                            <Link
                              href={`/policies/${policy.id}`}
                              prefetch={false}
                              className="inline-flex items-center justify-center h-8 w-8 rounded-lg hover:bg-amber-500/10 text-muted-foreground hover:text-amber-500 transition-colors"
                              title="Edit"
                            >
                              <Pencil className="h-4 w-4" />
                            </Link>
                            <button
                              onClick={() => handleDelete(policy.id)}
                              className="inline-flex items-center justify-center h-8 w-8 rounded-lg hover:bg-red-500/10 text-muted-foreground hover:text-red-500 transition-colors"
                              title="Delete"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </TableCell>
                      </TableRow>
                    ))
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
