import { BookOpen } from "lucide-react";
import { Card, CardBody, CardHeader, buttonClass } from "@/components/ui";
import { BOOKS, bookByTitle } from "@/lib/curriculum";
import { teacherGuideHref } from "@/lib/curriculum-sources";

/** Daftar Teacher's Guide per buku & unit (khusus guru & admin). */
export function TeacherGuides({ unitTitles }: { unitTitles: Map<string, string> }) {
  return (
    <div className="space-y-6">
      {BOOKS.map((book) => (
        <Card key={book.level}>
          <CardHeader icon={BookOpen} title={`Teacher's Guide ${book.title}`} description={`Kelas ${book.grade} · langkah mengajar, naskah audio, dan kunci latihan buku. Siswa tidak dapat membukanya.`} />
          <CardBody>
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {Array.from({ length: book.units }, (_, i) => i + 1).map((unit) => {
                const href = teacherGuideHref(unit, book.level);
                const label = (
                  <>
                    <span className="block text-sm font-bold">Unit {unit}</span>
                    <span className="block text-xs text-slate-500">{href ? (unitTitles.get(`${book.title}|${unit}`) ?? "Buka PDF") : "Berkas belum tersedia di server"}</span>
                  </>
                );
                return (
                  <li key={unit}>
                    {href ? (
                      <a href={href} target="_blank" rel="noopener" className="block rounded-2xl p-3 text-ink ring-1 ring-slate-200 transition hover:bg-brand-50/60 hover:ring-brand-200">{label}</a>
                    ) : (
                      <div className="rounded-2xl p-3 text-slate-400 ring-1 ring-slate-100">{label}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          </CardBody>
        </Card>
      ))}
    </div>
  );
}

/** Tombol Teacher's Guide untuk unit sebuah RPP. Tidak tampil bila bukunya bukan Rise Up! atau berkasnya tidak ada. */
export function TeacherGuideButton({ book, unit }: { book: string | null; unit: number | null }) {
  const found = bookByTitle(book);
  const href = found && unit ? teacherGuideHref(unit, found.level) : null;
  if (!href) return null;
  return (
    <a href={href} target="_blank" rel="noopener" className={buttonClass("secondary", "sm")}>
      <BookOpen className="size-4" /> Teacher&apos;s Guide
    </a>
  );
}
