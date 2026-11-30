import { AlertTriangle, ArrowLeft, ArrowRight, Eye, Info, Mail } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { Suspense } from "react";
import { Brand } from "@/components/brand";
import { signInErrorMessage } from "@/features/auth/signin-errors";
import { authConfig } from "@/lib/server/auth-config";
import { serverEnv } from "@/lib/server/env";
import { getOptionalUser } from "@/lib/server/session";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = { title: "Sign in" };

/** Scopes from docs/google-integration.md §2 (verified against the Classroom API reference). */
const permissions = [
  {
    scope: "classroom.courses.readonly",
    what: "See your Classroom courses",
    why: "To know which courses you're enrolled in.",
  },
  {
    scope: "classroom.coursework.me.readonly",
    what: "See your coursework and submission status",
    why: "To find assignments, due dates and whether you've turned them in.",
  },
  {
    scope: "classroom.courseworkmaterials.readonly",
    what: "See course materials",
    why: "So the assistant can answer from your own course content.",
  },
  {
    scope: "classroom.announcements.readonly",
    what: "See announcements",
    why: "Instructors often post deadline changes there.",
  },
];

function GoogleIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-4" aria-hidden>
      <path
        fill="#4285F4"
        d="M22.6 12.2c0-.7-.1-1.4-.2-2H12v3.8h6a5.1 5.1 0 0 1-2.2 3.4v2.8h3.6c2.1-1.9 3.2-4.8 3.2-8Z"
      />
      <path
        fill="#34A853"
        d="M12 23c3 0 5.5-1 7.3-2.7l-3.6-2.8c-1 .7-2.2 1.1-3.7 1.1-2.9 0-5.3-1.9-6.2-4.5H2.1v2.9A11 11 0 0 0 12 23Z"
      />
      <path fill="#FBBC05" d="M5.8 14.1a6.6 6.6 0 0 1 0-4.2V7H2.1a11 11 0 0 0 0 10l3.7-2.9Z" />
      <path
        fill="#EA4335"
        d="M12 5.4c1.6 0 3 .6 4.2 1.6l3.1-3.1A11 11 0 0 0 2.1 7l3.7 2.9C6.7 7.3 9.1 5.4 12 5.4Z"
      />
    </svg>
  );
}

async function SignInActions({
  searchParams,
}: {
  searchParams: PageProps<"/signin">["searchParams"];
}) {
  await connection();
  if (await getOptionalUser()) redirect("/app/dashboard");
  const params = await searchParams;
  const config = authConfig();
  const code = typeof params.error === "string" ? params.error : null;
  // The "not configured" notice below already explains that case; don’t show it twice.
  const error = signInErrorMessage(code === "not_configured" && !config.configured ? null : code);
  const dev = serverEnv().NODE_ENV === "development";

  return (
    <>
      <CardContent className="space-y-3 pt-0">
        {error ? (
          <Alert variant="destructive">
            <AlertTriangle />
            <AlertTitle>{error.title}</AlertTitle>
            <AlertDescription>{error.action}</AlertDescription>
          </Alert>
        ) : null}
        {!config.configured ? (
          <Alert>
            <Info />
            <AlertTitle>Google sign-in isn’t set up on this server yet</AlertTitle>
            <AlertDescription>
              {dev
                ? `Missing in .env: ${config.missing.join(", ")}. See docs/google-integration.md §4.`
                : "Explore the full interface with sample data in the meantime."}
            </AlertDescription>
          </Alert>
        ) : null}
      </CardContent>
      <CardFooter className="flex flex-col gap-2 sm:flex-row">
        {config.configured ? (
          <Button asChild className="w-full sm:flex-1">
            {/* A plain link: the OAuth start is a full-page navigation to Google. */}
            <a href="/api/auth/google">
              <GoogleIcon /> Continue with Google
            </a>
          </Button>
        ) : (
          <Button className="w-full sm:flex-1" variant="outline" disabled>
            <GoogleIcon /> Continue with Google
          </Button>
        )}
        <Button
          asChild
          variant={config.configured ? "outline" : "default"}
          className="w-full sm:flex-1"
        >
          <Link href="/demo/dashboard">
            Explore the demo <ArrowRight />
          </Link>
        </Button>
      </CardFooter>
    </>
  );
}

function ActionsFallback() {
  return (
    <CardFooter className="flex flex-col gap-2 sm:flex-row">
      <Button className="w-full sm:flex-1" variant="outline" disabled>
        <GoogleIcon /> Continue with Google
      </Button>
      <Button asChild className="w-full sm:flex-1">
        <Link href="/demo/dashboard">
          Explore the demo <ArrowRight />
        </Link>
      </Button>
    </CardFooter>
  );
}

export default function SignInPage({ searchParams }: PageProps<"/signin">) {
  return (
    <div
      id="main"
      tabIndex={-1}
      className="relative flex flex-1 items-center justify-center px-4 py-12 outline-none"
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(50%_40%_at_50%_0%,oklch(0.7_0.15_280/0.15),transparent_70%)]"
      />
      <div className="w-full max-w-lg space-y-6">
        <div className="flex items-center justify-between">
          <Link href="/" aria-label="Acadely home">
            <Brand />
          </Link>
          <Button asChild variant="ghost" size="sm">
            <Link href="/">
              <ArrowLeft /> Back
            </Link>
          </Button>
        </div>

        <Card>
          <CardHeader>
            <CardTitle as="h1" className="text-xl">
              Connect your Google account
            </CardTitle>
            <CardDescription>
              Acadely signs you in with Google and asks for read-only access to Google Classroom.
              Here’s exactly what it will request.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <ul className="space-y-3">
              {permissions.map((p) => (
                <li key={p.scope} className="flex gap-3">
                  <Eye className="text-primary mt-0.5 size-4 shrink-0" aria-hidden />
                  <div className="space-y-0.5">
                    <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                      {p.what}{" "}
                      <Badge variant="secondary" className="text-[10px]">
                        Read-only
                      </Badge>
                    </p>
                    <p className="text-muted-foreground text-xs">{p.why}</p>
                    <p className="text-muted-foreground font-mono text-[10px]">{p.scope}</p>
                  </div>
                </li>
              ))}
              <li className="flex gap-3">
                <Mail className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
                <div className="space-y-0.5">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium">
                    Gmail{" "}
                    <Badge variant="outline" className="text-[10px]">
                      Optional, asked separately
                    </Badge>
                  </p>
                  <p className="text-muted-foreground text-xs">
                    Not requested at sign-in. You can turn it on later, with its own permission
                    screen.
                  </p>
                </div>
              </li>
            </ul>
            <p className="text-muted-foreground text-xs">
              Acadely never requests teacher or administrator permissions, and never submits work or
              sends email for you.
            </p>
          </CardContent>
          <Suspense fallback={<ActionsFallback />}>
            <SignInActions searchParams={searchParams} />
          </Suspense>
        </Card>
      </div>
    </div>
  );
}
