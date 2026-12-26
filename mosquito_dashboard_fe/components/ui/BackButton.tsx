import Link from "next/link";
import { ChevronLeft } from "lucide-react";

/** The one back button: a bordered chevron square that sits left of a page title. */
export default function BackButton({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      aria-label={label}
      title={label}
      className="shrink-0 border border-gray-300 rounded-lg p-1.5 text-gray-600 hover:bg-gray-50 hover:text-primary hover:border-primary transition-colors"
    >
      <ChevronLeft strokeWidth={1.5} size={18} />
    </Link>
  );
}
