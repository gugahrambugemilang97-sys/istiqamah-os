"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { CalendarClock, HandHeart, Settings2, Sunrise } from "lucide-react";
import clsx from "clsx";

const items = [
  { href: "/", label: "Hari Ini", icon: Sunrise },
  { href: "/tasks", label: "Fokus", icon: CalendarClock },
  { href: "/amal", label: "Amal", icon: HandHeart },
  { href: "/settings", label: "Pengaturan", icon: Settings2 },
];

export function BottomNav() {
  const path = usePathname();
  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-stone-200/70 bg-sand-50/90 backdrop-blur dark:border-night-700 dark:bg-night-900/90">
      <ul className="mx-auto flex max-w-md justify-around px-4 pb-[max(env(safe-area-inset-bottom),0.5rem)] pt-2">
        {items.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? path === "/" : path.startsWith(href);
          return (
            <li key={href}>
              <Link
                href={href}
                className={clsx(
                  "flex flex-col items-center gap-0.5 rounded-xl px-3 py-1 text-xs",
                  active ? "text-sage-600 dark:text-sage-100" : "text-stone-400",
                )}
              >
                <Icon size={22} strokeWidth={active ? 2.2 : 1.6} />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
