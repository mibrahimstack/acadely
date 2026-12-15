import {
  ArrowRight,
  BellRing,
  Bot,
  CalendarClock,
  FileSearch,
  GitCompareArrows,
  KeyRound,
  ListChecks,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProductPreview } from "@/features/marketing/product-preview";

const features = [
  {
    icon: RefreshCw,
    title: "Automatic Classroom sync",
    body: "New assignments, edits and changed deadlines are picked up on a schedule. Nothing to check by hand.",
  },
  {
    icon: FileSearch,
    title: "Requirements with receipts",
    body: "Every extracted requirement quotes the exact sentence it came from. If there's no quote, it isn't presented as fact.",
  },
  {
    icon: GitCompareArrows,
    title: "Conflicts, surfaced",
    body: "When an email and Classroom disagree on a deadline, you see both and decide. Acadely never picks silently.",
  },
  {
    icon: CalendarClock,
    title: "Deadlines you can trust",
    body: "Shown in your time zone. A date without a time stays a date. No invented midnights.",
  },
  {
    icon: ListChecks,
    title: "Plans you control",
    body: "Assignments become tasks traced to requirements. Optional suggestions are labeled as suggestions.",
  },
  {
    icon: Bot,
    title: "A course-aware assistant",
    body: "Answers grounded in your course materials, with citations. If the answer isn't in them, it says so instead of guessing.",
  },
];

const steps = [
  {
    title: "Connect read-only",
    body: "Sign in with Google and grant read-only Classroom access. Gmail is optional and separate.",
  },
  {
    title: "Acadely reads the sources",
    body: "Courses, coursework, materials and announcements are retrieved and versioned, along with any files you add.",
  },
  {
    title: "Review the interpretation",
    body: "See instructions and extracted requirements side by side. Answer anything ambiguous.",
  },
  {
    title: "Stay ahead",
    body: "Get a plan, reminders before deadlines, and alerts when something changes.",
  },
];

const privacy = [
  {
    icon: KeyRound,
    title: "Minimum permissions",
    body: "Read-only Classroom scopes, and read-only Gmail only if you turn it on. From Google Drive, only the files you choose. No teacher or admin access.",
  },
  {
    icon: Lock,
    title: "Encrypted tokens",
    body: "Google tokens are encrypted at rest and never sent to the AI service or your browser.",
  },
  {
    icon: ShieldCheck,
    title: "Local AI",
    body: "Models run with Ollama on the server that runs Acadely. Your coursework isn't sent to a third-party AI service.",
  },
  {
    icon: BellRing,
    title: "You approve external actions",
    body: "Acadely never submits work, sends email or contacts anyone on your behalf.",
  },
  {
    icon: Trash2,
    title: "Export and delete anytime",
    body: "Download everything as JSON, or revoke access and delete all your data.",
  },
];

const faqs = [
  {
    q: "Does Acadely submit assignments for me?",
    a: "No. It never submits work, sends emails or contacts instructors. Any future external action would need your explicit approval each time.",
  },
  {
    q: "What if an assignment has no due date?",
    a: "Then Acadely shows “no due date in source”. It doesn't estimate one, and the assignment isn't placed on the calendar.",
  },
  {
    q: "Does it read my email?",
    a: "Only if you turn on the optional Gmail integration, which asks for its own permission. Classroom works without it.",
  },
  {
    q: "Can my school block it?",
    a: "Yes. Google Workspace for Education administrators can restrict third-party apps. If yours does, Acadely shows the error and you can upload files manually instead.",
  },
  {
    q: "Is the AI's output always right?",
    a: "No AI is. That's why every requirement is tied to a quote you can check, ambiguities are flagged for you, and every analysis and plan names the model that made it.",
  },
  {
    q: "Is Acadely available now?",
    a: "Acadely is open source and self-hosted: you run it with your own Google Cloud project (see the deployment guide). Opening it to more than the test users you list needs Google's app verification. The demo needs nothing at all.",
  },
];

