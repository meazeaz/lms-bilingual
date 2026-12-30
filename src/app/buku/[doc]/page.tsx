import { promises as fs } from "node:fs";
import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { bookByLevel } from "@/lib/curriculum";
import { SOURCE_LABEL, parseSourceSlug, sourcePath } from "@/lib/curriculum-sources";
import { PdfViewer } from "./pdf-viewer";

export const metadata: Metadata = { title: "Buku Guru" };

/** Membuka PDF sumber (khusus guru & admin). */
export default async function SourceViewerPage({ params }: { params: Promise<{ doc: string }> }) {
  const user = await requireUser();
  if (user.role !== "ADMIN" && user.role !== "TEACHER") redirect("/login");

  const { doc } = await params;
  const parsed = parseSourceSlug(doc);
  const path = parsed ? sourcePath(parsed.kind, parsed.unit, parsed.level) : null;
  if (!parsed || !path) notFound();
  const stat = await fs.stat(path).catch(() => null);
  if (!stat) notFound();

  const book = bookByLevel(parsed.level);
  return (
    <PdfViewer
      src={`/api/sumber/${doc}`}
      size={stat.size}
      title={`${SOURCE_LABEL[parsed.kind]} · Unit ${parsed.unit}`}
      subtitle={`${book.title} · Kelas ${book.grade}`}
      fileName={`${book.title.replace("!", "")} - Unit ${parsed.unit} - ${SOURCE_LABEL[parsed.kind].replace("'", "")}.pdf`}
    />
  );
}
