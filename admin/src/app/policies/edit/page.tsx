"use client"

import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { PolicyEditClient } from "@/components/policy-edit-client"

function PolicyEditByQuery() {
  const searchParams = useSearchParams()
  const rawId = searchParams.get("id") || ""
  const policyId = Number.parseInt(rawId, 10)
  return <PolicyEditClient policyId={policyId} />
}

export default function PolicyEditStaticPage() {
  return (
    <Suspense fallback={null}>
      <PolicyEditByQuery />
    </Suspense>
  )
}
