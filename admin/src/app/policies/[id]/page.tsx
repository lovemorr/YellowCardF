"use client"

import { useParams } from "next/navigation"
import { PolicyEditClient } from "@/components/policy-edit-client"

export default function EditPolicyPage() {
  const params = useParams()
  const id = Number.parseInt(String(params.id || ""), 10)
  return <PolicyEditClient policyId={id} />
}
