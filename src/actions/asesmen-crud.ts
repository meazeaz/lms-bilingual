"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { failure, success, type ActionState } from "@/lib/action-state";
import { syncTeacherBadges } from "@/lib/metrics";
import { logAudit } from "@/lib/audit";
import { invalidatePublicStats } from "@/lib/public-stats";
import { awardedLevel, finalScore, microResult, oralScore, simulationScore, type Level } from "@/lib/program";
import { dayKey, toInputDate } from "@/lib/utils";

type Tx = Parameters<Parameters<typeof db.$transaction>[0]>[0];

const LEVEL_ORDER: Level[] = ["NONE", "BRONZE", "SILVER", "GOLD"];
const rank = (l: string) => LEVEL_ORDER.indexOf(l as Level);

function revalidateAll() {
  revalidatePath("/admin", "layout");
  revalidatePath("/guru", "layout");
}

// ───────────── Aturan level Duta setelah asesmen diubah / dihapus ─────────────
/**
 * Menentukan level Duta guru setelah sebuah asesmen diubah (`after` terisi) atau dihapus (`after` null).
 * Dipanggil SETELAH mutasi di dalam transaksi yang sama.
 *
 * Aturan:
 * 1. Asesmen dianggap SUMBER level saat ini bila (sebelum diubah) ia lulus, awardedLevel-nya sama dengan
 *    level guru saat ini, dan tidak ada penyesuaian level manual (LevelChange, mis. sanksi turun level)
 *    yang tercatat setelah asesmen itu dibuat.
 *    → Level dihitung ulang: titik awal = level hasil LevelChange terakhir (atau NONE bila tidak ada),
 *      lalu dinaikkan ke awardedLevel tertinggi di antara asesmen lulus yang tersisa dan dibuat setelah
 *      LevelChange terakhir itu. Hasilnya bisa NONE. Dengan begitu sanksi turun level tidak terbatalkan.
 * 2. Bila bukan sumber, level yang ditetapkan dengan cara lain tidak diturunkan. Level hanya dinaikkan
 *    (sama seperti createAssessment) bila hasil edit memberi level lebih tinggi dari level guru saat ini
 *    DAN lebih tinggi dari hasil asesmen ini sebelum diedit (agar edit kecil, mis. catatan, tidak
 *    membatalkan sanksi turun level).
 */
async function resolveTeacherLevel(
  tx: Tx,
  teacherId: string,
  before: { passed: boolean; awardedLevel: string; createdAt: Date },
  after: { passed: boolean; awardedLevel: string; date: Date } | null,
): Promise<{ from: string; to: string }> {
  const teacher = await tx.teacher.findUnique({ where: { id: teacherId } });
  if (!teacher) return { from: "NONE", to: "NONE" };
  const current = teacher.ambassadorLevel;
  const lastChange = await tx.levelChange.findFirst({ where: { teacherId }, orderBy: { createdAt: "desc" } });

  const isSource =
    before.passed &&
    before.awardedLevel !== "NONE" &&
    before.awardedLevel === current &&
    (!lastChange || lastChange.createdAt < before.createdAt);

  if (isSource) {
    const remaining = await tx.assessment.findMany({
      where: { teacherId, passed: true, ...(lastChange ? { createdAt: { gt: lastChange.createdAt } } : {}) },
      orderBy: [{ date: "asc" }, { createdAt: "asc" }],
    });
    let best: Level = (lastChange?.toLevel as Level | undefined) ?? "NONE";
    let since: Date | null = lastChange?.createdAt ?? null;
    for (const a of remaining) {
      if (rank(a.awardedLevel) > rank(best)) {
        best = a.awardedLevel as Level;
        since = a.date;
      }
    }
    if (best === "NONE") since = null;
    // levelSince hanya disentuh bila level benar-benar berubah (edit kecil tidak menggeser tanggal level).
    if (best !== current) {
      await tx.teacher.update({ where: { id: teacherId }, data: { ambassadorLevel: best, levelSince: since } });
    }
    return { from: current, to: best };
  }

  if (
    after &&
    after.passed &&
    rank(after.awardedLevel) > rank(current) &&
    rank(after.awardedLevel) > rank(before.passed ? before.awardedLevel : "NONE")
  ) {
    await tx.teacher.update({
      where: { id: teacherId },
      data: { ambassadorLevel: after.awardedLevel as Level, levelSince: after.date },
    });
    return { from: current, to: after.awardedLevel };
  }
  return { from: current, to: current };
}

