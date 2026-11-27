import type { Metadata } from "next";
import { CheckCircle2, ClipboardCheck, GraduationCap, History, Sparkles } from "lucide-react";
import { Card, CardBody, CardHeader, EmptyState, PageHeader, StatCard } from "@/components/ui";
import { requireTeacher } from "@/lib/auth";
import { db } from "@/lib/db";
import { AssessmentHistory, StudentGradeForm, type AssessmentHistoryItem, type ClassOption } from "./nilai-client";

export const metadata: Metadata = { title: "Input Nilai & Pemetaan CEFR Siswa" };

export default async function GuruNilaiPage({
  searchParams,
}: {
  searchParams: Promise<{ classId?: string }>;
}) {
  const sp = await searchParams;
  const { teacher } = await requireTeacher();

  // Ambil kelas yang diampu guru
  const assignments = await db.teachingAssignment.findMany({
    where: { teacherId: teacher.id },
    include: {
      classRoom: {
        include: {
          students: {
            include: {
              user: true,
              assessments: {
                orderBy: { date: "desc" },
              },
            },
            orderBy: { user: { name: "asc" } },
          },
        },
      },
    },
    orderBy: { classRoom: { name: "asc" } },
  });

  const classes: ClassOption[] = assignments.map(({ classRoom }) => ({
    id: classRoom.id,
    name: classRoom.name,
    grade: classRoom.grade,
    students: classRoom.students.map((s) => ({
      id: s.id,
      name: s.user.name,
      nis: s.nis,
      cefrLevel: s.cefrLevel,
      pareAlumni: s.pareAlumni,
      isStudentAmbassador: s.isStudentAmbassador,
      assessments: s.assessments.map((a) => ({
        id: a.id,
        type: a.type,
        semester: a.semester,
        score: a.score,
        cefrLevel: a.cefrLevel,
        listening: a.listening,
        speaking: a.speaking,
        reading: a.reading,
        writing: a.writing,
        useOfEnglish: a.useOfEnglish,
        notes: a.notes,
        date: a.date.toISOString(),
      })),
    })),
  }));

  // Riwayat asesmen terbaru yang diinput oleh guru ini (dapat diedit/dihapus)
  const [rawRecent, totalRecorded] = await Promise.all([
    db.studentAssessment.findMany({
      where: { teacherId: teacher.id },
      include: {
        student: { include: { user: true, classRoom: true } },
      },
      orderBy: { createdAt: "desc" },
      take: 50,
    }),
    db.studentAssessment.count({ where: { teacherId: teacher.id } }),
  ]);

  const recentAssessments: AssessmentHistoryItem[] = rawRecent.map((a) => ({
    id: a.id,
    date: a.date.toISOString(),
    studentName: a.student.user.name,
    className: a.student.classRoom.name,
    grade: a.student.classRoom.grade,
    type: a.type,
    semester: a.semester,
    score: a.score,
    cefrLevel: a.cefrLevel,
    listening: a.listening,
    speaking: a.speaking,
    reading: a.reading,
    writing: a.writing,
    useOfEnglish: a.useOfEnglish,
    notes: a.notes,
  }));

  const totalStudents = classes.reduce((acc, c) => acc + c.students.length, 0);

  return (
    <>
      <PageHeader
        eyebrow="Bab 2.2 Dokumen Master Bilingual"
        title="Input Nilai & Pemetaan CEFR Siswa"
        description="Pencatatan berkala asesmen kemampuan bahasa Inggris siswa per kelas: Observasi (Kelas 7), Speaking Test (Kelas 8), dan TOEFL ITP Prediction (Kelas 9)."
      />

      {/* Ringkasan Statistik */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label="Kelas Yang Diampu"
          value={`${classes.length} Rombel`}
          hint="Penugasan mengajar aktif"
          icon={GraduationCap}
          tone="brand"
        />
        <StatCard
          label="Total Siswa"
          value={`${totalStudents} Siswa`}
          hint="Di bawah bimbingan Anda"
          icon={Sparkles}
          tone="mint"
        />
        <StatCard
          label="Asesmen Telah Dicatat"
          value={totalRecorded}
          hint="Riwayat input tersimpan"
          icon={ClipboardCheck}
          tone="gold"
        />
        <StatCard
          label="Target TOEFL Kelas 9"
          value="Min. 450"
          hint="Target kelulusan 2028: 500"
          icon={CheckCircle2}
          tone="brand"
        />
      </div>

      {classes.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title="Belum Ada Kelas yang Ditugaskan"
          description="Hubungi administrator atau Tim Kurikulum untuk mengatur jadwal penugasan mengajar Anda."
        />
      ) : (
        <div className="space-y-6">
          <Card>
            <CardHeader
              icon={ClipboardCheck}
              title="Formulir Penilaian Massal Siswa"
              description="Pilih kelas di bawah ini dan masukkan nilai atau skor TOEFL siswa. Level CEFR akan diperbarui secara otomatis."
            />
            <CardBody>
              <StudentGradeForm
                classes={classes}
                initialClassId={sp.classId}
              />
            </CardBody>
          </Card>

          {/* Riwayat Asesmen Terbaru */}
          <Card>
            <CardHeader
              icon={History}
              title="Riwayat Asesmen Terakhir yang Anda Input"
              description="Penilaian siswa terakhir yang Anda input. Gunakan ikon pensil untuk mengoreksi nilai atau ikon tempat sampah untuk menghapus nilai yang salah input."
            />
            <CardBody className="p-0">
              <AssessmentHistory items={recentAssessments} />
            </CardBody>
          </Card>
        </div>
      )}
    </>
  );
}
