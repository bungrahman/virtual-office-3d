# Virtual Office 3D — BungRahman

Kantor virtual 3D untuk tim kreator konten: tujuh karyawan AI dengan peran dan memori masing-masing, tinggal dan bekerja di pulau kecil bertema Batam — ada kantor, mess, mushala, parkiran, dermaga, plus pulau kedua berisi Masjid Sultan Mahmud Ri'ayat Syah dan bukit WELCOME TO BATAM yang terhubung Jembatan Barelang (dua tiang utama).

## Fitur utama
- Dunia 3D interaktif (Three.js): CEO bisa jalan-jalan mode explore (WASD), naik mobil/motor, menyeberangi Jembatan Barelang ke pulau kedua.
- Karyawan AI hidup dengan siklus harian: kerja, istirahat, makan, sholat di mushala, tidur di mess masing-masing.
- Workflow produksi konten: tugas mengalir otomatis antar karyawan (riset → naskah → desain → edit → caption) dan berhenti hanya di review akhir CEO untuk keputusan pemilik.
- Otak & memori per karyawan yang persisten.
- Produk: teks, gambar fotorealistik, video, dan landing page UMKM satu file HTML dengan gerbang QC SEO.

## Catatan
Repo ini adalah backup source code. Database hidup (karyawan, tugas, memori) tidak ikut di repo — versi yang berjalan hidup di Space Muse pemiliknya. Menjalankan lokal membutuhkan runtime Space Muse (server Bun + SQLite/Drizzle); lihat `package.json` dan `DATA-PLAN.md`.

---

# Virtual Office 3D — BungRahman (English)

A 3D virtual office for a content-creator team: seven AI employees with distinct roles and persistent memory, living and working on a small Batam-themed island — office, dormitory, prayer room, parking, dock — plus a second island with the Sultan Mahmud Ri'ayat Syah Mosque and the WELCOME TO BATAM hill, connected by the Barelang Bridge (two main pylons).

Highlights: explorable Three.js world (WASD CEO, drivable vehicles, bridge crossing), full daily-life cycle for employees, an auto-advancing content-production workflow that stops only at the final CEO review, per-employee memory, and product outputs (text, photorealistic images, video, single-file UMKM landing pages with an SEO QC gate).

This repo is a source-code backup; the live database is not included. Running it locally requires the Muse Space runtime (Bun server + SQLite/Drizzle).

## License
MIT — see [LICENSE](LICENSE).
