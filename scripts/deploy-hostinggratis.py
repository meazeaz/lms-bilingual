#!/usr/bin/env python3
"""Deploy LMS ke hostinggratis.id (cPanel + Setup Node.js App) TANPA SSH, lewat API Token cPanel.

    python scripts/deploy-hostinggratis.py              build, unggah, lalu aktifkan versi baru
    python scripts/deploy-hostinggratis.py --uji        latihan penuh di folder uji; LMS online tidak disentuh
    python scripts/deploy-hostinggratis.py --rollback   kembali ke versi sebelumnya

Opsi: --tanpa-build (pakai hasil build terakhir), --ya (tanpa konfirmasi),
      --skema-sudah (struktur database produksi sudah diperbarui untuk skema baru).

Yang ditukar hanya file aplikasi (ITEMS). prisma/prod.db dan materi2 TIDAK dipindah atau ditimpa.
Versi lama disimpan di ~/lms-versi/<waktu>-sebelum. Bila versi baru gagal dicek, versi lama dipulihkan otomatis.

Token: cPanel > Manage API Tokens, simpan di ~/.ssh/cpanel_token.txt. Jangan pernah masuk ke git.
"""
import argparse
import hashlib
import http.client
import io
import json
import os
import re
import subprocess
import sys
import tarfile
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid
from pathlib import Path

HOST = os.environ.get("CPANEL_HOST", "semeru.hostinggratis.id")
USER = os.environ.get("CPANEL_USER", "edtalmadirb8")
TOKEN_FILE = Path(os.environ.get("CPANEL_TOKEN_FILE", Path.home() / ".ssh" / "cpanel_token.txt"))
APP_URL = os.environ.get("APP_URL", "https://lms.smpitalmadany.sch.id")
HOME = f"/home/{USER}"
APP, APP_UJI = "lms-bilingual", "lms-uji-deploy"
VERSI = "lms-versi"
NODE_ABI = "127"  # Node.js 22, sesuai versi di Setup Node.js App
ITEMS = [".next", "node_modules", "public", "data", "server.js", "package.json", ".package-lock.sha", ".schema.sha"]
# Sidik skema yang cocok dengan database produksi saat pindah hosting (25 Des 2026); dipakai bila server belum mencatatnya
SKEMA_AWAL = "da1c4f356a9e10b1ae176e812b5b00d54e6c887e252b54b6dff124d345600592"

ROOT = Path(__file__).resolve().parent.parent
STANDALONE = ROOT / ".next" / "standalone"


class Gagal(Exception):
    """Kesalahan yang pesannya langsung ditampilkan ke pengguna."""


def info(pesan):
    print(pesan, flush=True)


# ---------- API cPanel ----------

def token():
    if not TOKEN_FILE.exists():
        raise Gagal(f"File token tidak ada: {TOKEN_FILE}")
    return "".join(TOKEN_FILE.read_text(encoding="utf-8-sig").split())


_koneksi = {"c": None, "pakai": 0.0}


def minta(path, params=None, body=None, tipe=None, timeout=120):
    """POST ke cPanel lewat satu koneksi yang dipakai ulang (koneksi baru tiap panggilan ±4 detik lebih lambat).

    Tidak mengulang sendiri: perintah pindah file tidak aman dijalankan dua kali.
    """
    if body is None:
        body, tipe = urllib.parse.urlencode(params or {}).encode(), "application/x-www-form-urlencoded"
    kepala = {"Authorization": f"cpanel {USER}:{token()}", "Content-Type": tipe}
    c = _koneksi["c"]
    if c is None or time.time() - _koneksi["pakai"] > 4:  # server menutup koneksi yang menganggur
        if c:
            c.close()
        c = _koneksi["c"] = http.client.HTTPSConnection(HOST, 2083)
    c.timeout = timeout
    if c.sock:
        c.sock.settimeout(timeout)
    try:
        c.request("POST", path, body, kepala)
        r = c.getresponse()
        isi = r.read()
    except (OSError, http.client.HTTPException) as e:
        c.close()
        _koneksi["c"] = None
        raise Gagal(f"Koneksi ke cPanel terputus: {e!r}") from None
    _koneksi["pakai"] = time.time()
    if r.status in (401, 403):
        raise Gagal("Token cPanel ditolak (mungkin kedaluwarsa). Buat token baru di cPanel > Manage API Tokens, "
                    f"lalu simpan di {TOKEN_FILE}")
    if r.status != 200:
        raise Gagal(f"cPanel membalas HTTP {r.status} untuk {path}")
    try:
        return json.loads(isi)
    except ValueError:
        raise Gagal(f"Balasan cPanel tidak dikenali untuk {path}") from None


