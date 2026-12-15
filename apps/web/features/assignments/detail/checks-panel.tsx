import type { AttachmentSummary, ValidationCheck } from "@acadely/shared-types";
import { AlertTriangle, CheckCircle2, FileText, XCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { DocumentUpload, RemoveDocumentButton } from "./document-upload";

const checkIcon = { passed: CheckCircle2, failed: XCircle, warning: AlertTriangle } as const;
const checkTone = {
  passed: "text-success",
  failed: "text-destructive",
  warning: "text-warning",
} as const;

export function ValidationPanel({ checks }: { checks: ValidationCheck[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Validation</CardTitle>
        <CardDescription>Deterministic checks run after every analysis.</CardDescription>
      </CardHeader>
      <CardContent>
        {checks.length ? (
          <ul className="space-y-3">
            {checks.map((c) => {
              const Icon = checkIcon[c.status];
              return (
                <li key={c.name} className="flex gap-3">
                  <Icon
                    className={cn("mt-0.5 size-4 shrink-0", checkTone[c.status])}
                    aria-label={c.status}
                  />
                  <div>
                    <p className="text-sm font-medium">{c.name}</p>
                    <p className="text-muted-foreground text-xs">{c.detail}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">No validation has run yet.</p>
        )}
      </CardContent>
    </Card>
  );
}

const fileStatus: Record<
  AttachmentSummary["processingStatus"],
  { label: string; className: string }
> = {
  pending: { label: "Pending", className: "bg-muted text-muted-foreground" },
  processed: { label: "Read", className: "bg-success-soft text-success" },
  unsupported: { label: "Unsupported type", className: "bg-muted text-muted-foreground" },
  inaccessible: { label: "Not accessible", className: "bg-destructive-soft text-destructive" },
  failed: { label: "Failed", className: "bg-destructive-soft text-destructive" },
};

export function AttachmentsPanel({
  attachments,
  uploadFor,
  fromDrive = false,
}: {
  attachments: AttachmentSummary[];
  /** Assignment id: enables sharing and removing files (real app only). */
  uploadFor?: string;
  fromDrive?: boolean;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Files</CardTitle>
        <CardDescription>Attachments and whether Acadely could read them.</CardDescription>
      </CardHeader>
      <CardContent>
        {attachments.length ? (
          <ul className="space-y-3">
            {attachments.map((f) => (
              <li key={f.id} className="flex gap-3">
                <FileText className="text-muted-foreground mt-0.5 size-4 shrink-0" aria-hidden />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate text-sm font-medium">{f.fileName}</p>
                    <Badge
                      className={cn(
                        "border-transparent text-[10px]",
                        fileStatus[f.processingStatus].className,
                      )}
                    >
                      {fileStatus[f.processingStatus].label}
                    </Badge>
                  </div>
                  {f.note ? <p className="text-muted-foreground text-xs">{f.note}</p> : null}
                </div>
                {uploadFor && f.origin === "upload" ? (
                  <RemoveDocumentButton documentId={f.id} fileName={f.fileName} />
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted-foreground text-sm">No attachments.</p>
        )}
        {uploadFor ? <DocumentUpload assignmentId={uploadFor} fromDrive={fromDrive} /> : null}
      </CardContent>
    </Card>
  );
}
