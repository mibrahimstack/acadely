"use client";

import { FolderOpen, Loader2, Upload } from "lucide-react";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { apiFetch, ApiRequestError, apiUpload } from "@/lib/client/api";

const MAX_BYTES = 20 * 1024 * 1024;

/**
 * Lets the student share a copy of an assignment file (PDF, Word, plain text) for analysis.
 * The server checks the real file type from its contents; only the extracted text is kept.
 */
export function DocumentUpload({
  assignmentId,
  fromDrive = false,
}: {
  assignmentId: string;
  /** Also offer Google's file picker for the assignment's Drive attachments. */
  fromDrive?: boolean;
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const upload = async (file: File) => {
    if (file.size > MAX_BYTES) {
      toast.error("That file is larger than 20 MB.");
      return;
    }
    setBusy(true);
    try {
      const form = new FormData();
      form.set("file", file);
      await apiUpload(`/api/assignments/${assignmentId}/documents`, form);
      toast.success(`Added ${file.name}`, {
        description: "Analyze the assignment again to include it.",
      });
      router.refresh();
    } catch (err) {
      toast.error("Couldn’t add the file", {
        description: err instanceof ApiRequestError ? err.message : undefined,
      });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className="space-y-2 border-t pt-4">
      <input
        ref={input}
        type="file"
        accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
        className="sr-only"
        id={`upload-${assignmentId}`}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void upload(file);
        }}
      />
      <div className="flex flex-wrap gap-2">
        {fromDrive ? (
          <Button asChild size="sm">
            {/* A plain link: it leaves the app for Google, so it must never be prefetched. */}
            <a href={`/api/auth/google/drive?assignment=${assignmentId}`}>
              <FolderOpen /> Add from Google Drive
            </a>
          </Button>
        ) : null}
        <Button size="sm" variant="outline" disabled={busy} onClick={() => input.current?.click()}>
          {busy ? <Loader2 className="animate-spin" /> : <Upload />}
          {busy ? "Reading file…" : "Add a file"}
        </Button>
      </div>
      {fromDrive ? (
        <p className="text-muted-foreground text-xs">
          Google asks which of this assignment’s files to share. Acadely can open only the ones you
          choose.
        </p>
      ) : null}
      <p className="text-muted-foreground text-xs">
        PDF, Word (.docx) or text, up to 20 MB. Acadely keeps the text it reads, not the file.
        Scanned PDFs without text can’t be read.
      </p>
    </div>
  );
}

/** Removes a file the student shared. */
export function RemoveDocumentButton({
  documentId,
  fileName,
}: {
  documentId: string;
  fileName: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      variant="ghost"
      className="h-7 px-2 text-xs"
      disabled={busy}
      aria-label={`Remove ${fileName}`}
      onClick={async () => {
        setBusy(true);
        try {
          await apiFetch(`/api/documents/${documentId}`, { method: "DELETE" });
          toast.success(`Removed ${fileName}`);
          router.refresh();
        } catch (err) {
          toast.error("Couldn’t remove the file", {
            description: err instanceof ApiRequestError ? err.message : undefined,
          });
        } finally {
          setBusy(false);
        }
      }}
    >
      Remove
    </Button>
  );
}
