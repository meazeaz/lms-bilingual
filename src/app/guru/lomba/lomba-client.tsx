"use client";

import { Fragment, startTransition, useActionState, useEffect, useState } from "react";
import {
  Award,
  Calendar,
  Loader2,
  Medal,
  Pencil,
  Plus,
  Save,
  Sparkles,
  Trash2,
  Trophy,
} from "lucide-react";
import { createCompetition, deleteCompetitionEntry, saveCompetitionEntry } from "@/actions/lms";
import { deleteCompetition, updateCompetition, updateCompetitionEntry } from "@/actions/club-lomba-crud";
import { ConfirmButton } from "@/components/confirm-button";
import { ActionForm, FormMessage, SubmitButton } from "@/components/forms";
import { Button, Card, CardBody, CardHeader, Field, Input, Pill, Select, Textarea } from "@/components/ui";
import {
  COMPETITION_CATEGORIES,
  COMPETITION_LEVELS,
  COMPETITION_RESULTS,
  competitionPoints,
} from "@/lib/program";
import { formatDate, toInputDate } from "@/lib/utils";

export interface StudentOptionItem {
  id: string;
  name: string;
  className: string;
  cefrLevel: string;
}

export interface CompetitionItem {
  id: string;
  name: string;
  level: string;
  category: string;
  organizer: string | null;
  date: string;
}

export interface CompetitionEntryItem {
  id: string;
  competitionId: string;
  studentId: string;
  studentName: string;
  className: string;
  competitionName: string;
  level: string;
  category: string;
  result: string;
  points: number;
  notes: string | null;
  date: string;
}