def uapi(fungsi, **params):
    r = minta(f"/execute/{fungsi}", params)
    if r.get("status") != 1:
        raise Gagal(f"{fungsi}: {r.get('errors')}")
    return r.get("data")


def api2(fungsi, **params):
    r = minta("/json-api/cpanel", {
        "cpanel_jsonapi_user": USER, "cpanel_jsonapi_apiversion": "2",
        "cpanel_jsonapi_module": "Fileman", "cpanel_jsonapi_func": fungsi, **params,
    }, timeout=300).get("cpanelresult", {})
    if r.get("error"):
        raise Gagal(f"{fungsi}: {r['error']}")
    return r.get("data") or []


def fileop(op, sumber, tujuan):
    data = api2("fileop", op=op, sourcefiles=",".join(f"{HOME}/{s}" for s in sumber), destfiles=f"{HOME}/{tujuan}",
                doubledecode="0")
    salah = [d for d in data if str(d.get("result")) != "1"]
    if not data or salah:
        raise Gagal(f"{op} gagal: {[d.get('err') or d.get('output') for d in salah] or 'tanpa hasil'}")
    return data


def daftar(folder):
    """{nama: ukuran} isi folder. Folder yang tidak ada dianggap kosong oleh cPanel."""
    return {x["file"]: int(x.get("size") or 0)
            for x in uapi("Fileman/list_files", dir=f"{HOME}/{folder}", show_hidden="1") or []}


def buat_folder(path):
    induk, _, nama = path.rpartition("/")
    if nama not in daftar(induk):
        api2("mkdir", path=f"{HOME}/{induk}".rstrip("/"), name=nama, permissions="0755")


def baca(folder, nama):
    return uapi("Fileman/get_file_content", dir=f"{HOME}/{folder}", file=nama)["content"]


def tulis(folder, nama, isi):
    uapi("Fileman/save_file_content", dir=f"{HOME}/{folder}", file=nama, content=isi)


def unggah(file, folder):
    batas = uuid.uuid4().hex
    # "dir" ditaruh sesudah file: bila file di urutan terakhir, cPanel kadang ikut menulis penanda akhir (38 byte) ke file
    kepala = (f'--{batas}\r\nContent-Disposition: form-data; name="file-1"; filename="{file.name}"\r\n'
              "Content-Type: application/octet-stream\r\n\r\n").encode()
    ekor = f'\r\n--{batas}\r\nContent-Disposition: form-data; name="dir"\r\n\r\n{HOME}/{folder}\r\n--{batas}--\r\n'.encode()
    body = kepala + file.read_bytes() + ekor
    for ke in range(1, 4):
        try:
            r = minta("/execute/Fileman/upload_files", body=body, tipe=f"multipart/form-data; boundary={batas}", timeout=600)
            if r.get("status") == 1 or daftar(folder).get(file.name) == file.stat().st_size:
                break
            pesan = r.get("errors") or r.get("data")
        except Gagal as e:
            pesan = e
        if ke == 3:
            raise Gagal(f"Unggah gagal: {pesan}")
        info(f"  unggah terputus, mencoba lagi ({ke}/3)")
        time.sleep(5)
    if daftar(folder).get(file.name) != file.stat().st_size:
        raise Gagal("Ukuran file di server tidak sama dengan aslinya")


# ---------- Build & paket ----------

