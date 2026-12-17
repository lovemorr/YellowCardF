"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { DashboardLayout } from "@/components/dashboard-layout"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { QRCodeGenerator } from "@/components/qr-code-generator"
import { getMe, getPolicy, isUnauthorizedError, type PolicyDetail } from "@/lib/api"
import {
  AlertCircle,
  ArrowLeft,
  Building,
  Calendar,
  Car,
  Copy,
  FileText,
  MapPin,
  Pencil,
  Printer,
  User,
} from "lucide-react"

function DetailRow({ label, value, icon: Icon }: { label: string; value?: string; icon?: React.ElementType }) {
  return (
    <div className="flex items-start gap-3 py-3 border-b border-border dark:border-slate-800/50 last:border-0">
      {Icon && (
        <div className="h-8 w-8 rounded-lg bg-muted dark:bg-slate-800 flex items-center justify-center flex-shrink-0 mt-0.5">
          <Icon className="h-4 w-4 text-muted-foreground" />
        </div>
      )}
      <div className="flex-1">
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-sm font-medium text-foreground whitespace-pre-wrap break-words">{value || "-"}</p>
      </div>
    </div>
  )
}

function ViewSkeleton() {
  return (
    <div className="space-y-4">
      {[1, 2, 3, 4, 5, 6].map((i) => (
        <div key={i} className="flex items-center gap-3 py-3">
          <Skeleton className="h-8 w-8 rounded-lg" />
          <div className="space-y-1.5 flex-1">
            <Skeleton className="h-3 w-20" />
            <Skeleton className="h-4 w-40" />
          </div>
        </div>
      ))}
    </div>
  )
}

export function PolicyViewClient({ policyId }: { policyId: number }) {
  const validId = Number.isInteger(policyId) && policyId > 0
  const [policy, setPolicy] = useState<PolicyDetail | null>(null)
  const [loadedId, setLoadedId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const router = useRouter()

  const loading = validId && loadedId !== policyId

  useEffect(() => {
    if (!validId) return
    let active = true

    Promise.all([getMe(), getPolicy(policyId)])
      .then(([, data]) => {
        if (!active) return
        setPolicy(data)
        setError(null)
        setLoadedId(policyId)
      })
      .catch((err) => {
        if (!active) return
        if (isUnauthorizedError(err)) {
          router.push("/login")
          return
        }
        setError(err instanceof Error ? err.message : "Failed to load policy")
        setLoadedId(policyId)
      })

    return () => {
      active = false
    }
  }, [policyId, validId, router])

  const displayError = !validId ? "Valid policy ID is required" : error

  return (
    <DashboardLayout title="View Policy">
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
          <Button variant="ghost" asChild className="gap-2 text-muted-foreground hover:text-foreground rounded-xl">
            <Link href="/policies">
              <ArrowLeft className="h-4 w-4" /> Back to Policies
            </Link>
          </Button>
          {!loading && !displayError && policy && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" onClick={() => window.print()} className="rounded-xl gap-2">
                <Printer className="h-4 w-4" /> Print
              </Button>
              <Button variant="outline" asChild className="rounded-xl gap-2">
                <Link href={`/policies/new?clone=${policyId}`}>
                  <Copy className="h-4 w-4" /> Duplicate
                </Link>
              </Button>
              <Button
                asChild
                className="bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-600 hover:to-violet-700 shadow-lg shadow-indigo-500/25 rounded-xl"
              >
                <Link href={`/policies/edit?id=${policyId}`}>
                  <Pencil className="mr-2 h-4 w-4" /> Edit Policy
                </Link>
              </Button>
            </div>
          )}
        </div>

        {displayError ? (
          <div className="flex items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-600 dark:text-red-400">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{displayError}</span>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
            {/* Policy Details */}
            <Card className="border-border dark:border-slate-800/50 bg-card dark:bg-slate-900/50 overflow-hidden h-fit">
              <div className="p-6 bg-gradient-to-r from-blue-500/10 to-indigo-500/10 dark:from-blue-500/5 dark:to-indigo-500/5 border-b border-border dark:border-slate-800/50">
                {loading ? (
                  <div className="space-y-2">
                    <Skeleton className="h-8 w-48" />
                    <Skeleton className="h-4 w-32" />
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h2 className="text-2xl font-bold text-foreground">{policy?.yellow_card_number}</h2>
                      {policy?.serial_number && (
                        <span className="text-xs font-mono px-2.5 py-1 rounded-full bg-muted text-muted-foreground">
                          Serial #{policy.serial_number}
                        </span>
                      )}
                    </div>
                    <p className="text-muted-foreground">{policy?.customer_name || "No customer name"}</p>
                  </>
                )}
              </div>
              <CardContent className="p-6">
                {loading ? (
                  <ViewSkeleton />
                ) : (
                  <div className="grid md:grid-cols-2 gap-x-8">
                    <div>
                      <DetailRow icon={FileText} label="Policy Number" value={policy?.policy_number} />
                      <DetailRow icon={User} label="PIC Name" value={policy?.pic_name} />
                      <DetailRow icon={Calendar} label="Issued On" value={policy?.issued_on} />
                      <DetailRow icon={Calendar} label="Issued Timestamp" value={policy?.issued_timestamp} />
                      <DetailRow icon={Calendar} label="Valid From" value={policy?.valid_from} />
                      <DetailRow icon={Calendar} label="Valid Upto" value={policy?.valid_upto} />
                      <DetailRow icon={MapPin} label="Countries Covered" value={policy?.countries_covered} />
                      {policy?.customer_address && (
                        <DetailRow icon={MapPin} label="Customer Address" value={policy.customer_address} />
                      )}
                    </div>
                    <div>
                      <DetailRow icon={Car} label="Vehicle Make" value={policy?.vehicle_make} />
                      <DetailRow icon={Car} label="Registration" value={policy?.vehicle_reg_number} />
                      <DetailRow icon={Car} label="Color" value={policy?.vehicle_color} />
                      <DetailRow icon={Car} label="Engine Number" value={policy?.vehicle_engine_number} />
                      <DetailRow icon={Car} label="Chassis Number" value={policy?.vehicle_chassis_number} />
                      <DetailRow label="No. of Seats" value={policy?.no_of_seats} />
                      {policy?.vehicle_type && <DetailRow label="Vehicle Type" value={policy.vehicle_type} />}
                      {policy?.vehicle_usage && <DetailRow label="Vehicle Usage" value={policy.vehicle_usage} />}
                      <DetailRow icon={Building} label="Issuing NB Contact" value={policy?.issuing_nb_contact} />
                      <DetailRow icon={Building} label="Secretariat Contact" value={policy?.secretariat_contact} />
                      {(policy?.financial_premium || policy?.financial_tax || policy?.financial_total) && (
                        <DetailRow
                          label="Financials (Premium / Tax / Total)"
                          value={`${policy?.financial_premium || "-"} / ${policy?.financial_tax || "-"} / ${policy?.financial_total || "-"}`}
                        />
                      )}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* QR Code */}
            <div className="h-fit">
              {!loading && policy?.yellow_card_number && (
                <QRCodeGenerator yellowCardNumber={policy.yellow_card_number} />
              )}
            </div>
          </div>
        )}
      </div>
    </DashboardLayout>
  )
}
