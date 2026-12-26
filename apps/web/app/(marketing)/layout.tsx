import Link from "next/link";
import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme-toggle";
import { Button } from "@/components/ui/button";

const sections = [
  { href: "#features", label: "Features" },
  { href: "#how-it-works", label: "How it works" },
  { href: "#privacy", label: "Privacy" },
  { href: "#faq", label: "FAQ" },
];

export default function MarketingLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="bg-background sticky top-0 z-40 border-b">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 md:px-6">
          <Link href="/" aria-label="Acadely home">
            <Brand />
          </Link>
          <nav aria-label="Page sections" className="hidden items-center gap-5 text-sm md:flex">
            {sections.map((s) => (
              <a
                key={s.href}
                href={s.href}
                className="text-muted-foreground hover:text-foreground decoration-highlight decoration-2 underline-offset-8 transition-colors hover:underline"
              >
                {s.label}
              </a>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <ThemeToggle />
            <Button asChild variant="ghost" className="hidden sm:inline-flex">
              <Link href="/signin">Sign in</Link>
            </Button>
            <Button asChild>
              <Link href="/demo/dashboard">Try the demo</Link>
            </Button>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1} className="flex-1 outline-none">
        {children}
      </main>
      <footer className="border-t">
        <div className="text-muted-foreground mx-auto flex max-w-6xl flex-col gap-6 px-4 py-10 text-sm md:flex-row md:items-start md:justify-between md:px-6">
          <div className="space-y-2">
            <Brand className="text-foreground" />
            <p className="max-w-xs">An evidence-based academic assistant, free and open source.</p>
          </div>
          <nav aria-label="Footer" className="grid grid-cols-2 gap-x-12 gap-y-2">
            <Link href="/demo/dashboard" className="hover:text-foreground">
              Demo
            </Link>
            <Link href="/signin" className="hover:text-foreground">
              Sign in
            </Link>
            <a href="#privacy" className="hover:text-foreground">
              Privacy &amp; security
            </a>
            <a href="#faq" className="hover:text-foreground">
              FAQ
            </a>
            <a
              href="https://github.com/mibrahimstack/acadely"
              target="_blank"
              rel="noreferrer"
              className="hover:text-foreground"
            >
              Source on GitHub
            </a>
          </nav>
        </div>
        <p className="text-muted-foreground mx-auto max-w-6xl px-4 pb-8 text-xs md:px-6">
          Not affiliated with or endorsed by Google. Google Classroom and Gmail are trademarks of
          Google LLC.
        </p>
      </footer>
    </div>
  );
}