const levelNote = (l: { from: string; to: string }) => (l.from === l.to ? "" : ` Level Duta guru berubah ${l.from} → ${l.to}.`);

// ───────────── Admin: edit asesmen Duta ─────────────
const score = z.coerce.number().int().min(1).max(4);
const AssessmentUpdateSchema = z.object({
  id: z.string().min(1, "ID asesmen tidak valid"),
  targetLevel: z.enum(["BRONZE", "SILVER", "GOLD"]),
  date: z.string().min(1, "Isi tanggal asesmen"),
  secondExaminer: z.string().optional(),
  oralFluency: score, oralPronunciation: score, oralGrammar: score, oralVocabulary: score, oralConfidence: score,
  writtenScore: z.coerce.number().min(0, "Nilai tertulis 0–100").max(100, "Nilai tertulis 0–100").optional(),
  simInstruction: score, simAdaptation: score, simConsistency: score, simClarity: score,
  strengths: z.string().optional(),
  improvements: z.string().optional(),
});

export async function updateAssessment(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const raw = Object.fromEntries(fd);
  if (raw.writtenScore === "") delete raw.writtenScore;
  const parsed = AssessmentUpdateSchema.safeParse(raw);
  if (!parsed.success) return failure(parsed.error.issues[0].message);
  const d = parsed.data;

  const existing = await db.assessment.findUnique({ where: { id: d.id }, include: { teacher: { include: { user: true } } } });
  if (!existing) return failure("Asesmen tidak ditemukan (mungkin sudah dihapus).");
  const teacher = existing.teacher;

  // Rumus sama persis dengan createAssessment
  const toeflGold = (teacher.toeflScore ?? 0) >= 550;
  const waived = d.targetLevel === "GOLD" && toeflGold && d.writtenScore == null;
  if (!waived && d.writtenScore == null) return failure("Isi nilai tes tertulis (0–100).");
  const written = waived ? 100 : d.writtenScore!;
  const oral = oralScore([d.oralFluency, d.oralPronunciation, d.oralGrammar, d.oralVocabulary, d.oralConfidence]);
  const sim = simulationScore([d.simInstruction, d.simAdaptation, d.simConsistency, d.simClarity]);
  const final = finalScore(oral, written, sim);
  const level = awardedLevel(final, d.targetLevel, toeflGold);
  const date = dayKey(d.date);
  // Bila hasil berubah, guru perlu mengonfirmasi ulang hasil asesmen.
  const resultChanged = final !== existing.finalScore || level !== existing.awardedLevel;

  const levelResult = await db.$transaction(async (tx) => {
    await tx.assessment.update({
      where: { id: existing.id },
      data: {
        date, targetLevel: d.targetLevel, secondExaminer: d.secondExaminer?.trim() || null,
        oralFluency: d.oralFluency, oralPronunciation: d.oralPronunciation, oralGrammar: d.oralGrammar, oralVocabulary: d.oralVocabulary, oralConfidence: d.oralConfidence,
        oralScore: oral, writtenScore: written, writtenWaived: waived,
        simInstruction: d.simInstruction, simAdaptation: d.simAdaptation, simConsistency: d.simConsistency, simClarity: d.simClarity, simulationScore: sim,
        finalScore: final, passed: level !== "NONE", awardedLevel: level,
        strengths: d.strengths?.trim() || null, improvements: d.improvements?.trim() || null,
        ...(resultChanged ? { acknowledged: false } : {}),
      },
    });
    return resolveTeacherLevel(
      tx,
      teacher.id,
      { passed: existing.passed, awardedLevel: existing.awardedLevel, createdAt: existing.createdAt },
      { passed: level !== "NONE", awardedLevel: level, date },
    );
  });

  await syncTeacherBadges(teacher.id);
  if (levelResult.from !== levelResult.to) invalidatePublicStats();
  await logAudit("assessment.update", {
    actorId: admin.id,
    target: `${teacher.user.name} · ${toInputDate(date)}`,
    detail: `Nilai akhir ${existing.finalScore} → ${final}; hasil ${existing.awardedLevel} → ${level}; level guru ${levelResult.from} → ${levelResult.to}`,
  });
  revalidateAll();
  const label = level === "NONE" ? "belum memenuhi syarat" : `lulus sebagai ${level[0]}${level.slice(1).toLowerCase()} Ambassador`;
  return success(`Asesmen diperbarui. Nilai akhir ${final} — guru ${label}.${levelNote(levelResult)}`);
}

