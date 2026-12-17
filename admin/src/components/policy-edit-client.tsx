"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { DashboardLayout } from "@/components/dashboard-layout"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import { QRCodeGenerator } from "@/components/qr-code-generator"
import { getMe, getPolicy, isUnauthorizedError, updatePolicy } from "@/lib/api"
import { AlertCircle, ArrowLeft, ChevronDown, ChevronUp, Loader2, Pencil } from "lucide-react"

const coreFields = [
  { name: "yellow_card_number", label: "Yellow Card Number", required: true },
  { name: "policy_number", label: "Policy Number" },
  { name: "pic_name", label: "PIC Name" },
  { name: "customer_name", label: "Customer Name" },
  { name: "issued_on", label: "Issued On" },
  { name: "issued_timestamp", label: "Issued Timestamp" },
  { name: "valid_from", label: "Valid From" },
  { name: "valid_upto", label: "Valid Upto" },
  { name: "vehicle_make", label: "Vehicle Make" },
  { name: "vehicle_reg_number", label: "Vehicle Reg Number" },
  { name: "vehicle_color", label: "Vehicle Color" },
  { name: "vehicle_engine_number", label: "Engine Number" },
  { name: "vehicle_chassis_number", label: "Chassis Number" },
  { name: "no_of_seats", label: "No. of Seats" },
  { name: "countries_covered", label: "Countries Covered" },
  { name: "issuing_nb_contact", label: "Issuing NB Contact" },
  { name: "secretariat_contact", label: "Secretariat Contact" },
]

const extendedFields = [
  { name: "vehicle_type", label: "Vehicle Type" },
  { name: "vehicle_usage", label: "Vehicle Usage" },
  { name: "customer_address", label: "Customer Address" },
  { name: "insurer_address", label: "Insurer Address" },
  { name: "financial_premium", label: "Financial Premium" },
  { name: "financial_tax", label: "Financial Tax" },
  { name: "financial_total", label: "Financial Total" },
]

function FormSkeleton() {
  return (
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
      {coreFields.map((field) => (
        <div key={field.name} className="space-y-2">
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-10 w-full rounded-xl" />
        </div>
      ))}
    </div>
  )
}

