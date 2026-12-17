"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { DashboardLayout } from "@/components/dashboard-layout"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { QRCodeGenerator } from "@/components/qr-code-generator"
import {
  checkYellowCardNumbers,
  createPolicy,
  getMe,
  getNBContact,
  getPolicy,
  isUnauthorizedError,
} from "@/lib/api"
import {
  AlertCircle,
  ArrowLeft,
  Calendar,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  FilePlus2,
  Loader2,
  Plus,
  Sparkles,
} from "lucide-react"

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
  { name: "serial_number", label: "Serial Number (auto if blank)" },
]

const DEFAULT_SECRETARIAT_CONTACT = "COMESA Secretariat P.O. Box 30051 +260 211 229725/32 yellowcard@comesa.int"

function formatDdMmYyyy(date: Date) {
  const dd = String(date.getDate()).padStart(2, "0")
  const mm = String(date.getMonth() + 1).padStart(2, "0")
  const yyyy = date.getFullYear()
  return `${dd}-${mm}-${yyyy}`
}

function formatTimestamp(date: Date) {
  const hh = String(date.getHours()).padStart(2, "0")
  const mi = String(date.getMinutes()).padStart(2, "0")
  const ss = String(date.getSeconds()).padStart(2, "0")
  return `${formatDdMmYyyy(date)} ${hh}:${mi}:${ss}`
}

