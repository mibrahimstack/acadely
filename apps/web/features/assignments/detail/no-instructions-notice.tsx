import type { AssignmentDetail } from "@acadely/shared-types";
import { FileQuestion } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { hasReadableInstructions } from "../labels";
import { DocumentUpload } from "./document-upload";

/**
 * Shown when Acadely has no instruction text for an assignment (no description, and no file it
 * could read), so the student knows which file to add instead of only seeing an empty result.
 */
export function NoInstructionsNotice({ assignment: a }: { assignment: AssignmentDetail }) {
  if (hasReadableInstructions(a)) return null;
  const unread = a.attachments.filter((f) => f.origin === "classroom").map((f) => f.fileName);
  return (
    <Alert className="border-warning/40">
      <FileQuestion className="text-warning" />
      <AlertTitle>Acadely has no instructions to read yet</AlertTitle>
      <AlertDescription className="space-y-3">
        <p>
          {unread.length
            ? `This assignment has no description in Classroom, and Acadely hasn’t read its attachments: ${unread.join(", ")}. If the instructions are in one of them, add it here. Then analyze the assignment.`
            : "This assignment has no description or attachments in Classroom. If your teacher gave you the instructions another way, add the file here. Then analyze the assignment."}
        </p>
        <DocumentUpload assignmentId={a.id} fromDrive={a.canPickFromDrive ?? false} />
      </AlertDescription>
    </Alert>
  );
}