def jalankan(*cmd):
    info("  $ " + " ".join(cmd))
    r = subprocess.run(" ".join(cmd), cwd=ROOT, shell=True, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if r.returncode:
        raise Gagal("Build gagal:\n" + (r.stdout + r.stderr)[-4000:])


def sidik_skema():
    isi = (ROOT / "prisma" / "schema.prisma").read_text(encoding="utf-8")
    if not re.search(r'provider\s*=\s*"sqlite"', isi):
        raise Gagal("prisma/schema.prisma bukan SQLite. Jalankan: npm run db:use-sqlite")
    return hashlib.sha256(isi.encode()).hexdigest()


def biner_linux():
    """better_sqlite3.node versi Linux dari rilis resmi, sesuai versi di package-lock.json."""
    versi = json.loads((ROOT / "package-lock.json").read_text(encoding="utf-8"))["packages"]["node_modules/better-sqlite3"]["version"]
    nama = f"better-sqlite3-v{versi}-node-v{NODE_ABI}-linux-x64.tar.gz"
    simpan = ROOT / "node_modules" / ".cache" / "lms-deploy" / nama
    if not simpan.exists():
        info(f"  mengunduh {nama}")
        url = f"https://github.com/WiseLibs/better-sqlite3/releases/download/v{versi}/{nama}"
        try:
            with urllib.request.urlopen(url, timeout=90) as r:
                data = r.read()
        except OSError as e:
            raise Gagal(f"Gagal mengunduh biner better-sqlite3 Linux: {e}") from None
        simpan.parent.mkdir(parents=True, exist_ok=True)
        simpan.write_bytes(data)
    with tarfile.open(simpan) as t:
        data = t.extractfile("build/Release/better_sqlite3.node").read()
    if data[:4] != b"\x7fELF":
        raise Gagal("Biner better-sqlite3 yang diunduh bukan biner Linux")
    return data


def isi_server():
    """server.js hasil build, diawali perbaikan khusus cPanel."""
    return (ROOT / "scripts" / "cpanel-loopback.cjs").read_bytes() + b"\n" + (STANDALONE / "server.js").read_bytes()


def adalah_link(p):
    return os.path.islink(p) or os.path.isjunction(p)


def susun_paket(tujuan):
    """Buat arsip berisi ITEMS saja. Mengembalikan jumlah entri."""
    if not (STANDALONE / "server.js").exists():
        raise Gagal("Hasil build tidak ada. Jalankan tanpa --tanpa-build.")
    jumlah = 0
    with tarfile.open(tujuan, "w:gz", compresslevel=6) as tar:

        def entri(nama, tipe=tarfile.REGTYPE, isi=b"", link=""):
            nonlocal jumlah
            ti = tarfile.TarInfo(nama)
            ti.type, ti.linkname, ti.mtime = tipe, link, int(time.time())
            ti.mode = 0o755 if tipe == tarfile.DIRTYPE else 0o644
            ti.size = len(isi)
            tar.addfile(ti, io.BytesIO(isi) if tipe == tarfile.REGTYPE else None)
            jumlah += 1

        def pohon(asal, nama, lewati=lambda rel: False):
            entri(nama, tarfile.DIRTYPE)
            for x in sorted(asal.iterdir(), key=lambda p: p.name):
                rel = f"{nama}/{x.name}"
                if lewati(rel):
                    continue
                if adalah_link(x):
                    raise Gagal(f"Tautan tak terduga di hasil build: {x}")
                if x.is_dir():
                    pohon(x, rel, lewati)
                elif not x.name.startswith(".env") and x.suffix != ".db":
                    entri(rel, isi=x.read_bytes())

        pohon(STANDALONE / ".next", ".next", lambda r: r in (".next/node_modules", ".next/static"))
        pohon(ROOT / ".next" / "static", ".next/static")
        # Biner Windows tidak berguna di server
        pohon(STANDALONE / "node_modules", "node_modules",
              lambda r: r == "node_modules/better-sqlite3/build" or "win32" in r.rsplit("/", 1)[-1])
        entri("node_modules/better-sqlite3/build", tarfile.DIRTYPE)
        entri("node_modules/better-sqlite3/build/Release", tarfile.DIRTYPE)
        entri("node_modules/better-sqlite3/build/Release/better_sqlite3.node", isi=biner_linux())
        pohon(ROOT / "public", "public")
        pohon(ROOT / "data", "data")

        # Rujukan modul Turbopack (.next/node_modules/<nama>-<hash>) dibuat ulang sebagai tautan relatif
        tautan = 0
        asal = STANDALONE / ".next" / "node_modules"
        modul = os.path.realpath(STANDALONE / "node_modules")
        entri(".next/node_modules", tarfile.DIRTYPE)
        for x in sorted(asal.iterdir()) if asal.exists() else []:
            dalam = not adalah_link(x)
            if dalam:
                entri(f".next/node_modules/{x.name}", tarfile.DIRTYPE)
            for l in sorted(x.iterdir()) if dalam else [x]:
                rel = l.relative_to(asal).as_posix()
                paket = os.path.relpath(os.path.realpath(l), modul).replace("\\", "/")
                if not adalah_link(l) or paket.startswith(".."):
                    raise Gagal(f"Rujukan modul tidak dikenali: {l}")
                entri(f".next/node_modules/{rel}", tarfile.SYMTYPE, link="../" * (2 + rel.count("/")) + f"node_modules/{paket}")
                tautan += 1
        if not tautan:
            raise Gagal("Rujukan modul Turbopack tidak ditemukan di hasil build")

        entri("server.js", isi=isi_server())
        entri("package.json", isi=(STANDALONE / "package.json").read_bytes())
        entri(".package-lock.sha", isi=hashlib.sha256((ROOT / "package-lock.json").read_bytes()).hexdigest().encode())
        entri(".schema.sha", isi=sidik_skema().encode())
    return jumlah


# ---------- Tukar versi ----------

def restart(app):
    """Folder tmp harus sudah ada (lihat tukar)."""
    tulis(app + "/tmp", "restart.txt", str(int(time.time())))


def pindahkan(items, asal, tujuan):
    if items:
        fileop("move", [f"{asal}/{i}" for i in items], tujuan)


def tukar(app, baru, simpan):
    """Pindahkan ITEMS aktif ke ~/simpan, lalu ITEMS dari ~/baru ke ~/app. Bila gagal, semuanya dikembalikan."""
    buat_folder(simpan)
    buat_folder(f"{app}/tmp")
    aktif, isi_baru = daftar(app), daftar(baru)
    lama = [i for i in ITEMS if i in aktif]
    masuk = [i for i in ITEMS if i in isi_baru]
    if "server.js" not in masuk or ".next" not in masuk:
        raise Gagal(f"~/{baru} bukan versi yang lengkap. Tidak ada yang diubah.")
    mulai = time.time()
    try:
        # LMS terganggu di antara dua baris ini, jadi pengecekan dilakukan sesudahnya
        pindahkan(lama, app, simpan)
        pindahkan(masuk, baru, app)
        restart(app)
        kini, tersimpan = daftar(app), daftar(simpan)
        kurang = [i for i in masuk if i not in kini] + [i for i in lama if i not in tersimpan]
        if kurang:
            raise Gagal(f"File tidak ikut pindah: {', '.join(kurang)}")
    except Gagal as e:
        info(f"  Penukaran gagal ({e}). Mengembalikan versi lama...")
        try:
            kini, tersimpan = daftar(app), daftar(simpan)
            # Item di app yang salinan lamanya ada di ~/simpan (atau memang tidak ada sebelumnya) pasti milik versi baru
            pindahkan([i for i in masuk if i in kini and (i in tersimpan or i not in lama)], app, baru)
            pindahkan([i for i in lama if i in tersimpan], simpan, app)
            restart(app)
            hilang = [i for i in lama if i not in daftar(app)]
        except Gagal as e2:
            hilang = [str(e2)]
        if hilang:
            raise Gagal(f"Versi lama BELUM pulih sepenuhnya ({'; '.join(hilang)}).\n"
                        f"Lewat File Manager, pindahkan isi ~/{simpan} ke ~/{app}, lalu klik Restart di Setup Node.js App.") from None
        raise Gagal("Penukaran dibatalkan. Versi lama sudah dikembalikan.") from None
    info(f"  versi ditukar dalam {time.time() - mulai:.0f} detik")


def ambil(url):
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "lms-deploy"}), timeout=60) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except OSError as e:
        return str(e)