export default function LandingPage() {
  return (
    <>
      <section className="relative overflow-hidden">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(60%_50%_at_50%_0%,oklch(0.7_0.15_280/0.18),transparent_70%)]"
        />
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-4 pt-16 pb-20 md:px-6 lg:grid-cols-[1.05fr_1fr] lg:pt-24">
          {/* CSS animation (not JS) so the hero is visible in server-rendered HTML. */}
          <div className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 space-y-6 text-center duration-500 lg:text-left">
            <Badge variant="outline" className="text-info border-info/30">
              Open source · self-hosted · demo available
            </Badge>
            <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
              Every deadline and requirement,{" "}
              <span className="from-primary bg-gradient-to-r to-[oklch(0.55_0.2_300)] bg-clip-text text-transparent">
                traced to its source.
              </span>
            </h1>
            <p className="text-muted-foreground mx-auto max-w-xl text-lg text-pretty lg:mx-0">
              Acadely watches your Google Classroom, works out what each assignment actually asks
              for, and shows you the evidence. It never fills gaps with guesses.
            </p>
            <div className="flex flex-col justify-center gap-3 sm:flex-row lg:justify-start">
              <Button asChild size="lg">
                <Link href="/signin">Connect Google Classroom</Link>
              </Button>
              <Button asChild size="lg" variant="outline">
                <Link href="/demo/dashboard">
                  Explore the demo <ArrowRight />
                </Link>
              </Button>
            </div>
            <p className="text-muted-foreground text-xs">
              Read-only Classroom access · Local AI · Nothing sent without your approval
            </p>
          </div>
          <div className="motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-4 delay-150 duration-700 fill-mode-both">
            <ProductPreview />
          </div>
        </div>
      </section>

      <section id="features" className="scroll-mt-20 border-t py-20">
        <div className="mx-auto max-w-6xl space-y-10 px-4 md:px-6">
          <div className="reveal mx-auto max-w-2xl space-y-3 text-center">
            <h2 className="text-3xl font-semibold tracking-tight">
              Built to be checked, not just trusted
            </h2>
            <p className="text-muted-foreground">
              One place for everything your courses expect, with the source one click away. Try each
              feature with sample data in the demo, or connect your own Classroom.
            </p>
          </div>
          <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => (
              <li key={f.title}>
                <div className="reveal bg-card h-full space-y-3 rounded-xl border p-5">
                  <div className="flex items-center justify-between">
                    <span className="bg-accent text-accent-foreground flex size-9 items-center justify-center rounded-lg">
                      <f.icon className="size-4" aria-hidden />
                    </span>
                  </div>
                  <h3 className="font-medium">{f.title}</h3>
                  <p className="text-muted-foreground text-sm">{f.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="how-it-works" className="bg-muted/30 scroll-mt-20 border-t py-20">
        <div className="mx-auto max-w-6xl space-y-10 px-4 md:px-6">
          <div className="reveal mx-auto max-w-2xl space-y-3 text-center">
            <h2 className="text-3xl font-semibold tracking-tight">How it works</h2>
            <p className="text-muted-foreground">
              Four steps, and you stay in control of each one.
            </p>
          </div>
          <ol className="grid gap-4 md:grid-cols-4">
            {steps.map((s, i) => (
              <li key={s.title}>
                <div className="reveal space-y-2">
                  <span className="border-primary/30 text-primary flex size-8 items-center justify-center rounded-full border text-sm font-semibold">
                    {i + 1}
                  </span>
                  <h3 className="font-medium">{s.title}</h3>
                  <p className="text-muted-foreground text-sm">{s.body}</p>
                </div>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="privacy" className="scroll-mt-20 border-t py-20">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 md:px-6 lg:grid-cols-[1fr_1.4fr]">
          <div className="reveal space-y-3">
            <h2 className="text-3xl font-semibold tracking-tight">Private by design</h2>
            <p className="text-muted-foreground">
              Your coursework is your business. Acadely asks for as little access as possible and
              keeps you in charge of anything that leaves it.
            </p>
          </div>
          <ul className="grid gap-5 sm:grid-cols-2">
            {privacy.map((p) => (
              <li key={p.title}>
                <div className="reveal flex gap-3">
                  <p.icon className="text-primary mt-0.5 size-5 shrink-0" aria-hidden />
                  <div className="space-y-1">
                    <h3 className="text-sm font-medium">{p.title}</h3>
                    <p className="text-muted-foreground text-sm">{p.body}</p>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="faq" className="bg-muted/30 scroll-mt-20 border-t py-20">
        <div className="mx-auto max-w-3xl space-y-8 px-4 md:px-6">
          <h2 className="text-center text-3xl font-semibold tracking-tight">Questions</h2>
          <Accordion type="single" collapsible className="bg-card rounded-xl border px-4">
            {faqs.map((f, i) => (
              <AccordionItem key={f.q} value={`q${i}`}>
                <AccordionTrigger>{f.q}</AccordionTrigger>
                <AccordionContent className="text-muted-foreground">{f.a}</AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      <section className="border-t py-20">
        <div className="reveal mx-auto max-w-2xl space-y-5 px-4 text-center">
          <h2 className="text-3xl font-semibold tracking-tight">See it with sample data</h2>
          <p className="text-muted-foreground">
            The demo runs entirely on invented courses, so you can explore without connecting
            anything.
          </p>
          <Button asChild size="lg">
            <Link href="/demo/dashboard">
              Open the demo <ArrowRight />
            </Link>
          </Button>
        </div>
      </section>
    </>
  );
}
