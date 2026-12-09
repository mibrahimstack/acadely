"use client";

import type {
  AssistantCitation,
  AssistantConversation,
  AssistantMessage,
} from "@acadely/shared-types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink, Loader2, MessageSquarePlus, SearchX, Send, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { apiFetch, ApiRequestError } from "@/lib/client/api";
import { cn } from "@/lib/utils";

const ALL_COURSES = "all";

interface Props {
  conversations: AssistantConversation[];
  courses: { id: string; name: string }[];
}

/** Only Classroom links and in-app pages are rendered as links. */
function safeHref(href: string | null): { href: string; external: boolean } | null {
  if (!href) return null;
  if (href.startsWith("/app/")) return { href, external: false };
  return href.startsWith("https://") ? { href, external: true } : null;
}

function SourceLink({ citation }: { citation: AssistantCitation }) {
  const link = safeHref(citation.href);
  const label = (
    <>
      {citation.label}
      {citation.page ? `, page ${citation.page}` : ""}
    </>
  );
  if (!link) return <span className="font-medium">{label}</span>;
  return link.external ? (
    <a
      href={link.href}
      target="_blank"
      rel="noreferrer"
      className="font-medium underline-offset-2 hover:underline"
    >
      {label} <ExternalLink className="inline size-3" aria-hidden />
    </a>
  ) : (
    <Link href={link.href} className="font-medium underline-offset-2 hover:underline">
      {label}
    </Link>
  );
}

