"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { getCurrentUser, requireTeacher } from "@/lib/auth";
import { failure, success, type ActionState } from "@/lib/action-state";
import { logAudit } from "@/lib/audit";
import { STUDENT_ASSESSMENT_TYPES, STUDENT_RESPONSE, STUDENT_TARGET, cefrFromToefl } from "@/lib/program";
import { dayKey } from "@/lib/utils";

// Status yang masih boleh diubah/dihapus guru. Data APPROVED sudah dihitung ke poin, lencana & laporan.
const EDITABLE_STATUS = ["PENDING", "REJECTED"] as const;
const isEditable = (status: string) => (EDITABLE_STATUS as readonly string[]).includes(status);

const isoDate = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Tanggal tidak valid.")
  .refine((s) => !Number.isNaN(new Date(s).getTime()), "Tanggal tidak valid.");

function firstErrors(error: z.ZodError) {
  const errors: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    if (!errors[key]) errors[key] = issue.message;
  }
  return errors;
}

// ═════════════════════ 1. Nilai siswa (StudentAssessment) ═════════════════════

/** Guru pembuat nilai atau admin. Mengembalikan pengguna bila boleh, null bila tidak. */
async function canManageAssessment(teacherId: string) {
  const user = await getCurrentUser();
  if (!user) return null;
  if (user.role === "ADMIN") return user;
  if (user.role === "TEACHER" && user.teacher && user.teacher.id === teacherId) return user;
  return null;
}

/** Rumus CEFR yang sama dengan saveBatchStudentAssessments (lms.ts) dan pratinjau di formulir nilai. */
function cefrForScore(type: string, score: number, grade: number | undefined) {
  if (type === "TOEFL") return cefrFromToefl(score);
  const gradeTarget = grade != null ? STUDENT_TARGET[grade]?.endOfYear ?? "A2" : "A2";
  if (score >= 80) return gradeTarget;
  if (score >= 60) return "A2";
  return "A1";
}

/**
 * Level CEFR siswa = level pada asesmen terbaru (tanggal asesmen, lalu waktu input).
 * Bila siswa tidak punya asesmen lagi, level dibiarkan (mungkin berasal dari impor/data awal).
 */
async function syncStudentCefr(studentId: string) {
  const latest = await db.studentAssessment.findFirst({
    where: { studentId },
    orderBy: [{ date: "desc" }, { createdAt: "desc" }],
    select: { cefrLevel: true },
  });
  if (latest) await db.student.update({ where: { id: studentId }, data: { cefrLevel: latest.cefrLevel } });
}

function revalidateStudentAssessments(studentId: string) {
  revalidatePath("/guru/nilai");
  revalidatePath("/guru/siswa");
  revalidatePath(`/guru/siswa/${studentId}`);
  revalidatePath("/guru/duta");
  revalidatePath("/admin/siswa");
  revalidatePath(`/admin/siswa/${studentId}`);
  revalidatePath("/siswa/nilai");
  revalidatePath("/siswa");
  revalidatePath("/admin");
}

const subScore = z.preprocess(
  (v) => (v === "" || v == null ? null : v),
  z.coerce.number().int().min(1, "Skor 1–4.").max(4, "Skor 1–4.").nullable(),
);

const StudentAssessmentUpdateSchema = z
  .object({
    id: z.string().trim().min(1, "Data nilai tidak ditemukan."),
    date: isoDate,
    type: z.string().refine((t) => t in STUDENT_ASSESSMENT_TYPES, "Jenis asesmen tidak dikenal."),
    semester: z.string().trim().min(1, "Semester wajib diisi.").max(40, "Semester terlalu panjang."),
    score: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number({ message: "Nilai wajib berupa angka." })),
    listening: subScore,
    speaking: subScore,
    reading: subScore,
    writing: subScore,
    useOfEnglish: subScore,
    notes: z.string().trim().max(500, "Catatan maksimal 500 karakter."),
  })
  .superRefine((d, ctx) => {
    if (d.type === "TOEFL" ? d.score < 310 || d.score > 677 : d.score < 0 || d.score > 100) {
      ctx.addIssue({
        code: "custom",
        path: ["score"],
        message: d.type === "TOEFL" ? "Skor TOEFL harus 310–677." : "Nilai harus 0–100.",
      });
    }
  });