export function PolicyEditClient({ policyId }: { policyId: number }) {
  const validId = Number.isInteger(policyId) && policyId > 0
  const [form, setForm] = useState<Record<string, string>>({})
  const [loadedId, setLoadedId] = useState<number | null>(null)
  const [saving, setSaving] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [showExtended, setShowExtended] = useState(false)
  const router = useRouter()

  const loading = validId && loadedId !== policyId

  useEffect(() => {
    if (!validId) return
    let active = true

    Promise.all([getMe(), getPolicy(policyId)])
      .then(([, data]) => {
        if (!active) return
        setForm(data)
        if (extendedFields.some((f) => Boolean(data[f.name]))) {
          setShowExtended(true)
        }
        setLoadError(null)
        setLoadedId(policyId)
      })
      .catch((err) => {
        if (!active) return
        if (isUnauthorizedError(err)) {
          router.push("/login")
          return
        }
        setLoadError(err instanceof Error ? err.message : "Failed to load policy")
        setLoadedId(policyId)
      })

    return () => {
      active = false
    }
  }, [policyId, validId, router])

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!validId) return
    setSaving(true)
    setSaveError(null)
    try {
      await updatePolicy(policyId, form)
      router.push(`/policies/view?id=${policyId}`)
    } catch (err) {
      if (isUnauthorizedError(err)) {
        router.push("/login")
        return
      }
      setSaveError(err instanceof Error ? err.message : "Failed to update policy")
    } finally {
      setSaving(false)
    }
  }

  const displayLoadError = !validId ? "Valid policy ID is required" : loadError

  return (
    <DashboardLayout title="Edit Policy">
      <div className="space-y-6">
        <div className="flex items-center justify-between">
          <Button variant="ghost" asChild className="gap-2 text-muted-foreground hover:text-foreground rounded-xl">
            <Link href="/policies">
              <ArrowLeft className="h-4 w-4" /> Back to Policies
            </Link>
          </Button>
          {!displayLoadError && !loading && (
            <Button variant="outline" asChild className="rounded-xl">
              <Link href={`/policies/view?id=${policyId}`}>View Policy</Link>
            </Button>
          )}
        </div>

        {displayLoadError ? (
          <div className="flex items-center gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-600 dark:text-red-400">
            <AlertCircle className="h-5 w-5 shrink-0" />
            <span>{displayLoadError}</span>
          </div>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
            {/* Form */}
            <Card className="border-border dark:border-slate-800/50 bg-card dark:bg-slate-900/50">
              <CardHeader className="border-b border-border dark:border-slate-800/50">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 flex items-center justify-center shadow-lg shadow-indigo-500/20">
                    <Pencil className="h-5 w-5 text-white" />
                  </div>
                  <div>
                    <CardTitle className="text-lg font-semibold text-foreground">Edit Policy</CardTitle>
                    {!loading && <p className="text-sm text-muted-foreground">{form.yellow_card_number}</p>}
                  </div>
                </div>
              </CardHeader>
              <CardContent className="pt-6">
                {loading ? (
                  <FormSkeleton />
                ) : (
                  <form onSubmit={handleSubmit} className="space-y-6">
                    {saveError && (
                      <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">
                        <AlertCircle className="h-4 w-4 shrink-0" />
                        <span>{saveError}</span>
                      </div>
                    )}

                    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {coreFields.map((field) => (
                        <div key={field.name} className="space-y-2">
                          <Label htmlFor={field.name} className="text-sm font-medium text-foreground">
                            {field.label} {field.required && <span className="text-red-500">*</span>}
                          </Label>
                          <Input
                            id={field.name}
                            value={form[field.name] || ""}
                            onChange={(e) => setForm((prev) => ({ ...prev, [field.name]: e.target.value }))}
                            required={field.required}
                            className="h-10 bg-muted/50 dark:bg-slate-800/50 border-border dark:border-slate-700/50 rounded-xl"
                          />
                        </div>
                      ))}
                    </div>

                    <div className="border-t border-border dark:border-slate-800/50 pt-4">
                      <button
                        type="button"
                        onClick={() => setShowExtended((v) => !v)}
                        className="flex items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                      >
                        {showExtended ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                        Additional Vehicle, Address & Financial Fields
                      </button>

                      {showExtended && (
                        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3 mt-4">
                          {extendedFields.map((field) => (
                            <div key={field.name} className="space-y-2">
                              <Label htmlFor={field.name} className="text-sm font-medium text-foreground">
                                {field.label}
                              </Label>
                              <Input
                                id={field.name}
                                value={form[field.name] || ""}
                                onChange={(e) => setForm((prev) => ({ ...prev, [field.name]: e.target.value }))}
                                className="h-10 bg-muted/50 dark:bg-slate-800/50 border-border dark:border-slate-700/50 rounded-xl"
                              />
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="flex gap-4 pt-4 border-t border-border dark:border-slate-800/50">
                      <Button
                        type="submit"
                        disabled={saving}
                        className="bg-gradient-to-r from-indigo-500 to-violet-600 hover:from-indigo-600 hover:to-violet-700 shadow-lg shadow-indigo-500/25 rounded-xl"
                      >
                        {saving ? (
                          <>
                            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                            Saving...
                          </>
                        ) : (
                          "Update Policy"
                        )}
                      </Button>
                      <Button type="button" variant="outline" onClick={() => router.back()} className="rounded-xl">
                        Cancel
                      </Button>
                    </div>
                  </form>
                )}
              </CardContent>
            </Card>

            {/* QR Code */}
            {!loading && form.yellow_card_number && (
              <QRCodeGenerator yellowCardNumber={form.yellow_card_number} />
            )}
          </div>
        )}
      </div>
    </DashboardLayout>
  )
}
