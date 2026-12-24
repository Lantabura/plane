/**
 * Copyright (c) 2023-present Plane Software, Inc. and contributors
 * SPDX-License-Identifier: AGPL-3.0-only
 * See the LICENSE file for details.
 */

// What changed in each release, for the people who use Plane at the office: the window behind "What's new?", the dot
// on the "?" icon and the version in the "?" menu all read this list. Newest first; only releases that were deployed.
//
// Writing a note: Indonesian, "kamu", the words of the interface (lantabura/R-ID.md). Say what someone can do now, or
// what no longer goes wrong, in two to five points of one sentence each. No technical words.
//
// Keep this file free of imports, and `version` on a line of its own: lantabura/scripts/build-images.sh greps for it.

export type ReleaseNote = {
  /** The release as in its image tag, "lb.7.1". */
  version: string;
  /** The number people see, "7.1". */
  number: string;
  /** Day of the deployment in Jakarta, "2026-12-23". */
  date: string;
  summary: string;
  added?: string[];
  improved?: string[];
  fixed?: string[];
};

export const RELEASE_NOTES: readonly ReleaseNote[] = [
  {
    version: "lb.9",
    number: "9",
    date: "2026-12-24",
    summary: "Plane diperbarui ke versi yang lebih baru: lebih aman, dan beberapa gangguan kecil sudah diperbaiki.",
    improved: [
      "Keamanan data dan akun ditingkatkan.",
      "Sub-work item yang kamu buka di tampilan Daftar tetap terbuka setelah halaman dimuat ulang.",
      "Beberapa halaman lebih nyaman dibuka dari HP, seperti pengaturan, kalender, dan daftar sub-work item.",
    ],
    fixed: [
      "Work item yang diarsipkan sekarang muncul di halaman Arsip meskipun daftarnya dikelompokkan.",
      "Pilihan “7 hari terakhir” dan “30 hari terakhir” di Analitik sekarang menghitung jumlah hari dengan tepat.",
    ],
  },
  {
    version: "lb.8",
    number: "8",
    date: "2026-12-24",
    summary: "Sekarang kamu bisa membaca apa saja yang berubah di Plane setiap kali ada pembaruan.",
    added: [
      "Buka “Apa yang baru?” di menu Bantuan (ikon tanda tanya) untuk membaca daftar pembaruan ini.",
      "Titik kecil di ikon tanda tanya muncul kalau ada pembaruan yang belum kamu baca.",
    ],
    improved: [
      "Informasi paket berbayar dan promosi Plane tidak ditampilkan lagi.",
      "Admin project tidak lagi melihat menu “Publikasikan project”, supaya project tidak terbuka untuk umum tanpa sengaja.",
      "Nomor pembaruan yang sedang dipakai ada di akhir tulisan versi di menu Bantuan, misalnya “lb.8”.",
    ],
  },
  {
    version: "lb.7.1",
    number: "7.1",
    date: "2026-12-23",
    summary:
      "Kamu bisa menambahkan file apa saja ke komentar, dan work item bisa diedit atau disalin dari menu titik tiga.",
    added: [
      "Selain gambar, kamu sekarang bisa menyeret atau menempel file lain ke kotak komentar: filenya masuk ke Lampiran dan tautannya ada di komentar.",
      "Di Intake, kamu bisa menambahkan beberapa file sekaligus ke Lampiran.",
    ],
    improved: [
      "Work item hasil “Buat salinan” langsung muncul paling atas, tetapi bisa pindah sesuai urutan daftar setelah halaman dimuat ulang.",
    ],
    fixed: [
      "“Edit” dan “Buat salinan” di menu titik tiga work item sekarang tersimpan, juga dari Papan, Daftar, dan Kalender.",
      "Komentar baru bisa dikirim setelah semua filenya selesai diunggah.",
    ],
  },
  {
    version: "lb.6",
    number: "6",
    date: "2026-12-20",
    summary: "Menambahkan dan melihat file di work item jadi lebih mudah.",
    added: [
      "Klik sebuah lampiran untuk melihat gambar, PDF, video, audio, atau file teks tanpa mengunduhnya dulu.",
      "Kamu bisa menambahkan sampai 10 file sekaligus ke Lampiran.",
    ],
    improved: [
      "Saat kamu menyeret file ke work item, terlihat di mana file bisa dilepas dan jenis file yang diterima.",
    ],
    fixed: [
      "File teks seperti TXT dan CSV sekarang bisa ditambahkan ke Lampiran.",
      "Gambar yang kamu lepas di deskripsi sekarang punya baris sendiri dan tidak lagi memotong tulisan.",
    ],
  },
  {
    version: "lb.5",
    number: "5",
    date: "2026-12-17",
    summary: "Perubahan dari rekan kerja sekarang juga langsung terlihat di Intake, Pages, Views, dan Beranda.",
    improved: [
      "Kamu langsung melihat work item yang masuk, diterima, atau ditolak di Intake, dan page yang diganti namanya, dikunci, atau diarsipkan.",
      "Kalau rekan kerja mengubah filter view yang sedang kamu buka, view itu ikut berubah, kecuali kamu punya perubahan yang belum disimpan.",
      "Bagian “Terbaru” di Beranda menampilkan work item yang terakhir kamu buka di urutan paling atas.",
    ],
    fixed: [
      "Tata letak dan urutan view project yang belum kamu simpan tidak lagi hilang saat kamu pindah ke jendela lain lalu kembali.",
      "Label, cycle, dan module sekarang tampil dengan benar saat kamu membuka work item dari Beranda.",
    ],
  },
  {
    version: "lb.4.1",
    number: "4.1",
    date: "2026-12-16",
    summary: "Daftar project, halaman “Pekerjaan kamu”, dan Views sekarang mengikuti perubahan dari rekan kerja.",
    added: ["Kalau kamu dikeluarkan dari sebuah project saat Plane terbuka, muncul pesan yang memberi tahu kamu."],
    improved: [
      "Project langsung muncul di sidebar begitu kamu ditambahkan sebagai anggota.",
      "Daftar di halaman “Pekerjaan kamu” langsung berubah saat kamu menjadi penanggung jawab sebuah work item.",
      "Views di workspace dan work item di dalamnya langsung berubah tanpa memuat ulang halaman.",
    ],
  },
  {
    version: "lb.3",
    number: "3",
    date: "2026-12-12",
    summary: "Perubahan status, label, cycle, module, dan anggota project sekarang langsung terlihat.",
    improved: [
      "Status baru langsung muncul sebagai kolom di papan, lengkap dengan work item di dalamnya.",
      "Label, cycle, module, dan anggota baru langsung bisa dipilih tanpa memuat ulang halaman.",
      "Di Linimasa, work item yang baru diubah orang lain sekarang juga disorot sebentar supaya mudah terlihat.",
    ],
    fixed: ["Jumlah work item di tiap kolom tetap benar saat orang lain memindahkan atau menghapus work item."],
  },
  {
    version: "lb.2",
    number: "2",
    date: "2026-12-11",
    summary: "Tampilan Plane sekarang memakai bahasa Indonesia.",
    added: ["Plane langsung tampil dalam bahasa Indonesia, termasuk halaman masuk."],
    improved: [
      "Istilah yang sudah akrab seperti work item, cycle, dan module tetap dalam bahasa Inggris.",
      "Istilah lain diterjemahkan, misalnya Penanggung jawab, Tenggat, dan Lampiran.",
    ],
  },
  {
    version: "lb.1",
    number: "1",
    date: "2026-12-11",
    summary: "Perubahan dari rekan kerja langsung terlihat tanpa memuat ulang halaman.",
    added: [
      "Kalau orang lain membuat, memindahkan, atau mengubah work item, papan dan daftar kamu ikut berubah dalam beberapa detik dan work item itu disorot sebentar.",
      "Komentar, lampiran, dan tautan baru langsung muncul di work item yang sedang kamu buka.",
      "Kotak masuk langsung diperbarui saat ada notifikasi baru.",
    ],
    improved: [
      "Kalau orang lain mengubah deskripsi yang sedang kamu tulis, tulisan kamu tetap ada dan kamu bisa memilih “Muat versi terbaru” untuk melihat versi mereka.",
    ],
    fixed: ["Halaman project tidak lagi memuat ulang sendiri setiap kali ada perubahan."],
  },
];
