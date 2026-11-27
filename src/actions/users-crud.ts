"use server";

import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { logAudit } from "@/lib/audit";
import { failure, success, type ActionState } from "@/lib/action-state";
import { invalidatePublicStats } from "@/lib/public-stats";
import { STUDENT_CEFR, TEACHER_CEFR } from "@/lib/program";


const str = (fd: FormData, k: string) => String(fd.get(k) ?? "").trim();
const opt = (fd: FormData, k: string) => str(fd, k) || null;
const on = (fd: FormData, k: string) => fd.get(k) === "on" || fd.get(k) === "true";

function revalidateUsers() {
  for (const p of ["/admin/pengguna", "/admin/guru", "/admin/siswa", "/admin"]) revalidatePath(p);
  revalidatePath("/guru", "layout");
  revalidatePath("/siswa", "layout");
  invalidatePublicStats();
}

/** Admin mengubah data akun (nama, email, jabatan) dan profil guru/siswa. Peran tidak bisa diubah di sini. */
export async function updateUser(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const userId = str(fd, "userId");
  const user = await db.user.findUnique({ where: { id: userId }, include: { teacher: true, student: { include: { classRoom: true } } } });
  if (!user) return failure("Pengguna tidak ditemukan.");

  const name = str(fd, "name");
  const email = str(fd, "email").toLowerCase();
  const errors: Record<string, string> = {};
  if (name.length < 2) errors.name = "Nama lengkap minimal 2 karakter.";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.email = "Email tidak valid.";
  else if (email !== user.email && (await db.user.findUnique({ where: { email }, select: { id: true } }))) {
    errors.email = "Email sudah dipakai akun lain.";
  }

  const changes: string[] = [];
  if (name !== user.name) changes.push("nama");
  if (email !== user.email) changes.push(`email ${user.email} → ${email}`);

  if (user.role === "TEACHER" && user.teacher) {
    const subject = str(fd, "subject");
    const cefrLevel = str(fd, "cefrLevel");
    const toeflRaw = str(fd, "toeflScore");
    const toefl = toeflRaw ? Number(toeflRaw) : null;
    if (!subject) errors.subject = "Mata pelajaran wajib diisi.";
    if (!TEACHER_CEFR.includes(cefrLevel)) errors.cefrLevel = "Level CEFR tidak valid.";
    if (toefl !== null && (!Number.isInteger(toefl) || toefl < 310 || toefl > 677)) errors.toeflScore = "Skor TOEFL ITP antara 310–677.";
    if (Object.keys(errors).length) return failure("Periksa kembali isian yang ditandai.", errors);
    const t = { nip: opt(fd, "nip"), subject, whatsapp: opt(fd, "whatsapp"), cefrLevel, toeflScore: toefl, isPilot: on(fd, "isPilot") };
    for (const [k, v] of Object.entries(t)) if ((user.teacher as Record<string, unknown>)[k] !== v) changes.push(k);
    await db.user.update({
      where: { id: user.id },
      data: { name, email, title: opt(fd, "title") ?? user.title, teacher: { update: t } },
    });
  } else if (user.role === "STUDENT" && user.student) {
    const classId = str(fd, "classId");
    const cefrLevel = str(fd, "cefrLevel");
    const cls = classId ? await db.classRoom.findUnique({ where: { id: classId }, select: { id: true, name: true } }) : null;
    if (!cls) errors.classId = "Pilih kelas yang valid.";
    if (!STUDENT_CEFR.includes(cefrLevel)) errors.cefrLevel = "Level CEFR tidak valid.";
    if (Object.keys(errors).length) return failure("Periksa kembali isian yang ditandai.", errors);
    const s = { nis: opt(fd, "nis"), classId, cefrLevel, pareAlumni: on(fd, "pareAlumni"), isStudentAmbassador: on(fd, "isStudentAmbassador") };
    if (classId !== user.student.classId) changes.push(`kelas ${user.student.classRoom.name} → ${cls!.name}`);
    for (const [k, v] of Object.entries(s)) if (k !== "classId" && (user.student as Record<string, unknown>)[k] !== v) changes.push(k);
    await db.user.update({ where: { id: user.id }, data: { name, email, student: { update: s } } });
  } else {
    if (Object.keys(errors).length) return failure("Periksa kembali isian yang ditandai.", errors);
    const title = opt(fd, "title") ?? "Tim EDT";
    if (title !== user.title) changes.push("jabatan");
    await db.user.update({ where: { id: user.id }, data: { name, email, title } });
  }

  await logAudit("user.update", { actorId: admin.id, target: email, detail: changes.length ? `Diubah: ${changes.join(", ")}` : "Tanpa perubahan" });
  revalidateUsers();
  return success(`Data ${name} berhasil diperbarui.`);
}

/** Admin mengubah nama/jenjang kelas (nama harus unik). */
export async function updateClassRoom(_prev: ActionState, fd: FormData): Promise<ActionState> {
  const admin = await requireAdmin();
  const id = str(fd, "id");
  const name = str(fd, "name").toUpperCase();
  const grade = Number(fd.get("grade") || 7);
  const current = await db.classRoom.findUnique({ where: { id } });
  if (!current) return failure("Kelas tidak ditemukan.");
  if (!/^[0-9]{1,2}[A-Z0-9 -]{0,8}$/.test(name)) return failure("Nama kelas tidak valid (mis. 7A, 8B).", { name: "Contoh: 7A, 8B, 9C" });
  if (![7, 8, 9].includes(grade)) return failure("Jenjang kelas harus 7, 8, atau 9.");
  if (name !== current.name && (await db.classRoom.findUnique({ where: { name }, select: { id: true } }))) {
    return failure(`Kelas ${name} sudah ada.`, { name: "Nama kelas sudah dipakai." });
  }
  await db.classRoom.update({ where: { id }, data: { name, grade } });
  await logAudit("class.update", { actorId: admin.id, target: name, detail: `${current.name} (jenjang ${current.grade}) → ${name} (jenjang ${grade})` });
  revalidateUsers();
  return success(`Kelas ${name} berhasil diperbarui.`);
}

/** Admin menghapus kelas. Ditolak bila masih ada siswa; penugasan guru di kelas itu ikut terhapus. */
export async function deleteClassRoom(fd: FormData): Promise<void> {
  const admin = await requireAdmin();
  const id = str(fd, "id");
  const cls = await db.classRoom.findUnique({ where: { id }, include: { _count: { select: { students: true, teachers: true } } } });
  if (!cls) return;
  // Penjagaan juga ada di UI (tombol nonaktif); di server cukup tolak tanpa menghapus.
  if (cls._count.students > 0) return;
  await db.classRoom.delete({ where: { id } });
  await logAudit("class.delete", { actorId: admin.id, target: cls.name, detail: `${cls._count.teachers} penugasan guru ikut dihapus` });
  revalidateUsers();
}
