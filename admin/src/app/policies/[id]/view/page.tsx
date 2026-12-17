"use client"

import { useParams } from "next/navigation"
import { PolicyViewClient } from "@/components/policy-view-client"

export default function ViewPolicyPage() {
  const params = useParams()
  const id = Number.parseInt(String(params.id || ""), 10)
  return <PolicyViewClient policyId={id} />
}
