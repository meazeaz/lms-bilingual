"use client";

import { startTransition, useActionState, useEffect, useState } from "react";
import { Check, CheckCircle2, ChevronDown, ChevronUp, Lightbulb, Loader2, Pencil, Save, Sparkles, Trash2, XCircle } from "lucide-react";
import { acknowledgeObservation, saveReflection } from "@/actions/lms";
import { deleteReflection, updateReflection } from "@/actions/guru-crud";
import { ConfirmButton } from "@/components/confirm-button";
import { ActionForm, FormMessage, SubmitButton } from "@/components/forms";
import { Button, Field, Input, LevelBadge, Pill, Select, StatusPill, Textarea, buttonClass } from "@/components/ui";
import { OBSERVATION_ITEMS, RECOMMENDATIONS, SCHOOL_SUBJECTS, STUDENT_RESPONSE, type Level } from "@/lib/program";
import { formatDate, parseJson, toInputDate } from "@/lib/utils";

export interface TeacherReflectionItem {
  id: string;
  date: string;
  subject: string;
  className: string;
  targetLevel: string;
  achieved: string;
  fluentSentences: string;
  difficultSentences: string;
  studentResponse: string;
  challenge: string;
  nextChange: string;
  proudOf: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  reviewNote: string | null;
  createdAt: string;
}

export interface MyObservationItem {
  id: string;
  date: string;
  subject: string;
  className: string;
  score: number;
  englishPctBucket: string;
  englishPct: number;
  strengths: string;
  improvements: string;
  recommendation: string;
  recommendationNote: string | null;
  feedbackGiven: boolean;
  checklist: string;
  observer: {
    name: string;
  };
}

// ───────────── Isian Lembar Refleksi (dipakai form tambah & edit) ─────────────
type ReflectionDefaults = {
  date: string;
  subject: string;
  className: string;
  targetLevel: string;
  achieved: string;
  studentResponse: string;
  fluentSentences?: string;
  difficultSentences?: string;
  challenge?: string;
  proudOf?: string;
  nextChange?: string;
};

