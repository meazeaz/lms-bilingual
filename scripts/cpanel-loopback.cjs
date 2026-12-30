/* eslint-disable @typescript-eslint/no-require-imports -- berjalan sebagai CommonJS di awal server.js */
// Disisipkan oleh scripts/deploy-hostinggratis.py di awal server.js untuk cPanel.
//
// Di cPanel (LiteSpeed/Passenger) aplikasi mendengarkan lewat socket, bukan port. Next.js tetap mengira alamatnya
// http://0.0.0.0:3000 lalu gagal menghubungi dirinya sendiri setelah server action: pengalihan jadi muat ulang penuh,
// dan aksi yang dikirim dari halaman lain tidak dijalankan (data tidak tersimpan).
//
// Solusinya pintu lokal 127.0.0.1 yang koneksinya diserahkan ke server HTTP milik proses ini juga. Jangan memakai alamat
// publik: LiteSpeed bisa menyalakan proses kedua untuk panggilan itu, sehingga pengguna menunggu lama.
// Harus dipasang sebelum Next.js menyala, karena permintaan pertama bisa masuk sebelum instrumentation.ts dijalankan.
(() => {
  const channel = require("node:diagnostics_channel");
  const net = require("node:net");
  const REQUEST_START = "http.server.request.start";
  let server;

  const loopback = net.createServer((socket) => (server ? server.emit("connection", socket) : socket.destroy()));

  const useLoopback = () => {
    const address = loopback.address();
    if (!server || !address || !process.env.__NEXT_PRIVATE_ORIGIN?.startsWith("http://0.0.0.0:")) return;
    process.env.__NEXT_PRIVATE_ORIGIN = `http://127.0.0.1:${address.port}`;
  };
  const onRequest = (message) => {
    channel.unsubscribe(REQUEST_START, onRequest);
    server = message.server;
    useLoopback();
  };

  channel.subscribe(REQUEST_START, onRequest);
  loopback.on("error", (error) => console.warn(`[loopback] gagal dibuka: ${error}`));
  loopback.listen(0, "127.0.0.1", useLoopback);
  loopback.unref();
})();