// ───────────── Form Buat Ajang Lomba Baru ─────────────
export function CreateCompetitionForm({ onCancel }: { onCancel?: () => void }) {
  return (
    <ActionForm action={createCompetition} resetOnSuccess>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Nama Ajang Lomba">
          <Input
            name="name"
            required
            placeholder="Contoh: FLS2N Storytelling 2026"
          />
        </Field>

        <Field label="Tingkat Kompetisi">
          <Select name="level" defaultValue="KECAMATAN">
            {Object.entries(COMPETITION_LEVELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label} (Pengali {v.multiplier}×)
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Cabang Lomba">
          <Select name="category" defaultValue="Story Telling">
            {COMPETITION_CATEGORIES.map((cat) => (
              <option key={cat.name} value={cat.name}>
                {cat.name} (Cocok {cat.level})
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Tanggal Pelaksanaan">
          <Input name="date" type="date" required defaultValue={toInputDate(new Date())} />
        </Field>
      </div>

      <Field label="Penyelenggara / Tempat (Opsional)">
        <Input name="organizer" placeholder="Contoh: MGMP Bahasa Inggris / Balai Bahasa Jawa Barat" />
      </Field>

      <div className="flex justify-end gap-2 pt-2">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Batal
          </Button>
        )}
        <SubmitButton>Simpan Data Lomba</SubmitButton>
      </div>
    </ActionForm>
  );
}

// ───────────── Form Catat Prestasi Siswa ─────────────
export function RecordStudentEntryForm({
  competitions,
  students,
  onCancel,
}: {
  competitions: CompetitionItem[];
  students: StudentOptionItem[];
  onCancel?: () => void;
}) {
  const [selectedCompId, setSelectedCompId] = useState(competitions[0]?.id ?? "");
  const [result, setResult] = useState("JUARA_1");

  const selectedComp = competitions.find((c) => c.id === selectedCompId);
  const pointsPreview = selectedComp
    ? competitionPoints(selectedComp.level, result)
    : 0;

  return (
    <ActionForm action={saveCompetitionEntry} resetOnSuccess>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Pilih Event Lomba">
          <Select
            name="competitionId"
            required
            value={selectedCompId}
            onChange={(e) => setSelectedCompId(e.target.value)}
          >
            {competitions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.level} · {c.category})
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Pilih Siswa Delegasi">
          <Select name="studentId" required defaultValue="">
            <option value="" disabled>-- Pilih Siswa --</option>
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name} (Kelas {s.className} · {s.cefrLevel})
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Peringkat / Hasil Yang Diraih">
          <Select
            name="result"
            value={result}
            onChange={(e) => setResult(e.target.value)}
          >
            {Object.entries(COMPETITION_RESULTS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label} (Poin Dasar {v.base})
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <Field label="Catatan / Prestasi Tambahan (Opsional)">
        <Input name="notes" placeholder="Contoh: Memperoleh piala bergilir & penghargaan Best Speaker..." />
      </Field>

      {/* Kalkulasi Poin Real-time */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 p-4">
        <div>
          <p className="text-xs font-black uppercase tracking-wider text-amber-800">
            Perolehan Poin Ekstrakurikuler Siswa
          </p>
          <p className="text-xs text-slate-600 mt-0.5">
            Rumus: Poin Dasar ({COMPETITION_RESULTS[result]?.base ?? 0}) × Pengali Tingkat {selectedComp?.level ?? "KECAMATAN"} ({selectedComp ? (COMPETITION_LEVELS[selectedComp.level]?.multiplier ?? 1) : 1}×)
          </p>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-[family-name:var(--font-display)] text-2xl font-black text-amber-900">
            +{pointsPreview} Poin
          </span>
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-2">
        {onCancel && (
          <Button type="button" variant="ghost" onClick={onCancel}>
            Batal
          </Button>
        )}
        <SubmitButton>Catat Prestasi Delegasi</SubmitButton>
      </div>
    </ActionForm>
  );
}

// ───────────── Form Edit Ajang Lomba ─────────────
export function EditCompetitionForm({
  competition,
  entryCount,
  onDone,
}: {
  competition: CompetitionItem;
  entryCount: number;
  onDone: () => void;
}) {
  const [state, run, pending] = useActionState(updateCompetition, null);
  const [level, setLevel] = useState(competition.level);
  const err = state?.errors ?? {};

  useEffect(() => {
    if (state?.ok) onDone();
  }, [state, onDone]);

  const knownCategory = COMPETITION_CATEGORIES.some((c) => c.name === competition.category);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => run(fd));
      }}
    >
      <input type="hidden" name="id" value={competition.id} />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Nama Ajang Lomba" error={err.name}>
          <Input name="name" required maxLength={200} defaultValue={competition.name} />
        </Field>

        <Field
          label="Tingkat Kompetisi"
          error={err.level}
          hint={
            level !== competition.level && entryCount > 0
              ? `Poin ${entryCount} delegasi akan dihitung ulang.`
              : undefined
          }
        >
          <Select name="level" value={level} onChange={(e) => setLevel(e.target.value)}>
            {Object.entries(COMPETITION_LEVELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label} (Pengali {v.multiplier}×)
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Cabang Lomba" error={err.category}>
          <Select name="category" defaultValue={competition.category}>
            {!knownCategory && <option value={competition.category}>{competition.category}</option>}
            {COMPETITION_CATEGORIES.map((cat) => (
              <option key={cat.name} value={cat.name}>
                {cat.name} (Cocok {cat.level})
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Tanggal Pelaksanaan" error={err.date}>
          <Input name="date" type="date" required defaultValue={toInputDate(competition.date)} />
        </Field>
      </div>

      <Field label="Penyelenggara / Tempat (Opsional)">
        <Input name="organizer" defaultValue={competition.organizer ?? ""} />
      </Field>

      <FormMessage state={state} />

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="ghost" onClick={onDone}>
          Batal
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Simpan Perubahan
        </Button>
      </div>
    </form>
  );
}

// ───────────── Form Edit Catatan Prestasi ─────────────
export function EditEntryForm({ entry, onDone }: { entry: CompetitionEntryItem; onDone: () => void }) {
  const [state, run, pending] = useActionState(updateCompetitionEntry, null);
  const [result, setResult] = useState(entry.result);
  const err = state?.errors ?? {};

  useEffect(() => {
    if (state?.ok) onDone();
  }, [state, onDone]);

  return (
    <form
      className="space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => run(fd));
      }}
    >
      <input type="hidden" name="id" value={entry.id} />
      <p className="text-xs font-bold text-slate-600">
        Edit prestasi <span className="text-ink">{entry.studentName}</span> di {entry.competitionName} ({entry.level} · {entry.category})
      </p>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Peringkat / Hasil Yang Diraih" error={err.result}>
          <Select name="result" value={result} onChange={(e) => setResult(e.target.value)}>
            {Object.entries(COMPETITION_RESULTS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label} (Poin Dasar {v.base})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Catatan / Prestasi Tambahan (Opsional)" className="sm:col-span-2">
          <Input name="notes" defaultValue={entry.notes ?? ""} />
        </Field>
      </div>

      <FormMessage state={state} />

      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="mr-auto text-xs font-black text-amber-800">
          Poin baru: +{competitionPoints(entry.level, result)}
        </span>
        <Button type="button" variant="ghost" size="sm" onClick={onDone}>
          Batal
        </Button>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Simpan
        </Button>
      </div>
    </form>
  );
}

// ───────────── Komponen Utama Halaman Lomba ─────────────
export function CompetitionViewContainer({
  competitions,
  entries,
  students,
  canDeleteCompetition = false,
}: {
  competitions: CompetitionItem[];
  entries: CompetitionEntryItem[];
  students: StudentOptionItem[];
  /** Hapus event (beserta semua prestasinya) khusus admin. */
  canDeleteCompetition?: boolean;
}) {
  const [mode, setMode] = useState<"NONE" | "NEW_COMP" | "NEW_ENTRY">("NONE");
  const [editingCompId, setEditingCompId] = useState<string | null>(null);
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null);

  const entryCount = (competitionId: string) => entries.filter((e) => e.competitionId === competitionId).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="font-[family-name:var(--font-display)] text-base font-black text-ink">
            Ajang Lomba & Delegasi Siswa
          </h3>
          <p className="text-xs text-slate-500">
            Catat agenda kejuaraan serta delegasi siswa yang menorehkan prestasi membawa nama sekolah.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => setMode("NEW_COMP")}>
            <Calendar className="size-4" /> Tambah Event Lomba
          </Button>
          <Button variant="primary" onClick={() => setMode("NEW_ENTRY")}>
            <Trophy className="size-4" /> Catat Prestasi Siswa
          </Button>
        </div>
      </div>

      {mode === "NEW_COMP" && (
        <Card>
          <CardHeader
            icon={Calendar}
            title="Formulir Pendaftaran Event Lomba Baru"
            description="Tambahkan ajang kompetisi bahasa Inggris tingkat kecamatan, kabupaten, provinsi, atau nasional."
          />
          <CardBody>
            <CreateCompetitionForm onCancel={() => setMode("NONE")} />
          </CardBody>
        </Card>
      )}

      {mode === "NEW_ENTRY" && (
        <Card>
          <CardHeader
            icon={Trophy}
            title="Formulir Pencatatan Prestasi Delegasi Siswa"
            description="Pilih perlombaan dan hasil capaian siswa untuk menghitung poin ekstrakurikuler."
          />
          <CardBody>
            {competitions.length === 0 ? (
              <div className="p-4 text-center text-xs text-slate-500">
                Silakan buat minimal 1 event lomba terlebih dahulu sebelum mencatat prestasi siswa.
              </div>
            ) : (
              <RecordStudentEntryForm
                competitions={competitions}
                students={students}
                onCancel={() => setMode("NONE")}
              />
            )}
          </CardBody>
        </Card>
      )}

      {/* Daftar Event Lomba */}
      <Card>
        <CardHeader
          icon={Calendar}
          title={`Daftar Event Lomba (${competitions.length} Event)`}
          description="Ubah detail event lomba atau hapus event yang salah input."
        />
        <CardBody className="p-0">
          {competitions.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Belum ada event lomba. Klik &ldquo;Tambah Event Lomba&rdquo; di atas untuk menambahkan.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50/60 font-bold uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="py-3 px-4">Tanggal</th>
                    <th className="py-3 px-4">Nama Lomba</th>
                    <th className="py-3 px-4">Tingkat & Cabang</th>
                    <th className="py-3 px-4">Penyelenggara</th>
                    <th className="py-3 px-4 text-center">Delegasi</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {competitions.map((c) => {
                    const count = entryCount(c.id);
                    return (
                      <Fragment key={c.id}>
                        <tr className="hover:bg-slate-50/50 transition">
                          <td className="py-3 px-4 whitespace-nowrap text-slate-600 font-semibold">{formatDate(c.date)}</td>
                          <td className="py-3 px-4 font-bold text-ink">{c.name}</td>
                          <td className="py-3 px-4">
                            <span className="font-bold text-brand-700">{c.level}</span> · {c.category}
                          </td>
                          <td className="py-3 px-4 text-slate-500">{c.organizer ?? "-"}</td>
                          <td className="py-3 px-4 text-center font-bold text-slate-700">{count}</td>
                          <td className="py-3 px-4">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                type="button"
                                title="Edit event lomba"
                                aria-label="Edit event lomba"
                                onClick={() => setEditingCompId(editingCompId === c.id ? null : c.id)}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-brand-50 hover:text-brand-700 transition"
                              >
                                <Pencil className="size-3.5" />
                              </button>
                              {canDeleteCompetition && (
                              <form action={deleteCompetition} title="Hapus event lomba">
                                <input type="hidden" name="id" value={c.id} />
                                <ConfirmButton
                                  message={
                                    count > 0
                                      ? `Hapus event "${c.name}"?\n\n${count} catatan prestasi siswa di lomba ini ikut terhapus beserta poinnya, dan tidak dapat dikembalikan.`
                                      : `Hapus event "${c.name}"? Tindakan ini tidak dapat dibatalkan.`
                                  }
                                  className="flex items-center rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                                >
                                  <Trash2 className="size-3.5" aria-hidden />
                                  <span className="sr-only">Hapus event lomba</span>
                                </ConfirmButton>
                              </form>
                              )}
                            </div>
                          </td>
                        </tr>
                        {editingCompId === c.id && (
                          <tr>
                            <td colSpan={6} className="bg-slate-50/60 px-4 py-4">
                              <EditCompetitionForm
                                key={c.id}
                                competition={c}
                                entryCount={count}
                                onDone={() => setEditingCompId(null)}
                              />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>

      {/* Tabel Prestasi Siswa */}
      <Card>
        <CardHeader
          icon={Award}
          title={`Rekap Capaian Prestasi Siswa (${entries.length} Catatan)`}
          description="Daftar keikutsertaan kompetisi dan raihan juara oleh delegasi siswa Al Madany."
        />
        <CardBody className="p-0">
          {entries.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              Belum ada riwayat prestasi lomba yang tercatat. Klik &ldquo;Catat Prestasi Siswa&rdquo; di atas untuk menambahkan.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-100 bg-slate-50/60 font-bold uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="py-3 px-4">Tanggal</th>
                    <th className="py-3 px-4">Nama Siswa</th>
                    <th className="py-3 px-4">Nama Lomba</th>
                    <th className="py-3 px-4">Tingkat & Cabang</th>
                    <th className="py-3 px-4 text-center">Hasil Kejuaraan</th>
                    <th className="py-3 px-4 text-center">Poin Didapat</th>
                    <th className="py-3 px-4">Catatan</th>
                    <th className="py-3 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {entries.map((en) => (
                    <Fragment key={en.id}>
                    <tr className="hover:bg-slate-50/50 transition">
                      <td className="py-3 px-4 whitespace-nowrap text-slate-600 font-semibold">
                        {formatDate(en.date)}
                      </td>
                      <td className="py-3 px-4 font-bold text-ink">
                        {en.studentName} <span className="text-slate-400 font-normal">({en.className})</span>
                      </td>
                      <td className="py-3 px-4 font-semibold text-slate-800">
                        {en.competitionName}
                      </td>
                      <td className="py-3 px-4">
                        <span className="font-bold text-brand-700">{en.level}</span> · {en.category}
                      </td>
                      <td className="py-3 px-4 text-center">
                        <Pill tone={en.result.includes("JUARA") ? "gold" : en.result === "FINALIS" ? "success" : "info"}>
                          {COMPETITION_RESULTS[en.result]?.label ?? en.result}
                        </Pill>
                      </td>
                      <td className="py-3 px-4 text-center font-black text-emerald-700">
                        +{en.points}
                      </td>
                      <td className="py-3 px-4 text-slate-500 max-w-xs truncate">
                        {en.notes ?? "-"}
                      </td>
                      <td className="py-3 px-4">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            title="Edit prestasi"
                            aria-label="Edit prestasi"
                            onClick={() => setEditingEntryId(editingEntryId === en.id ? null : en.id)}
                            className="rounded-lg p-1.5 text-slate-400 hover:bg-brand-50 hover:text-brand-700 transition"
                          >
                            <Pencil className="size-3.5" />
                          </button>
                          <form action={deleteCompetitionEntry} title="Hapus prestasi">
                            <input type="hidden" name="id" value={en.id} />
                            <ConfirmButton
                              message={`Hapus catatan prestasi ${en.studentName} di "${en.competitionName}"? Poin +${en.points} siswa ikut hilang.`}
                              className="flex items-center rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                            >
                              <Trash2 className="size-3.5" aria-hidden />
                              <span className="sr-only">Hapus prestasi</span>
                            </ConfirmButton>
                          </form>
                        </div>
                      </td>
                    </tr>
                    {editingEntryId === en.id && (
                      <tr>
                        <td colSpan={8} className="bg-slate-50/60 px-4 py-4">
                          <EditEntryForm key={en.id} entry={en} onDone={() => setEditingEntryId(null)} />
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
