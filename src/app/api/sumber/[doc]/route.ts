import { promises as fs } from "node:fs";
import type { NextRequest } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { parseSourceSlug, sourcePath, sourceViewerHref } from "@/lib/curriculum-sources";
import { SOURCE_PART_BYTES } from "@/lib/source-parts";

/**
 * PDF asli Rise Up! Teens untuk guru & admin (Teacher's Guide, soal tes, kunci jawaban).
 * Siswa tidak boleh mengakses: kunci jawaban Progress Test ada di sini.
 *
 * Dikirim per bagian (`?bagian=0`, 1, …) karena hosting memotong respons di sekitar 1,1 MB;
 * halaman /buku/[doc] menyatukannya lagi. Tanpa `bagian`, pengguna diarahkan ke halaman itu.
 */
export async function GET(req: NextRequest, ctx: RouteContext<"/api/sumber/[doc]">) {
  const user = await getCurrentUser();
  if (!user) return new Response("Silakan login terlebih dahulu.", { status: 401 });
  if (user.role !== "ADMIN" && user.role !== "TEACHER") return new Response("Berkas ini khusus guru.", { status: 403 });

  const { doc } = await ctx.params;
  const parsed = parseSourceSlug(doc);
  const path = parsed ? sourcePath(parsed.kind, parsed.unit, parsed.level) : null;
  if (!parsed || !path) return new Response("Berkas tidak dikenal.", { status: 404 });

  const bagian = req.nextUrl.searchParams.get("bagian");
  if (bagian === null) {
    return new Response(null, { status: 307, headers: { Location: sourceViewerHref(parsed.kind, parsed.unit, parsed.level), "Cache-Control": "no-store" } });
  }
  if (!/^\d{1,4}$/.test(bagian)) return new Response("Bagian tidak dikenal.", { status: 400 });

  let file: fs.FileHandle;
  try {
    file = await fs.open(path);
  } catch {
    return new Response("Berkas sumber belum tersedia di server.", { status: 404 });
  }
  try {
    const { size } = await file.stat();
    const start = Number(bagian) * SOURCE_PART_BYTES;
    if (start >= size) return new Response("Bagian tidak dikenal.", { status: 404 });
    const data = new Uint8Array(Math.min(SOURCE_PART_BYTES, size - start));
    let filled = 0;
    while (filled < data.length) {
      const { bytesRead } = await file.read(data, filled, data.length - filled, start + filled);
      if (bytesRead === 0) return new Response("Berkas sumber tidak terbaca utuh.", { status: 500 });
      filled += bytesRead;
    }
    return new Response(data, {
      headers: {
        "Content-Type": "application/octet-stream",
        "Content-Length": String(data.length),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } finally {
    await file.close();
  }
}
