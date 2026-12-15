import Link from "next/link";
import { ChevronLeft } from "lucide-react";

export function PageHeader({ title, subtitle, back }: { title: string; subtitle?: string; back?: string }) {
  return (
    <header className="pt-2">
      {back && (
        <Link href={back} className="mb-1 inline-flex items-center text-sm text-stone-500">
          <ChevronLeft size={16} /> Kembali
        </Link>
      )}
      <h1 className="text-2xl font-semibold">{title}</h1>
      {subtitle && <p className="text-sm text-stone-500 dark:text-stone-400">{subtitle}</p>}
    </header>
  );
}