def cek_online(build_id):
    """Tunggu sampai versi build_id tersaji dan halaman yang membaca database (/) normal."""
    alamat = [f"{APP_URL}/_next/static/{build_id}/_buildManifest.js", f"{APP_URL}/login", f"{APP_URL}/"]
    hasil = []
    batas = time.time() + 150
    while time.time() < batas:
        hasil = [ambil(a) for a in alamat]
        if hasil == [200, 200, 200]:
            return True
        time.sleep(5)
    info(f"  hasil cek terakhir (versi, login, beranda): {hasil}")
    return False


def konfirmasi(args, tanya):
    if args.ya:
        return
    if input(f"{tanya} Ketik YA untuk lanjut: ").strip().upper() != "YA":
        raise Gagal("Dibatalkan. LMS online tidak berubah.")


def rollback(args, app):
    simpanan = sorted((v for v in daftar(VERSI) if v.endswith("-sebelum" + ("-uji" if args.uji else ""))), reverse=True)
    pilihan = next((v for v in simpanan if "server.js" in daftar(f"{VERSI}/{v}")), None)
    if not pilihan:
        raise Gagal("Tidak ada versi sebelumnya yang tersimpan.")
    asal = f"{VERSI}/{pilihan}"
    build_id = baca(f"{asal}/.next", "BUILD_ID").strip()
    skema_kini = baca(app, ".schema.sha").strip() if ".schema.sha" in daftar(app) else SKEMA_AWAL
    skema_lama = baca(asal, ".schema.sha").strip() if ".schema.sha" in daftar(asal) else SKEMA_AWAL
    if skema_kini != skema_lama and not args.skema_sudah:
        raise Gagal("Versi sebelumnya memakai skema database yang berbeda. Pastikan database cocok, lalu tambahkan --skema-sudah.")
    info(f"Versi sebelumnya: {pilihan} (build {build_id})")
    konfirmasi(args, "Kembalikan LMS ke versi ini?")
    tukar(app, asal, f"{VERSI}/{time.strftime('%Y%m%d-%H%M%S')}-dibatalkan" + ("-uji" if args.uji else ""))
    if not args.uji and not cek_online(build_id):
        raise Gagal(f"Versi lama sudah dipasang, tetapi {APP_URL} belum normal. Cek ~/{app}/stderr.log di File Manager.")
    info("Selesai. Versi sebelumnya aktif lagi.")