export async function updateStudentAssessment(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const parsed = StudentAssessmentUpdateSchema.safeParse({
    id: fd.get("id") ?? "",
    date: fd.get("date") ?? "",
    type: fd.get("type") ?? "",
    semester: fd.get("semester") ?? "",
    score: fd.get("score") ?? "",
    listening: fd.get("listening"),
    speaking: fd.get("speaking"),
    reading: fd.get("reading"),
    writing: fd.get("writing"),
    useOfEnglish: fd.get("useOfEnglish"),
    notes: fd.get("notes") ?? "",
  });
  if (!parsed.success) {
    const errors = firstErrors(parsed.error);
    return failure(Object.values(errors)[0] ?? "Periksa kembali isian.", errors);
  }
  const d = parsed.data;

  const existing = await db.studentAssessment.findUnique({
    where: { id: d.id },
    include: { student: { include: { user: true, classRoom: true } } },
  });
  if (!existing) return failure("Data nilai tidak ditemukan.");
  const user = await canManageAssessment(existing.teacherId);
  if (!user) return failure("Anda hanya dapat mengubah nilai yang Anda input sendiri.");

  const cefrLevel = cefrForScore(d.type, d.score, existing.student.classRoom?.grade);
  await db.studentAssessment.update({
    where: { id: d.id },
    data: {
      date: new Date(d.date),
      type: d.type,
      semester: d.semester,
      score: d.score,
      cefrLevel,
      listening: d.listening,
      speaking: d.speaking,
      reading: d.reading,
      writing: d.writing,
      useOfEnglish: d.useOfEnglish,
      notes: d.notes || null,
    },
  });
  await syncStudentCefr(existing.studentId);

  await logAudit("student_assessment.update", {
    actorId: user.id,
    target: existing.student.user.name,
    detail: `${existing.type} ${existing.score} (${existing.cefrLevel}) → ${d.type} ${d.score} (${cefrLevel}) · ${d.semester}`,
  });
  revalidateStudentAssessments(existing.studentId);
  return success("Nilai siswa berhasil diperbarui.");
}

export async function deleteStudentAssessment(fd: FormData): Promise<void> {
  const id = String(fd.get("id") || "").trim();
  if (!id) return;
  const existing = await db.studentAssessment.findUnique({
    where: { id },
    include: { student: { include: { user: true } } },
  });
  if (!existing) return;
  const user = await canManageAssessment(existing.teacherId);
  if (!user) return;

  await db.studentAssessment.delete({ where: { id } });
  await syncStudentCefr(existing.studentId);

  await logAudit("student_assessment.delete", {
    actorId: user.id,
    target: existing.student.user.name,
    detail: `${existing.type} · ${existing.semester} · skor ${existing.score} (${existing.cefrLevel})`,
  });
  revalidateStudentAssessments(existing.studentId);
}

// ═════════════════════ 2. Refleksi mengajar (Reflection) ═════════════════════

function revalidateReflections() {
  revalidatePath("/guru/refleksi");
  revalidatePath("/admin", "layout"); // /admin/verifikasi, /admin/guru/[id], hitungan menunggu di menu admin
}

const ReflectionUpdateSchema = z.object({
  id: z.string().trim().min(1, "Refleksi tidak ditemukan."),
  date: isoDate,
  subject: z.string().trim().min(1, "Mata pelajaran wajib diisi.").max(100),
  className: z.string().trim().min(1, "Kelas wajib diisi.").max(40),
  targetLevel: z.enum(["BRONZE", "SILVER", "GOLD"], { message: "Target level tidak dikenal." }),
  achieved: z.enum(["YA", "SEBAGIAN", "TIDAK"], { message: "Pilihan capaian tidak dikenal." }),
  studentResponse: z.string().refine((v) => v in STUDENT_RESPONSE, "Respon siswa tidak dikenal."),
  fluentSentences: z.string().trim().min(1, "Kalimat lancar wajib diisi.").max(2000),
  difficultSentences: z.string().trim().max(2000),
  challenge: z.string().trim().min(1, "Tantangan wajib diisi.").max(2000),
  nextChange: z.string().trim().min(1, "Perubahan berikutnya wajib diisi.").max(2000),
  proudOf: z.string().trim().min(1, "Hal yang membanggakan wajib diisi.").max(2000),
});

export async function updateReflection(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const { teacher, id: actorId } = await requireTeacher();
  const raw = (k: string) => String(fd.get(k) ?? "");
  const parsed = ReflectionUpdateSchema.safeParse({
    id: raw("id"),
    date: raw("date"),
    subject: raw("subject"),
    className: raw("className"),
    targetLevel: raw("targetLevel"),
    achieved: raw("achieved"),
    studentResponse: raw("studentResponse"),
    fluentSentences: raw("fluentSentences"),
    difficultSentences: raw("difficultSentences"),
    challenge: raw("challenge"),
    nextChange: raw("nextChange"),
    proudOf: raw("proudOf"),
  });
  if (!parsed.success) {
    const errors = firstErrors(parsed.error);
    return failure(Object.values(errors)[0] ?? "Periksa kembali isian.", errors);
  }
  const { id, date, ...data } = parsed.data;

  const existing = await db.reflection.findUnique({ where: { id } });
  if (!existing || existing.teacherId !== teacher.id) return failure("Refleksi tidak ditemukan.");
  if (!isEditable(existing.status)) {
    return failure("Refleksi yang sudah diverifikasi Tim EDT tidak dapat diubah.");
  }

  // Diajukan ulang: status kembali menunggu verifikasi, catatan penolakan lama dihapus.
  await db.reflection.update({
    where: { id },
    data: { ...data, date: new Date(date), status: "PENDING", reviewNote: null },
  });

  await logAudit("reflection.update", {
    actorId,
    target: `${data.subject} · Kelas ${data.className}`,
    detail: `Tanggal ${date}${existing.status === "REJECTED" ? " · diajukan ulang setelah ditolak" : ""}`,
  });
  revalidateReflections();
  return success(
    existing.status === "REJECTED"
      ? "Refleksi diperbarui dan diajukan ulang ke Tim EDT."
      : "Refleksi berhasil diperbarui.",
  );
}

