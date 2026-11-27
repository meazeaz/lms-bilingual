"use client";

import { startTransition, useActionState, useEffect } from "react";
import { Loader2, Pencil, Save } from "lucide-react";
import { updateClassRoom, updateUser } from "@/actions/users-crud";
import { FormMessage } from "@/components/forms";
import { Button, Card, CardBody, CardHeader, Field, Input, Select, buttonClass } from "@/components/ui";
import { STUDENT_CEFR, TEACHER_CEFR } from "@/lib/program";
import type { ActionState } from "@/lib/action-state";
import type { ClassRoomItem, UserListItem } from "./pengguna-client";

const ROLE_LABEL: Record<string, string> = { TEACHER: "Guru", STUDENT: "Siswa", ADMIN: "Admin / Tim EDT" };

/** Kirim manual (bukan prop action) agar isian tidak hilang saat validasi gagal; tutup saat berhasil. */
function useManualSubmit(action: (prev: ActionState, fd: FormData) => Promise<ActionState>, onDone: () => void) {
  const [state, run, pending] = useActionState(action, null);
  useEffect(() => {
    if (state?.ok) onDone();
  }, [state, onDone]);
  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    startTransition(() => run(fd));
  };
  return { state, pending, onSubmit };
}

function Footer({ pending, onCancel, label }: { pending: boolean; onCancel: () => void; label: string }) {
  return (
    <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
      <Button type="button" variant="ghost" onClick={onCancel}>Batal</Button>
      <button type="submit" disabled={pending} className={buttonClass("primary")}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} {label}
      </button>
    </div>
  );
}

/** Form edit akun guru / siswa / admin (peran tidak dapat diubah). */
export function EditUserForm({
  user,
  classes,
  subjects,
  onClose,
}: {
  user: UserListItem;
  classes: ClassRoomItem[];
  subjects: readonly string[];
  onClose: () => void;
}) {
  const { state, pending, onSubmit } = useManualSubmit(updateUser, onClose);
  const err = state?.errors ?? {};
  const subjectOptions = user.teacher && !subjects.includes(user.teacher.subject) ? [user.teacher.subject, ...subjects] : subjects;

  return (
    <Card className="border-brand-200 bg-brand-50/20 shadow-lg">
      <CardHeader icon={Pencil} title={`Edit ${ROLE_LABEL[user.role] ?? "Pengguna"}: ${user.name}`} description="Ubah data akun. Password diubah lewat tombol Reset Password." />
      <CardBody className="p-5">
        <form onSubmit={onSubmit} className="space-y-4">
          <input type="hidden" name="userId" value={user.id} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nama Lengkap *" error={err.name}><Input name="name" defaultValue={user.name} required /></Field>
            <Field label="Email Login *" error={err.email} hint="Pengguna login dengan email baru setelah disimpan."><Input type="email" name="email" defaultValue={user.email} required /></Field>
          </div>

          {user.role === "TEACHER" && user.teacher && (
            <div className="grid gap-4 rounded-2xl border border-brand-100 bg-white p-4 sm:grid-cols-3">
              <Field label="NIP"><Input name="nip" defaultValue={user.teacher.nip ?? ""} /></Field>
              <Field label="Mata Pelajaran *" error={err.subject}>
                <Select name="subject" defaultValue={user.teacher.subject} required>
                  {subjectOptions.map((s) => <option key={s} value={s}>{s}</option>)}
                </Select>
              </Field>
              <Field label="Nomor WhatsApp"><Input name="whatsapp" defaultValue={user.teacher.whatsapp ?? ""} /></Field>
              <Field label="Level CEFR" error={err.cefrLevel}>
                <Select name="cefrLevel" defaultValue={user.teacher.cefrLevel}>
                  {TEACHER_CEFR.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
              </Field>
              <Field label="Skor TOEFL ITP" hint="Kosongkan bila belum ada" error={err.toeflScore}>
                <Input name="toeflScore" type="number" min={310} max={677} defaultValue={user.teacher.toeflScore ?? ""} />
              </Field>
              <Field label="Jabatan / Keterangan"><Input name="title" defaultValue={user.title ?? ""} placeholder={`Guru ${user.teacher.subject}`} /></Field>
              <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700 sm:col-span-3">
                <input type="checkbox" name="isPilot" defaultChecked={user.teacher.isPilot} className="size-4 rounded accent-brand-600" />
                Termasuk Kelompok Guru Pilot
              </label>
            </div>
          )}

          {user.role === "STUDENT" && user.student && (
            <div className="grid gap-4 rounded-2xl border border-brand-100 bg-white p-4 sm:grid-cols-3">
              <Field label="NIS"><Input name="nis" defaultValue={user.student.nis ?? ""} /></Field>
              <Field label="Kelas *" error={err.classId}>
                <Select name="classId" defaultValue={user.student.classRoom.id} required>
                  {classes.map((c) => <option key={c.id} value={c.id}>Kelas {c.name} (Jenjang {c.grade})</option>)}
                </Select>
              </Field>
              <Field label="Level CEFR" error={err.cefrLevel}>
                <Select name="cefrLevel" defaultValue={user.student.cefrLevel}>
                  {STUDENT_CEFR.map((c) => <option key={c} value={c}>{c}</option>)}
                </Select>
              </Field>
              <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
                <input type="checkbox" name="pareAlumni" defaultChecked={user.student.pareAlumni} className="size-4 rounded accent-brand-600" /> Alumni Pare
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700 sm:col-span-2">
                <input type="checkbox" name="isStudentAmbassador" defaultChecked={user.student.isStudentAmbassador} className="size-4 rounded accent-brand-600" /> Student Ambassador
              </label>
            </div>
          )}

          {user.role === "ADMIN" && (
            <Field label="Jabatan / Divisi"><Input name="title" defaultValue={user.title ?? ""} placeholder="Tim EDT" /></Field>
          )}

          <FormMessage state={state} />
          <Footer pending={pending} onCancel={onClose} label="Simpan Perubahan" />
        </form>
      </CardBody>
    </Card>
  );
}

/** Form edit nama & jenjang kelas. */
export function EditClassForm({ classRoom, onClose }: { classRoom: ClassRoomItem; onClose: () => void }) {
  const { state, pending, onSubmit } = useManualSubmit(updateClassRoom, onClose);
  return (
    <Card className="border-mint-200 bg-mint-50/20 shadow-lg">
      <CardHeader icon={Pencil} title={`Edit Kelas ${classRoom.name}`} description="Siswa dan penugasan guru di kelas ini tetap terhubung." />
      <CardBody className="p-5">
        <form onSubmit={onSubmit} className="space-y-4">
          <input type="hidden" name="id" value={classRoom.id} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nama Kelas *" hint="Contoh: 7A, 8B, 9C" error={state?.errors?.name}><Input name="name" defaultValue={classRoom.name} required /></Field>
            <Field label="Jenjang Tingkat *">
              <Select name="grade" defaultValue={String(classRoom.grade)}>
                <option value="7">Kelas 7</option>
                <option value="8">Kelas 8</option>
                <option value="9">Kelas 9</option>
              </Select>
            </Field>
          </div>
          <FormMessage state={state} />
          <Footer pending={pending} onCancel={onClose} label="Simpan Kelas" />
        </form>
      </CardBody>
    </Card>
  );
}