def deploy(args, app):
    info("1/5 Pemeriksaan")
    aktif = daftar(app)
    if not args.uji and "prod.db" not in daftar(f"{app}/prisma"):
        raise Gagal(f"Database produksi tidak ditemukan di ~/{app}/prisma. Dibatalkan.")
    skema_server = baca(app, ".schema.sha").strip() if ".schema.sha" in aktif else SKEMA_AWAL
    if skema_server != sidik_skema() and not args.skema_sudah:
        raise Gagal("prisma/schema.prisma berbeda dari yang terpasang di server. Struktur prod.db harus diperbarui dulu;\n"
                    "script ini tidak mengubah database. Setelah database siap, ulangi dengan --skema-sudah.")
    git = subprocess.run(["git", "log", "-1", "--format=%h %s"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8")
    ubah = subprocess.run(["git", "status", "--short"], cwd=ROOT, capture_output=True, text=True, encoding="utf-8").stdout.rstrip()
    info(f"  commit: {git.stdout.strip()}" + (f"\n  belum di-commit (ikut terkirim bila bagian dari aplikasi):\n{ubah}" if ubah else ""))

    info("2/5 Build" + (" dilewati" if args.tanpa_build else ""))
    if not args.tanpa_build:
        jalankan("npx", "prisma", "generate")
        jalankan("npx", "tsc", "--noEmit", "-p", ".")
        jalankan("npx", "next", "build")
    waktu = time.strftime("%Y%m%d-%H%M%S")
    akhiran = "-uji" if args.uji else ""
    baru = f"{VERSI}/{waktu}-baru{akhiran}"

    with tempfile.TemporaryDirectory(prefix="lms-deploy-") as tmp:
        paket = Path(tmp) / "paket.tgz"
        jumlah = susun_paket(paket)
        build_id = (STANDALONE / ".next" / "BUILD_ID").read_text().strip()
        info(f"3/5 Mengunggah {paket.stat().st_size / 1e6:.1f} MB ({jumlah} entri, build {build_id})")
        buat_folder(VERSI)
        buat_folder(baru)
        unggah(paket, baru)
    hasil = fileop("extract", [f"{baru}/paket.tgz"], baru)
    terekstrak = len([b for b in (hasil[0].get("output") or "").splitlines() if b.strip()])
    isi = daftar(baru)
    kurang = [i for i in ITEMS if i not in isi]
    if kurang or terekstrak != jumlah or baca(f"{baru}/.next", "BUILD_ID").strip() != build_id:
        raise Gagal(f"Hasil ekstrak tidak lengkap ({terekstrak}/{jumlah}, kurang: {kurang}). LMS online tidak berubah.")

    info("4/5 Mengaktifkan versi baru")
    if not args.uji:
        konfirmasi(args, f"Versi baru siap. Aktifkan di {APP_URL}?")
        # Jaga-jaga saja: prod.db tidak ikut ditukar
        buat_folder("lms-cadangan-db")
        fileop("copy", [f"{app}/prisma/prod.db"], f"lms-cadangan-db/prod-{waktu}.db")
        if not daftar("lms-cadangan-db").get(f"prod-{waktu}.db"):
            raise Gagal("Cadangan database gagal dibuat. LMS online tidak berubah.")
    simpan = f"{VERSI}/{waktu}-sebelum{akhiran}"
    tukar(app, baru, simpan)

    info("5/5 Pengecekan")
    if args.uji:
        kini = daftar(app)
        if [i for i in ITEMS if i not in kini] or baca(f"{app}/.next", "BUILD_ID").strip() != build_id:
            raise Gagal("Isi folder uji tidak sesuai")
        info(f"Uji berhasil di ~/{app}. LMS online tidak disentuh.")
        return
    if not cek_online(build_id):
        info("  Versi baru tidak normal, mengembalikan versi lama...")
        lama_id = baca(f"{simpan}/.next", "BUILD_ID").strip()
        tukar(app, simpan, f"{VERSI}/{waktu}-gagal")
        pulih = cek_online(lama_id)
        raise Gagal("Versi baru gagal. " + ("Versi lama sudah aktif lagi." if pulih else
                    f"Versi lama sudah dipasang tetapi situs belum normal; cek ~/{app}/stderr.log."))
    info(f"Selesai. {APP_URL} memakai build {build_id}.\nUntuk membatalkan: python scripts/deploy-hostinggratis.py --rollback")


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    p = argparse.ArgumentParser(description="Deploy LMS ke hostinggratis.id tanpa SSH")
    p.add_argument("--uji", action="store_true", help="latihan di folder uji, LMS online tidak disentuh")
    p.add_argument("--rollback", action="store_true", help="kembali ke versi sebelumnya")
    p.add_argument("--tanpa-build", action="store_true", help="pakai hasil build terakhir")
    p.add_argument("--skema-sudah", action="store_true", help="database produksi sudah cocok dengan skema baru")
    p.add_argument("--ya", action="store_true", help="tanpa konfirmasi")
    args = p.parse_args()
    app = APP_UJI if args.uji else APP
    try:
        if args.uji:
            buat_folder(app)
        (rollback if args.rollback else deploy)(args, app)
    except Gagal as e:
        sys.exit(f"\nGAGAL: {e}")
    except KeyboardInterrupt:
        sys.exit("\nDihentikan. Bila berhenti di tahap 4 atau 5, cek LMS dan jalankan --rollback bila perlu.")


if __name__ == "__main__":
    main()
