import "server-only";
import { db } from "@/lib/db";
import { modulFileToRow, type ModulFile } from "@/lib/modul-ajar-file";
import b2u1p1 from "../../prisma/data/modul-ajar-rise-up-2/unit-01-p1.json";
import b2u1p2 from "../../prisma/data/modul-ajar-rise-up-2/unit-01-p2.json";
import b2u1p3 from "../../prisma/data/modul-ajar-rise-up-2/unit-01-p3.json";
import b2u2p1 from "../../prisma/data/modul-ajar-rise-up-2/unit-02-p1.json";
import b2u2p2 from "../../prisma/data/modul-ajar-rise-up-2/unit-02-p2.json";
import b2u2p3 from "../../prisma/data/modul-ajar-rise-up-2/unit-02-p3.json";
import b2u3p1 from "../../prisma/data/modul-ajar-rise-up-2/unit-03-p1.json";
import b2u3p2 from "../../prisma/data/modul-ajar-rise-up-2/unit-03-p2.json";
import b2u3p3 from "../../prisma/data/modul-ajar-rise-up-2/unit-03-p3.json";
import b2u4p1 from "../../prisma/data/modul-ajar-rise-up-2/unit-04-p1.json";
import b2u4p2 from "../../prisma/data/modul-ajar-rise-up-2/unit-04-p2.json";
import b2u4p3 from "../../prisma/data/modul-ajar-rise-up-2/unit-04-p3.json";
import b2u5p1 from "../../prisma/data/modul-ajar-rise-up-2/unit-05-p1.json";
import b2u5p2 from "../../prisma/data/modul-ajar-rise-up-2/unit-05-p2.json";
import b2u5p3 from "../../prisma/data/modul-ajar-rise-up-2/unit-05-p3.json";
import b3u1p1 from "../../prisma/data/modul-ajar-rise-up-3/unit-01-p1.json";
import b3u1p2 from "../../prisma/data/modul-ajar-rise-up-3/unit-01-p2.json";
import b3u1p3 from "../../prisma/data/modul-ajar-rise-up-3/unit-01-p3.json";
import b3u2p1 from "../../prisma/data/modul-ajar-rise-up-3/unit-02-p1.json";
import b3u2p2 from "../../prisma/data/modul-ajar-rise-up-3/unit-02-p2.json";
import b3u2p3 from "../../prisma/data/modul-ajar-rise-up-3/unit-02-p3.json";
import b3u3p1 from "../../prisma/data/modul-ajar-rise-up-3/unit-03-p1.json";
import b3u3p2 from "../../prisma/data/modul-ajar-rise-up-3/unit-03-p2.json";
import b3u3p3 from "../../prisma/data/modul-ajar-rise-up-3/unit-03-p3.json";
import b3u4p1 from "../../prisma/data/modul-ajar-rise-up-3/unit-04-p1.json";
import b3u4p2 from "../../prisma/data/modul-ajar-rise-up-3/unit-04-p2.json";
import b3u4p3 from "../../prisma/data/modul-ajar-rise-up-3/unit-04-p3.json";
import b3u5p1 from "../../prisma/data/modul-ajar-rise-up-3/unit-05-p1.json";
import b3u5p2 from "../../prisma/data/modul-ajar-rise-up-3/unit-05-p2.json";
import b3u5p3 from "../../prisma/data/modul-ajar-rise-up-3/unit-05-p3.json";

/**
 * RPP bawaan aplikasi yang bisa diimpor admin dari halaman RPP. Dibutuhkan karena hosting tanpa SSH tidak bisa
 * menjalankan `npm run db:seed-modul`. Impor hanya menambah yang belum ada; suntingan admin tidak ditimpa.
 */
const LIBRARY: ModulFile[] = [
  b2u1p1, b2u1p2, b2u1p3,
  b2u2p1, b2u2p2, b2u2p3,
  b2u3p1, b2u3p2, b2u3p3,
  b2u4p1, b2u4p2, b2u4p3,
  b2u5p1, b2u5p2, b2u5p3,
  b3u1p1, b3u1p2, b3u1p3,
  b3u2p1, b3u2p2, b3u2p3,
  b3u3p1, b3u3p2, b3u3p3,
  b3u4p1, b3u4p2, b3u4p3,
  b3u5p1, b3u5p2, b3u5p3,
];

export async function missingLibraryModules() {
  const books = [...new Set(LIBRARY.map((m) => m.book))];
  const existing = await db.modulAjar.findMany({
    where: { teacherId: null, book: { in: books } },
    select: { book: true, unit: true, meeting: true },
  });
  const have = new Set(existing.map((m) => `${m.book}|${m.unit}|${m.meeting}`));
  return LIBRARY.filter((m) => !have.has(`${m.book}|${m.unit}|${m.meeting}`));
}

/** Menambahkan RPP bawaan yang belum ada. Mengembalikan jumlah yang ditambahkan. */
export async function importLibraryModules() {
  const missing = await missingLibraryModules();
  if (missing.length > 0) await db.modulAjar.createMany({ data: missing.map(modulFileToRow) });
  return missing.length;
}
