import Link from "next/link"
import AuthShell from "@/components/auth/AuthShell"

// Any unknown URL. Same look as the sign-in pages; "/" sends signed-out
// visitors on to login, so one link serves everyone.
export default function NotFound() {
  return (
    <AuthShell title="Page not found" subtitle="Error 404. The page you asked for doesn't exist or has moved.">
      <Link href="/"
        className="w-full py-2.5 px-3 flex items-center justify-center bg-linear-to-r from-secondary to-primary font-semibold text-white text-sm rounded-md">
        Go to the dashboard
      </Link>
    </AuthShell>
  )
}