export default function NewPolicyPage() {
  const [form, setForm] = useState<Record<string, string>>({
    secretariat_contact: DEFAULT_SECRETARIAT_CONTACT,
  })
  const [loading, setLoading] = useState(false)
  const [generatingPrefix, setGeneratingPrefix] = useState<string | null>(null)
  const [availabilityStatus, setAvailabilityStatus] = useState<"idle" | "available" | "taken">("idle")
  const [showExtended, setShowExtended] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState(false)
  const [createdId, setCreatedId] = useState<number | null>(null)
  const [createdYellowCard, setCreatedYellowCard] = useState("")
  const router = useRouter()

  const lastPrefixRef = useRef("")
  const nbAutoFilledRef = useRef(true)
  const nbTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const nbAbortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    let active = true
    getMe().catch((err) => {
      if (active && isUnauthorizedError(err)) {
        router.push("/login")
      }
    })

    // Support cloning an existing policy via ?clone=<id>
    if (typeof window !== "undefined") {
      const cloneParam = new URLSearchParams(window.location.search).get("clone")
      const cloneId = cloneParam ? Number.parseInt(cloneParam, 10) : NaN
      if (Number.isInteger(cloneId) && cloneId > 0) {
        getPolicy(cloneId)
          .then((src) => {
            if (!active) return
            const cloned: Record<string, string> = {}
            Object.entries(src).forEach(([k, v]) => {
              if (v !== null && v !== undefined && k !== "id" && k !== "created_at" && k !== "updated_at") {
                cloned[k] = String(v)
              }
            })
            cloned.yellow_card_number = ""
            cloned.serial_number = ""
            setForm(cloned)
            if (extendedFields.some((f) => Boolean(cloned[f.name]))) {
              setShowExtended(true)
            }
          })
          .catch(() => {
            // Ignore failed clone lookup cleanly
          })
      }
    }

    return () => {
      active = false
      if (nbTimerRef.current) clearTimeout(nbTimerRef.current)
      nbAbortRef.current?.abort()
    }
  }, [router])

  const triggerNbLookup = (rawCardNumber: string) => {
    const prefix = rawCardNumber.trim().substring(0, 2).toUpperCase()
    if (prefix.length < 2 || prefix === lastPrefixRef.current) return
    lastPrefixRef.current = prefix

    if (nbTimerRef.current) clearTimeout(nbTimerRef.current)
    nbAbortRef.current?.abort()

    nbTimerRef.current = setTimeout(async () => {
      const controller = new AbortController()
      nbAbortRef.current = controller
      try {
        const result = await getNBContact(prefix, controller.signal)
        if (result.issuing_nb_contact) {
          setForm((prev) => {
            if (prev.issuing_nb_contact && !nbAutoFilledRef.current) return prev
            nbAutoFilledRef.current = true
            return { ...prev, issuing_nb_contact: result.issuing_nb_contact || "" }
          })
        }
      } catch {
        // Silently ignore aborted/missing prefix lookup
      }
    }, 250)
  }

  const handleYellowCardChange = (value: string) => {
    const normalized = value.toUpperCase()
    setAvailabilityStatus("idle")
    setForm((prev) => ({ ...prev, yellow_card_number: normalized }))
    triggerNbLookup(normalized)
  }

  const handleGenerateUnique = async (prefix: "ZM" | "ZW") => {
    setGeneratingPrefix(prefix)
    setError(null)
    try {
      for (let batch = 0; batch < 5; batch++) {
        const candidates = Array.from({ length: 10 }, () => {
          const digits = Math.floor(Math.random() * 90000000) + 10000000
          return `${prefix}${digits}`
        })
        const existing = await checkYellowCardNumbers(candidates)
        const existingSet = new Set(existing)
        const pick = candidates.find((c) => !existingSet.has(c))
        if (pick) {
          setAvailabilityStatus("available")
          setForm((prev) => ({ ...prev, yellow_card_number: pick }))
          triggerNbLookup(pick)
          return
        }
      }
      setError(`Could not find a unique ${prefix} card number. Please try again.`)
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to generate card number")
    } finally {
      setGeneratingPrefix(null)
    }
  }

  const handleCheckAvailability = async () => {
    const card = (form.yellow_card_number || "").trim().toUpperCase()
    if (!card) return
    try {
      const existing = await checkYellowCardNumbers([card])
      setAvailabilityStatus(existing.includes(card) ? "taken" : "available")
    } catch {
      // Ignore transient check failure
    }
  }

  const handleFillDates = () => {
    const now = new Date()
    const validUpto = new Date(now)
    validUpto.setFullYear(validUpto.getFullYear() + 1)
    validUpto.setDate(validUpto.getDate() - 1)

    const todayStr = formatDdMmYyyy(now)
    setForm((prev) => ({
      ...prev,
      issued_on: todayStr,
      issued_timestamp: formatTimestamp(now),
      valid_from: todayStr,
      valid_upto: formatDdMmYyyy(validUpto),
    }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const result = await createPolicy(form)
      setCreatedYellowCard(result.yellow_card_number)
      setCreatedId(result.id ?? null)
      setCreated(true)
    } catch (err) {
      if (isUnauthorizedError(err)) {
        router.push("/login")
        return
      }
      setError(err instanceof Error ? err.message : "Failed to create policy")
    } finally {
      setLoading(false)
    }
  }

  const handleAddAnother = () => {
    setForm({ secretariat_contact: DEFAULT_SECRETARIAT_CONTACT })
    lastPrefixRef.current = ""
    nbAutoFilledRef.current = true
    setAvailabilityStatus("idle")
    setError(null)
    setCreated(false)
    setCreatedId(null)
    setCreatedYellowCard("")
  }

  if (created) {
    return (
      <DashboardLayout title="Policy Created">
        <div className="max-w-md mx-auto space-y-6">
          <Card className="border-border dark:border-slate-800/50 bg-card dark:bg-slate-900/50">
            <CardContent className="pt-6 text-center space-y-4">
              <div className="mx-auto h-16 w-16 rounded-full bg-emerald-500/10 flex items-center justify-center">
                <CheckCircle className="h-8 w-8 text-emerald-500" />
              </div>
              <div>
                <h2 className="text-xl font-semibold text-foreground">Policy Created Successfully!</h2>
                <p className="text-muted-foreground mt-1">Yellow Card: {createdYellowCard}</p>
              </div>
            </CardContent>
          </Card>

          <QRCodeGenerator yellowCardNumber={createdYellowCard} />

          <div className="flex flex-wrap gap-3">
            <Button onClick={handleAddAnother} variant="outline" className="flex-1 rounded-xl">
              <Plus className="mr-2 h-4 w-4" />
              Add Another
            </Button>
            {createdId && (
              <Button asChild variant="outline" className="flex-1 rounded-xl">
                <Link href={`/policies/view?id=${createdId}`}>View Policy</Link>
              </Button>
            )}
            <Button
              asChild
              className="flex-1 bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 shadow-lg shadow-blue-500/25 rounded-xl"
            >
              <Link href="/policies">All Policies</Link>
            </Button>
          </div>
        </div>
      </DashboardLayout>
    )
  }

  return (
    <DashboardLayout title="Add Policy">
      <div className="space-y-6">
        <Button variant="ghost" asChild className="gap-2 text-muted-foreground hover:text-foreground rounded-xl">
          <Link href="/policies">
            <ArrowLeft className="h-4 w-4" /> Back to Policies
          </Link>
        </Button>

        <Card className="border-border dark:border-slate-800/50 bg-card dark:bg-slate-900/50">
          <CardHeader className="border-b border-border dark:border-slate-800/50">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-gradient-to-br from-blue-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-blue-500/20">
                  <FilePlus2 className="h-5 w-5 text-white" />
                </div>
                <CardTitle className="text-lg font-semibold text-foreground">New Policy</CardTitle>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={generatingPrefix !== null}
                  onClick={() => handleGenerateUnique("ZM")}
                  className="h-8 rounded-lg text-xs gap-1.5"
                >
                  {generatingPrefix === "ZM" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-blue-500" />
                  )}
                  Generate ZM #
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={generatingPrefix !== null}
                  onClick={() => handleGenerateUnique("ZW")}
                  className="h-8 rounded-lg text-xs gap-1.5"
                >
                  {generatingPrefix === "ZW" ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
                  )}
                  Generate ZW #
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleFillDates}
                  className="h-8 rounded-lg text-xs gap-1.5"
                >
                  <Calendar className="h-3.5 w-3.5" />
                  Fill 1-Yr Dates
                </Button>
              </div>
            </div>
          </CardHeader>

          <CardContent className="pt-6">
            <form onSubmit={handleSubmit} className="space-y-6">
              {error && (
                <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-600 dark:text-red-400">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {coreFields.map((field) => (
                  <div key={field.name} className="space-y-2">
                    <div className="flex items-center justify-between">
                      <Label htmlFor={field.name} className="text-sm font-medium text-foreground">
                        {field.label} {field.required && <span className="text-red-500">*</span>}
                      </Label>
                      {field.name === "yellow_card_number" && availabilityStatus !== "idle" && (
                        <span
                          className={`text-[11px] font-medium ${
                            availabilityStatus === "available" ? "text-emerald-500" : "text-red-500"
                          }`}
                        >
                          {availabilityStatus === "available" ? "Unique" : "Already exists"}
                        </span>
                      )}
                    </div>
                    <Input
                      id={field.name}
                      value={form[field.name] || ""}
                      onChange={(e) => {
                        if (field.name === "yellow_card_number") {
                          handleYellowCardChange(e.target.value)
                        } else {
                          if (field.name === "issuing_nb_contact") nbAutoFilledRef.current = false
                          setForm((prev) => ({ ...prev, [field.name]: e.target.value }))
                        }
                      }}
                      onBlur={field.name === "yellow_card_number" ? handleCheckAvailability : undefined}
                      required={field.required}
                      className="h-10 bg-muted/50 dark:bg-slate-800/50 border-border dark:border-slate-700/50 rounded-xl"
                    />
                  </div>
                ))}
              </div>

              {/* Extended Optional Vehicle / Financial Fields */}
              <div className="border-t border-border dark:border-slate-800/50 pt-4">
                <button
                  type="button"
                  onClick={() => setShowExtended((v) => !v)}
                  className="flex items-center gap-2 text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  {showExtended ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                  Additional Vehicle, Address & Financial Fields (Optional)
                </button>

                {showExtended && (
                  <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-4 mt-4">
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
                  disabled={loading}
                  className="bg-gradient-to-r from-blue-500 to-indigo-600 hover:from-blue-600 hover:to-indigo-700 shadow-lg shadow-blue-500/25 rounded-xl"
                >
                  {loading ? (
                    <>
                      <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                      Saving...
                    </>
                  ) : (
                    "Save Policy"
                  )}
                </Button>
                <Button type="button" variant="outline" onClick={() => router.back()} className="rounded-xl">
                  Cancel
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  )
}
