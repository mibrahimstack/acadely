import { ArrowRight } from "lucide-react";
import Link from "next/link";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { ProductPreview } from "@/features/marketing/product-preview";

const features = [
  {
    title: "Automatic Classroom sync",
    body: "New assignments, edits and changed deadlines are picked up on a schedule. Nothing to check by hand.",
  },
  {
    title: "Requirements with receipts",
    body: "Every extracted requirement quotes the exact sentence it came from. If there's no quote, it isn't presented as fact.",
  },
  {
    title: "Conflicts, surfaced",
    body: "When an email and Classroom disagree on a deadline, you see both and decide. Acadely never picks silently.",
  },
  {
    title: "Deadlines you can trust",
    body: "Shown in your time zone. A date without a time stays a date. No invented midnights.",
  },
  {
    title: "Plans you control",
    body: "Assignments become tasks traced to requirements. Optional suggestions are labeled as suggestions.",
  },
  {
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
    title: "Minimum permissions",
    body: "Read-only Classroom scopes, and read-only Gmail only if you turn it on. From Google Drive, only the files you choose. No teacher or admin access.",
  },
  {
    title: "Encrypted tokens",
    body: "Google tokens are encrypted at rest and never sent to the AI service or your browser.",
  },
  {
    title: "Local AI",
    body: "Models run with Ollama on the server that runs Acadely. Your coursework isn't sent to a third-party AI service.",
  },
  {
    title: "You approve external actions",
    body: "Acadely never submits work, sends email or contacts anyone on your behalf.",
  },
  {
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

/** Two sources, one deadline: the same conflict as "Lab 4" in the demo. */
const conflict = [
  { source: "Google Classroom", says: "Friday, 23:59 UTC", quote: "dueTime 23:59" },
  {
    source: "Email from the course account",
    says: "Friday, 5 pm",
    quote: "now due Friday at 5 pm",
  },
];

const container = "mx-auto max-w-6xl px-4 md:px-6";
const heading = "text-3xl font-bold tracking-tight text-balance sm:text-4xl";

export default function LandingPage() {
  return (
    <>
      <section className={`${container} pt-14 pb-20 md:pt-20 lg:pb-28`}>
        <h1 className="max-w-4xl text-[2.6rem] leading-[1.02] font-extrabold tracking-[-0.025em] text-balance sm:text-6xl lg:text-7xl">
          Every deadline and requirement,{" "}
          <span className="marker marker-sweep">traced to its source.</span>
        </h1>
        <div className="mt-10 grid gap-12 lg:mt-14 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.75fr)] lg:gap-14">
          <div className="space-y-7">
            <p className="text-lg text-pretty">
              Acadely watches your Google Classroom, works out what each assignment actually asks
              for, and shows you the evidence. It never fills gaps with guesses.
            </p>
            <div className="flex flex-col gap-3 sm:flex-row lg:flex-col lg:items-start">
              <Button asChild size="xl">
                <Link href="/demo/dashboard">
                  Explore the demo{" "}
                  <ArrowRight className="transition-transform group-hover/button:translate-x-1" />
                </Link>
              </Button>
              <Button asChild size="xl" variant="outline">
                <Link href="/signin">Connect Google Classroom</Link>
              </Button>
            </div>
            <p className="text-muted-foreground border-t pt-5 text-sm">
              Open source · self-hosted · demo available
            </p>
          </div>
          <ProductPreview />
        </div>
      </section>

      <section className="bg-ink text-ink-foreground py-20 lg:py-24">
        <div
          className={`${container} grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]`}
        >
          <div className="space-y-4">
            <h2 className={heading}>When two sources disagree, you decide</h2>
            <p className="text-ink-muted max-w-md text-pretty">
              A teacher posts one deadline in Classroom and emails another. Acadely keeps both,
              shows you where each one came from, and changes nothing until you choose.
            </p>
            <Link
              href="/demo/assignments/a_os_scheduler"
              className="group inline-flex items-center gap-2 font-semibold underline decoration-[var(--highlight)] decoration-2 underline-offset-8"
            >
              Settle this one in the demo
              <ArrowRight
                className="size-4 transition-transform group-hover:translate-x-1"
                aria-hidden
              />
            </Link>
          </div>
          <div className="reveal grid sm:grid-cols-2">
            {conflict.map((c, i) => (
              <div
                key={c.source}
                className={`space-y-3 border border-white/20 p-6 ${i ? "rounded-b-lg max-sm:border-t-0 sm:rounded-r-lg sm:rounded-bl-none sm:border-l-0" : "rounded-t-lg sm:rounded-l-lg sm:rounded-tr-none"}`}
              >
                <p className="text-ink-muted text-sm">{c.source}</p>
                <p className="text-2xl font-bold tracking-tight">{c.says}</p>
                <p className="text-sm">
                  <span className="box-decoration-clone bg-highlight text-highlight-foreground px-1 py-0.5">
                    “{c.quote}”
                  </span>
                </p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="features" className="scroll-mt-16 py-20 lg:py-28">
        <div className={container}>
          <div className="max-w-2xl space-y-4">
            <h2 className={heading}>Built to be checked, not just trusted</h2>
            <p className="text-muted-foreground text-lg text-pretty">
              One place for everything your courses expect, with the source one click away.
            </p>
          </div>
          <dl className="mt-12 border-t">
            {features.map((f) => (
              <div
                key={f.title}
                className="group grid gap-x-10 gap-y-1.5 border-b py-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] md:py-7"
              >
                <dt className="text-xl font-semibold tracking-tight">
                  <span className="marker marker-hover">{f.title}</span>
                </dt>
                <dd className="text-muted-foreground max-w-xl text-pretty">{f.body}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      <section id="how-it-works" className="bg-muted scroll-mt-16 py-20 lg:py-24">
        <div className={container}>
          <h2 className={heading}>How it works</h2>
          <ol className="mt-12 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((s, i) => (
              <li key={s.title}>
                <span aria-hidden className="line-draw-scroll bg-primary block h-0.5" />
                <p className="mt-5 text-lg font-semibold tracking-tight">
                  <span className="text-muted-foreground mr-2 tabular-nums">{i + 1}</span>
                  {s.title}
                </p>
                <p className="text-muted-foreground mt-2 text-sm text-pretty">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section id="privacy" className="scroll-mt-16 py-20 lg:py-28">
        <div className={`${container} grid gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]`}>
          <div className="space-y-4 lg:sticky lg:top-28 lg:self-start">
            <h2 className={heading}>Private by design</h2>
            <p className="text-muted-foreground text-pretty">
              Your coursework is your business. Acadely asks for as little access as possible and
              keeps you in charge of anything that leaves it.
            </p>
          </div>
          <ul className="grid gap-x-10 gap-y-8 sm:grid-cols-2">
            {privacy.map((p) => (
              <li key={p.title} className="space-y-1.5">
                <h3 className="font-semibold">{p.title}</h3>
                <p className="text-muted-foreground text-sm text-pretty">{p.body}</p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section id="faq" className="scroll-mt-16 border-t py-20 lg:py-24">
        <div className={`${container} grid gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]`}>
          <h2 className={heading}>Questions</h2>
          <Accordion type="single" collapsible className="border-y">
            {faqs.map((f, i) => (
              <AccordionItem key={f.q} value={`q${i}`}>
                <AccordionTrigger className="py-4 text-base font-semibold">{f.q}</AccordionTrigger>
                <AccordionContent className="text-muted-foreground max-w-xl text-base">
                  {f.a}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      <section className="bg-highlight text-highlight-foreground py-16 lg:py-20">
        <div
          className={`${container} flex flex-col gap-8 md:flex-row md:items-end md:justify-between`}
        >
          <div className="max-w-xl space-y-3">
            <h2 className={heading}>See it with sample data</h2>
            <p className="text-lg text-pretty">
              The demo runs entirely on invented courses, so you can explore without connecting
              anything.
            </p>
          </div>
          <Button
            asChild
            size="xl"
            className="bg-ink text-ink-foreground hover:bg-ink/85 self-start"
          >
            <Link href="/demo/dashboard">
              Open the demo{" "}
              <ArrowRight className="transition-transform group-hover/button:translate-x-1" />
            </Link>
          </Button>
        </div>
      </section>
    </>
  );
}
