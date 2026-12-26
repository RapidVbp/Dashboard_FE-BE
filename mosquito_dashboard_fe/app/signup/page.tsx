"use client"

import { useEffect } from "react"
import { useRouter } from "next/navigation"
import AuthShell from "@/components/auth/AuthShell"

// Public self-signup has been removed — accounts are created by an
// administrator (super admin, or a cluster admin for their own cluster).
// Anyone landing here is sent to the login page.
export default function SignupRemovedPage() {
  const router = useRouter()

  useEffect(() => {
    router.replace("/login")
  }, [router])

  return (
    <AuthShell title="Accounts are created by an administrator">
      <p className="mt-2 font-raleway text-sm text-gray-600">
        Please contact your administrator to get an account. Redirecting you to sign in…
      </p>
    </AuthShell>
  )
}