function AssistantAnswer({ message }: { message: AssistantMessage }) {
  if (message.status === "not_in_materials")
    return (
      <Alert>
        <SearchX aria-hidden />
        <AlertTitle>Not in your materials</AlertTitle>
        <AlertDescription>{message.text}</AlertDescription>
      </Alert>
    );
  if (message.status === "failed")
    return (
      <Alert variant="destructive">
        <AlertTitle>No answer</AlertTitle>
        <AlertDescription>{message.text}</AlertDescription>
      </Alert>
    );
  // Number each distinct quote once, in order of first use.
  const sources: AssistantCitation[] = [];
  const numberOf = (c: AssistantCitation) => {
    const i = sources.findIndex((s) => s.quote === c.quote && s.label === c.label);
    if (i >= 0) return i + 1;
    sources.push(c);
    return sources.length;
  };
  const segments = message.segments.map((s) => ({ text: s.text, refs: s.citations.map(numberOf) }));
  return (
    <Card className="gap-3 p-4">
      <p className="leading-relaxed">
        {segments.map((s, i) => (
          <span key={i}>
            {s.text}
            {s.refs.map((n) => (
              <sup key={n} className="text-primary ml-0.5 font-medium">
                [{n}]
              </sup>
            ))}{" "}
          </span>
        ))}
      </p>
      <ol className="space-y-2 border-t pt-3 text-sm">
        {sources.map((c, i) => (
          <li key={i} className="flex gap-2">
            <span className="text-muted-foreground w-6 shrink-0">[{i + 1}]</span>
            <div className="min-w-0 space-y-1">
              <SourceLink citation={c} />
              <blockquote className="text-muted-foreground border-l-2 pl-2 italic">
                “{c.quote}”
              </blockquote>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function Thread({ messages, pending }: { messages: AssistantMessage[]; pending: string | null }) {
  return (
    <ol className="space-y-4" aria-live="polite">
      {messages.map((m) => (
        <li key={m.id} className={cn(m.role === "student" && "flex justify-end")}>
          {m.role === "student" ? (
            <p className="bg-primary text-primary-foreground max-w-[80%] rounded-2xl px-4 py-2">
              {m.text}
            </p>
          ) : (
            <AssistantAnswer message={m} />
          )}
        </li>
      ))}
      {pending ? (
        <>
          <li className="flex justify-end">
            <p className="bg-primary/70 text-primary-foreground max-w-[80%] rounded-2xl px-4 py-2">
              {pending}
            </p>
          </li>
          <li className="text-muted-foreground flex items-center gap-2 text-sm">
            <Loader2 className="size-4 animate-spin" aria-hidden />
            Searching your materials and checking every quote. On a laptop this can take a minute.
          </li>
        </>
      ) : null}
    </ol>
  );
}

export function AssistantView({ conversations: initial, courses }: Props) {
  const qc = useQueryClient();
  const [selected, setSelected] = useState<string | null>(initial[0]?.id ?? null);
  const [course, setCourse] = useState(ALL_COURSES);
  const [question, setQuestion] = useState("");

  const list = useQuery({
    queryKey: ["assistant", "conversations"],
    queryFn: () =>
      apiFetch<{ conversations: AssistantConversation[] }>("/api/assistant/conversations").then(
        (r) => r.conversations,
      ),
    initialData: initial,
  });
  const thread = useQuery({
    queryKey: ["assistant", "messages", selected],
    queryFn: () =>
      apiFetch<{ conversation: AssistantConversation; messages: AssistantMessage[] }>(
        `/api/assistant/conversations/${selected ?? ""}/messages`,
      ),
    enabled: selected !== null,
  });

  const send = useMutation({
    mutationFn: async (q: string) => {
      if (selected)
        return apiFetch<{ messages: AssistantMessage[] }>(
          `/api/assistant/conversations/${selected}/messages`,
          { method: "POST", body: { question: q } },
        ).then(() => selected);
      const started = await apiFetch<{ conversation: AssistantConversation }>(
        "/api/assistant/conversations",
        { method: "POST", body: { question: q, courseId: course === ALL_COURSES ? null : course } },
      );
      return started.conversation.id;
    },
    onSuccess: async (id) => {
      setQuestion("");
      setSelected(id);
      await qc.invalidateQueries({ queryKey: ["assistant"] });
    },
    onError: (err) =>
      toast.error("Couldn’t ask the assistant", {
        description: err instanceof ApiRequestError ? err.message : undefined,
      }),
  });

  const remove = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/assistant/conversations/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      setSelected(null);
      await qc.invalidateQueries({ queryKey: ["assistant"] });
    },
  });

  const current = list.data.find((c) => c.id === selected) ?? null;
  const courseName = (id: string | null) =>
    id ? (courses.find((c) => c.id === id)?.name ?? "A course") : "All courses";
  const submit = () => {
    const q = question.trim();
    if (q && !send.isPending) send.mutate(q);
  };

  return (
    <div className="grid gap-4 md:grid-cols-[16rem_1fr]">
      <nav aria-label="Conversations" className="space-y-2">
        <Button
          variant="outline"
          className="w-full justify-start"
          onClick={() => setSelected(null)}
        >
          <MessageSquarePlus /> New question
        </Button>
        <ul className="space-y-1">
          {list.data.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => setSelected(c.id)}
                aria-current={c.id === selected ? "true" : undefined}
                className={cn(
                  "hover:bg-accent w-full truncate rounded-md px-3 py-2 text-left text-sm",
                  c.id === selected && "bg-accent font-medium",
                )}
              >
                {c.title}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <section className="min-w-0 space-y-4">
        {current ? (
          <div className="flex items-center justify-between gap-2">
            <p className="text-muted-foreground text-sm">
              Searching: {courseName(current.courseId)}
            </p>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => remove.mutate(current.id)}
              disabled={remove.isPending}
            >
              <Trash2 /> Delete conversation
            </Button>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-muted-foreground text-sm">
              Answers come only from your synced assignments, announcements and uploaded files.
              Every sentence is backed by a quote; if your materials don’t say, the assistant tells
              you so.
            </p>
            <Select value={course} onValueChange={setCourse}>
              <SelectTrigger className="w-full sm:w-72" aria-label="Course to search">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_COURSES}>All courses</SelectItem>
                {courses.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {selected && thread.isPending ? (
          <Loader2 className="text-muted-foreground size-5 animate-spin" aria-label="Loading" />
        ) : (
          <Thread
            messages={selected ? (thread.data?.messages ?? []) : []}
            pending={send.isPending ? (send.variables ?? null) : null}
          />
        )}

        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <Textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit();
              }
            }}
            placeholder={current ? "Ask a follow-up question" : "Ask about your courses"}
            aria-label="Your question"
            maxLength={2000}
            rows={2}
            className="resize-none"
          />
          <Button type="submit" disabled={send.isPending || !question.trim()} aria-label="Ask">
            {send.isPending ? <Loader2 className="animate-spin" /> : <Send />}
          </Button>
        </form>
      </section>
    </div>
  );
}
