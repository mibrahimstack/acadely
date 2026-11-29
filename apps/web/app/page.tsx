import { Button } from "@/components/ui/button";

/**
 * Phase 1 placeholder. The marketing landing page is built in Phase 2.
 * This page only states the project status and links to the live health check.
 */
export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 px-6 py-24">
      <p className="text-muted-foreground text-sm font-medium tracking-wide uppercase">
        Development build
      </p>
      <h1 className="text-4xl font-semibold tracking-tight">Acadely</h1>
      <p className="text-muted-foreground text-lg leading-relaxed">
        An evidence-based academic assistant for Google Classroom. The project is in Phase 1
        (infrastructure). No Google account can be connected yet.
      </p>
      <div>
        <Button asChild variant="outline">
          <a href="/api/health">View service health</a>
        </Button>
      </div>
    </main>
  );
}
