"use client";

import { Download, Link2, Lock } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/** Demo-mode account controls: nothing is connected, export downloads the sample data. */
export function DemoAccountSection({ exportData }: { exportData: unknown }) {
  const downloadExport = () => {
    const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "acadely-demo-export.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Google account</CardTitle>
          <CardDescription>
            Acadely asks for read-only access to Classroom. Gmail is optional and separate.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <p className="flex items-center gap-2 text-sm font-medium">
              <Link2 className="size-4" aria-hidden /> No account connected (demo)
            </p>
            <p className="text-muted-foreground text-xs">
              Permission details are shown before you connect.
            </p>
          </div>
          <Button asChild variant="outline">
            <Link href="/signin">Connect Google</Link>
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Privacy &amp; data</CardTitle>
          <CardDescription>Your academic data belongs to you.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Export your data</p>
              <p className="text-muted-foreground text-xs">Downloads the demo dataset as JSON.</p>
            </div>
            <Button type="button" variant="outline" onClick={downloadExport}>
              <Download /> Export
            </Button>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Delete account</p>
              <p className="text-muted-foreground text-xs">
                There is no account in demo mode. Once connected, this revokes Google access and
                deletes all your data.
              </p>
            </div>
            <Button type="button" variant="destructive" disabled>
              <Lock /> Delete account
            </Button>
          </div>
        </CardContent>
      </Card>
    </>
  );
}
