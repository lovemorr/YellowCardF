"use client"

import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { PolicyViewClient } from "@/components/policy-view-client"

function PolicyViewByQuery() {
  const searchParams = useSearchParams()
  const rawId = searchParams.get("id") || ""
  const policyId = Number.parseInt(rawId, 10)
  return <PolicyViewClient policyId={policyId} />
}

export default function PolicyViewStaticPage() {
  return (
    <Suspense fallback={null}>
      <PolicyViewByQuery />
    </Suspense>
  )
}