function ReflectionFields({
  subjects,
  defaults,
  errors = {},
}: {
  subjects: readonly string[];
  defaults: ReflectionDefaults;
  errors?: Record<string, string>;
}) {
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Tanggal Mengajar" error={errors.date}>
          <Input name="date" type="date" required defaultValue={defaults.date} />
        </Field>

        <Field label="Mata Pelajaran" error={errors.subject}>
          <Select name="subject" required defaultValue={defaults.subject}>
            {defaults.subject && !subjects.includes(defaults.subject) && (
              <option value={defaults.subject}>{defaults.subject}</option>
            )}
            {subjects.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
        </Field>

        <Field label="Kelas / Rombel" error={errors.className}>
          <Input name="className" required defaultValue={defaults.className} placeholder="Contoh: 7A, 8B" />
        </Field>

        <Field label="Target Level Mengajar" error={errors.targetLevel}>
          <Select name="targetLevel" required defaultValue={defaults.targetLevel}>
            <option value="BRONZE">Bronze (Target 30% Inggris)</option>
            <option value="SILVER">Silver (Target 50% Inggris)</option>
            <option value="GOLD">Gold (Target 70% Inggris)</option>
          </Select>
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Apakah Target Bahasa Inggris Hari Ini Tercapai?" error={errors.achieved}>
          <Select name="achieved" required defaultValue={defaults.achieved}>
            <option value="YA">Ya, Sepenuhnya Tercapai</option>
            <option value="SEBAGIAN">Sebagian Tercapai</option>
            <option value="TIDAK">Belum Tercapai</option>
          </Select>
        </Field>

        <Field label="Respon & Keterlibatan Siswa" error={errors.studentResponse}>
          <Select name="studentResponse" required defaultValue={defaults.studentResponse}>
            {Object.entries(STUDENT_RESPONSE).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Kalimat Bahasa Inggris Yang Lancar Diucapkan"
          hint="Tuliskan frasa atau instruksi yang berhasil Anda gunakan tanpa hambatan"
          error={errors.fluentSentences}
        >
          <Textarea
            name="fluentSentences"
            required
            rows={3}
            defaultValue={defaults.fluentSentences}
            placeholder="Contoh: 'Please open your book to page 45', 'Who can answer question number two?', 'Excellent job, team!'"
          />
        </Field>

        <Field
          label="Kalimat Yang Dirasa Sulit / Terbata-bata"
          hint="Frasa yang masih membingungkan atau membuat Anda ragu saat berbicara"
          error={errors.difficultSentences}
        >
          <Textarea
            name="difficultSentences"
            rows={3}
            defaultValue={defaults.difficultSentences}
            placeholder="Contoh: 'Let's summarize the concept together' (agak terbata-bata di vocabulary spesifik)..."
          />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Tantangan Terbesar Hari Ini" hint="Hambatan dari siswa, waktu, atau kosakata" error={errors.challenge}>
          <Textarea
            name="challenge"
            required
            rows={3}
            defaultValue={defaults.challenge}
            placeholder="Contoh: Beberapa siswa di baris belakang masih malu merespon dalam bahasa Inggris..."
          />
        </Field>

        <Field label="Hal Yang Membanggakan" hint="Momen positif / keberhasilan kecil di kelas" error={errors.proudOf}>
          <Textarea
            name="proudOf"
            required
            rows={3}
            defaultValue={defaults.proudOf}
            placeholder="Contoh: Semua kelompok antusias saat games kosakata dan berani bertanya dalam bahasa Inggris..."
          />
        </Field>

        <Field
          label="Perubahan Pada Pertemuan Berikutnya"
          hint="Strategi atau langkah perbaikan yang akan Anda coba"
          error={errors.nextChange}
        >
          <Textarea
            name="nextChange"
            required
            rows={3}
            defaultValue={defaults.nextChange}
            placeholder="Contoh: Menyiapkan flashcard visual pendukung dan memberi pujian lebih sering..."
          />
        </Field>
      </div>
    </>
  );
}

function subjectList(availableSubjects?: string[]): readonly string[] {
  return availableSubjects && availableSubjects.length > 0 ? availableSubjects : SCHOOL_SUBJECTS;
}

// ───────────── Form Input Refleksi Mandiri ─────────────
export function SelfReflectionForm({
  defaultSubject,
  currentLevel,
  availableSubjects,
}: {
  defaultSubject: string;
  currentLevel: Level;
  availableSubjects?: string[];
}) {
  return (
    <ActionForm action={saveReflection} resetOnSuccess>
      <ReflectionFields
        subjects={subjectList(availableSubjects)}
        defaults={{
          date: toInputDate(new Date()),
          subject: defaultSubject,
          className: "7A",
          targetLevel: currentLevel === "NONE" ? "BRONZE" : currentLevel,
          achieved: "YA",
          studentResponse: "POSITIF",
        }}
      />

      <div className="flex justify-end pt-2">
        <SubmitButton>Kirim Refleksi ke Tim EDT</SubmitButton>
      </div>
    </ActionForm>
  );
}

// ───────────── Riwayat Refleksi: tampil, edit & hapus ─────────────
const EDITABLE_REFLECTION = ["PENDING", "REJECTED"];

export function ReflectionHistoryItem({
  item: r,
  availableSubjects,
}: {
  item: TeacherReflectionItem;
  availableSubjects?: string[];
}) {
  const [editing, setEditing] = useState(false);
  const editable = EDITABLE_REFLECTION.includes(r.status);

  return (
    <div className="p-5 transition hover:bg-slate-50/50">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-ink">
              {r.subject} · Kelas {r.className}
            </span>
            <LevelBadge level={r.targetLevel as Level} />
            <StatusPill status={r.status} />
            <Pill tone={r.achieved === "YA" ? "success" : r.achieved === "SEBAGIAN" ? "warning" : "danger"}>
              Target: {r.achieved === "YA" ? "Tercapai" : r.achieved === "SEBAGIAN" ? "Sebagian" : "Belum"}
            </Pill>
          </div>
          <p className="mt-1 text-xs text-slate-400">
            Tanggal Mengajar: {formatDate(r.date)} · Dikirim: {formatDate(r.createdAt)}
          </p>
        </div>
        <div className="flex flex-wrap items-start gap-2">
          {r.reviewNote && (
            <div className="rounded-xl border border-brand-200 bg-brand-50/60 px-3 py-1.5 text-xs text-brand-900">
              <span className="font-bold">Catatan EDT: </span>
              <span>{r.reviewNote}</span>
            </div>
          )}
          {editable && (
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setEditing(!editing)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-ink transition"
                title={r.status === "REJECTED" ? "Perbaiki & ajukan ulang" : "Edit refleksi"}
                aria-label={r.status === "REJECTED" ? "Perbaiki dan ajukan ulang refleksi" : "Edit refleksi"}
              >
                <Pencil className="size-3.5" />
              </button>
              <form action={deleteReflection}>
                <input type="hidden" name="id" value={r.id} />
                <ConfirmButton
                  message={`Hapus refleksi ${r.subject} kelas ${r.className} (${formatDate(r.date)})? Refleksi ini hilang permanen dan tidak lagi tampil di antrean verifikasi Tim EDT.`}
                  className="inline-flex items-center rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                >
                  <span title="Hapus refleksi" className="inline-flex">
                    <Trash2 className="size-3.5" />
                  </span>
                  <span className="sr-only">Hapus refleksi</span>
                </ConfirmButton>
              </form>
            </div>
          )}
        </div>
      </div>

      {editing && editable ? (
        <div className="mt-4 rounded-2xl border border-brand-200 bg-brand-50/20 p-4">
          <EditReflectionForm key={r.id} item={r} subjects={subjectList(availableSubjects)} onClose={() => setEditing(false)} />
        </div>
      ) : (
        <div className="mt-3 grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="font-bold text-slate-500 uppercase">Kalimat Lancar</p>
            <p className="mt-1 font-semibold text-slate-700 whitespace-pre-wrap">{r.fluentSentences}</p>
          </div>
          {r.difficultSentences && (
            <div className="rounded-xl bg-slate-50 p-3">
              <p className="font-bold text-slate-500 uppercase">Kalimat Dirasa Sulit</p>
              <p className="mt-1 font-semibold text-slate-700 whitespace-pre-wrap">{r.difficultSentences}</p>
            </div>
          )}
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="font-bold text-slate-500 uppercase">Hal Membanggakan</p>
            <p className="mt-1 font-semibold text-slate-700 whitespace-pre-wrap">{r.proudOf}</p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3 sm:col-span-2 lg:col-span-3">
            <p className="font-bold text-slate-500 uppercase">Perubahan Pada Sesi Berikutnya</p>
            <p className="mt-1 font-semibold text-slate-700 whitespace-pre-wrap">{r.nextChange}</p>
          </div>
        </div>
      )}
    </div>
  );
}

function EditReflectionForm({
  item,
  subjects,
  onClose,
}: {
  item: TeacherReflectionItem;
  subjects: readonly string[];
  onClose: () => void;
}) {
  const [state, run, pending] = useActionState(updateReflection, null);

  useEffect(() => {
    if (state?.ok) onClose();
  }, [state, onClose]);

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        startTransition(() => run(fd));
      }}
    >
      <input type="hidden" name="id" value={item.id} />
      {item.status === "REJECTED" && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">
          Refleksi ini ditolak. Setelah disimpan, refleksi diajukan ulang ke Tim EDT dengan status menunggu verifikasi.
        </p>
      )}
      <ReflectionFields
        subjects={subjects}
        errors={state?.errors}
        defaults={{
          date: toInputDate(item.date),
          subject: item.subject,
          className: item.className,
          targetLevel: item.targetLevel === "NONE" ? "BRONZE" : item.targetLevel,
          achieved: item.achieved,
          studentResponse: item.studentResponse,
          fluentSentences: item.fluentSentences,
          difficultSentences: item.difficultSentences,
          challenge: item.challenge,
          proudOf: item.proudOf,
          nextChange: item.nextChange,
        }}
      />
      <FormMessage state={state} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>
          Batal
        </Button>
        <button type="submit" disabled={pending} className={buttonClass("primary")}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}{" "}
          {item.status === "REJECTED" ? "Simpan & Ajukan Ulang" : "Simpan Perubahan"}
        </button>
      </div>
    </form>
  );
}

