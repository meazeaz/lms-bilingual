/** Bentuk JSON hasil scripts/import-modul-ajar.py. Dipakai skrip seed dan impor RPP oleh admin. */
export type ModulFile = {
  book: string; unit: number; unitTitle: string; meeting: number; title: string; subject: string; phase: string; grade: number;
  semester: string; duration: string; year: string; prerequisites: string; profiles: string[]; resources: string[];
  learningModel: string; approach: string[]; objectives: string[]; steps: unknown[]; assessment: string[];
  reflectionStudent: string[]; reflectionTeacher: string[]; attachments: string[];
};

/** JSON impor → kolom tabel ModulAjar (RPP induk, langsung terbit). */
export function modulFileToRow(m: ModulFile) {
  return {
    title: m.title, subject: m.subject, book: m.book, unit: m.unit, unitTitle: m.unitTitle, meeting: m.meeting,
    phase: m.phase, grade: m.grade, semester: m.semester, duration: m.duration, year: m.year,
    prerequisites: m.prerequisites, profiles: JSON.stringify(m.profiles), resources: m.resources.join("\n"),
    learningModel: m.learningModel, approach: m.approach.join("\n"), objectives: JSON.stringify(m.objectives),
    steps: JSON.stringify(m.steps), assessment: m.assessment.join("\n"), reflectionStudent: m.reflectionStudent.join("\n"),
    reflectionTeacher: m.reflectionTeacher.join("\n"), attachments: m.attachments.join("\n"), published: true,
  };
}
