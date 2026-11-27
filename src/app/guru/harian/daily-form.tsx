"use client";

import { Fragment, startTransition, useActionState, useEffect, useState } from "react";
import { Loader2, Pencil, Save, Send, Trash2 } from "lucide-react";
import { saveDailyLog } from "@/actions/lms";
import { deleteDailyLog, updateDailyLog } from "@/actions/guru-crud";
import { ConfirmButton } from "@/components/confirm-button";
import { ActionForm, FormMessage, SubmitButton } from "@/components/forms";
import { Button, Checkbox, Field, Input, Pill, StatusPill, Table, Td, Textarea, Th, buttonClass } from "@/components/ui";
import { formatDate } from "@/lib/utils";

type Initial = {
  mirrorMorning: boolean; voiceNoteOnTime: boolean; dailyMission: boolean; missionAnswer: string;
  englishZoneMinutes: number; buddySession: boolean; buddyNote: string; englishInClassPct: number;
};

/** Isian laporan ELITE (dipakai form hari ini & form edit riwayat). */
function DailyLogFields({ initial, missionDescription }: { initial?: Initial; missionDescription: string }) {
  const [pctValue, setPct] = useState(initial?.englishInClassPct ?? 30);
  const [missionOn, setMissionOn] = useState(initial?.dailyMission ?? false);
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2">
        <Checkbox name="mirrorMorning" defaultChecked={initial?.mirrorMorning} label="Mirror Morning" description="Latihan di depan cermin & kirim voice note (maks. 30 detik)" />
        <Checkbox name="voiceNoteOnTime" defaultChecked={initial?.voiceNoteOnTime} label="Dikirim sebelum 06.15" description="Bonus poin tepat waktu (lencana Early Bird)" />
        <Checkbox name="dailyMission" defaultChecked={initial?.dailyMission} onChange={(e) => setMissionOn(e.target.checked)} label="Misi Harian" description={missionDescription} />
        <Checkbox name="buddySession" defaultChecked={initial?.buddySession} label="Sesi English Buddy" description="2x seminggu @30 menit dengan pasangan B1+" />
      </div>
      {missionOn && (
        <Field label="Jawaban Misi Harian (bahasa Inggris)">
          <Textarea name="missionAnswer" defaultValue={initial?.missionAnswer} placeholder="Good morning, everyone! I hope you had a great weekend…" />
        </Field>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="English Zone hari ini (menit)" hint="1 sesi = 30 menit di ruang guru / koridor / area sekolah">
          <Input type="number" name="englishZoneMinutes" min={0} max={300} step={15} defaultValue={initial?.englishZoneMinutes ?? 0} />
        </Field>
        <Field label={`Estimasi % bahasa Inggris di kelas: ${pctValue}%`} hint="Bronze 30% · Silver 50% · Gold 70% · Mentor 85%">
          <input type="range" name="englishInClassPct" min={0} max={100} step={5} value={pctValue} onChange={(e) => setPct(Number(e.target.value))} className="mt-3 w-full accent-brand-500" />
        </Field>
      </div>
      <Field label="Catatan buddy (opsional)"><Input name="buddyNote" defaultValue={initial?.buddyNote} placeholder="mis. Latihan 6 instruksi inti bersama Pak Yazid" /></Field>
    </>
  );
}

export function DailyLogForm({ today, mission, initial }: { today: string; mission: string; initial?: Initial }) {
  return (
    <ActionForm action={saveDailyLog}>
      <input type="hidden" name="date" value={today} />
      <DailyLogFields initial={initial} missionDescription={`Fokus minggu ini: ${mission}. Deadline 20.00`} />
      <SubmitButton variant="coral" size="lg"><Send className="size-4" /> Kirim laporan</SubmitButton>
    </ActionForm>
  );
}

// ───────────── Riwayat laporan: edit & hapus (hanya selama menunggu / ditolak) ─────────────
export type DailyLogHistoryItem = Initial & {
  id: string;
  date: string;
  status: string;
  reviewNote: string | null;
  englishInClassPctRaw: number | null;
};

const EDITABLE_LOG = ["PENDING", "REJECTED"];

export function DailyLogHistory({ logs }: { logs: DailyLogHistoryItem[] }) {
  const [editingId, setEditingId] = useState<string | null>(null);
  return (
    <Table>
      <thead><tr><Th>Tanggal</Th><Th>Mirror Morning</Th><Th>Misi Harian</Th><Th>English Zone</Th><Th>Buddy</Th><Th>% Inggris</Th><Th>Status</Th><Th className="text-right">Aksi</Th></tr></thead>
      <tbody>
        {logs.map((l) => {
          const editable = EDITABLE_LOG.includes(l.status);
          return (
            <Fragment key={l.id}>
              <tr>
                <Td className="whitespace-nowrap font-semibold">{formatDate(l.date)}</Td>
                <Td>{l.mirrorMorning ? <Pill tone={l.voiceNoteOnTime ? "success" : "warning"}>{l.voiceNoteOnTime ? "Tepat waktu" : "Terkirim"}</Pill> : "–"}</Td>
                <Td>{l.dailyMission ? <Pill tone="success">Selesai</Pill> : "–"}</Td>
                <Td className="tabular-nums">{l.englishZoneMinutes ? `${l.englishZoneMinutes} mnt` : "–"}</Td>
                <Td>{l.buddySession ? "Ya" : "–"}</Td>
                <Td className="tabular-nums">{l.englishInClassPctRaw != null ? `${l.englishInClassPctRaw}%` : "–"}</Td>
                <Td>
                  <StatusPill status={l.status} />
                  {l.status === "REJECTED" && l.reviewNote && <p className="mt-1 max-w-48 text-xs text-rose-600">{l.reviewNote}</p>}
                </Td>
                <Td>
                  {editable ? (
                    <div className="flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => setEditingId(editingId === l.id ? null : l.id)}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-ink transition"
                        title={l.status === "REJECTED" ? "Perbaiki & ajukan ulang" : "Edit laporan"}
                        aria-label={`Edit laporan ${formatDate(l.date)}`}
                      >
                        <Pencil className="size-3.5" />
                      </button>
                      <form action={deleteDailyLog}>
                        <input type="hidden" name="id" value={l.id} />
                        <ConfirmButton
                          message={`Hapus laporan ELITE tanggal ${formatDate(l.date)}? Laporan hilang permanen dan hari itu tercatat belum ada laporan (memengaruhi persentase partisipasi bila tidak dikirim ulang).`}
                          className="inline-flex items-center rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition"
                        >
                          <span title="Hapus laporan" className="inline-flex">
                            <Trash2 className="size-3.5" />
                          </span>
                          <span className="sr-only">Hapus laporan {formatDate(l.date)}</span>
                        </ConfirmButton>
                      </form>
                    </div>
                  ) : (
                    <p className="text-right text-xs text-slate-400" title="Laporan terverifikasi sudah dihitung ke poin & lencana">Terkunci</p>
                  )}
                </Td>
              </tr>
              {editingId === l.id && editable && (
                <tr>
                  <td colSpan={8} className="bg-brand-50/30 p-4">
                    <EditDailyLogForm key={l.id} log={l} onClose={() => setEditingId(null)} />
                  </td>
                </tr>
              )}
            </Fragment>
          );
        })}
      </tbody>
    </Table>
  );
}

function EditDailyLogForm({ log, onClose }: { log: DailyLogHistoryItem; onClose: () => void }) {
  const [state, run, pending] = useActionState(updateDailyLog, null);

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
      <input type="hidden" name="id" value={log.id} />
      <p className="text-sm font-bold text-ink">
        Edit laporan {formatDate(log.date)}
        {log.status === "REJECTED" && <span className="font-medium text-slate-500"> · setelah disimpan, laporan diajukan ulang ke Tim EDT</span>}
      </p>
      <DailyLogFields initial={log} missionDescription="Misi harian sesuai instruksi ELITE pada tanggal tersebut" />
      <FormMessage state={state} />
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onClose}>Batal</Button>
        <button type="submit" disabled={pending} className={buttonClass("primary")}>
          {pending ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />} Simpan Perubahan
        </button>
      </div>
    </form>
  );
}
