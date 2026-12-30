"use client";

import { useEffect, useState } from "react";
import { Download, ExternalLink, RotateCcw } from "lucide-react";
import { Progress, buttonClass } from "@/components/ui";
import { SOURCE_PART_BYTES } from "@/lib/source-parts";

const PARALLEL = 2; // hosting hanya punya sedikit proses, jadi jangan terlalu banyak sekaligus
const ATTEMPTS = 3;

class AccessError extends Error {}

async function fetchPart(src: string, index: number, expected: number, signal: AbortSignal) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(`${src}?bagian=${index}`, { cache: "no-store", signal });
      if (res.status === 401 || res.status === 403) throw new AccessError("Sesi login sudah berakhir. Silakan masuk lagi, lalu buka ulang bukunya.");
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.arrayBuffer();
      if (data.byteLength !== expected) throw new Error("Bagian terpotong");
      return data;
    } catch (error) {
      if (signal.aborted || error instanceof AccessError || attempt >= ATTEMPTS) throw error;
      await new Promise((resolve) => setTimeout(resolve, 1000 * attempt));
    }
  }
}

/** Mengunduh PDF per bagian, menyatukannya, lalu menampilkannya. */
export function PdfViewer({ src, size, title, subtitle, fileName }: { src: string; size: number; title: string; subtitle: string; fileName: string }) {
  const [loaded, setLoaded] = useState(0);
  const [pdf, setPdf] = useState<{ url: string; inline: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    const abort = new AbortController();
    let url: string | null = null;
    const count = Math.ceil(size / SOURCE_PART_BYTES);
    const parts = new Array<ArrayBuffer>(count);
    let next = 0;

    const worker = async () => {
      while (next < count) {
        const index = next++;
        parts[index] = await fetchPart(src, index, Math.min(SOURCE_PART_BYTES, size - index * SOURCE_PART_BYTES), abort.signal);
        if (!abort.signal.aborted) setLoaded((n) => n + parts[index].byteLength);
      }
    };

    Promise.all(Array.from({ length: PARALLEL }, worker)).then(
      () => {
        if (abort.signal.aborted) return;
        url = URL.createObjectURL(new Blob(parts, { type: "application/pdf" }));
        // HP umumnya tidak bisa menampilkan PDF di dalam halaman; di sana dipakai tombol
        setPdf({ url, inline: navigator.pdfViewerEnabled === true && !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) });
      },
      (reason: unknown) => {
        if (abort.signal.aborted) return;
        abort.abort();
        setError(reason instanceof AccessError ? reason.message : "Buku gagal dimuat. Periksa koneksi internet, lalu coba lagi.");
      },
    );
    return () => {
      abort.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [src, size, run]);

  const retry = () => {
    setError(null);
    setLoaded(0);
    setRun((n) => n + 1);
  };
  const mb = (bytes: number) => (bytes / 1e6).toLocaleString("id-ID", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  return (
    <div className="flex h-dvh flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
        <div className="min-w-0">
          <h1 className="text-base font-bold text-ink">{title}</h1>
          <p className="text-xs text-slate-500">{subtitle}</p>
        </div>
        {pdf?.inline && (
          <a href={pdf.url} download={fileName} className={buttonClass("secondary", "sm")}>
            <Download className="size-4" /> Unduh
          </a>
        )}
      </header>

      {pdf?.inline ? (
        <iframe src={pdf.url} title={title} className="min-h-0 w-full flex-1" />
      ) : (
        <main className="grid flex-1 place-items-center p-6">
          <div className="w-full max-w-sm space-y-4 text-center">
            {error ? (
              <>
                <p role="alert" className="text-sm font-semibold text-ink">{error}</p>
                <button type="button" onClick={retry} className={buttonClass("primary")}>
                  <RotateCcw className="size-4" /> Coba lagi
                </button>
              </>
            ) : pdf ? (
              <>
                <p className="text-sm font-semibold text-ink">Buku siap dibuka.</p>
                <div className="flex flex-wrap justify-center gap-3">
                  <a href={pdf.url} download={fileName} className={buttonClass("primary")}>
                    <Download className="size-4" /> Unduh PDF
                  </a>
                  <a href={pdf.url} className={buttonClass("secondary")}>
                    <ExternalLink className="size-4" /> Buka di sini
                  </a>
                </div>
                <p className="text-xs text-slate-500">Di HP Android, pilih Unduh PDF, lalu buka dari notifikasi atau folder Unduhan.</p>
              </>
            ) : (
              <>
                <p className="text-sm font-semibold text-ink">Memuat buku…</p>
                <Progress value={(loaded / size) * 100} />
                <p className="text-xs text-slate-500">{mb(loaded)} dari {mb(size)} MB</p>
              </>
            )}
          </div>
        </main>
      )}
    </div>
  );
}
