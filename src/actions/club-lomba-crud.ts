"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { failure, success, type ActionState } from "@/lib/action-state";
import { logAudit } from "@/lib/audit";
import { invalidatePublicStats } from "@/lib/public-stats";
import { COMPETITION_LEVELS, COMPETITION_RESULTS, competitionPoints } from "@/lib/program";

const text = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const CLUB_TYPES = ["ENGLISH_CLUB", "PEER_TUTORING"] as const;

/** Guru atau admin yang sedang login (aturan yang sama dengan action tambah di lms.ts). */
async function staff() {
  const user = await getCurrentUser();
  if (!user || (user.role !== "TEACHER" && user.role !== "ADMIN")) return null;
  return user;
}

function parseDate(s: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function revalidateClub() {
  revalidatePath("/guru/club");
  revalidatePath("/admin/club");
  revalidatePath("/siswa/club");
  revalidatePath("/siswa", "layout");
  revalidatePath("/guru/siswa", "layout");
  revalidatePath("/admin/siswa", "layout");
}

function revalidateLomba() {
  revalidatePath("/guru/lomba");
  revalidatePath("/admin/lomba");
  revalidatePath("/siswa/prestasi");
  revalidatePath("/siswa", "layout");
  revalidatePath("/guru/siswa", "layout");
  revalidatePath("/admin/siswa", "layout");
}

// ───────────── English Club & Peer Tutoring ─────────────

/**
 * Sesi boleh diubah/dihapus oleh admin, atau oleh guru yang menjadi leader (pembuat) sesi itu.
 * Mengembalikan sesi bila diizinkan, atau pesan galat.
 */
async function loadOwnedSession(id: string) {
  const user = await staff();
  if (!user) return { error: "Akses ditolak." } as const;
  if (!id) return { error: "ID sesi tidak valid." } as const;
  const session = await db.clubSession.findUnique({ where: { id }, include: { _count: { select: { attendances: true } } } });
  if (!session) return { error: "Sesi club tidak ditemukan." } as const;
  const isAdmin = user.role === "ADMIN";
  const isLeader = !!user.teacher && session.leaderId === user.teacher.id;
  if (!isAdmin && !isLeader) return { error: "Hanya guru pembina sesi ini atau admin yang boleh mengubahnya." } as const;
  return { user, session } as const;
}

export async function updateClubSession(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const loaded = await loadOwnedSession(text(fd, "id"));
  if ("error" in loaded) return failure(loaded.error!);
  const { user, session } = loaded;

  const type = text(fd, "type");
  const date = parseDate(text(fd, "date"));
  const topic = text(fd, "topic");
  const activity = text(fd, "activity") || null;
  const notes = text(fd, "notes") || null;

  const errors: Record<string, string> = {};
  if (!(CLUB_TYPES as readonly string[]).includes(type)) errors.type = "Jenis kegiatan tidak valid.";
  if (!date) errors.date = "Tanggal pelaksanaan wajib diisi.";
  if (!topic) errors.topic = "Topik pembahasan wajib diisi.";
  if (topic.length > 300) errors.topic = "Topik maksimal 300 karakter.";
  if (Object.keys(errors).length) return failure("Tanggal dan topik kegiatan club wajib diisi dengan benar.", errors);

  await db.clubSession.update({
    where: { id: session.id },
    data: { type, date: date!, topic, activity, notes },
  });

  await logAudit("club.update", {
    actorId: user.id,
    target: topic,
    detail: `${type === "PEER_TUTORING" ? "Peer Tutoring" : "English Club"} · ${text(fd, "date")}`,
  });
  revalidateClub();
  return success("Sesi club berhasil diperbarui.");
}

export async function deleteClubSession(fd: FormData): Promise<void> {
  const loaded = await loadOwnedSession(text(fd, "id"));
  if ("error" in loaded) return;
  const { user, session } = loaded;

  // ClubAttendance memakai onDelete: Cascade → presensi sesi ikut terhapus.
  await db.clubSession.delete({ where: { id: session.id } });

  invalidatePublicStats();
  await logAudit("club.delete", {
    actorId: user.id,
    target: session.topic,
    detail: `${session.type === "PEER_TUTORING" ? "Peer Tutoring" : "English Club"} · ${session.date.toISOString().slice(0, 10)} · ${session._count.attendances} data presensi ikut terhapus`,
  });
  revalidateClub();
}

// ───────────── Lomba & Prestasi ─────────────
// Aturan izin mengikuti action yang sudah ada (createCompetition/saveCompetitionEntry/deleteCompetitionEntry):
// semua guru dan admin boleh mengelola data lomba.

export async function updateCompetition(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff();
  if (!user) return failure("Akses ditolak.");

  const id = text(fd, "id");
  const name = text(fd, "name");
  const level = text(fd, "level");
  const category = text(fd, "category");
  const organizer = text(fd, "organizer") || null;
  const date = parseDate(text(fd, "date"));

  const errors: Record<string, string> = {};
  if (!name) errors.name = "Nama lomba wajib diisi.";
  if (name.length > 200) errors.name = "Nama lomba maksimal 200 karakter.";
  if (!COMPETITION_LEVELS[level]) errors.level = "Tingkat kompetisi tidak valid.";
  if (!category) errors.category = "Cabang lomba wajib diisi.";
  if (!date) errors.date = "Tanggal pelaksanaan wajib diisi.";
  if (Object.keys(errors).length) return failure("Nama lomba dan tanggal pelaksanaan wajib diisi dengan benar.", errors);

  const comp = await db.competition.findUnique({ where: { id }, include: { entries: true } });
  if (!comp) return failure("Lomba tidak ditemukan.");

  // Poin delegasi bergantung pada tingkat lomba → hitung ulang bila tingkat berubah.
  const levelChanged = comp.level !== level;
  await db.$transaction([
    db.competition.update({ where: { id }, data: { name, level, category, organizer, date: date! } }),
    ...(levelChanged
      ? comp.entries.map((e) =>
          db.competitionEntry.update({ where: { id: e.id }, data: { points: competitionPoints(level, e.result) } }),
        )
      : []),
  ]);

  await logAudit("competition.update", {
    actorId: user.id,
    target: name,
    detail: `${level} · ${category}${levelChanged ? ` · tingkat diubah dari ${comp.level}, poin ${comp.entries.length} delegasi dihitung ulang` : ""}`,
  });
  revalidateLomba();
  return success(
    levelChanged && comp.entries.length
      ? `Data lomba diperbarui. Poin ${comp.entries.length} delegasi dihitung ulang.`
      : "Data lomba berhasil diperbarui.",
  );
}

export async function deleteCompetition(fd: FormData): Promise<void> {
  // Menghapus satu event menghapus semua prestasi siswanya (lintas guru), jadi khusus admin.
  const user = await staff();
  if (!user || user.role !== "ADMIN") return;
  const id = text(fd, "id");
  if (!id) return;

  const comp = await db.competition.findUnique({ where: { id }, include: { _count: { select: { entries: true } } } });
  if (!comp) return;

  // CompetitionEntry memakai onDelete: Cascade → catatan prestasi siswa di lomba ini ikut terhapus.
  await db.competition.delete({ where: { id } });

  invalidatePublicStats();
  await logAudit("competition.delete", {
    actorId: user.id,
    target: comp.name,
    detail: `${comp.level} · ${comp.category} · ${comp._count.entries} catatan prestasi siswa ikut terhapus`,
  });
  revalidateLomba();
}

export async function updateCompetitionEntry(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const user = await staff();
  if (!user) return failure("Akses ditolak.");

  const id = text(fd, "id");
  const result = text(fd, "result");
  const notes = text(fd, "notes") || null;

  if (!COMPETITION_RESULTS[result]) return failure("Pilih hasil kejuaraan yang valid.", { result: "Hasil tidak valid." });

  const entry = await db.competitionEntry.findUnique({
    where: { id },
    include: { competition: true, student: { include: { user: true } } },
  });
  if (!entry) return failure("Catatan prestasi tidak ditemukan.");

  const points = competitionPoints(entry.competition.level, result);
  await db.competitionEntry.update({ where: { id }, data: { result, points, notes } });

  if (entry.result !== result) invalidatePublicStats();
  await logAudit("competition_entry.update", {
    actorId: user.id,
    target: `${entry.student.user.name} · ${entry.competition.name}`,
    detail: `${entry.result} → ${result} (${points} poin)`,
  });
  revalidateLomba();
  revalidatePath(`/guru/siswa/${entry.studentId}`);
  revalidatePath(`/admin/siswa/${entry.studentId}`);
  return success(`Catatan prestasi diperbarui (+${points} poin).`);
}
