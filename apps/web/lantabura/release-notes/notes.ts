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
    version: "lb.8",
    number: "8",
    date: "2026-12-24",
    summary: "Kamu bisa membaca apa saja yang berubah di Plane, dan menunya lebih sederhana.",
    added: [
      "Buka “Apa yang baru?” di menu Bantuan (ikon tanda tanya) untuk membaca daftar pembaruan ini.",
      "Titik kecil di ikon tanda tanya muncul kalau ada pembaruan yang belum kamu baca.",
    ],
    improved: [
      "Informasi paket berbayar dan promosi Plane tidak ditampilkan lagi.",
      "Menu “Publikasikan project” disembunyikan supaya project tidak terbuka untuk umum tanpa sengaja.",
      "Versi di menu Bantuan sekarang juga menunjukkan nomor pembaruan yang sedang dipakai.",
    ],
  },
  {
    version: "lb.7.1",
    number: "7.1",
    date: "2026-12-23",
    summary: "Kamu bisa menambahkan file langsung ke Komentar, dan menu titik tiga di work item berfungsi lagi.",
    added: [
      "Seret atau tempel file ke kotak Komentar: gambar tampil di Komentar, file lain masuk ke Lampiran dan tautannya ada di Komentar.",
      "Di Intake, kamu bisa menambahkan beberapa file sekaligus ke Lampiran.",
    ],
    improved: ["Work item hasil “Buat salinan” langsung muncul paling atas, jadi kamu tidak perlu mencarinya."],
    fixed: [
      "Perubahan dari “Edit” dan “Buat salinan” di menu titik tiga work item sekarang bisa disimpan.",
      "Komentar tidak bisa lagi terkirim sebelum semua filenya selesai diunggah.",
    ],
  },
  {
    version: "lb.6",
    number: "6",
    date: "2026-12-20",
    summary: "Menambahkan dan melihat file di work item jadi lebih mudah.",
    added: [
      "Klik sebuah Lampiran untuk melihat gambar, PDF, video, audio, atau file teks tanpa mengunduhnya dulu.",
      "Kamu bisa menambahkan sampai 10 file sekaligus ke Lampiran.",
    ],
    improved: [
      "Saat kamu menyeret file ke work item, terlihat di mana file bisa dilepas dan jenis file yang diterima.",
    ],
    fixed: [
      "File teks seperti TXT dan CSV sekarang bisa ditambahkan ke Lampiran.",
      "Gambar yang kamu lepas di Deskripsi sekarang punya baris sendiri dan tidak lagi memotong tulisan.",
    ],
  },
  {
    version: "lb.5",
    number: "5",
    date: "2026-12-17",
    summary: "Perubahan dari rekan kerja sekarang juga langsung terlihat di Intake, Pages, Views, dan Beranda.",
    improved: [
      "Work item yang masuk, diterima, atau ditolak di Intake langsung terlihat tanpa memuat ulang halaman.",
      "Kalau sebuah Page diganti namanya, dikunci, atau diarsipkan orang lain, kamu langsung melihatnya.",
      "Bagian “Terbaru” di Beranda menampilkan work item yang terakhir kamu buka di urutan paling atas.",
    ],
    fixed: [
      "Tata letak dan urutan View project yang belum kamu simpan tidak lagi hilang saat kamu pindah ke jendela lain lalu kembali.",
      "Label, Cycle, dan Module sekarang tampil dengan benar saat kamu membuka work item dari Beranda.",
    ],
  },
  {
    version: "lb.4.1",
    number: "4.1",
    date: "2026-12-16",
    summary: "Daftar project, Pekerjaan kamu, dan Views sekarang mengikuti perubahan dari rekan kerja.",
    added: ["Kamu mendapat pemberitahuan kalau dikeluarkan dari project yang sedang kamu buka."],
    improved: [
      "Project langsung muncul di sidebar begitu kamu ditambahkan sebagai anggota.",
      "Daftar di Pekerjaan kamu langsung berubah saat kamu menjadi penanggung jawab sebuah work item.",
      "Views di workspace dan work item di dalamnya langsung berubah tanpa memuat ulang halaman.",
    ],
  },
  {
    version: "lb.3",
    number: "3",
    date: "2026-12-12",
    summary: "Perubahan Status, Label, Cycle, Module, dan anggota project sekarang langsung terlihat.",
    improved: [
      "Status baru langsung muncul sebagai kolom di papan, lengkap dengan work item di dalamnya.",
      "Label, Cycle, Module, dan anggota baru langsung bisa dipilih tanpa memuat ulang halaman.",
      "Di Linimasa, work item yang baru diubah orang lain disorot sebentar supaya mudah terlihat.",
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
      "Istilah yang sudah akrab seperti Work item, Cycle, dan Module tetap dalam bahasa Inggris.",
      "Istilah lain diterjemahkan, misalnya Penanggung jawab, Tenggat, dan Lampiran.",
    ],
  },
  {
    version: "lb.1",
    number: "1",
    date: "2026-12-11",
    summary: "Perubahan dari rekan kerja langsung terlihat tanpa memuat ulang halaman.",
    added: [
      "Kalau orang lain membuat, memindahkan, atau mengubah work item, papan dan daftar kamu ikut berubah dalam beberapa detik.",
      "Komentar, Lampiran, dan Tautan baru langsung muncul di work item yang sedang kamu buka.",
      "Kotak masuk langsung diperbarui saat ada notifikasi baru.",
    ],
    improved: [
      "Kalau orang lain mengubah Deskripsi yang sedang kamu tulis, tulisan kamu tidak hilang dan kamu diberi tahu.",
    ],
    fixed: ["Halaman papan tidak lagi memuat ulang sendiri setiap kali ada perubahan."],
  },
];