// ───────────── Kartu Hasil Observasi Kelas Guru ─────────────
export function MyObservationCard({
  obs,
}: {
  obs: MyObservationItem;
}) {
  const [expanded, setExpanded] = useState(false);
  const checklist = parseJson<boolean[]>(obs.checklist, Array(10).fill(false));

  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-xs transition hover:border-brand-200">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-[family-name:var(--font-display)] text-base font-bold text-ink">
              Observasi Kelas: {obs.subject} ({obs.className})
            </span>
            <span
              className={`rounded-lg px-2.5 py-0.5 text-xs font-black ${
                obs.score >= 80
                  ? "bg-emerald-100 text-emerald-800"
                  : obs.score >= 60
                  ? "bg-amber-100 text-amber-800"
                  : "bg-rose-100 text-rose-800"
              }`}
            >
              Skor: {obs.score}/100
            </span>
            <Pill tone="info">
              Proporsi: {obs.englishPctBucket}%
            </Pill>
          </div>
          <p className="mt-1 text-xs text-slate-500">
            Pengamat: <span className="font-semibold text-slate-700">{obs.observer.name}</span> · {formatDate(obs.date)}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {obs.feedbackGiven ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700">
              <CheckCircle2 className="size-4 text-emerald-600" /> Umpan Balik Diterima
            </span>
          ) : (
            <form action={acknowledgeObservation}>
              <input type="hidden" name="id" value={obs.id} />
              <Button type="submit" variant="mint" size="sm">
                <Check className="size-4" /> Konfirmasi Terima Umpan Balik
              </Button>
            </form>
          )}
        </div>
      </div>

      {/* Rangkuman Kekuatan & Perbaikan */}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-3.5">
          <p className="flex items-center gap-1.5 text-xs font-black uppercase text-emerald-800">
            <Sparkles className="size-3.5 text-emerald-600" /> Kekuatan Anda
          </p>
          <p className="mt-1 text-sm text-slate-700 whitespace-pre-wrap">{obs.strengths}</p>
        </div>

        <div className="rounded-xl border border-amber-100 bg-amber-50/40 p-3.5">
          <p className="flex items-center gap-1.5 text-xs font-black uppercase text-amber-800">
            <Lightbulb className="size-3.5 text-amber-600" /> Area Saran & Perbaikan
          </p>
          <p className="mt-1 text-sm text-slate-700 whitespace-pre-wrap">{obs.improvements}</p>
        </div>
      </div>

      {/* Rekomendasi */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5 text-xs">
        <div>
          <span className="font-bold text-slate-500">Rekomendasi Observer: </span>
          <span className="font-bold text-brand-700">
            {RECOMMENDATIONS[obs.recommendation] ?? obs.recommendation}
          </span>
          {obs.recommendationNote && (
            <span className="ml-2 text-slate-600 italic">(&ldquo;{obs.recommendationNote}&rdquo;)</span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded(!expanded)}
          className="inline-flex items-center gap-1 text-xs font-bold text-brand-600 hover:text-brand-800"
        >
          {expanded ? "Tutup Rincian Aspek" : "Lihat 10 Aspek Penilaian"}
          {expanded ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        </button>
      </div>

      {/* Rincian 10 Aspek Dropdown */}
      {expanded && (
        <div className="mt-4 space-y-1.5 rounded-xl border border-slate-200/60 bg-white p-3.5">
          <p className="mb-2 text-xs font-black uppercase tracking-wider text-slate-400">
            Capaian 10 Aspek Supervisi Pedagogik
          </p>
          {OBSERVATION_ITEMS.map((item, idx) => {
            const passed = checklist[idx];
            return (
              <div
                key={idx}
                className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs ${
                  passed ? "bg-emerald-50 text-emerald-900 font-semibold" : "bg-slate-50 text-slate-500"
                }`}
              >
                {passed ? (
                  <CheckCircle2 className="size-3.5 shrink-0 text-emerald-600" />
                ) : (
                  <XCircle className="size-3.5 shrink-0 text-slate-400" />
                )}
                <span className="font-bold text-slate-400">#{idx + 1}</span>
                <span className="flex-1">{item}</span>
                <span className="text-[11px] font-bold">{passed ? "Ya (+10)" : "Tidak"}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