// ───────────── Admin: hapus asesmen Duta ─────────────
export async function deleteAssessment(fd: FormData): Promise<void> {
  const admin = await requireAdmin();
  const id = String(fd.get("id") || "").trim();
  if (!id) return;
  const existing = await db.assessment.findUnique({
    where: { id },
    include: { teacher: { include: { user: true } }, _count: { select: { appeals: true } } },
  });
  if (!existing) return;

  // Appeal → onDelete: Cascade, jadi banding atas asesmen ini ikut terhapus.
  const levelResult = await db.$transaction(async (tx) => {
    await tx.assessment.delete({ where: { id } });
    return resolveTeacherLevel(
      tx,
      existing.teacherId,
      { passed: existing.passed, awardedLevel: existing.awardedLevel, createdAt: existing.createdAt },
      null,
    );
  });

  await syncTeacherBadges(existing.teacherId);
  if (levelResult.from !== levelResult.to) invalidatePublicStats();
  await logAudit("assessment.delete", {
    actorId: admin.id,
    target: `${existing.teacher.user.name} · ${toInputDate(existing.date)}`,
    detail: `Nilai akhir ${existing.finalScore} (${existing.awardedLevel}); ${existing._count.appeals} banding ikut terhapus; level guru ${levelResult.from} → ${levelResult.to}`,
  });
  revalidateAll();
}

// ───────────── Admin: edit micro-teaching ─────────────
const MicroUpdateSchema = z.object({
  id: z.string().min(1, "ID micro-teaching tidak valid"),
  teacherId: z.string().min(1, "Pilih guru"),
  week: z.coerce.number().int().min(1).max(4),
  date: z.string().min(1, "Isi tanggal"),
  focus: z.string().trim().min(1, "Isi fokus materi"),
  opening: score,
  delivery: score,
  cfu: score,
  closing: score,
  notes: z.string().optional(),
});

export async function updateMicroTeaching(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const parsed = MicroUpdateSchema.safeParse(Object.fromEntries(fd));
  if (!parsed.success) return failure(parsed.error.issues[0].message);
  const d = parsed.data;

  const existing = await db.microTeaching.findUnique({ where: { id: d.id } });
  if (!existing) return failure("Data micro-teaching tidak ditemukan (mungkin sudah dihapus).");
  const teacher = await db.teacher.findUnique({ where: { id: d.teacherId }, include: { user: true } });
  if (!teacher) return failure("Guru tidak ditemukan.");

  // Rumus sama dengan createMicroTeaching
  const total = d.opening + d.delivery + d.cfu + d.closing;
  const scoreVal = Math.round((total / 16) * 100 * 10) / 10;
  const resultInfo = microResult(scoreVal);

  await db.microTeaching.update({
    where: { id: existing.id },
    data: {
      teacherId: d.teacherId,
      date: dayKey(d.date),
      week: d.week,
      focus: d.focus,
      opening: d.opening,
      delivery: d.delivery,
      cfu: d.cfu,
      closing: d.closing,
      score: scoreVal,
      result: resultInfo.code,
      notes: d.notes?.trim() || null,
    },
  });

  await logAudit("microteaching.update", {
    actorId: admin.id,
    target: `${teacher.user.name} · Minggu ${d.week}`,
    detail: `Skor ${existing.score} → ${scoreVal} (${resultInfo.code})${existing.teacherId !== d.teacherId ? "; guru diganti" : ""}`,
  });
  revalidateAll();
  return success(`Micro-teaching diperbarui. Nilai ${scoreVal} (${resultInfo.label}).`);
}

// ───────────── Admin: hapus micro-teaching ─────────────
export async function deleteMicroTeaching(fd: FormData): Promise<void> {
  const admin = await requireAdmin();
  const id = String(fd.get("id") || "").trim();
  if (!id) return;
  const existing = await db.microTeaching.findUnique({ where: { id }, include: { teacher: { include: { user: true } } } });
  if (!existing) return;

  await db.microTeaching.delete({ where: { id } });
  await logAudit("microteaching.delete", {
    actorId: admin.id,
    target: `${existing.teacher.user.name} · Minggu ${existing.week}`,
    detail: `Skor ${existing.score} (${existing.result}), ${toInputDate(existing.date)}`,
  });
  revalidateAll();
}