export async function deleteReflection(fd: FormData): Promise<void> {
  const { teacher, id: actorId } = await requireTeacher();
  const id = String(fd.get("id") || "").trim();
  if (!id) return;
  const existing = await db.reflection.findUnique({ where: { id } });
  if (!existing || existing.teacherId !== teacher.id || !isEditable(existing.status)) return;

  await db.reflection.delete({ where: { id } });
  await logAudit("reflection.delete", {
    actorId,
    target: `${existing.subject} · Kelas ${existing.className}`,
    detail: `Tanggal ${existing.date.toISOString().slice(0, 10)} · status ${existing.status}`,
  });
  revalidateReflections();
}

// ═════════════════════ 3. Laporan ELITE harian (DailyLog) ═════════════════════

function revalidateDailyLogs() {
  revalidatePath("/guru", "layout");
  revalidatePath("/admin", "layout");
}

/** Aturan isian sama dengan saveDailyLog (lms.ts). */
function readDailyLogData(fd: FormData) {
  return {
    mirrorMorning: fd.get("mirrorMorning") === "on",
    voiceNoteOnTime: fd.get("voiceNoteOnTime") === "on",
    dailyMission: fd.get("dailyMission") === "on",
    missionAnswer: String(fd.get("missionAnswer") || "").trim() || null,
    englishZoneMinutes: Math.max(0, Math.min(300, Number(fd.get("englishZoneMinutes") || 0) || 0)),
    buddySession: fd.get("buddySession") === "on",
    buddyNote: String(fd.get("buddyNote") || "").trim() || null,
    englishInClassPct: fd.get("englishInClassPct")
      ? Math.max(0, Math.min(100, Number(fd.get("englishInClassPct")) || 0))
      : null,
  };
}

/** Edit laporan ELITE pada tanggal mana pun (tanggal tidak dapat diubah), hanya selama PENDING/REJECTED. */
export async function updateDailyLog(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const { teacher, id: actorId } = await requireTeacher();
  const id = String(fd.get("id") || "").trim();
  if (!id) return failure("Laporan tidak ditemukan.");

  const existing = await db.dailyLog.findUnique({ where: { id } });
  if (!existing || existing.teacherId !== teacher.id) return failure("Laporan tidak ditemukan.");
  if (!isEditable(existing.status)) {
    return failure("Laporan yang sudah diverifikasi Tim EDT tidak dapat diubah.");
  }
  if (existing.date > dayKey()) return failure("Tanggal tidak boleh di masa depan.");

  const data = readDailyLogData(fd);
  if (!data.mirrorMorning && !data.dailyMission && !data.englishZoneMinutes && !data.buddySession) {
    return failure("Centang minimal satu kegiatan sebelum mengirim laporan.");
  }
  if (data.dailyMission && !data.missionAnswer) return failure("Tulis jawaban Misi Harian dalam bahasa Inggris.");

  await db.dailyLog.update({
    where: { id },
    data: { ...data, status: "PENDING", reviewNote: null },
  });

  await logAudit("daily_log.update", {
    actorId,
    target: existing.date.toISOString().slice(0, 10),
    detail: existing.status === "REJECTED" ? "Diajukan ulang setelah ditolak" : null,
  });
  revalidateDailyLogs();
  return success("Laporan diperbarui dan menunggu verifikasi EDT.");
}

export async function deleteDailyLog(fd: FormData): Promise<void> {
  const { teacher, id: actorId } = await requireTeacher();
  const id = String(fd.get("id") || "").trim();
  if (!id) return;
  const existing = await db.dailyLog.findUnique({ where: { id } });
  if (!existing || existing.teacherId !== teacher.id || !isEditable(existing.status)) return;

  await db.dailyLog.delete({ where: { id } });
  await logAudit("daily_log.delete", {
    actorId,
    target: existing.date.toISOString().slice(0, 10),
    detail: `Status ${existing.status}`,
  });
  revalidateDailyLogs();
}
