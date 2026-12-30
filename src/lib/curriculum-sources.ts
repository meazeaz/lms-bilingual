import "server-only";
import { existsSync } from "node:fs";
import path from "node:path";
import { BOOKS, type BookLevel } from "@/lib/curriculum";

/**
 * Berkas asli Rise Up! Teens (Teacher's Guide, soal Progress Test, kunci jawaban).
 * Disimpan di disk (folder `materi2`, tidak ikut git) dan hanya disajikan ke guru/admin.
 * Lokasi bisa diganti lewat env CURRICULUM_SOURCE_DIR saat di-hosting.
 */
export const SOURCE_DIR = process.env.CURRICULUM_SOURCE_DIR || path.join(process.cwd(), "materi2");

export type SourceKind = "tg" | "tes" | "kunci";

export const SOURCE_LABEL: Record<SourceKind, string> = {
  tg: "Teacher's Guide",
  tes: "Soal Progress Test",
  kunci: "Kunci jawaban tes",
};

/** Folder Teacher's Guide per nomor buku, relatif terhadap SOURCE_DIR. */
const TG_DIR: Record<BookLevel, string> = {
  1: "",
  2: path.join("kelas 8", "Rise_Up_Teens - Student Book 2-CTB", "Teacher's Guide Rise Up Teens LEVEL 2"),
  3: path.join("kelas 9", "Rise Up! Teens - Student Book 3-CTB", "Teacher's Guide Rise Up Teens LEVEL 3"),
};

/** Path berkas untuk jenis, unit & buku tertentu (daftar putih; tidak menerima path bebas). */
export function sourcePath(kind: SourceKind, unit: number, level: BookLevel = 1) {
  if (!Number.isInteger(unit) || unit < 1 || unit > 10) return null;
  // Soal tes & kunci baru tersedia untuk buku 1
  if (kind !== "tg" && level !== 1) return null;
  switch (kind) {
    case "tg":
      return path.join(SOURCE_DIR, TG_DIR[level], `RUT Teacher_s Guide LEVEL ${level} UNIT ${unit}.pdf`);
    case "tes":
      return path.join(SOURCE_DIR, "tugas", `TEST RUT LEVEL 1 UNIT ${unit}.pdf`);
    case "kunci":
      return path.join(SOURCE_DIR, "tugas", `TEST RUT LEVEL 1 UNIT ${unit} ANSWER.pdf`);
  }
}

/** Slug URL: "tg-3" = buku 1 unit 3, "tg-b2-3" = buku 2 unit 3. */
export function sourceSlug(kind: SourceKind, unit: number, level: BookLevel = 1) {
  return level === 1 ? `${kind}-${unit}` : `${kind}-b${level}-${unit}`;
}

export function parseSourceSlug(slug: string): { kind: SourceKind; unit: number; level: BookLevel } | null {
  const m = /^(tg|tes|kunci)-(?:b(\d)-)?(\d{1,2})$/.exec(slug);
  const book = m && BOOKS.find((b) => b.level === Number(m[2] ?? 1));
  return m && book ? { kind: m[1] as SourceKind, unit: Number(m[3]), level: book.level } : null;
}

/** Halaman pembuka PDF (bukan alamat berkasnya; lihat api/sumber). */
export function sourceViewerHref(kind: SourceKind, unit: number, level: BookLevel = 1) {
  return `/buku/${sourceSlug(kind, unit, level)}`;
}

/** Tautan Teacher's Guide bila berkasnya ada di server. */
export function teacherGuideHref(unit: number, level: BookLevel) {
  const file = sourcePath("tg", unit, level);
  return file && existsSync(file) ? sourceViewerHref("tg", unit, level) : null;
}
