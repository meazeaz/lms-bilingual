"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { failure, success, type ActionState } from "@/lib/action-state";
import { syncTeacherBadges } from "@/lib/metrics";
import { logAudit } from "@/lib/audit";
import { invalidatePublicStats } from "@/lib/public-stats";
import { ENGLISH_PCT_BUCKETS, RECOMMENDATIONS } from "@/lib/program";
import { parseJson } from "@/lib/utils";

/** Semua halaman yang menampilkan data observasi (admin, guru, dan statistik publik). */
function revalidateObservationPages(teacherIds: string[]) {
  revalidatePath("/admin/observasi");
  revalidatePath("/admin/guru");
  for (const id of new Set(teacherIds)) revalidatePath(`/admin/guru/${id}`);
  revalidatePath("/admin");
  revalidatePath("/admin/laporan");
  revalidatePath("/guru/refleksi");
  // Dasbor guru & halaman Duta memakai % Inggris dari observasi terakhir (summarizeTeacher).
  revalidatePath("/guru", "layout");
  invalidatePublicStats();
  revalidatePath("/");
}

/** Checklist 10 aspek → boolean[10] (logika sama dengan createObservation). */
function readChecklist(fd: FormData): boolean[] {
  const rawChecklist = fd.get("checklist");
  let checklistArr: boolean[] = [];
  if (typeof rawChecklist === "string" && rawChecklist.startsWith("[")) {
    checklistArr = parseJson<boolean[]>(rawChecklist, []);
  } else {
    for (let i = 0; i < 10; i++) {
      checklistArr.push(fd.get(`item_${i}`) === "on" || fd.get(`item_${i}`) === "true");
    }
  }
  checklistArr = checklistArr.slice(0, 10).map((v) => v === true);
  while (checklistArr.length < 10) checklistArr.push(false);
  return checklistArr;
}

// ───────────── Admin: ubah lembar observasi kelas ─────────────
export async function updateObservation(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const id = String(fd.get("id") || "").trim();
  const teacherId = String(fd.get("teacherId") || "").trim();
  const dateStr = String(fd.get("date") || "");
  const subject = String(fd.get("subject") || "").trim();
  const className = String(fd.get("className") || "").trim();
  const englishPctBucket = String(fd.get("englishPctBucket") || "20-40");
  const strengths = String(fd.get("strengths") || "").trim();
  const improvements = String(fd.get("improvements") || "").trim();
  const recommendation = String(fd.get("recommendation") || "PERTAHANKAN");
  const recommendationNote = String(fd.get("recommendationNote") || "").trim() || null;

  if (!id) return failure("Data observasi tidak ditemukan.");
  const existing = await db.observation.findUnique({ where: { id } });
  if (!existing) return failure("Data observasi tidak ditemukan atau sudah dihapus.");

  if (!teacherId) return failure("Pilih guru yang diobservasi.", { teacherId: "Wajib dipilih." });
  if (!dateStr || !subject || !className) return failure("Tanggal, mata pelajaran, dan kelas wajib diisi.");
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return failure("Tanggal observasi tidak valid.", { date: "Tanggal tidak valid." });
  if (strengths.length < 10)
    return failure("Tuliskan kekuatan guru secara deskriptif (minimal 10 karakter).", { strengths: "Minimal 10 karakter." });
  if (improvements.length < 10)
    return failure("Tuliskan area perbaikan guru secara spesifik (minimal 10 karakter).", { improvements: "Minimal 10 karakter." });

  const bucketDef = ENGLISH_PCT_BUCKETS.find((b) => b.code === englishPctBucket);
  if (!bucketDef) return failure("Pilih estimasi proporsi bahasa Inggris yang tersedia.");
  if (!(recommendation in RECOMMENDATIONS)) return failure("Pilih rekomendasi observer yang tersedia.");

  if (teacherId !== existing.teacherId) {
    const teacher = await db.teacher.findUnique({ where: { id: teacherId }, select: { id: true } });
    if (!teacher) return failure("Guru yang dipilih tidak ditemukan.", { teacherId: "Guru tidak ditemukan." });
  }

  // Skor & % Inggris dihitung ulang dengan rumus yang sama seperti createObservation.
  const checklistArr = readChecklist(fd);
  const yesCount = checklistArr.filter(Boolean).length;
  const score = yesCount * 10;
  const englishPct = bucketDef.mid;
  const checklist = JSON.stringify(checklistArr);

  const contentChanged =
    teacherId !== existing.teacherId ||
    checklist !== existing.checklist ||
    englishPctBucket !== existing.englishPctBucket ||
    strengths !== existing.strengths ||
    improvements !== existing.improvements ||
    recommendation !== existing.recommendation ||
    recommendationNote !== existing.recommendationNote;

  await db.observation.update({
    where: { id },
    data: {
      teacherId,
      date,
      subject,
      className,
      checklist,
      englishPctBucket,
      englishPct,
      score,
      strengths,
      improvements,
      recommendation,
      recommendationNote,
      // Bila isi umpan balik berubah, guru diminta mengonfirmasi ulang.
      ...(contentChanged ? { feedbackGiven: false } : {}),
    },
  });

  await logAudit("observation.update", {
    actorId: admin.id,
    target: id,
    detail:
      `Guru ${teacherId}${teacherId !== existing.teacherId ? ` (sebelumnya ${existing.teacherId})` : ""}, ` +
      `${subject} ${className}, skor ${existing.score} → ${score}, % Inggris ${existing.englishPctBucket} → ${englishPctBucket}`,
  });

  await syncTeacherBadges(teacherId);
  if (teacherId !== existing.teacherId) await syncTeacherBadges(existing.teacherId);
  revalidateObservationPages([teacherId, existing.teacherId]);

  return success(
    contentChanged
      ? "Lembar observasi diperbarui. Guru akan diminta mengonfirmasi ulang umpan balik."
      : "Lembar observasi diperbarui.",
  );
}

// ───────────── Admin: hapus lembar observasi kelas ─────────────
export async function deleteObservation(fd: FormData): Promise<void> {
  const admin = await requireAdmin();
  const id = String(fd.get("id") || "").trim();
  if (!id) return;
  const existing = await db.observation.findUnique({
    where: { id },
    include: { teacher: { include: { user: { select: { name: true } } } } },
  });
  if (!existing) return;

  // Observation tidak punya relasi turunan; cukup hapus barisnya.
  await db.observation.delete({ where: { id } });

  await logAudit("observation.delete", {
    actorId: admin.id,
    target: id,
    detail: `Observasi ${existing.teacher.user.name} (${existing.subject} ${existing.className}, ${existing.date
      .toISOString()
      .slice(0, 10)}, skor ${existing.score})`,
  });

  await syncTeacherBadges(existing.teacherId);
  revalidateObservationPages([existing.teacherId]);
}
